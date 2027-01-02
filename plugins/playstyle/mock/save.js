// Saves one rendered artboard as plain HTML with its fonts and images, and says how its picture
// compares with the canvas's. See scripts/save-artboard.js for the contract.
//
// The artboard's script is not ours. What is read from its page is read in an isolated world, whose
// prototypes it cannot touch; it is cleaned here, from plain data; and the result is parsed again
// in a page that never ran it and has JavaScript off.
import { createHash, randomBytes } from 'node:crypto';
import {
  copyFileSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, renameSync,
  rmdirSync, rmSync, writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, posix, sep } from 'node:path';
import { pathToFileURL } from 'node:url';
import { LAUNCH, renderFile } from '../render/file.js';
import { parseSize } from '../scripts/render-file.js';
import { cleanPage, cleanSvg, Refusal } from './clean.js';
import { readTree } from './read-tree.js';
import { oneLine, renderArtboard } from './render.js';
import { isSvg } from './render-server.js';
import { collect, findingsIn } from './save-check.js';

// How many pixels may differ, by any amount, and the pictures still be the same. Two renders of
// one canvas were seen to differ in 2 pixels of antialias; the smallest change worth telling, a
// 1px line of a small icon, is more than 8. No tolerance per channel: a background a shade off
// is a real change, and it covers thousands of pixels.
export const NOISE = 8;

// Two renders of one page can differ in some dozens of pixels on the edge of a shape that was
// animated (28 to 36 seen). A real difference is there in every pair of pictures, so a pair that
// differs is taken again, up to this many pairs in all. The edge can outlast them, and is told: by
// its size and its shades it could be a pale line that was lost, so whoever looks at the pictures
// decides.
const PAIRS = 3;

// Long enough that no file can be made to take the name of another.
const digest = (bytes) => createHash('sha256').update(bytes).digest('hex').slice(0, 16);
const slug = (text) => text.normalize('NFKD').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40);

export function fromGoogle(url) {
  try {
    const { protocol, hostname } = new URL(url);
    return protocol === 'https:' && hostname === 'fonts.gstatic.com';
  } catch {
    return false;
  }
}

// --- What the bytes are ------------------------------------------------------------------

const starts = (bytes, text, at = 0) => bytes.subarray(at, at + text.length).toString('latin1') === text;

function imageType(bytes) {
  if (starts(bytes, '\x89PNG\r\n\x1a\n')) return 'png';
  if (starts(bytes, '\xff\xd8\xff')) return 'jpeg';
  if (starts(bytes, 'GIF87a') || starts(bytes, 'GIF89a')) return 'gif';
  if (starts(bytes, 'RIFF') && starts(bytes, 'WEBP', 8)) return 'webp';
  if (starts(bytes, 'ftyp', 4) && (starts(bytes, 'avif', 8) || starts(bytes, 'avis', 8))) return 'avif';
  return isSvg(bytes.subarray(0, 65536).toString('utf8')) ? 'svg' : null;
}

function fontType(bytes) {
  if (starts(bytes, 'wOF2')) return 'woff2';
  if (starts(bytes, 'wOFF')) return 'woff';
  if (starts(bytes, 'OTTO')) return 'otf';
  return starts(bytes, '\0\x01\0\0') || starts(bytes, 'true') ? 'ttf' : null;
}

function dataUrl(url) {
  const found = /^data:([^,]*),([\s\S]*)$/i.exec(url);
  if (!found) return null;
  const [, header, payload] = found;
  try {
    const bytes = /;\s*base64\s*$/i.test(header)
      ? Buffer.from(decodeURIComponent(payload), 'base64')
      : Buffer.from(decodeURIComponent(payload), 'utf8');
    return { type: header.split(';')[0].trim().toLowerCase(), bytes };
  } catch {
    return null;
  }
}

// The type of the image at `url`, by its bytes. A raster under another raster's name is saved as
// what it is; an SVG, which is a document, has to be said to be one, and only it.
function image(url, found) {
  const actual = imageType(found.bytes);
  const said = (found.type ?? '').split(';')[0].trim().toLowerCase();
  const svg = actual === 'svg';
  const lies = said && said !== 'application/octet-stream' && svg !== (said === 'image/svg+xml');
  if (!actual || lies) {
    throw new Refusal(`an image's bytes are not what its type says: ${url.slice(0, 120)}`);
  }
  return actual;
}

// --- The addresses of one artboard -------------------------------------------------------

