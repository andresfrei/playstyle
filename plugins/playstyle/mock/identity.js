// The sheets of the identity drawn on a canvas, logo and icons: each marked inline SVG saved as a
// file of assets/ that stands alone. See scripts/save-artboard.js for the contract.
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, posix } from 'node:path';
import { pathToFileURL } from 'node:url';
import { cleanSvg, Refusal } from './clean.js';
import { parseCss } from './clean-css.js';
import { SHEETS, sharedSheet } from './component.js';

const MARK = /^(logo|icons)\/[a-z0-9]+(-[a-z0-9]+)*$/;
// What the <img> that stands for a logo takes from its SVG, beside what the checker reads.
const KEPT_ON_IMG = /^(class|style|width|height|data-logo|data-code)$/;
// What stays on the root of a file: its box and how it paints.
const ON_ROOT = new Set(`viewBox width height preserveAspectRatio fill fill-opacity fill-rule stroke stroke-width
  stroke-linecap stroke-linejoin stroke-miterlimit stroke-dasharray stroke-dashoffset stroke-opacity opacity color
  display visibility overflow clip-path clip-rule mask mask-type filter transform transform-origin vector-effect
  shape-rendering image-rendering color-interpolation color-interpolation-filters paint-order marker marker-start
  marker-mid marker-end stop-color stop-opacity flood-color flood-opacity lighting-color font-size`.split(/\s+/));
// Never loaded: it only stands for the file of a mark in the tree that is about to be cleaned.
const STAND = 'playstyle-asset:';

// 'logo' or 'icons' for the sheet of one, else null.
export const identityOf = (target) => /^components\/(logo|icons)\.html$/.exec(target)?.[1] ?? null;

const attribute = (node, name) => node.a.find(([key]) => key === name)?.[1];
const oneText = (text) => text.replace(/\s+/g, ' ').trim();
const decoded = (css) =>
  css.replace(/\\(?:([0-9a-f]{1,6})[ \t\n\r\f]?|([^\n]))/gi, (_, hex, char) =>
    hex ? String.fromCodePoint(Math.min(parseInt(hex, 16), 0x10ffff)) : char,
  );

// Every element under `node`, itself first, in document order.
function elements(node, out = []) {
  if (node.k !== 'el') return out;
  out.push(node);
  for (const child of node.c) elements(child, out);
  return out;
}

// The marked drawings of the page, each { mark, node, parent }.
function marked(root, folder) {
  const found = new Map();
  const visit = (node, parent, inBody, inSvg) => {
    if (node.k !== 'el') return;
    const mark = attribute(node, 'data-asset');
    if (mark !== undefined) {
      const said = `data-asset=${JSON.stringify(mark.slice(0, 60))}`;
      if (!inBody || inSvg || node.ns !== 'svg' || node.n !== 'svg') {
        throw new Refusal(`${said} is on <${node.n}>: mark only the outermost <svg> of a drawing, in <body>`);
      }
      if (MARK.exec(mark)?.[1] !== folder) {
        throw new Refusal(`${said}: in this sheet a mark is ${folder}/<name>, the name in kebab-case`);
      }
      if (found.has(mark)) {
        throw new Refusal(`${said} is there twice: mark one drawing of each file, and leave the ones shown again with no mark`);
      }
      found.set(mark, { mark, node, parent });
    }
    const body = inBody || node.n === 'body';
    for (const child of node.c) visit(child, node, body, inSvg || node.ns === 'svg');
  };
  visit(root, null, false, false);
  if (folder === 'logo' && found.size === 0) {
    throw new Refusal('no drawing of the sheet is marked: write data-asset="logo/<name>" on the <svg> of each version');
  }
  return [...found.values()];
}

