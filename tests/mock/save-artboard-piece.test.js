// What a graphic piece needs is still there after save-artboard.js: render-piece.js takes the saved
// file and the checker reads its marks. Only what is known is written.
import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { chromium } from 'playwright';
import { installHelpers } from '../../plugins/playstyle/checker/rendered/dom.js';
import { cleanPage, cleanSvg, Refusal } from '../../plugins/playstyle/mock/clean.js';
import { tokenize } from '../../plugins/playstyle/mock/html.js';
import { readMarks } from '../../plugins/playstyle/mock/marks.js';
import { declaresPiece } from '../../plugins/playstyle/mock/plain.js';
import { readTree } from '../../plugins/playstyle/mock/read-tree.js';
import { verify } from '../../plugins/playstyle/mock/save.js';
import { saveArtboards } from '../../plugins/playstyle/scripts/save-artboard.js';

const here = dirname(fileURLToPath(import.meta.url));
const runtime = resolve(here, '../fixtures/mock/render/dc-runtime.js');
const scripts = resolve(here, '../../plugins/playstyle/scripts');
const fixture = (name) => readFileSync(resolve(here, `../fixtures/mock/save/${name}.dc.html`), 'utf8');

const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGP4z8DwHwAFAAH/iZk9HQAAAABJRU5ErkJggg==',
  'base64',
);

const temp = () => mkdtempSync(join(tmpdir(), 'playstyle-save-piece-'));

let available = false;
let browser;
let inert; // A page with no script, as the second reading has it.
before(async () => {
  browser = await chromium.launch().catch(() => undefined);
  available = browser !== undefined;
  inert = await (await browser?.newContext({ javaScriptEnabled: false }))?.newPage();
});
after(async () => {
  await browser?.close();
});

// Saves each artboard as pieces/t/<name lowercased>.html of a new design folder.
async function save(artboards) {
  const root = temp();
  for (const folder of ['project', 'artifact-type', '_blob']) mkdirSync(join(root, folder), { recursive: true });
  cpSync(runtime, join(root, 'artifact-type/dc-runtime.js'));
  writeFileSync(join(root, '_blob/dot.png'), PNG);
  writeFileSync(join(root, 'project/canvas.json'), '{"boards":{}}');
  for (const [name, html] of Object.entries(artboards)) writeFileSync(join(root, 'project', `${name}.dc.html`), html);
  const design = temp();
  const pairs = Object.keys(artboards).map((name) => ({ artboard: `${name}.dc.html`, target: `pieces/t/${name.toLowerCase()}.html` }));
  const result = await saveArtboards({ root, design, pairs, allowFonts: [], replace: false, timeout: 15000 }, chromium);
  const path = (name) => join(design, `pieces/t/${name.toLowerCase()}.html`);
  return { ...result, path, read: (name) => readFileSync(path(name), 'utf8') };
}

const script = (name, ...args) => {
  const run = spawnSync(process.execPath, [join(scripts, name), ...args], { encoding: 'utf8' });
  return { status: run.status, out: JSON.parse(run.stdout || 'null'), stderr: run.stderr };
};

const findings = (html, rule) => {
  const file = join(temp(), 'page.html');
  writeFileSync(file, html);
  const { out, stderr } = script('check-rendered.js', pathToFileURL(file).href);
  assert.deepEqual(out?.errors, [], stderr);
  return out.findings.filter((finding) => finding.rule === rule).map((finding) => finding.message);
};