// `resolve` for the cleaner. It collects the files the saved text needs, design-relative.
function addresses({ bodies, origin, target, svgs, names, allow, isFree }) {
  const files = new Map();
  const fonts = [];
  const unfetched = [];
  const wanted = new Map();
  const short = (url) => (url.startsWith('data:') ? 'data:' : url.startsWith(`${origin}/`) ? url.slice(origin.length) : url);
  const save = (folder, name, type, bytes) => {
    const key = `${folder}/${digest(bytes)}.${type}`;
    if (!names.has(key)) names.set(key, `${folder}/${name}-${digest(bytes)}.${type}`);
    const path = names.get(key);
    files.set(path, bytes);
    return posix.relative(posix.dirname(target), path);
  };
  const nameOf = (url) => {
    if (url.startsWith('data:')) return 'image';
    const last = new URL(url).pathname.split('/').pop().replace(/\.[a-z0-9]+$/i, '');
    return slug(last) || 'image';
  };

  const resolve = (url, kind, family, range) => {
    if (kind === 'local' || kind === 'use') return null;
    const inline = url.startsWith('data:');
    const [plain, fragment] = inline ? [url] : url.split('#');
    const found = inline ? dataUrl(url) : bodies.get(plain);

    if (kind === 'font') {
      if (!found) {
        unfetched.push({ family, range, source: short(plain) });
        return null;
      }
      const free = !inline && isFree(plain);
      const withheld = !free && !allow.has(family.toLowerCase());
      fonts.push({ family, withheld, source: short(plain) });
      // `false` tells the cleaner the file is there and may not be kept.
      if (withheld) return false;
      const type = fontType(found.bytes);
      if (!type) throw new Refusal(`the file of the font ${family} is not a font`);
      return save('fonts', slug(family) || 'font', type, found.bytes);
    }

    if (!found) return null;
    const type = image(short(plain), found);
    if (kind === 'mask') {
      // A page opened from the disk cannot take a mask from a file.
      if (type === 'svg') throw new Refusal(`an SVG mask cannot be kept, as a file:// page cannot read it: ${short(plain).slice(0, 120)}`);
      return `data:image/${type};base64,${found.bytes.toString('base64')}`;
    }
    if (inline && type !== 'svg') return `data:image/${type};base64,${found.bytes.toString('base64')}`;
    let { bytes } = found;
    if (type === 'svg') {
      if (!svgs.has(plain)) {
        wanted.set(plain, bytes);
        return 'pending.svg';
      }
      bytes = svgs.get(plain);
    }
    const path = save('assets/images', nameOf(plain), type === 'jpeg' ? 'jpg' : type, bytes);
    return fragment && /^[\w.-]+$/.test(fragment) ? `${path}#${fragment}` : path;
  };
  // The fonts to tell of: a subset never asked for, of a family already told of, is not news.
  const report = () => {
    const told = new Set(fonts.map((font) => font.family.toLowerCase()));
    return [
      ...fonts,
      ...unfetched
        .filter(({ family, range }) => !(range && told.has(family.toLowerCase())))
        .map(({ family, source }) => ({ family, withheld: false, source, reason: 'never fetched' })),
    ];
  };
  return { resolve, files, report, wanted };
}

// --- The pages that never ran the artboard -----------------------------------------------

const parseIn = (page, fn, text, type, ...rest) =>
  page
    .evaluate(
      `JSON.stringify((${fn})(new DOMParser().parseFromString(${JSON.stringify(text)}, ${JSON.stringify(type)}), ...${JSON.stringify(rest)}))`,
    )
    .then(JSON.parse);

const rasterData = /^data:image\/(png|jpe?g|gif|webp|avif);base64,/i;

// What the SVG asks for when it is opened on its own, as a top page with JavaScript on, in the
// browser that reaches nothing. An <img> never loads any of it, so no picture would tell.
async function asksFor(browser, svg) {
  const work = mkdtempSync(join(tmpdir(), 'playstyle-svg-'));
  let context;
  try {
    const file = join(work, 'image.svg');
    writeFileSync(file, svg);
    const url = pathToFileURL(file).href;
    context = await browser.newContext();
    const page = await context.newPage();
    const asked = [];
    page.on('request', (request) => {
      if (request.url() !== url && !request.url().startsWith('data:')) asked.push(request.url().replace(work, ''));
    });
    await page.goto(url, { waitUntil: 'load' });
    await page.evaluate(() => document.fonts.ready.then(() => new Promise((done) => setTimeout(done, 200))));
    return asked;
  } finally {
    await context?.close().catch(() => {});
    rmSync(work, { recursive: true, force: true });
  }
}