// What a file of the drawing could not hold.
function refuseInside({ mark, node }, folder) {
  for (const one of elements(node)) {
    if (one.ns === 'svg' && /^(text|tspan|textPath)$/.test(one.n)) {
      throw new Refusal(`${mark}: <${one.n}> is there, and letters are not saved yet: draw them as shapes`);
    }
    if (one.ns === 'svg' && (one.n === 'foreignObject' || one.n === 'style')) {
      const instead = one.n === 'style' ? 'write each look on its element' : 'draw it with shapes';
      throw new Refusal(`${mark}: <${one.n}> cannot be kept in a file of its own: ${instead}`);
    }
    for (const [key, value] of one.a) {
      if (/^(id|class|on.*|aria-.*|data-.*)$/.test(key)) continue;
      const text = decoded(one === node && key === 'style' ? ownStyle(value) : value);
      if (/var\(/i.test(text)) {
        throw new Refusal(`${mark}: ${key} of <${one.n}> takes a variable of the page: write its value`);
      }
      if (folder === 'logo' && /currentcolor/i.test(text)) {
        throw new Refusal(`${mark}: ${key} of <${one.n}> is currentColor, which an <img> cannot read: write the colour`);
      }
    }
  }
}

// The local references of one element, each [attribute, id]. An <a> only goes somewhere.
function references(one, { pageUrl, base }) {
  const local = (address) => {
    if (address.startsWith('#')) return address.slice(1);
    if (/^data:/i.test(address)) return null;
    try {
      const url = new URL(address, base).href;
      return url.startsWith(`${pageUrl}#`) ? url.slice(pageUrl.length + 1) : null;
    } catch {
      return null;
    }
  };
  const out = [];
  for (const [key, value] of one.a) {
    if (/^(aria-.*|data-.*)$/.test(key)) continue;
    const addresses = [...decoded(value).matchAll(/url\(\s*(["']?)(.*?)\1\s*\)/gi)].map((found) => found[2]);
    if ((key === 'href' || key === 'xlink:href') && one.n !== 'a') addresses.push(value);
    for (const address of addresses) {
      const id = local(address.trim());
      if (id !== null) out.push([key, id]);
    }
  }
  return out;
}

// The root's own style, with only what the root of a file keeps.
function ownStyle(style) {
  const kept = [];
  parseCss(`a{${style}}`).walkDecls((decl) => {
    if (ON_ROOT.has(decl.prop)) kept.push(`${decl.prop}: ${decl.value}${decl.important ? ' !important' : ''};`);
  });
  return kept.join(' ');
}

const rootAttributes = (node) =>
  node.a
    .map(([key, value]) => [key, key === 'style' ? ownStyle(value) : value])
    .filter(([key, value]) => (key === 'style' ? value !== '' : ON_ROOT.has(key)));

// Every local reference of the drawing leads, in the page, to an element of the same drawing.
function refuseOutside({ mark, node }, ids, where) {
  const inside = new Set(elements(node).slice(1));
  for (const one of elements(node)) {
    const read = one === node ? { ...node, a: rootAttributes(node) } : one;
    for (const [key, id] of references(read, where)) {
      if (inside.has(ids.get(id))) continue;
      const why = !ids.has(id)
        ? 'which nothing in the page has'
        : [...inside].some((other) => attribute(other, 'id') === id)
          ? 'an id that the page repeats earlier, so the other one is drawn: give it a name of its own'
          : 'which is outside the drawing: put a copy of it inside';
      throw new Refusal(`${mark}: ${key} of <${one.n}> points to #${id.slice(0, 60)}, ${why}`);
    }
  }
}

// A marked logo becomes an <img>, so what the rest of the page takes from inside it goes blank.
function refuseInto(root, found, ids, where) {
  const owner = new Map(found.flatMap(({ mark, node }) => elements(node).map((one) => [one, mark])));
  for (const one of elements(root)) {
    if (owner.has(one)) continue;
    for (const [key, id] of references(one, where)) {
      const mark = owner.get(ids.get(id));
      if (!mark) continue;
      throw new Refusal(
        `${key} of <${one.n}> points to #${id.slice(0, 60)}, inside ${mark}, which the sheet saves as an <img>: draw the repeat with its own copy`,
      );
    }
  }
}

// The root of the file: { svg, title }, with nothing of its place in the sheet.
function alone({ mark, node }) {
  const a = rootAttributes(node);
  if (!attribute(node, 'viewBox')?.trim()) throw new Refusal(`${mark}: the <svg> has no viewBox: write one`);
  const textOf = (one) => oneText(one.c.map((child) => child.v ?? '').join(''));
  const own = node.c.find((child) => child.k === 'el' && child.n === 'title' && textOf(child) !== '');
  const title = own ? textOf(own) : oneText(attribute(node, 'aria-label') ?? '');
  if (!title) throw new Refusal(`${mark}: the drawing has no name: write a <title> inside the <svg>`);
  const added = { k: 'el', n: 'title', ns: 'svg', a: [], c: [{ k: 'text', v: title }] };
  return { svg: { ...node, a, c: own ? node.c : [added, ...node.c] }, title };
}

// Sent to a browser as its own source. What paints each marked drawing of the artboard, by its
// mark, or, in a file of SVG, the drawing it is. `color` is given to a file that has none.
export function readLooks(doc, color) {
  const PAINT = ['fill', 'fill-opacity', 'fill-rule', 'stroke', 'stroke-width', 'stroke-linecap', 'stroke-linejoin',
    'stroke-miterlimit', 'stroke-dasharray', 'stroke-dashoffset', 'stroke-opacity', 'opacity', 'visibility',
    'clip-path', 'clip-rule', 'mask-image', 'mask-type', 'filter', 'mix-blend-mode', 'isolation', 'paint-order',
    'vector-effect', 'shape-rendering', 'image-rendering', 'color-interpolation', 'color-interpolation-filters',
    'stop-color', 'stop-opacity', 'flood-color', 'flood-opacity', 'lighting-color', 'marker-start', 'marker-mid',
    'marker-end', 'transform', 'translate', 'rotate', 'scale'];
  // Of the root these say where the sheet puts it, not what it paints.
  const INNER = ['display', 'transform-origin', 'transform-box', 'overflow', 'x', 'y', 'cx', 'cy', 'r', 'rx', 'ry',
    'd', 'width', 'height'];
  // No title, description or animation: the cleaner may add or drop those.
  const DRAWS = /^(svg|g|path|rect|circle|ellipse|line|polyline|polygon|defs|linearGradient|radialGradient|stop|clipPath|mask|pattern|symbol|use|marker|image|switch|a|filter|fe[A-Za-z]+)$/;
  const address = doc.URL.split('#')[0];
  // What the root paints or does as a box of the sheet, which is no part of a file.
  const boxOf = (svg) => {
    const style = doc.defaultView.getComputedStyle(svg);
    const value = (property) => style.getPropertyValue(property);
    const sides = ['top', 'right', 'bottom', 'left'];
    const unless = (initial, properties) => properties.filter((property) => !initial.includes(value(property)));
    const { width, height } = svg.getBoundingClientRect();
    return {
      width,
      height,
      paints: [
        ...unless(['rgba(0, 0, 0, 0)'], ['background-color']),
        ...unless(['none', ''], ['background-image', 'border-image-source', 'box-shadow', 'backdrop-filter']),
        ...unless(['0px'], sides.flatMap((side) => [`border-${side}-width`, `padding-${side}`])),
        ...(value('outline-style') === 'none' || value('outline-width') === '0px' ? [] : ['outline-style']),
      ],
      effects: unless(['none', '', '1'], ['opacity', 'filter', 'transform', 'translate', 'rotate', 'scale', 'clip-path', 'mask-image']),
      spills: [value('overflow-x'), value('overflow-y')].includes('visible'),
      // Top left, top right, bottom right, bottom left.
      radii: ['top-left', 'top-right', 'bottom-right', 'bottom-left'].map((corner) => value(`border-${corner}-radius`)),
    };
  };
  const of = (svg) => {
    svg.pauseAnimations();
    svg.setCurrentTime(0);
    if (color && !svg.hasAttribute('color') && !svg.style.color) svg.style.color = color;
    const drawn = [svg, ...svg.querySelectorAll('*')].filter((one) => DRAWS.test(one.localName));
    return {
      color: doc.defaultView.getComputedStyle(svg).color,
      box: boxOf(svg),
      elements: drawn.map((one, i) => {
        const style = doc.defaultView.getComputedStyle(one);
        const values = (i === 0 ? PAINT : [...PAINT, ...INNER]).map((property) => [
          property, style.getPropertyValue(property).split(`${address}#`).join('#'),
        ]);
        // Where the root turns or grows from counts only when it does.
        if (i === 0) {
          const moved = ['transform', 'translate', 'rotate', 'scale'].some((property) => style.getPropertyValue(property) !== 'none');
          values.push(['transform-origin', moved ? style.getPropertyValue('transform-origin') : '']);
        }
        const id = one.getAttribute('id');
        const named = id ? ` id="${id}"` : one.getAttribute('class') ? ` class="${one.getAttribute('class')}"` : '';
        return { name: `<${one.localName}${named.slice(0, 60)}>`, values };
      }),
    };
  };
  if (doc.documentElement.localName === 'svg') return of(doc.documentElement);
  return Object.fromEntries(
    [...doc.querySelectorAll('body svg[data-asset]')].map((svg) => [svg.getAttribute('data-asset'), of(svg)]),
  );
}

async function looksAlone(browser, svg, color) {
  const work = mkdtempSync(join(tmpdir(), 'playstyle-asset-'));
  let context;
  try {
    const file = join(work, 'asset.svg');
    writeFileSync(file, svg);
    context = await browser.newContext({ javaScriptEnabled: false });
    const page = await context.newPage();
    await page.goto(pathToFileURL(file).href, { waitUntil: 'load' });
    return JSON.parse(await page.evaluate(`JSON.stringify((${readLooks})(document, ${JSON.stringify(color)}))`));
  } finally {
    await context?.close().catch(() => {});
    rmSync(work, { recursive: true, force: true });
  }
}

function refuseOtherLook(mark, there, file) {
  if (!there || there.elements.length !== file.elements.length) {
    throw new Refusal(`${mark}: the file alone does not hold the drawing of the artboard`);
  }
  for (const [i, { name, values }] of there.elements.entries()) {
    for (const [j, [property, value]] of values.entries()) {
      const saved = file.elements[i].values[j]?.[1];
      if (saved === value) continue;
      // A file keeps less of its root than of what is inside.
      const where = i === 0 ? 'write it on the <svg>, as an attribute or in its own style, or on a <g> inside it' : 'write it on the element';
      throw new Refusal(
        `${mark}: the ${property} of ${name} comes from the page's styles (${value.slice(0, 60)} in the artboard, ${String(saved).slice(0, 60)} in the file alone): ${where}`,
      );
    }
  }
}

// What the root is as a box of the sheet and the file alone would lose, or the <img> repeat.
function refuseBox(mark, folder, { paints, effects, spills }) {
  if (paints.length > 0) {
    throw new Refusal(`${mark}: the ${paints[0]} of the <svg> is of its box, and the file has none: draw the ground as a shape inside the <svg>`);
  }
  if (spills) {
    throw new Refusal(`${mark}: the overflow of the <svg> is visible, and a file is cut at its viewBox: take the overflow off and draw inside the viewBox`);
  }
  if (folder === 'logo' && effects.length > 0) {
    throw new Refusal(`${mark}: the ${effects[0]} of the <svg> would apply twice, in the file and on its <img>: put it on a <g> inside the <svg>`);
  }
}

// Whether the file, at the size of the artboard's box, paints where its round corners cut.
async function cornersCut(browser, svg, { width, height, radii }) {
  if (radii.every((radius) => /^0(px|%)( 0(px|%))?$/.test(radius))) return false;
  const size = { width: Math.max(1, Math.round(width)), height: Math.max(1, Math.round(height)) };
  const length = (text, of) => (text.endsWith('%') ? (parseFloat(text) / 100) * of : parseFloat(text));
  const corners = radii.map((radius) => {
    const [x, y = x] = radius.split(' ');
    const [rx, ry] = [length(x, size.width), length(y, size.height)];
    const fit = Math.min(1, size.width / 2 / rx, size.height / 2 / ry);
    return [rx * fit, ry * fit];
  });
  const context = await browser.newContext({ viewport: size, deviceScaleFactor: 1 });
  try {
    const page = await context.newPage();
    const sized = svg.toString('utf8').replace(/^<svg[^>]*>/, (root) =>
      root.replace(/ (width|height|style)="[^"]*"/g, '').replace(/^<svg/, `<svg width="${size.width}" height="${size.height}"`));
    await page.setContent(`<style>body { margin: 0 } svg { display: block }</style>${sized}`);
    const picture = await page.screenshot({ omitBackground: true });
    return await page.evaluate(
      async ([base64, round]) => {
        const bytes = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
        const bitmap = await createImageBitmap(new Blob([bytes], { type: 'image/png' }));
        const canvas = new OffscreenCanvas(bitmap.width, bitmap.height).getContext('2d');
        canvas.drawImage(bitmap, 0, 0);
        const { data, width, height } = canvas.getImageData(0, 0, bitmap.width, bitmap.height);
        return round.some(([rx, ry], corner) => {
          // Only pixels wholly outside the curve, so that antialias is not taken for paint.
          for (let dy = 0; dy < Math.floor(ry); dy++) {
            for (let dx = 0; dx < Math.floor(rx); dx++) {
              if (((rx - dx - 1) / rx) ** 2 + ((ry - dy - 1) / ry) ** 2 <= 1) continue;
              const x = corner === 1 || corner === 2 ? width - 1 - dx : dx;
              const y = corner >= 2 ? height - 1 - dy : dy;
              if (data[(y * width + x) * 4 + 3] > 0) return true;
            }
          }
          return false;
        });
      },
      [picture.toString('base64'), corners],
    );
  } finally {
    await context.close().catch(() => {});
  }
}

// The marked drawings of the sheet. `page` is what readTree gave, and is changed into what the
// saved sheet is cleaned from: no mark, and a logo as an <img>. `looks` is what readLooks read in
// the artboard, and `save` is saveSvg. Gives { page, assets: [{ path, bytes, before, state }],
// resolve }, where `resolve` answers for those <img> and null for any other address. What cleaning
// drops from a logo is counted in `removed`; an icon stays in the sheet and is counted there.
export async function drawings({ folder, page, looks, pageUrl, target, browsers, save, read, replace, removed }) {
  const ids = new Map();
  for (const node of elements(page.root)) {
    const id = attribute(node, 'id');
    if (id !== undefined && !ids.has(id)) ids.set(id, node);
  }
  const assets = [];
  const images = new Map();
  const found = marked(page.root, folder);
  for (const one of found) {
    refuseInside(one, folder);
    refuseOutside(one, ids, { pageUrl, base: page.base });
  }
  if (folder === 'logo') refuseInto(page.root, found, ids, { pageUrl, base: page.base });
  for (const one of found) {
    const { mark, node, parent } = one;
    const { svg, title } = alone(one);
    // A data: image is checked by its bytes in `save`.
    const first = cleanSvg(svg, { resolve: (url) => (url.startsWith('data:') ? url : null) });
    const bytes = await save(browsers, Buffer.from(first.svg), { name: mark });
    const color = folder === 'icons' ? looks[mark]?.color : null;
    refuseOtherLook(mark, looks[mark], await looksAlone(browsers.offline, bytes, color));
    refuseBox(mark, folder, looks[mark].box);
    if (await cornersCut(browsers.offline, bytes, looks[mark].box)) {
      throw new Refusal(`${mark}: the border-radius of the <svg> cuts the drawing, and the file is not cut: round the shape inside the <svg>`);
    }
    const path = `assets/${mark}.svg`;
    const before = read(path);
    const state = before === null ? 'added' : before.equals(bytes) ? 'same' : 'replaced';
    if (state === 'replaced' && !replace) {
      throw new Refusal(`${path} is already there with another drawing: --replace to write over it`);
    }
    assets.push({ path, bytes, before, state });
    node.a = node.a.filter(([key]) => key !== 'data-asset');
    if (folder !== 'logo') continue;
    for (const [kind, count] of Object.entries(first.removed)) removed[kind] = (removed[kind] ?? 0) + count;
    images.set(`${STAND}${mark}`, posix.relative(posix.dirname(target), path));
    parent.c[parent.c.indexOf(node)] = {
      k: 'el', n: 'img', ns: 'html', c: [],
      a: [['src', `${STAND}${mark}`], ['alt', title], ...node.a.filter(([key]) => KEPT_ON_IMG.test(key))],
    };
  }
  return { page, assets, resolve: (url) => images.get(url) ?? null };
}

// The sheets of the artboard of a logo or of icons: { own, links, linked, warnings }. The canvas's
// two shared sheets stand for those of the design folder, which `read` gives.
export function identitySheets({ page, origin, read }) {
  const shared = sharedSheet(origin);
  const links = [];
  const linked = [];
  const warnings = [];
  for (const file of SHEETS) {
    if (!page.links.some((href) => shared(href, file))) continue;
    const bytes = read(file);
    if (bytes) {
      links.push(`../${file}`);
      linked.push(bytes.toString('utf8'));
    } else if (file === 'tokens.css') {
      throw new Refusal('the design folder has no tokens.css, which the sheet links');
    } else {
      warnings.push(`the design folder has no ${file}: the saved sheet does not link it`);
    }
  }
  const own = page.sheets.filter((sheet) => !SHEETS.some((file) => shared(sheet.from, file)));
  return { own, links, linked, warnings };
}