describe('a piece saved from its artboard', () => {
  let made;
  before(async () => {
    if (!available) return;
    made = await save({ Post: fixture('Post'), Poster: fixture('Poster') });
    assert.deepEqual(made.errors, []);
    assert.deepEqual(made.saved.map((s) => [s.different, s.warnings]), [[null, []], [null, []]]);
  });

  test('says its mode, its size as written and where it is seen', (t) => {
    if (!available) return t.skip('Chromium is not available');
    assert.match(
      made.read('Post'),
      /<title>Post<\/title>\n<meta name="playstyle-mode" content="piece">\n<meta name="playstyle:size" content="1080x1350">\n<meta name="playstyle:seen" content="phone">\n<style>/,
    );
    const poster = made.read('Poster');
    assert.match(poster, /<meta name="playstyle-mode" content="piece">\n<meta name="playstyle:size" content="210x297mm">\n<style>/);
    // The mode said on <body>, and the <meta> in it, are in the head now.
    assert.doesNotMatch(poster, /data-mode|<body>[\s\S]*<meta/);
    // The one attribute gone is the `loading` the render puts on the image.
    assert.equal(made.saved[1].removed.attribute, 1);
  });

  test('is rendered by render-piece.js, the one for paper with its PDF', (t) => {
    if (!available) return t.skip('Chromium is not available');
    const out = temp();
    const run = script('render-piece.js', '--out', out, made.path('Post'), made.path('Poster'));
    assert.equal(run.status, 0, JSON.stringify(run.out) + run.stderr);
    assert.deepEqual(run.out.pieces.map((p) => [p.format, p.width, p.height, p.seen.on]), [
      ['post', 1080, 1350, 'phone'],
      ['poster-a4', 794, 1123, 'paper'],
    ]);
    assert.ok(existsSync(join(out, 'poster.pdf')));
    assert.equal(existsSync(join(out, 'post.pdf')), false);

    // Without its mode it is refused.
    const bare = join(temp(), 'bare.html');
    writeFileSync(bare, made.read('Post').replace(/<meta name="playstyle-mode"[^>]*>\n/, ''));
    const refused = script('render-piece.js', '--out', temp(), bare);
    assert.equal(refused.status, 2);
    assert.match(refused.out.errors[0].message, /not a piece/);
  });

  test('keeps the mark of a logo, which the contrast rule reads', (t) => {
    if (!available) return t.skip('Chromium is not available');
    const post = made.read('Post');
    assert.match(post, /<p data-logo="">Paws<\/p>/);
    assert.deepEqual(findings(post, 'floor/contrast'), []);
    assert.equal(findings(post.replace(' data-logo=""', ''), 'floor/contrast').length, 1);
  });

  test('keeps the distance of a code, which the code rule reads', (t) => {
    if (!available) return t.skip('Chromium is not available');
    const poster = made.read('Poster');
    assert.match(poster, /<img [^>]*data-code="0\.3m">/);
    const told = (html) => findings(html, 'floor/scannable-code').join('\n');
    // The picture is no real code, and is read as one only because it is marked.
    assert.match(told(poster), /could not be read as a QR code/);
    assert.doesNotMatch(told(poster), /from how far/);
    assert.match(told(poster.replace('data-code="0.3m"', 'data-code=""')), /from how far/);
    assert.equal(told(poster.replace(' data-code="0.3m"', '')), '');
  });
});

test('a wrong value does not reach the saved file, and what is lost is told', async (t) => {
  if (!available) return t.skip('Chromium is not available');
  const wrong = fixture('Post')
    .replace('content="1080x1350"', 'content="297x420mm"')
    .replace('content="phone"', 'content="&quot;><script>x</script> https://evil.test"')
    .replace('<p data-logo="Paws">', '<p data-logo="https://evil.test" data-code="https://evil.test">');
  const made = await save({ Wrong: wrong });
  assert.deepEqual(made.errors, []);
  const html = made.read('Wrong');
  assert.match(html, /<meta name="playstyle:size" content="1080x1350">\n<style>/);
  assert.match(html, /<p data-logo="">Paws<\/p>/);
  assert.doesNotMatch(html, /evil|<script|playstyle:seen|data-code|297x420/);
  const [{ warnings, removed }] = made.saved;
  assert.deepEqual(warnings, [
    'the piece declares the size "297x420mm" and its frame is 1080x1350 px: the saved file says 1080x1350',
    'the piece says it is seen at "\\"><script>x</script> https://evil.test", which is not read: the saved file does not say it',
    'data-code "https://evil.test" is not a distance such as 0.3m: the saved file does not mark the code',
  ]);
  assert.deepEqual([removed.attribute, removed.element], [1, 1]);
});

// --- The cleaner alone, on a tree as read-tree.js gives it --------------------------------

const el = (n, attrs = {}, ...c) => ({ k: 'el', n, ns: 'html', a: Object.entries(attrs), c });
const svg = (n, attrs = {}, ...c) => ({ ...el(n, attrs, ...c), ns: 'svg' });
const meta = (name, content) => el('meta', { name, content });
const tree = ({ head = [], body = [], html = {}, on = {} }) =>
  el('html', html, el('head', {}, ...head), el('body', on, ...body));
const cleaned = ({ css = '', width = 1080, height = 1350, ...page }) =>
  cleanPage(
    { quirks: false, base: null, root: tree(page) },
    {
      sheets: css ? [{ css, base: null, wraps: [] }] : [],
      resolve: () => null,
      size: { width, height },
      title: 't',
      pageUrl: null,
    },
  );