// An SVG image is a document of its own: cleaned, checked like the page, and opened. A font it
// carries is kept only when `allow` names its family, and `note` is told of each one. `clean` is
// the cleaner, so that a test can put a faulty one in its place.
export async function saveSvg({ inert, offline }, bytes, { removed = {}, name = 'image', allow = new Set(), note = () => {}, clean = cleanSvg } = {}) {
  const kept = new Set();
  const resolve = (url, kind, family) => {
    const found = url.startsWith('data:') ? dataUrl(url) : null;
    if (kind === 'font') {
      const type = found && fontType(found.bytes);
      // What an image asks for outside itself is never loaded.
      if (!type) {
        note({ family, withheld: false, source: `inside ${name}`, reason: 'never fetched' });
        return null;
      }
      const withheld = !allow.has(family.toLowerCase());
      note({ family, withheld, source: `inside ${name}` });
      if (withheld) return false;
      const inline = `data:font/${type};base64,${found.bytes.toString('base64')}`;
      kept.add(inline);
      return inline;
    }
    if (!rasterData.test(url) || !found) return null;
    return `data:image/${image(name, found)};base64,${found.bytes.toString('base64')}`;
  };
  const read = async (text) => {
    const tree = await parseIn(inert, readTree, text, 'image/svg+xml', false);
    if (tree.root.n === 'parsererror' || JSON.stringify(tree.root).includes('"n":"parsererror"')) {
      throw new Refusal('an SVG image cannot be parsed');
    }
    return tree.root;
  };
  const first = clean(await read(bytes.toString('utf8')), { resolve });
  for (const [kind, count] of Object.entries(first.removed)) removed[kind] = (removed[kind] ?? 0) + count;
  const asked = await asksFor(offline, first.svg);
  if (asked.length > 0) {
    throw new Refusal(`an SVG image asks for ${asked.join(', ').slice(0, 200)} when opened on its own`);
  }
  const again = clean(await read(first.svg), { resolve });
  const findings = findingsIn(await parseIn(inert, collect, first.svg, 'image/svg+xml'), kept);
  if (again.svg !== first.svg) findings.push('its markup changes meaning when parsed again');
  if (findings.length > 0) throw new Refusal(`an SVG image cannot be cleaned: ${findings.join(', ')}`);
  return Buffer.from(first.svg);
}

