// The sheets of the identity drawn on a canvas, saved by save-artboard.js: each marked drawing as a
// file of assets/ that stands alone, and the sheet. No script and no remote address reaches either.
import { before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import fs, { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { saveArtboards } from '../../plugins/playstyle/scripts/save-artboard.js';

const here = dirname(fileURLToPath(import.meta.url));
const runtime = resolve(here, '../fixtures/mock/render/dc-runtime.js');
const PNG =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGP4z8DwHwAFAAH/iZk9HQAAAABJRU5ErkJggg==';
const TOKENS = ':root { --primary: rgb(0, 0, 200); }\n';
const COMPONENTS = '/* Boton */\n.boton { color: red; }\n';
const TOKENS_LINK = '<link rel="stylesheet" href="./tokens.css">';
const COMPONENTS_LINK = '<link rel="stylesheet" href="./components.css">';

const temp = () => mkdtempSync(join(tmpdir(), 'playstyle-save-identity-'));

let available = false;
before(async () => {
  const browser = await chromium.launch().catch(() => undefined);
  available = browser !== undefined;
  await browser?.close();
});

const page = (body, { head = TOKENS_LINK } = {}) =>
  `<!doctype html><html lang="es"><head><meta charset="utf-8"><title>Logo</title><script src="./support.js"></script>${head}</head><body><x-dc>${body}</x-dc>
<script type="text/x-dc" data-dc-script data-props='{"$preview":{"width":300,"height":200}}'>
class Component extends DCLogic { renderVals(){ return {}; } }
</script></body></html>`;

// A canvas and a design folder. `artboards` are [target, html]; `design` is what the folder has
// before, beside tokens.css, null for a file it must not have.
async function save(artboards, { design = {}, folder, replace = false, onPage, shots } = {}) {
  const root = temp();
  for (const dir of ['project', 'artifact-type', '_blob']) mkdirSync(join(root, dir), { recursive: true });
  cpSync(runtime, join(root, 'artifact-type/dc-runtime.js'));
  writeFileSync(join(root, '_blob/dot.png'), Buffer.from(PNG, 'base64'));
  writeFileSync(join(root, '_blob/s.svg'), '<svg xmlns="http://www.w3.org/2000/svg"><rect id="a" width="4" height="4"/></svg>');
  writeFileSync(join(root, 'project/canvas.json'), '{"boards":{}}');
  writeFileSync(join(root, 'project/tokens.css'), TOKENS);
  writeFileSync(join(root, 'project/components.css'), COMPONENTS);
  const pairs = artboards.map(([target, html], i) => {
    writeFileSync(join(root, `project/A${i}.dc.html`), html);
    return { artboard: `A${i}.dc.html`, target };
  });
  const out = folder ?? temp();
  for (const [rel, text] of Object.entries({ 'tokens.css': TOKENS, ...design })) {
    if (text === null) continue;
    mkdirSync(dirname(join(out, rel)), { recursive: true });
    writeFileSync(join(out, rel), text);
  }
  const result = await saveArtboards({ root, design: out, pairs, shots, allowFonts: [], replace, timeout: 15000 }, chromium, { onPage });
  const read = (rel) => readFileSync(join(out, rel), 'utf8');
  return { ...result, design: out, read };
}

const logo = (body, options) => ['components/logo.html', page(body, options)];
const icons = (body, options) => ['components/icons.html', page(body, options)];
const files = (folder) =>
  readdirSync(folder, { recursive: true, withFileTypes: true })
    .filter((entry) => !entry.isDirectory())
    .map((entry) => join(entry.parentPath, entry.name).slice(folder.length + 1))
    .sort();
const messages = (r) => r.errors.map((e) => e.message).join('\n');
const everything = (r) => files(r.design).map((rel) => r.read(rel)).join('\n');

const SQUARE = '<rect x="4" y="4" width="24" height="24" fill="#c00000"/>';
const svg = (inner = SQUARE, { mark = 'logo/mark', attrs = 'viewBox="0 0 32 32" width="64" height="64"', title = '<title>Marca</title>' } = {}) =>
  `<svg${mark ? ` data-asset="${mark}"` : ''} ${attrs}>${title}${inner}</svg>`;
const GRADIENT = (id = 'g') =>
  `<defs><linearGradient id="${id}"><stop offset="0" stop-color="#003366"/><stop offset="1" stop-color="#66aaff"/></linearGradient></defs>`;
const FILLED = (id = 'g') => `<circle cx="16" cy="16" r="12" fill="url(#${id})"/>`;

// Each case is refused with its message, and nothing but what was there is in the folder.
async function refused(cases, options) {
  for (const [artboard, expected] of cases) {
    const r = await save([artboard], options);
    assert.match(messages(r), expected, artboard[1]);
    assert.deepEqual(r.saved, []);
    assert.deepEqual(files(r.design), ['tokens.css'], artboard[1]);
  }
}

test('a logo with two versions and a gradient is saved as files of its own, and shows the same', async (t) => {
  if (!available) return t.skip('Chromium is not available');
  const mark = svg(`${GRADIENT()}${FILLED()}`, {
    attrs: 'viewBox="0 0 32 32" width="64" height="64" class="big" id="m" role="img" aria-hidden="false" preserveAspectRatio="xMidYMid meet"',
  });
  const mono = svg(SQUARE.replace('#c00000', '#000000'), {
    mark: 'logo/mark-mono', title: '', attrs: 'viewBox="0 0 32 32" width="32" height="32" aria-label="Marca en un color"',
  });
  const r = await save([logo(`<style>.big { margin: 8px }</style>${mark}${mono}`)]);
  assert.deepEqual(r.errors, []);
  const [saved] = r.saved;
  assert.deepEqual([saved.different, saved.warnings, saved.removed.attribute], [null, [], undefined]);
  assert.deepEqual(saved.identity, {
    assets: [{ path: 'assets/logo/mark.svg', state: 'added' }, { path: 'assets/logo/mark-mono.svg', state: 'added' }],
  });
  assert.deepEqual(saved.files, ['assets/logo/mark-mono.svg', 'assets/logo/mark.svg']);
  assert.deepEqual(files(r.design), ['assets/logo/mark-mono.svg', 'assets/logo/mark.svg', 'components/logo.html', 'tokens.css']);
  const file = r.read('assets/logo/mark.svg');
  assert.match(file, /^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg" viewBox="0 0 32 32" width="64" height="64" preserveAspectRatio="xMidYMid meet">/);
  assert.match(file, /<title>Marca<\/title>[\s\S]*<linearGradient id="g">/);
  assert.doesNotMatch(file, /class|role|aria|data-asset| id="m"/);
  assert.match(r.read('assets/logo/mark-mono.svg'), /<title>Marca en un color<\/title>/);
  const html = r.read('components/logo.html');
  assert.match(html, /<img src="\.\.\/assets\/logo\/mark\.svg" alt="Marca" width="64" height="64" class="big">/);
  assert.match(html, /<img src="\.\.\/assets\/logo\/mark-mono\.svg" alt="Marca en un color" width="32" height="32">/);
  assert.doesNotMatch(html, /<svg|data-asset/);
  assert.match(html, /<link rel="stylesheet" href="\.\.\/tokens\.css">/);
  assert.doesNotMatch(html, /--primary|components\.css/);
});

test('an icons sheet keeps each icon inline, and saves only the marked ones', async (t) => {
  if (!available) return t.skip('Chromium is not available');
  const attrs = 'viewBox="0 0 24 24" width="24" height="24" class="icon" fill="none" stroke="currentColor" stroke-width="2"';
  const cart = svg('<path d="M3 3h4l2 12h10"/>', { mark: 'icons/cart', attrs, title: '<title>Cart</title>' });
  const library = svg('<path d="M4 4l16 16"/>', { mark: null, attrs, title: '' });
  const r = await save([icons(`<style>.icon { color: rgb(0, 120, 0) }</style>${cart}${library}`)]);
  assert.deepEqual(r.errors, []);
  const [saved] = r.saved;
  assert.deepEqual([saved.different, saved.identity], [null, { assets: [{ path: 'assets/icons/cart.svg', state: 'added' }] }]);
  assert.deepEqual(files(r.design), ['assets/icons/cart.svg', 'components/icons.html', 'tokens.css']);
  assert.match(r.read('assets/icons/cart.svg'), /stroke="currentColor"/);
  const html = r.read('components/icons.html');
  assert.equal(html.match(/<svg /g).length, 2);
  assert.match(html, /class="icon"/);
  assert.doesNotMatch(html, /data-asset|<img/);

  const none = await save([icons(library)]);
  assert.deepEqual(none.errors, []);
  assert.deepEqual([none.saved[0].identity, none.saved[0].files], [{ assets: [] }, []]);
});

test('a script, a handler or a remote address in a marked drawing reaches no file', async (t) => {
  if (!available) return t.skip('Chromium is not available');
  const answered = (loading) =>
    loading.route(/evil\.test/, (route) => route.fulfill({ body: Buffer.from(PNG, 'base64'), contentType: 'image/png' }));
  const inert = `<script>window.evil = 1</script><a href="https://evil.test/a">${SQUARE}</a><rect width="1" height="1" fill="#000" onclick="evil()"/>`;
  for (const [folder, sheet] of [['logo', logo], ['icons', icons]]) {
    const r = await save([sheet(svg(inert, { mark: `${folder}/x` }))], { onPage: answered });
    assert.deepEqual(r.errors, [], folder);
    assert.ok(existsSync(join(r.design, `assets/${folder}/x.svg`)));
    assert.doesNotMatch(everything(r), /evil|<script|onclick/, folder);
    assert.ok(r.saved[0].removed.handler, folder);
  }
  await refused(
    [
      [logo(svg(`${SQUARE}<image href="https://evil.test/i.png" width="4" height="4"/>`)), /draws an address that cannot be kept/],
      // Across origins the browser stops the artboard first; on the canvas's own it is the cleaner.
      [logo(svg(`${SQUARE}<use href="https://evil.test/s.svg#a"/>`)), /evil\.test/],
      [logo(svg(`${SQUARE}<use href="../_blob/s.svg#a"/>`)), /<use> draws from another file/],
      [logo(svg(`${SQUARE}<rect width="8" height="8" fill="url(https://evil.test/p.svg#a)"/>`)), /the fill of <rect> comes from the page/],
      [logo(svg(`${SQUARE}<rect width="8" height="8" style="fill: url(https://evil.test/p.svg#a)"/>`)), /the fill of <rect> comes from the page/],
      [logo(svg(`${SQUARE}<image href="data:image/svg+xml,%3Csvg%20xmlns='http://www.w3.org/2000/svg'/%3E" width="4" height="4"/>`)), /<image> draws an address that cannot be kept/],
    ],
    { onPage: answered },
  );
  const raster = await save([logo(svg(`${SQUARE}<image href="data:image/png;base64,${PNG}" width="4" height="4"/>`))]);
  assert.deepEqual(raster.errors, []);
  assert.match(raster.read('assets/logo/mark.svg'), /<image href="data:image\/png;base64,/);
});

test('a mark that is not of the sheet, or not on an outermost drawing, is refused', async (t) => {
  if (!available) return t.skip('Chromium is not available');
  await refused([
    [logo(svg(SQUARE, { mark: 'icons/x' })), /a mark is logo\/<name>/],
    [icons(svg(SQUARE, { mark: 'logo/x' })), /a mark is icons\/<name>/],
    [logo(svg(SQUARE, { mark: 'logo/Mark' })), /in kebab-case/],
    [logo(svg(SQUARE, { mark: 'logo/a/b' })), /in kebab-case/],
    [logo(svg(SQUARE, { mark: 'logo/../x' })), /in kebab-case/],
    [logo(`<div data-asset="logo/x">${svg()}</div>`), /is on <div>: mark only the outermost <svg>/],
    [logo(svg(`<g data-asset="logo/x">${SQUARE}</g>`)), /is on <g>/],
    [logo(svg(svg(SQUARE, { mark: 'logo/inner' }))), /is on <svg>/],
    [logo(`${svg()}${svg()}`), /is there twice/],
    [logo(svg(SQUARE, { mark: null })), /no drawing of the sheet is marked/],
  ]);
});

test('what a file could not hold is refused', async (t) => {
  if (!available) return t.skip('Chromium is not available');
  await refused([
    [logo(svg(`${SQUARE}<text x="1" y="9">A</text>`)), /letters are not saved yet/],
    [logo(svg(`${SQUARE}<defs><path id="p" d="M0 0h9"/></defs><text><textPath href="#p">A</textPath></text>`)), /letters are not saved yet/],
    [logo(svg(`${SQUARE}<foreignObject width="9" height="9"></foreignObject>`)), /<foreignObject> cannot be kept/],
    [logo(svg(`<style>rect { fill: red }</style>${SQUARE}`)), /<style> cannot be kept/],
    [logo(svg('<rect width="8" height="8" fill="var(--primary)"/>')), /takes a variable of the page/],
    [icons(svg('<rect width="8" height="8" style="fill: var(--primary, red)"/>', { mark: 'icons/x' })), /takes a variable/],
    [logo(svg('<rect width="8" height="8" fill="currentColor"/>')), /currentColor, which an <img> cannot read/],
    [logo(svg(SQUARE, { attrs: 'width="64" height="64"' })), /has no viewBox/],
    [logo(svg(SQUARE, { title: '' })), /has no name: write a <title>/],
    [logo(svg(SQUARE, { title: '<title> </title>' })), /has no name/],
  ]);
});

test('a look that the sheet gives is refused, and the same look written on the element is not', async (t) => {
  if (!available) return t.skip('Chromium is not available');
  const bare = '<rect class="a" x="4" y="4" width="24" height="24"/>';
  const style = '<style>.a { fill: #c00000 } .b { opacity: .5 } .c { color: rgb(200, 0, 0) }</style>';
  await refused([
    [logo(`${style}${svg(bare)}`), /logo\/mark: the fill of <rect class="a"> comes from the page's styles \(rgb\(192, 0, 0\).*write it on the element/],
    [logo(`${style}${svg(SQUARE, { attrs: 'viewBox="0 0 32 32" class="b"' })}`), /the opacity of <svg/],
    [logo(`<style>body { fill: #00ff00 }</style>${svg('<rect width="8" height="8"/>')}`), /the fill of <svg>/],
    [logo(`<style>.a { width: 8px }</style>${svg(SQUARE.replace('<rect', '<rect class="a"'))}`), /the width of <rect/],
    [logo(`<style>.a { display: none }</style>${svg(`${SQUARE}<rect class="a" width="4" height="4"/>`)}`), /the display of <rect class="a">/],
    // Of an icon the file takes the place's `color`, and not one that only a part of it has.
    [icons(`${style}${svg('<rect class="c" width="8" height="8" fill="currentColor"/>', { mark: 'icons/x' })}`), /the fill of <rect class="c">/],
    [logo(`<style>.d { fill: #c00000 }</style>${svg('<rect width="8" height="8"/>', { attrs: 'viewBox="0 0 32 32" class="d"' })}`), /the fill of <svg class="d">.*on the <svg>, as an attribute or in its own style/],
  ]);
  // A paint of the root's own style is part of the file, and what is not paint is left out.
  const own = await save([icons(svg('<path d="M4 4h24v24"/>', { mark: 'icons/x', attrs: 'viewBox="0 0 32 32" width="32" height="32" style="fill: none; stroke: #1f6b3a; stroke-width: 2; margin: 4px"' }))]);
  assert.deepEqual(own.errors, []);
  assert.match(own.read('assets/icons/x.svg'), /<svg [^>]*style="fill: none; stroke: rgb\(31, 107, 58\); stroke-width: 2;"/);
  assert.doesNotMatch(own.read('assets/icons/x.svg'), /margin/);
  const written = await save([logo(`${style}${svg(bare.replace('/>', ' fill="#c00000"/>'))}`)]);
  assert.deepEqual(written.errors, []);
  // A style of the page that does not change the drawing, and one that stays on the element.
  const harmless = await save([logo(`<style>.a { cursor: pointer; margin: 2px } svg { display: block }</style>${svg('<rect class="a" width="8" height="8" style="fill: #c00000"/>')}`)]);
  assert.deepEqual(harmless.errors, []);
});

test('a reference leads into the drawing', async (t) => {
  if (!available) return t.skip('Chromium is not available');
  const outside = `<svg width="0" height="0">${GRADIENT()}</svg>`;
  await refused([
    [logo(`${outside}${svg(FILLED())}`), /fill of <circle> points to #g, which is outside the drawing/],
    [logo(svg(`${SQUARE}${FILLED('none-such')}`)), /points to #none-such, which nothing in the page has/],
    [logo(`${outside}${svg(`${GRADIENT()}${FILLED()}`)}`), /points to #g, an id that the page repeats earlier/],
    [logo(`<p id="g">x</p>${svg(`${GRADIENT()}${FILLED()}`)}`), /repeats earlier/],
    [logo(`${outside}${svg(`<use href="#g"/>${SQUARE}`)}`), /href of <use> points to #g/],
    [logo(svg(`${SQUARE}<rect width="8" height="8" style="filter: url(#f)"/>`)), /points to #f/],
    [logo(svg(SQUARE, { attrs: 'viewBox="0 0 32 32" id="me" clip-path="url(#me)"' })), /points to #me/],
  ]);
  const inside = await save([logo(`${svg(`${GRADIENT()}${FILLED()}<defs><rect id="r" width="4" height="4" fill="#000"/></defs><use href="#r"/>`)}`)]);
  assert.deepEqual(inside.errors, []);
  assert.equal(inside.saved[0].different, null);
});

const rooted = (attrs, inner = SQUARE, mark = 'logo/mark') =>
  svg(inner, { mark, attrs: `viewBox="0 0 32 32" width="64" height="64" ${attrs}` });
const FULL = '<rect width="32" height="32" fill="#c00000"/>';

test('a ground or a frame of the root box is refused, and a shape or a bare radius is not', async (t) => {
  if (!available) return t.skip('Chromium is not available');
  const drawn = /draw the ground as a shape inside the <svg>/;
  await refused([
    [logo(rooted('style="background: #1f6b3a; border-radius: 12px"')), /the background-color of the <svg>/],
    [logo(`<style>.g { background: linear-gradient(red, blue) }</style>${rooted('class="g"')}`), /the background-image/],
    [logo(rooted('style="border: 1px solid #000"')), /the border-top-width/],
    [logo(rooted('style="outline: 2px solid #000"')), /the outline-style/],
    [logo(rooted('style="box-shadow: 0 0 4px #000"')), drawn],
    [icons(rooted('style="padding: 4px"', SQUARE, 'icons/x')), /the padding-top/],
    [logo(rooted('style="border-radius: 12px"', FULL)), /the border-radius of the <svg> cuts the drawing/],
    [logo(`<style>.r { border-radius: 50% }</style>${rooted('class="r"', FULL)}`), /cuts the drawing/],
  ]);
  const passing = await save([logo(`${rooted('style="border-radius: 6px"')}${rooted('', '<rect width="32" height="32" rx="8" fill="#000"/>', 'logo/round')}`)]);
  assert.deepEqual(passing.errors, []);
});

test('an overflow that a file would cut is refused', async (t) => {
  if (!available) return t.skip('Chromium is not available');
  const past = '<path d="M4 4h40" stroke="#000" stroke-width="4"/>';
  const cut = /overflow of the <svg> is visible/;
  await refused([
    [icons(rooted('overflow="visible"', past, 'icons/x')), cut],
    [icons(rooted('style="overflow: visible"', past, 'icons/x')), cut],
    [icons(`<style>.o { overflow: visible }</style>${rooted('class="o"', past, 'icons/x')}`), cut],
    [logo(rooted('overflow="visible"', past)), cut],
  ]);
  const hidden = await save([icons(rooted('style="overflow: hidden"', past, 'icons/x'))]);
  assert.deepEqual(hidden.errors, []);
});

test('where the root turns from is that of the file', async (t) => {
  if (!available) return t.skip('Chromium is not available');
  const turned = (attrs) => rooted(`transform="rotate(20)" ${attrs}`, SQUARE, 'icons/x');
  await refused([[icons(`<style>.t { transform-origin: 0 0 }</style>${turned('class="t"')}`), /the transform-origin of <svg class="t">/]]);
  const own = await save([icons(turned('style="transform-origin: 0px 0px"'))]);
  assert.deepEqual(own.errors, []);
});

test('an effect of the root of a logo would apply twice, and inside the drawing it does not', async (t) => {
  if (!available) return t.skip('Chromium is not available');
  const twice = /would apply twice/;
  await refused([
    [logo(rooted('style="opacity: .5"')), /the opacity of the <svg> would apply twice/],
    [logo(`<style>.h { opacity: .5 }</style>${rooted('class="h" opacity="0.5"')}`), twice],
    [logo(rooted('style="filter: blur(1px)"')), /the filter of the <svg>/],
    [logo(rooted('transform="rotate(20)"')), /the transform of the <svg>/],
    [logo(rooted('style="clip-path: circle(40%)"')), /the clip-path of the <svg>/],
  ]);
  const inside = await save([logo(rooted('', `<g opacity="0.5">${SQUARE}</g>`))]);
  assert.deepEqual(inside.errors, []);
  assert.equal(inside.saved[0].different, null);
  const icon = await save([icons(rooted('style="opacity: .5"', SQUARE, 'icons/x'))]);
  assert.deepEqual(icon.errors, []);
});

test('what the rest of the page takes from inside a marked logo is refused, and from an icon is not', async (t) => {
  if (!available) return t.skip('Chromium is not available');
  const drawing = (mark) => svg(`${GRADIENT()}<g id="m">${FILLED()}</g>`, { mark });
  const repeat = (inner) => `<svg viewBox="0 0 32 32" width="32" height="32">${inner}</svg>`;
  await refused([
    [logo(`${drawing('logo/mark')}${repeat('<use href="#m"/>')}`), /href of <use> points to #m, inside logo\/mark.*with its own copy/],
    [logo(`${repeat(FILLED())}${drawing('logo/mark')}`), /fill of <circle> points to #g, inside logo\/mark/],
  ]);
  const kept = await save([icons(`${drawing('icons/x')}${repeat('<use href="#m"/>')}`)]);
  assert.deepEqual(kept.errors, []);
  assert.equal(kept.saved[0].different, null);
});

test('a drawing changed while the save runs is not written over', async (t) => {
  if (!available) return t.skip('Chromium is not available');
  const rel = 'assets/logo/mark.svg';
  const design = temp();
  const copy = fs.copyFileSync;
  // The pictures are copied last, right before the folder is written.
  t.mock.method(fs, 'copyFileSync', (from, to) => {
    if (to.endsWith('.saved.png')) writeFileSync(join(design, rel), '<svg>newer</svg>');
    copy(from, to);
  });
  syncBuiltinESMExports();
  try {
    const r = await save([logo(svg())], { folder: design, design: { [rel]: '<svg>old</svg>' }, replace: true, shots: temp() });
    assert.match(messages(r), /assets\/logo\/mark\.svg changed while saving, run again/);
    assert.equal(r.read(rel), '<svg>newer</svg>');
    assert.deepEqual(files(design), [rel, 'tokens.css']);
  } finally {
    t.mock.restoreAll();
    syncBuiltinESMExports();
  }
});

test('a drawing is written over only with --replace, and an equal one is not written', async (t) => {
  if (!available) return t.skip('Chromium is not available');
  const first = await save([logo(svg())]);
  const bytes = first.read('assets/logo/mark.svg');
  const rel = 'assets/logo/mark.svg';
  const same = await save([logo(svg())], { design: { [rel]: bytes } });
  assert.deepEqual(same.errors, []);
  assert.deepEqual(same.saved[0].identity.assets, [{ path: rel, state: 'same' }]);
  assert.equal(same.read(rel), bytes);

  const old = { [rel]: '<svg>old</svg>' };
  const no = await save([logo(svg())], { design: old });
  assert.match(messages(no), /assets\/logo\/mark\.svg is already there with another drawing: --replace/);
  assert.deepEqual(files(no.design), [rel, 'tokens.css']);
  assert.equal(no.read(rel), old[rel]);

  const yes = await save([logo(svg())], { design: old, replace: true });
  assert.deepEqual(yes.errors, []);
  assert.deepEqual(yes.saved[0].identity.assets, [{ path: rel, state: 'replaced' }]);
  assert.equal(yes.read(rel), bytes);

  // The second drawing is refused: the first is not written either.
  const half = await save([logo(`${svg(SQUARE, { mark: 'logo/other' })}${svg()}`)], { design: old });
  assert.match(messages(half), /--replace/);
  assert.deepEqual(files(half.design), [rel, 'tokens.css']);
});

test('a write that fails leaves the folder as it was', async (t) => {
  if (!available) return t.skip('Chromium is not available');
  const old = { 'assets/logo/mark.svg': '<svg>old</svg>', 'components/logo.html': 'old' };
  const rename = fs.renameSync;
  t.mock.method(fs, 'renameSync', (from, to) => {
    if (to.endsWith('logo.html')) throw new Error('no room');
    rename(from, to);
  });
  syncBuiltinESMExports();
  try {
    const r = await save([logo(`${svg()}${svg(SQUARE, { mark: 'logo/other' })}`)], { design: old, replace: true });
    assert.match(messages(r), /no room/);
    for (const [rel, text] of Object.entries(old)) assert.equal(r.read(rel), text, rel);
    assert.deepEqual(files(r.design), ['assets/logo/mark.svg', 'components/logo.html', 'tokens.css']);
  } finally {
    t.mock.restoreAll();
    syncBuiltinESMExports();
  }
});

describe('the shared sheets', () => {
  test('tokens.css must be there when the artboard links it', async (t) => {
    if (!available) return t.skip('Chromium is not available');
    const r = await save([logo(svg())], { design: { 'tokens.css': null } });
    assert.match(messages(r), /has no tokens\.css/);
    assert.deepEqual(files(r.design), []);
    const unlinked = await save([logo(svg(), { head: '' })], { design: { 'tokens.css': null } });
    assert.deepEqual(unlinked.errors, []);
    assert.doesNotMatch(unlinked.read('components/logo.html'), /<link/);
  });

  test('components.css is linked when the folder has it, told when not, and never written', async (t) => {
    if (!available) return t.skip('Chromium is not available');
    const head = `${TOKENS_LINK}${COMPONENTS_LINK}`;
    const there = await save([logo(svg(), { head })], { design: { 'components.css': '.mine{}\n' } });
    assert.deepEqual(there.errors, []);
    assert.deepEqual(there.saved[0].warnings, []);
    assert.match(there.read('components/logo.html'), /href="\.\.\/tokens\.css">\n<link rel="stylesheet" href="\.\.\/components\.css">/);
    assert.doesNotMatch(there.read('components/logo.html'), /color: red|\.boton/);
    assert.equal(there.read('components.css'), '.mine{}\n');

    const absent = await save([icons(svg(SQUARE, { mark: 'icons/x' }), { head })]);
    assert.deepEqual(absent.errors, []);
    assert.match(absent.saved[0].warnings.join('\n'), /has no components\.css/);
    assert.doesNotMatch(absent.read('components/icons.html'), /components\.css|color: red/);
    assert.equal(existsSync(join(absent.design, 'components.css')), false);
  });
});