// Cleaned, and then cleaned again from its own output, parsed, which has to give the same text.
const clean = async (page) => {
  const made = cleaned(page);
  const { width = 1080, height = 1350 } = page;
  await verify(inert, made.html, new Map(), { width, height }, 'pieces/t/a.html');
  return made;
};
const written = (page, name) => new RegExp(`<meta name="${name}" content="([^"]*)">`).exec(page.html)?.[1];
const MODE = 'playstyle-mode';

test('the mode is the one the checker would read, and only a known one is written', async (t) => {
  if (!available) return t.skip('Chromium is not available');
  const mode = async (page) => written(await clean(page), MODE);
  for (const known of ['operate', 'read', 'landing', 'piece']) {
    assert.equal(await mode({ head: [meta(MODE, known)] }), known);
    assert.equal(await mode({ html: { 'data-mode': known } }), known);
    assert.equal(await mode({ on: { 'data-mode': known } }), known);
    assert.equal(await mode({ body: [el('div', {}, meta(MODE, known))] }), known);
  }
  // The meta wins over <html>, and <html> over <body>; an empty meta says nothing.
  const both = await clean({ head: [meta(MODE, 'read')], html: { 'data-mode': 'piece' } });
  assert.deepEqual([written(both, MODE), both.removed], ['read', { attribute: 1 }]);
  assert.equal(await mode({ html: { 'data-mode': 'read' }, on: { 'data-mode': 'piece' } }), 'read');
  assert.equal(await mode({ head: [meta(MODE, '')], on: { 'data-mode': 'landing' } }), 'landing');
  assert.equal(await mode({ head: [meta(MODE, 'read')], body: [meta(MODE, 'piece')] }), 'read');

  // An unknown value that wins is not replaced by a known one it hides.
  for (const page of [
    { head: [meta(MODE, 'dark')], on: { 'data-mode': 'piece' } },
    { html: { 'data-mode': 'dark' }, on: { 'data-mode': 'piece' } },
    { head: [meta(MODE, 'piece ')] },
    { head: [meta(MODE, '"><script>https://evil.test')] },
    { head: [meta('Playstyle-Mode', 'piece')] },
  ]) {
    const made = await clean(page);
    assert.equal(written(made, MODE), undefined, JSON.stringify(page));
    assert.doesNotMatch(made.html, /data-mode|evil|<script/);
  }
  assert.deepEqual((await clean({ head: [meta(MODE, 'dark')] })).removed, { element: 1 });
  assert.deepEqual((await clean({ body: [meta(MODE, 'dark')] })).removed, { element: 1 });
  assert.deepEqual((await clean({ body: [meta(MODE, 'read')] })).removed, {});
  // A sheet that reads it keeps the attribute as well.
  const read = await clean({ html: { 'data-mode': 'piece' }, css: '[data-mode="piece"] { color: red }' });
  assert.match(read.html, /<html data-mode="piece">[\s\S]*content="piece"/);
});

test('an unknown meta over a known data-mode that a sheet reads is refused by name', async (t) => {
  if (!available) return t.skip('Chromium is not available');
  const css = '[data-mode] { color: red }';
  const long = `dark ${'x'.repeat(100)}`;
  for (const where of ['html', 'on']) {
    const page = { head: [meta(MODE, long)], [where]: { 'data-mode': 'piece' } };
    assert.throws(() => cleaned({ ...page, css }), (error) => {
      assert.ok(error instanceof Refusal);
      assert.equal(
        error.message,
        `<meta name="playstyle-mode"> says ${JSON.stringify(long.slice(0, 40))}, which is no mode: write operate, read, landing or piece`,
      );
      return true;
    });
    // With no sheet that reads it, the page is saved with no mode.
    const made = await clean(page);
    assert.equal(written(made, MODE), undefined);
    assert.doesNotMatch(made.html, /data-mode/);
  }
  // With no known data-mode to come out, the sheet changes nothing.
  for (const page of [
    { head: [meta(MODE, 'dark')], on: { 'data-mode': 'night' } },
    { head: [meta(MODE, 'dark')], html: { 'data-mode': 'night' }, on: { 'data-mode': 'piece' } },
    { html: { 'data-mode': 'dark' }, on: { 'data-mode': 'piece' } },
  ]) assert.equal(written(await clean({ ...page, css }), MODE), undefined);
});

