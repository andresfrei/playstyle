// Renders one artboard to a PNG, or says every reason why the mock did not come out whole:
// a picture of a half-rendered screen would be copied into the repository as what was approved.
//
// Out of reach: the runtime renders a hole in an attribute or an `sc-if`, and an `sc-for` over an
// undefined list, as nothing and says nothing. The canvas shows the same, so the PNG is faithful
// to what was approved, and no attempt is made to tell those holes from intended emptiness.
import { readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { guard } from './render-network.js';
import { fileInside, RUNTIME } from './render-server.js';

const QUIET_MS = 500;
export const MAX_SIDE = 20000;

export const oneLine = (error) => String(error?.message ?? error).split('\n')[0];

const ENTITIES = { quot: '"', apos: "'", lt: '<', gt: '>', amp: '&' };
const decodeEntities = (text) =>
  text.replace(/&(#x[0-9a-f]+|#\d+|quot|apos|lt|gt|amp);/gi, (all, name) => {
    if (name[0] !== '#') return ENTITIES[name.toLowerCase()];
    const code = Number(name[1].toLowerCase() === 'x' ? `0${name.slice(1)}` : name.slice(1));
    return code <= 0x10ffff ? String.fromCodePoint(code) : all;
  });

function previewSize(html) {
  for (const [tag] of html.matchAll(/<script\b(?:[^>"']|"[^"]*"|'[^']*')*>/gi)) {
    if (!/\sdata-dc-script\b/.test(tag)) continue;
    const props = /\sdata-props\s*=\s*(?:"([^"]*)"|'([^']*)')/.exec(tag);
    try {
      return JSON.parse(decodeEntities(props[1] ?? props[2])).$preview;
    } catch {
      return undefined;
    }
  }
}

// The frame on the canvas, else the size the artboard asks to be previewed at.
export function frameSize(root, artboard, html) {
  let board;
  try {
    const file = fileInside(root, join(root, 'project', 'canvas.json'));
    board = JSON.parse(readFileSync(file, 'utf8')).boards[artboard];
  } catch {
    board = undefined;
  }
  const preview = previewSize(html);
  for (const [w, h] of [[board?.w, board?.h], [preview?.width, preview?.height]]) {
    const size = { width: Math.round(w), height: Math.round(h) };
    if (Object.values(size).every((side) => side > 0 && side <= MAX_SIDE)) return size;
  }
  throw new Error(
    `no frame size: canvas.json has no w and h for ${artboard} and its data-props has no $preview`,
  );
}

const hasTemplate = (html) =>
  /\{\{|<(sc-for|sc-if|dc-import|x-import)\b/i.test(/<x-dc\b[\s\S]*<\/x-dc>/i.exec(html)?.[0] ?? '');

const holdsHole = (url) => {
  try {
    return decodeURIComponent(url).includes('{{');
  } catch {
    return /%7B%7B|\{\{/i.test(url);
  }
};

// Collects, while the page lives, what went wrong and whether the network has gone quiet.
// `name` is what the causes call the page. `holes` leaves out a file asked for with a `{{` in its
// address, which in a canvas the runtime renders as nothing; a plain page has no such excuse.
export function watch(page, origin, target, { name = 'artboard', holes = true } = {}) {
  const pending = new Set();
  const failed = new Map(); // url -> { cause, aborted }
  const loaded = new Set();
  const causes = new Set();
  let last = Date.now();
  const short = (url) => (url.startsWith(`${origin}/`) ? url.slice(origin.length) : url).slice(0, 200);
  const fail = (url, reason) => {
    if ((holes && holdsHole(url)) || failed.get(url)?.aborted === false) return;
    failed.set(url, { cause: `${reason}: ${short(url)}`, aborted: reason === 'net::ERR_ABORTED' });
  };
  const settled = (request) => {
    pending.delete(request);
    last = Date.now();
  };
  page.on('request', (request) => {
    // A mock that leaves its own page would have another page's picture taken as its own.
    // history.pushState asks for nothing, so it is not leaving.
    if (
      request.isNavigationRequest() &&
      request.frame() === page.mainFrame() &&
      request.url().split('#')[0] !== target
    ) {
      causes.add(`the ${name} navigated away, to ${short(request.url())}`);
    }
    pending.add(request);
    last = Date.now();
  });
  page.on('requestfinished', settled);
  page.on('requestfailed', (request) => {
    settled(request);
    fail(request.url(), request.failure()?.errorText ?? 'request failed');
  });
  page.on('response', (response) => {
    if (response.status() >= 400) fail(response.url(), `${response.status()}`);
    else loaded.add(response.url());
  });
  page.on('console', (message) => {
    const text = message.text();
    if (['warning', 'error'].includes(message.type()) && text.startsWith('[dc-runtime]')) {
      causes.add(oneLine(text));
    } else if (
      // What a logic class throws after rendering (componentDidMount) the runtime logs bare.
      // A file that did not load is told by the request itself.
      message.type() === 'error' &&
      message.location().url.endsWith('/support.js') &&
      !text.startsWith('Failed to load resource')
    ) {
      causes.add(`runtime error: ${oneLine(text)}`);
    }
  });
  page.on('pageerror', (error) => causes.add(`page error: ${oneLine(error)}`));
  return {
    causes,
    short,
    blocked: (refused, url) => {
      const cause = `blocked (only public https leaves the machine): ${short(refused)}`;
      failed.set(url, { cause, aborted: false });
    },
    pending: () => [...pending].map((request) => short(request.url())),
    async quiet() {
      while (pending.size > 0 || Date.now() - last < QUIET_MS) await page.waitForTimeout(50);
      return last;
    },
    all: (ignored) => [
      ...causes,
      // The browser gives up on a request it no longer needs; the same file arriving, before
      // or after, says so.
      ...[...failed]
        .filter(([url, { aborted }]) => !ignored(url) && !(aborted && loaded.has(url)))
        .map(([, { cause }]) => cause),
    ],
  };
}

// Finished means the network stays quiet after the fonts and images it asked for are in; either
// of those can start new requests, so it goes around until nothing moves.
export async function settle(page, watcher) {
  let before;
  do {
    before = await watcher.quiet();
    await page.evaluate(async () => {
      await document.fonts.ready;
      await Promise.all(
        [...document.images].map((image) => {
          image.loading = 'eager';
          return image.decode().catch(() => {});
        }),
      );
    });
  } while ((await watcher.quiet()) !== before);
}

// What the finished page itself gives away.
export const inspect = (page) =>
  page.evaluate(async () => {
    const texts = (selector) => [...document.querySelectorAll(selector)];
    const broken = [];
    for (const image of document.images) {
      const source = image.getAttribute('src') ?? '';
      if (source.includes('{{')) continue;
      // An SVG with only a viewBox has no natural width, yet it decodes.
      const decodes = await image.decode().then(() => true, () => false);
      if (!decodes) broken.push(image.currentSrc || source);
    }
    // A file that answers 200 and is not what it says gives no sign on the network.
    const painted = new Set();
    for (const element of document.querySelectorAll('*')) {
      for (const pseudo of [null, '::before', '::after']) {
        const style = getComputedStyle(element, pseudo);
        for (const value of [style.backgroundImage, style.maskImage, style.borderImageSource]) {
          for (const [, quoted] of value.matchAll(/url\("((?:[^"\\]|\\.)*)"\)/g)) {
            painted.add(
              quoted.replace(/\\(?:([0-9a-f]{1,6}) ?|(.))/gi, (_, hex, char) =>
                hex ? String.fromCodePoint(parseInt(hex, 16)) : char,
              ),
            );
          }
        }
      }
    }
    for (const url of painted) {
      // A reference to an element of this page (an SVG mask) is not a file.
      if (url.includes('{{') || url.startsWith('#') || url.startsWith(`${location.href}#`)) continue;
      const image = new Image();
      image.src = url;
      if (!(await image.decode().then(() => true, () => false))) broken.push(url);
    }
    const unrendered = document.querySelector('x-dc') !== null;
    // Once the runtime has run it leaves no `{{` of its own: any there is the mock's copy.
    const holes = new Set(unrendered ? document.body?.innerText.match(/\{\{[^{}]*\}{0,2}/g) : []);
    const elements = unrendered ? 'body, body *:not(script, style, template)' : [];
    for (const element of elements.length ? document.querySelectorAll(elements) : []) {
      for (const { name, value } of element.attributes) {
        if (value.includes('{{')) holes.add(`${name}="${value.slice(0, 80)}"`);
      }
    }
    return {
      unrendered,
      fonts: [...document.fonts].filter((f) => f.status === 'error').map((f) => f.family),
      videos: texts('video').filter((v) => v.error).map((v) => v.currentSrc || v.getAttribute('src')),
      holes: [...holes].slice(0, 10),
      logic: texts('.sc-logic-error').map((e) => e.textContent.trim()),
      placeholders: texts('.sc-placeholder, .sc-placeholder-error').map(
        (e) => e.getAttribute('title') || e.textContent.trim(),
      ),
      broken,
      width: document.documentElement.scrollWidth,
      height: document.documentElement.scrollHeight,
    };
  });

// True when the PNG is one single colour. The browser decodes it: we carry no PNG library.
export async function isBlank(browser, png) {
  const context = await browser.newContext();
  try {
    const page = await context.newPage();
    return await page.evaluate(async (base64) => {
      const bytes = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
      const bitmap = await createImageBitmap(new Blob([bytes], { type: 'image/png' }));
      const canvas = new OffscreenCanvas(bitmap.width, bitmap.height).getContext('2d');
      canvas.drawImage(bitmap, 0, 0);
      const { data } = canvas.getImageData(0, 0, bitmap.width, bitmap.height);
      const pixels = new Uint32Array(data.buffer);
      return pixels.every((pixel) => pixel === pixels[0]);
    }, png.toString('base64'));
  } finally {
    await context.close();
  }
}

async function shoot(context, { browser, origin, root, artboard, size, html, timeout, capture, sheets }, watchers) {
  const page = await context.newPage();
  page.setDefaultTimeout(timeout);
  const harvest = await capture?.(page);
  const url = `${origin}/project/${artboard.split('/').map(encodeURIComponent).join('/')}`;
  const watcher = watch(page, origin, url);
  watchers.push(watcher);
  await guard(context, origin, watcher.blocked, sheets);
  await page.goto(url, { waitUntil: 'load', timeout });
  await settle(page, watcher);
  // The picture first: taking it ends the animations, and what that sets off must be seen too.
  const png = await page.screenshot({ animations: 'disabled', timeout });
  const found = await inspect(page);
  const blank = await isBlank(browser, png);

  const noRuntime = !fileInside(root, join(root, RUNTIME));
  const template = hasTemplate(html);
  const causes = watcher.all((failed) => noRuntime && new URL(failed).pathname.endsWith('/support.js'));
  if (noRuntime && template) {
    causes.unshift(
      `the canvas runtime (${RUNTIME}) is missing, so the template was not rendered: ask for the exported PNG`,
    );
  } else {
    if (found.unrendered && !noRuntime) causes.push('the runtime did not run: <x-dc> is still in the page');
    if (found.holes.length > 0) causes.push(`unresolved holes in the page: ${found.holes.join(', ')}`);
  }
  causes.push(...found.logic.map((text) => `logic error: ${oneLine(text)}`));
  causes.push(...found.placeholders.map((name) => `placeholder left in the page: ${name || 'unnamed'}`));
  causes.push(...found.broken.map((source) => `image not loaded: ${watcher.short(source) || '<img> without src'}`));
  causes.push(...found.fonts.map((family) => `font not loaded: ${family}`));
  causes.push(...found.videos.map((source) => `video not loaded: ${watcher.short(source ?? '')}`));
  if (blank) causes.push('the page is blank: the picture has one single colour');
  const warnings = [];
  if (found.width > size.width || found.height > size.height) {
    warnings.push(
      `the content is ${found.width}x${found.height}, larger than the ${size.width}x${size.height} frame`,
    );
  }
  // Only a page that came out whole is read.
  const collected = causes.length === 0 ? await harvest?.() : undefined;
  return { png, causes, warnings, collected };
}

// One artboard within its budget: { shot } or { message }. `path` is written only for a shot.
// `capture(page)`, called before the page loads, gives a function that reads the finished page;
// what it returns comes back as `collected`. `sheets` is the one of `guard`.
export async function renderArtboard(browser, { origin, root, artboard, path, timeout, capture, sheets }) {
  const watchers = [];
  let context;
  let timer;
  try {
    const file = fileInside(root, join(root, 'project', artboard));
    if (!file) throw new Error(`no such artboard in ${join(root, 'project')}`);
    const html = readFileSync(file, 'utf8');
    const size = frameSize(root, artboard, html);
    context = await browser.newContext({
      viewport: size,
      deviceScaleFactor: 1,
      acceptDownloads: false,
      serviceWorkers: 'block',
    });
    const late = new Promise((_, fail) => {
      timer = setTimeout(() => fail(new Error(`not finished after ${timeout} ms`)), timeout);
    });
    const work = shoot(context, { browser, origin, root, artboard, size, html, timeout, capture, sheets }, watchers);
    const { png, causes, warnings, collected } = await Promise.race([work, late]);
    if (causes.length > 0) return { message: [...new Set(causes)].join('; ') };
    try {
      writeFileSync(path, png);
    } catch (error) {
      rmSync(path, { force: true });
      throw error;
    }
    return { shot: { artboard, ...size, path, warnings }, collected };
  } catch (error) {
    const [watcher] = watchers;
    const causes = [oneLine(error), ...(watcher?.all(() => false) ?? [])];
    const waiting = watcher?.pending() ?? [];
    if (waiting.length > 0) causes.push(`still waiting for: ${waiting.join(', ')}`);
    return { message: causes.join('; ') };
  } finally {
    clearTimeout(timer);
    await context?.close().catch(() => {});
  }
}