// The page's second reading: nothing of a list of what must not be, and the same text again.
export async function verify(page, html, files, size, target) {
  const allowed = new Set([...files.keys()].map((path) => posix.relative(posix.dirname(target), path)));
  const findings = findingsIn(await parseIn(page, collect, html, 'text/html'), allowed);
  const tree = await parseIn(page, readTree, html, 'text/html', false);
  const head = tree.root.c.find((node) => node.n === 'head');
  const sheets = head.c
    .filter((node) => node.n === 'style')
    .map((node) => ({ css: node.c.map((child) => child.v).join(''), base: null, wraps: [] }));
  const resolve = (url) => (rasterData.test(url) || allowed.has(url.replace(/#[\w.-]*$/, '')) ? url : null);
  const again = cleanPage(tree, { sheets, resolve, size, title: tree.title, pageUrl: null });
  if (again.html !== html) {
    let at = 0;
    while (again.html[at] === html[at]) at++;
    const near = JSON.stringify(html.slice(Math.max(0, at - 40), at + 40));
    findings.push(`its markup changes meaning when parsed again, near ${near}`);
  }
  if (findings.length > 0) throw new Refusal(`cannot be cleaned: ${findings.join(', ')}`);
}

// --- Reading the rendered artboard -------------------------------------------------------

function shadowHosts(node, out = []) {
  if (node.shadowRoots?.some((root) => root.shadowRootType !== 'user-agent')) out.push(node.localName);
  for (const child of [...(node.children ?? []), ...(node.shadowRoots ?? [])]) shadowHosts(child, out);
  return out;
}

// For renderArtboard: listens before the page loads, and reads it once it came out whole.
async function capture(page, onPage) {
  // A test's own answers for a page, set before it loads.
  await onPage?.(page);
  const responses = [];
  page.on('response', (response) => {
    if (response.status() >= 300) return;
    responses.push({
      url: response.url().split('#')[0],
      type: response.headers()['content-type'],
      body: response.body().catch(() => null),
    });
  });
  return async () => {
    const session = await page.context().newCDPSession(page);
    const { root } = await session.send('DOM.getDocument', { depth: -1, pierce: true });
    const [host] = shadowHosts(root);
    if (host) throw new Refusal(`<${host}> has a shadow root, which cannot be kept`);
    const { frameTree } = await session.send('Page.getFrameTree');
    const { executionContextId } = await session.send('Page.createIsolatedWorld', { frameId: frameTree.frame.id });
    const { result, exceptionDetails } = await session.send('Runtime.evaluate', {
      expression: `JSON.stringify((${readTree})(document, true))`,
      contextId: executionContextId,
      returnByValue: true,
    });
    if (exceptionDetails) throw new Error(`the page cannot be read: ${exceptionDetails.text}`);
    const bodies = new Map();
    for (const { url, type, body } of responses) {
      const bytes = await body;
      if (bytes) bodies.set(url, { type, bytes });
    }
    return { page: JSON.parse(result.value), bodies, url: page.url().split('#')[0] };
  };
}

// --- The design folder -------------------------------------------------------------------

// The path of `rel` in the design folder, refused when a link would take it elsewhere.
export function placeIn(design, rel) {
  let path = design;
  const parts = rel.split('/');
  for (const [i, part] of parts.entries()) {
    path = join(path, part);
    const stats = lstatSync(path, { throwIfNoEntry: false });
    if (!stats) break;
    const last = i === parts.length - 1;
    if (stats.isSymbolicLink()) {
      let real = null;
      try {
        real = realpathSync(path);
      } catch {
        // A link to nothing is not followed either.
      }
      if (last || !real || !(real + sep).startsWith(design + sep)) {
        throw new Refusal(`${rel} goes through a symbolic link that leaves the design folder or is a file`);
      }
    } else if (last ? !stats.isFile() : !stats.isDirectory()) {
      throw new Refusal(`${rel}: ${parts.slice(0, i + 1).join('/')} is in the way`);
    }
  }
  return join(design, rel);
}

// All of them or none: after an error the folder is as it was. Only `target` is written over: a
// font or an image that is there with other bytes may be the owner's, or one an approved screen
// shows.
function commit(design, files, target) {
  const undo = [];
  const folders = []; // Made here, deepest first.
  try {
    for (const [rel, bytes] of files) {
      const path = placeIn(design, rel);
      const before = lstatSync(path, { throwIfNoEntry: false }) ? readFileSync(path) : null;
      if (before?.equals(bytes)) continue;
      if (before && rel !== target) {
        throw new Refusal(`${rel} is already there with other bytes, and only the target is written over: move or remove it`);
      }
      const made = mkdirSync(dirname(path), { recursive: true });
      if (made) {
        for (let folder = dirname(path); folder.length >= made.length; folder = dirname(folder)) folders.push(folder);
      }
      const temporary = `${path}.${randomBytes(6).toString('hex')}.tmp`;
      undo.push(() => rmSync(temporary, { force: true }));
      writeFileSync(temporary, bytes, { flag: 'wx' });
      renameSync(temporary, path);
      undo.push(() => (before ? writeFileSync(path, before) : rmSync(path, { force: true })));
    }
  } catch (error) {
    // Files first, then the folders that held them.
    for (const step of [...undo, ...folders.map((folder) => () => rmdirSync(folder))]) {
      try {
        step();
      } catch {
        // The first error is the one to tell.
      }
    }
    throw error;
  }
}

// --- One artboard ------------------------------------------------------------------------

async function compare(browser, one, two) {
  const context = await browser.newContext();
  try {
    const page = await context.newPage();
    return await page.evaluate(
      async ([pictures, noise]) => {
        const [a, b] = await Promise.all(
          pictures.map(async (base64) => {
            const bytes = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
            const bitmap = await createImageBitmap(new Blob([bytes], { type: 'image/png' }));
            const canvas = new OffscreenCanvas(bitmap.width, bitmap.height).getContext('2d');
            canvas.drawImage(bitmap, 0, 0);
            return canvas.getImageData(0, 0, bitmap.width, bitmap.height);
          }),
        );
        let pixels = 0;
        let [left, top, right, bottom] = [a.width, a.height, 0, 0];
        for (let i = 0; i < a.data.length; i += 4) {
          if ([0, 1, 2, 3].every((j) => a.data[i + j] === b.data[i + j])) continue;
          pixels++;
          const [x, y] = [(i / 4) % a.width, Math.floor(i / 4 / a.width)];
          [left, top] = [Math.min(left, x), Math.min(top, y)];
          [right, bottom] = [Math.max(right, x), Math.max(bottom, y)];
        }
        if (pixels <= noise) return { different: null, ...(pixels > 0 && { noise: pixels }) };
        return {
          different: {
            pixels,
            ratio: Number((pixels / (a.width * a.height)).toPrecision(3)),
            box: { x: left, y: top, width: right - left + 1, height: bottom - top + 1 },
          },
        };
      },
      [[one.toString('base64'), two.toString('base64')], NOISE],
    );
  } finally {
    await context.close();
  }
}

// { saved, fonts } or { message, fonts }. `run` holds what the artboards of one run share.
export async function saveArtboard(run, { artboard, target, shots }) {
  const { canvas, offline, inert, origin, root, design, allow, isFree, replace, timeout, names, sheets: known } = run;
  const work = mkdtempSync(join(tmpdir(), 'playstyle-save-'));
  let fonts = [];
  try {
    if (lstatSync(placeIn(design, target), { throwIfNoEntry: false }) && !replace) {
      throw new Refusal(`${target} is already there: --replace to write over it`);
    }
    const picture = join(work, 'canvas.png');
    const { shot, message, collected } = await renderArtboard(canvas, {
      origin, root, artboard, path: picture, timeout, sheets: known, capture: (loading) => capture(loading, run.onPage),
    });
    if (!shot) return { message, fonts };
    const { page, bodies, url } = collected;
    const size = { width: shot.width, height: shot.height };
    const title = page.title.trim() || artboard.replace(/^.*\/|\.dc\.html$/g, '');

    const sheets = page.sheets.map((sheet) => {
      if (sheet.css !== undefined) return sheet;
      const found = bodies.get(sheet.href.split('#')[0]);
      if (!found) throw new Refusal(`a style sheet cannot be read: ${sheet.href.slice(0, 120)}`);
      return { css: found.bytes.toString('utf8'), base: sheet.href, wraps: sheet.wraps };
    });
    const svgs = new Map();
    const removed = {};
    const clean = () => {
      const found = addresses({ bodies, origin, target, svgs, names, allow, isFree });
      const cleaned = cleanPage(page, { sheets, resolve: found.resolve, size, title, pageUrl: url });
      return { ...found, ...cleaned };
    };
    // Once to learn which SVG images are drawn, and again with them cleaned.
    let result = clean();
    const inImages = [];
    for (const [address, bytes] of result.wanted) {
      const name = address.startsWith('data:') ? 'an image' : address.replace(origin, '');
      const note = (font) => inImages.push(font);
      svgs.set(address, await saveSvg(run, bytes, { removed, name, allow, note }));
    }
    if (result.wanted.size > 0) result = clean();
    const { html, files } = result;
    fonts = [...result.report(), ...inImages];
    for (const [kind, count] of Object.entries(result.removed)) removed[kind] = (removed[kind] ?? 0) + count;
    await verify(inert, html, files, size, target);

    // Rendered apart first, so a file that does not come out whole never reaches the folder.
    const stage = join(work, 'design');
    const written = [...files, [target, Buffer.from(html)]];
    for (const [rel, bytes] of written) {
      mkdirSync(dirname(join(stage, rel)), { recursive: true });
      writeFileSync(join(stage, rel), bytes);
    }
    const saved = join(work, 'saved.png');
    let compared;
    for (let pair = 1; pair <= PAIRS; pair++) {
      if (pair > 1) {
        const again = await renderArtboard(canvas, { origin, root, artboard, path: picture, timeout, sheets: known });
        if (!again.shot) return { message: `the artboard did not render again: ${again.message}`, fonts };
      }
      const rendered = await renderFile(
        {
          html: join(stage, target),
          outs: [{ path: saved, format: 'png' }],
          size: parseSize(`${size.width}x${size.height}`),
          theme: undefined,
          timeout,
        },
        offline,
      );
      if (rendered.errors.length > 0) {
        const causes = rendered.errors.map((e) => e.message.replaceAll(stage, '')).join('; ');
        return { message: `the saved file does not render: ${causes}`, fonts };
      }
      compared = await compare(offline, readFileSync(picture), readFileSync(saved));
      if (!compared.different) break;
    }
    // Before the folder is written: an error after it could not be told as a refusal.
    if (shots) {
      copyFileSync(picture, shots.canvas);
      copyFileSync(saved, shots.saved);
    }
    commit(design, written, target);
    return {
      saved: {
        artboard,
        path: join(design, target),
        ...size,
        files: [...files.keys()].sort(),
        removed,
        ...compared,
        shots: shots ?? null,
        warnings: [...shot.warnings, ...result.warnings],
      },
      fonts,
    };
  } catch (error) {
    return { message: oneLine(error), fonts };
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
}

// The two browsers of the pages that are not the artboard's, around `work`.
export async function withPages(chromium, work) {
  const offline = await chromium.launch(LAUNCH);
  try {
    const context = await offline.newContext({ javaScriptEnabled: false });
    await context.route('**/*', (route) => route.abort());
    return await work({ offline, inert: await context.newPage() });
  } finally {
    await offline.close().catch(() => {});
  }
}