test('a <meta> of SVG says nothing', async (t) => {
  if (!available) return t.skip('Chromium is not available');
  const inSvg = (name, content) => svg('meta', { name, content });
  const not = tree({ body: [svg('svg', {}, inSvg(MODE, 'piece'))] });
  assert.equal(readMarks(not, { width: 1, height: 1 }).mode, null);
  const html = tree({ body: [svg('svg', {}, inSvg(MODE, 'operate')), meta(MODE, 'piece')] });
  assert.equal(readMarks(html, { width: 1, height: 1 }).mode, 'piece');
  const seen = tree({ head: [meta(MODE, 'piece')], body: [svg('svg', {}, inSvg('playstyle:seen', 'hand'))] });
  assert.equal(readMarks(seen, { width: 1, height: 1 }).seen, null);
});

test('where it is seen is kept on a piece, when resolvePiece takes it', async (t) => {
  if (!available) return t.skip('Chromium is not available');
  const seen = async (content, mode = 'piece') => {
    const page = await clean({ head: [meta(MODE, mode), meta('playstyle:seen', content)] });
    return [written(page, 'playstyle:seen'), page.warnings.length];
  };
  assert.deepEqual(await seen('phone'), ['phone', 0]);
  assert.deepEqual(await seen(' hand '), ['hand', 0]);
  assert.deepEqual(await seen('1m  title\t3.5m'), ['1m title 3.5m', 0]);
  for (const bad of [
    '', 'wall', '0m title 1m', '1m', 'phone"><script>', '1m title 3m https://evil.test',
    `${'9'.repeat(30)}m title 1m`,
  ]) assert.deepEqual(await seen(bad), [undefined, 1], bad);
  assert.deepEqual(await seen('wall', 'operate'), [undefined, 0]);
});

test('the size is the one written only when it is the frame, and only on a piece', async (t) => {
  if (!available) return t.skip('Chromium is not available');
  const sized = async (content, frame = {}, mode = 'piece') => {
    const page = await clean({ head: [meta(MODE, mode), meta('playstyle:size', content)], ...frame });
    return [written(page, 'playstyle:size'), page.warnings.length];
  };
  const a3 = { width: 1123, height: 1587 };
  assert.deepEqual(await sized('297x420mm', a3), ['297x420mm', 0]);
  assert.deepEqual(await sized(' 297x420mm ', a3), ['297x420mm', 0]);
  assert.deepEqual(await sized('1080x1350px'), ['1080x1350', 0]);
  assert.deepEqual(await sized('297x420mm'), ['1080x1350', 1]);
  assert.deepEqual(await sized('297x421mm', a3), ['1123x1587', 1]);
  assert.deepEqual(await sized('1080x1350"><script>'), ['1080x1350', 1]);
  assert.deepEqual(await sized('https://evil.test'), ['1080x1350', 1]);
  assert.deepEqual(await sized('297x420mm', a3, 'operate'), ['1123x1587', 0]);
  assert.deepEqual((await clean({ head: [meta(MODE, 'piece')] })).warnings, []);
});

test('data-logo and data-code are kept in <body>, by their exact name and with a known value', async (t) => {
  if (!available) return t.skip('Chromium is not available');
  const kept = async (attrs, css) => {
    const page = await clean({ body: [el('p', attrs)], css });
    return [/<p([^>]*)><\/p>/.exec(page.html)[1].trim(), page.removed.attribute ?? 0];
  };
  assert.deepEqual(await kept({ 'data-logo': '' }), ['data-logo=""', 0]);
  assert.deepEqual(await kept({ 'data-logo': 'https://evil.test' }), ['data-logo=""', 0]);
  assert.deepEqual(await kept({ 'data-code': '0.3m' }), ['data-code="0.3m"', 0]);
  assert.deepEqual(await kept({ 'data-code': ' 2m ' }), ['data-code="2m"', 0]);
  for (const bad of ['', '0m', '0.3', '3 m', '0.3m"><script>', 'https://evil.test']) {
    assert.deepEqual(await kept({ 'data-code': bad }), ['', 1], bad);
  }
  for (const other of ['data-logos', 'data-logo-mark', 'data-code-x', 'data-mode', 'data-other']) {
    assert.deepEqual(await kept({ [other]: '0.3m' }), ['', 1], other);
  }
  // Read by a sheet, by its value: the value is what draws.
  assert.deepEqual(await kept({ 'data-logo': 'x' }, '[data-logo="x"] { color: red }'), ['data-logo="x"', 0]);
  assert.deepEqual(await kept({ 'data-code': 'near' }, 'p::after { content: attr(data-code) }'), ['data-code="near"', 0]);
  // Outside <body> nothing changes.
  const root = await clean({ html: { 'data-logo': '', 'data-code': '1m' } });
  assert.doesNotMatch(root.html, /data-/);
  assert.equal(root.removed.attribute, 2);
  assert.match((await clean({ on: { 'data-logo': 'y' } })).html, /<body data-logo="">/);
});

test('a code that is no distance is told once for each value', async (t) => {
  if (!available) return t.skip('Chromium is not available');
  const codes = (...values) => values.map((value) => el('p', { 'data-code': value }));
  const told = (value) => `data-code ${JSON.stringify(value)} is not a distance such as 0.3m: the saved file does not mark the code`;
  const page = await clean({ body: codes('far', 'far', 'near', '1m') });
  assert.deepEqual(page.warnings, [told('far'), told('near')]);
  assert.deepEqual((await clean({ body: codes('1m') })).warnings, []);
  assert.deepEqual((await clean({ body: codes('x'.repeat(100)) })).warnings, [told('x'.repeat(40))]);
});

test('the marks of an inline <svg> are kept, and those of an SVG file go', async (t) => {
  if (!available) return t.skip('Chromium is not available');
  const drawing = () =>
    svg('svg', { 'data-logo': 'a', 'data-code': '0.3m' }, svg('g', { 'data-logo': 'b', 'data-code': '2m' }));
  const page = await clean({ body: [drawing()] });
  assert.match(page.html, /<svg data-logo="" data-code="0\.3m"><g data-logo="" data-code="2m"><\/g><\/svg>/);
  assert.deepEqual([page.removed, page.warnings], [{}, []]);
  const file = cleanSvg(drawing(), { resolve: () => null });
  assert.doesNotMatch(file.svg, /data-/);
  assert.equal(file.removed.attribute, 4);
});

test('the mode that wins is the same for the cleaner, declaresPiece and the checker', async (t) => {
  if (!available) return t.skip('Chromium is not available');
  const said = (content) => `<meta name="${MODE}" content="${content}">`;
  const page = ({ head = '', body = '', html = '', on = '' }) =>
    `<!doctype html><html${html}><head>${head}</head><body${on}>${body}</body></html>`;
  const data = (mode) => ` data-mode="${mode}"`;
  const cases = [
    [{}, undefined],
    [{ head: said('piece') }, 'piece'],
    [{ body: said('piece') }, 'piece'],
    [{ head: said('read'), body: said('piece') }, 'read'],
    [{ head: said('operate'), html: data('piece') }, 'operate'],
    [{ html: data('piece'), on: data('read') }, 'piece'],
    [{ html: data(''), on: data('piece') }, 'piece'],
    [{ head: said(''), on: data('piece') }, 'piece'],
    [{ head: `<meta name="${MODE}">`, on: data('piece') }, 'piece'],
    [{ head: `<meta name="${MODE}">${said('piece')}` }, undefined],
    [{ head: said('dark'), on: data('piece') }, 'dark'],
    [{ html: data('dark'), on: data('piece') }, 'dark'],
    [{ head: '<meta name="Playstyle-Mode" content="piece">' }, undefined],
    [{ head: `<template>${said('piece')}</template>`, on: data('read') }, 'read'],
  ];
  const known = ['operate', 'read', 'landing', 'piece'];
  const open = await browser.newPage();
  try {
    for (const [parts, wins] of cases) {
      const html = page(parts);
      await open.setContent(html);
      await open.evaluate(installHelpers);
      assert.equal(await open.evaluate(() => window.__playstyle.pageMode()), wins, html);
      const { root } = JSON.parse(await open.evaluate(`JSON.stringify((${readTree})(document, false))`));
      assert.equal(readMarks(root, { width: 1, height: 1 }).mode, known.includes(wins) ? wins : null, html);
      assert.equal(declaresPiece(tokenize(html).elements), wins === 'piece', html);
    }
  } finally {
    await open.close();
  }
});

test('a screen with no marks is written as it always was', async (t) => {
  if (!available) return t.skip('Chromium is not available');
  const page = await clean({
    head: [meta('playstyle:size', '297x420mm'), meta('playstyle:seen', 'phone')],
    body: [el('p', { 'data-x': '1' })],
    width: 300,
    height: 200,
  });
  assert.equal(
    page.html,
    [
      '<!doctype html>',
      '<html>',
      '<head>',
      '<meta charset="utf-8">',
      '<meta name="viewport" content="width=device-width, initial-scale=1">',
      '<title>t</title>',
      '<meta name="playstyle:size" content="300x200">',
      '<style>',
      '</style>',
      '</head>',
      '<body><p></p></body></html>',
      '',
    ].join('\n'),
  );
  assert.deepEqual([page.removed, page.warnings], [{ element: 1, attribute: 1 }, []]);
});
