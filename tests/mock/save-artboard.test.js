import { before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import {
  cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, symlinkSync, writeFileSync,
} from 'node:fs';
import fs from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { promisify } from 'node:util';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parse } from '@babel/parser';
import { chromium } from 'playwright';
import {
  exitCode, parseArgs, saveArtboards, UsageError,
} from '../../plugins/playstyle/scripts/save-artboard.js';
import { cleanSvg } from '../../plugins/playstyle/mock/clean.js';
import { isSvg } from '../../plugins/playstyle/mock/render-server.js';
import { fromGoogle, saveSvg, verify, withPages } from '../../plugins/playstyle/mock/save.js';
import { cleanSheet, cleanStyle, cleanValue } from '../../plugins/playstyle/mock/clean-css.js';
import { findingsIn } from '../../plugins/playstyle/mock/save-check.js';

const here = dirname(fileURLToPath(import.meta.url));
const runtime = resolve(here, '../fixtures/mock/render/dc-runtime.js');
const woff2 = readFileSync(resolve(here, '../fixtures/design/fonts/barlow-condensed-latin-600-normal.woff2'));
const script = resolve(here, '../../plugins/playstyle/scripts/save-artboard.js');

const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGP4z8DwHwAFAAH/iZk9HQAAAABJRU5ErkJggg==',
  'base64',
);
// A logo that runs script and reaches out when opened alone.
const SVG = `<?xml version="1.0"?>
<?xml-stylesheet href="https://evil.test/a.css"?>
<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 10 10" onload="alert(1)">
<!-- logo --><script>alert(2)</script><style media="print">rect { fill: blue }</style><style>rect { fill: red } .x { fill: url(https://evil.test/p.png) }</style>
<editor:view xmlns:editor="urn:editor" editor:zoom="2"/>
<path d="M0 0
	L1 1"/>
<a href="javascript:alert(3)"><rect width="10" height="10"/></a></svg>`;

const temp = () => mkdtempSync(join(tmpdir(), 'playstyle-save-test-'));

const page = (body, { logic = '', head = '' } = {}) =>
  `<!doctype html><html lang="es-AR"><head><meta charset="utf-8"><title>Una pantalla</title><script src="./support.js"></script>${head}</head><body><x-dc>${body}</x-dc>
<script type="text/x-dc" data-dc-script data-props='{"$preview":{"width":300,"height":200}}'>
class Component extends DCLogic { renderVals(){ return {}; } componentDidMount(){ ${logic} } }
</script></body></html>`;

function artifact(artboards) {
  const root = temp();
  for (const folder of ['project', 'artifact-type', '_blob']) mkdirSync(join(root, folder), { recursive: true });
  cpSync(runtime, join(root, 'artifact-type/dc-runtime.js'));
  writeFileSync(join(root, '_blob/dot.png'), PNG);
  writeFileSync(join(root, '_blob/liar.jpg'), SVG);
  writeFileSync(join(root, '_blob/photo.jpg'), PNG);
  writeFileSync(join(root, '_blob/ai.svg'), ILLUSTRATOR);
  writeFileSync(join(root, '_blob/logo.svg'), SVG);
  writeFileSync(join(root, '_blob/url.svg'), '<svg xmlns="http://www.w3.org/2000/svg" width="9" height="9"><rect id="//evil.test" width="9" height="9"/></svg>');
  writeFileSync(
    join(root, '_blob/typed.svg'),
    `<svg xmlns="http://www.w3.org/2000/svg" width="200" height="60"><style>@font-face { font-family: "In Image"; src: url(data:font/woff2;base64,${woff2.toString('base64')}) } text { font: 40px "In Image", serif }</style><text y="45">Marca 123</text></svg>`,
  );
  writeFileSync(join(root, '_blob/brand.woff2'), woff2);
  writeFileSync(join(root, '_blob/extra.css'), '.a { color: rgb(200, 0, 0) }');
  writeFileSync(join(root, 'project/canvas.json'), '{"boards":{}}');
  for (const [name, html] of Object.entries(artboards)) writeFileSync(join(root, 'project', `${name}.dc.html`), html);
  return root;
}

const filesIn = (folder) =>
  readdirSync(folder, { recursive: true, withFileTypes: true })
    .filter((entry) => !entry.isDirectory())
    .map((entry) => join(entry.parentPath, entry.name).slice(folder.length + 1))
    .sort();

let available = false;
before(async () => {
  const browser = await chromium.launch().catch(() => undefined);
  available = browser !== undefined;
  await browser?.close();
});

// Saves `names` of a new artifact as screens/t/<name lowercased>.html.
async function save(artboards, { design = temp(), isFree, ...options } = {}) {
  const root = artifact(artboards);
  const pairs = Object.keys(artboards).map((name) => ({ artboard: `${name}.dc.html`, target: `screens/t/${name.toLowerCase()}.html` }));
  const all = { root, design, pairs, allowFonts: [], replace: false, timeout: 15000, ...options };
  const result = await saveArtboards(all, chromium, isFree && { isFree });
  const read = (name) => readFileSync(join(design, `screens/t/${name}.html`), 'utf8');
  return { ...result, design, root, read, options: all };
}

test('parseArgs reads the pairs and refuses bad input', () => {
  const root = temp();
  const base = ['--root', root, '--design', root];
  const o = parseArgs([...base, '--allow-font', 'A B', '--replace', 'sub/A.dc.html=screens/a-1/empty.html']);
  assert.deepEqual([o.allowFonts, o.replace, o.pairs], [['A B'], true, [{ artboard: 'sub/A.dc.html', target: 'screens/a-1/empty.html' }]]);
  for (const target of [
    'a.html', '../screens/a/b.html', 'screens/../b.html', '/screens/a/b.html', 'screens/a/../../b.html',
    'screens/A/b.html', 'screens/a/b_c.html', 'screens/a/b.htm', 'screens/a/b/c.html', 'components/a/b.html',
    'screens/a/.html', 'screens\\a\\b.html', 'screens/a/b.html\n',
  ]) assert.throws(() => parseArgs([...base, `A.dc.html=${target}`]), UsageError, target);
  for (const argv of [
    [], base, [...base, 'A.dc.html'], [...base, '../A.dc.html=pages/a/b.html'],
    ['--root', root, 'A.dc.html=pages/a/b.html'], ['--design', root, 'A.dc.html=pages/a/b.html'],
    [...base, 'A.dc.html=pages/a/b.html', 'B.dc.html=pages/a/b.html'],
  ]) assert.throws(() => parseArgs(argv), UsageError, JSON.stringify(argv));
});

test('only fonts.gstatic.com is free to keep', () => {
  assert.equal(fromGoogle('https://fonts.gstatic.com/s/a.woff2'), true);
  for (const url of [
    'http://fonts.gstatic.com/a', 'https://fonts.gstatic.com.evil.test/a', 'https://evil.test/fonts.gstatic.com',
    'https://fonts.gstatic.com@evil.test/a', 'data:font/woff2;base64,AA==', 'nonsense',
  ]) assert.equal(fromGoogle(url), false, url);
});

test('an address in CSS goes, however it is written', () => {
  const none = () => null;
  for (const value of [
    'url(https://evil.test/a)', 'URL( "https://evil.test/a" )', 'u\\72l(https://evil.test/a)', '\\75 \\72 \\6c (//evil.test/a)',
    'url(\\68ttps://evil.test/a)', 'url(java\\73 cript:alert(1))', 'image-set("https://evil.test/a" 1x)',
    '-webkit-image-set("a.png" 1x)', 'im\\61ge-set(url(a) 1x)', 'image("a.png")', 'cross-fade("a.png", red)',
    'image-set(var(--a) 1x)', 'src("a.png")', 'url("a.png" crossorigin(anonymous))', 'url(a b)', '"unclosed',
    'var(--a, url(https://evil.test/a))',
  ]) assert.equal(cleanValue(value, none), null, value);
  const seen = [];
  const ref = (url) => (seen.push(url), '../x.png');
  assert.equal(cleanValue('u\\72l( a.png ) no-repeat, image-set("b.png" 1x type("image/png"))', ref),
    'url("../x.png") no-repeat, image-set(url("../x.png") 1x type("image/png"))');
  assert.deepEqual(seen, ['a.png', 'b.png']);
  // Text that only looks like one is text.
  assert.equal(cleanValue('"url(a)" /* url(b) */', none), '"url(a)"  ');

  const context = { ref: none, facts: { classes: new Set(), elements: new Set(), attributes: new Set() }, drop: () => {} };
  const css = cleanSheet(
    '@import "https://evil.test/a.css"; @namespace x "y"; a { color: red; b\\61 ckground: u\\72l(c) }' +
      ' @font-face { font-family: A; src: url(d) } [title="</style><script>"] { content: "</style>" }' +
      ' .sc-placeholder { color: red } @keyframes sc-x { to { opacity: 0 } }',
    context,
  );
  assert.equal(css, 'a {\n  color: red;\n}\n[title="\\3c /style>\\3c script>"] {\n  content: "\\3c /style>";\n}\n');
  assert.equal(cleanSheet('@media (width < 600px) { a { b: c } }', context), '@media (width < 600px) {\n  a {\n    b: c;\n  }\n}\n');
  assert.equal(cleanStyle('color: red } body { background: url(a)', context), null);
  // An at-rule named with an escape is not read, and so refuses.
  assert.throws(() => cleanSheet('@\\69mport url(b);', context), /cannot be parsed/);
});

test('the second look finds what the first one should have taken', () => {
  const found = findingsIn({
    findings: ['<script>'],
    addresses: [['href of <a>', 'JavaScript:alert(1)'], ['src of <img>', 'data:text/html,x'], ['src of <img>', '../a.png']],
    css: ['a{b:u\\72l(https://evil.test)}', '@import "a";', 'a{b:image-set("x" 1x)}', 'a{b:url("../a.png");c:url(#d)}'],
  }, new Set(['../a.png']));
  for (const expected of [
    /<script>/, /href of <a>: JavaScript/, /src of <img>: data:text/, /^url\(https:\/\/evil/, /@import/, /a string in image-set/,
  ]) assert.ok(found.some((finding) => expected.test(finding)), `${expected} not in ${found.join('\n')}`);
});

test('the second look is not misled by a comment, an escape or a missing slash', () => {
  const left = (css, values = []) =>
    findingsIn({ findings: [], addresses: [], values, css: [css] }, new Set(['../a.svg', '../../f/x.woff2']))
      .filter((finding) => finding.startsWith('an address is left'));
  for (const css of [
    '.p{content:"/*"} svg{b:u(https://evil.test/p.png)} .q{content:"*/"}',
    'a{b:image-set(type("image/png") "https:evil.test/a" 1x)}',
    'a{b:x("HtTpS:evil.test")}',
    'a{b:x("\\2F\\2F evil.test")}',
    'a{b:x("\\5C\\5C evil.test\\5C p")}',
    'a{b:x("h\\9 ttps:evil.test")}',
    'a{content:"javascript:1"}',
    'a{b:x(ws:evil.test)}',
    'a{b:x("ht\ntps:/\n/evil.test")}',
    'a{b:x("https:\tevil.test")}',
    'a{b:x("/\t/evil.test")}',
    'a{b:x("https:\\2F\\2F evil.test")}',
    'a{content:"file:///etc"}',
    'a{b:x(file:x)}',
  ]) assert.ok(left(css).length > 0, css);
  // Copy, and a selector of Tailwind's `file:` variant, are not addresses.
  for (const css of [
    'a::before{content:"// "} b{content:"Data: "} c{content:"File: "} d{content:"http:"}',
    '.hover\\:file\\:mr-4:hover::file-selector-button{margin:0} .\\!file\\:p-2{padding:0}',
  ]) assert.deepEqual(left(css), [], css);
  assert.equal(left('', [['id of <p>', 'a:file:x']]).length, 1);
  assert.deepEqual(left('', [['data-x of <p>', 'Data: '], ['data-y of <p>', '// ']]), []);
  assert.equal(left('', [['title of <p>', 'see https://evil.test']]).length, 1);
  assert.equal(left('', [['title of <p>', '\\\\evil.test\\share']]).length, 1);
  assert.deepEqual(left('.file:hover, [data-x]:focus { b: url("../../f/x.woff2"); c: url(data:image/png;base64,ab//cd); d: url("../a.svg#v1.2") }'), []);
  assert.deepEqual(findingsIn({ findings: [], addresses: [['href of <a>', '../a.svg#v1.2']], css: [] }, new Set(['../a.svg'])), []);
});

test('a string is an address anywhere below a function that takes addresses', () => {
  for (const value of [
    'image-set(if(else: "https://evil.test/p.png") 1x)', 'image-set(first-valid("a.png") 1x)',
    'image-set(linear-gradient(red, "a.png") 1x)', 'image-set(("a.png") 1x)', 'image-set(x-new("a.png") 1x)',
  // With every address allowed, so only the shape refuses.
  ]) assert.equal(cleanValue(value, () => 'x.png'), null, value);
  const gradient = 'image-set(linear-gradient(rgb(0 0 0), calc(1px * 2), red) 1x type("image/png"))';
  assert.equal(cleanValue(gradient, () => null), gradient);
});

// postcss lets a string run over a line break; a browser ends it there, and the rest is rules.
const ATTACK = '.p{content:"/*"}\n[a="\n]{} svg{background:url(https://evil.test/p.png)} z{"]{color:red}\n.q{content:"*/"}\n';

test('a selector or a head that a browser would cut otherwise is refused', () => {
  const context = { ref: () => null, facts: { classes: new Set(), elements: new Set(), attributes: new Set() }, drop: () => {} };
  for (const css of [
    ATTACK, '@media screen and (x: "\n) { a { b: c } }', '@supports (background: url(a)) { a { b: c } }',
    '@font-face { src: url("a\n) }', 'a\\\n{ b: c }',
  ]) assert.throws(() => cleanSheet(css, context), /cannot be|parsed/, css);
});

test('a long run of comments does not hang the reading of an SVG', () => {
  const started = performance.now();
  assert.equal(isSvg(`${'<!---->'.repeat(28)}x`), false);
  assert.ok(performance.now() - started < 500);
  assert.equal(isSvg(`\uFEFF <?xml version="1.0"?>\n<?xml-stylesheet href="a"?><!-- a --><!DOCTYPE svg><SVG >`), true);
  assert.equal(isSvg('<!-- <svg> -->'), false);
  assert.equal(isSvg('<html><svg>'), false);
  assert.equal(isSvg('<!DOCTYPE svg [ <!-- it\'s ] > --> <!ENTITY a "]>"> ]>\n<svg>'), true);
  assert.equal(isSvg('<!DOCTYPE svg [ <!ENTITY a "x"> ]><html>'), false);
  assert.equal(isSvg('<!DOCTYPE svg [ "'), false);
});

const plugin = resolve(here, '../../plugins/playstyle');

test('no module of the plugin imports a package by its name, and it runs installed', async (t) => {
  const bare = [];
  const visit = (node, file) => {
    if (!node || typeof node.type !== 'string') return;
    const source =
      /^(ImportDeclaration|ExportNamedDeclaration|ExportAllDeclaration|ImportExpression)$/.test(node.type) ? node.source
        : node.type === 'CallExpression' && node.callee.type === 'Import' ? node.arguments[0] : null;
    if (source?.type === 'StringLiteral' && !/^(node:|\.)/.test(source.value)) bare.push(`${file}: ${source.value}`);
    for (const child of Object.values(node).flat()) if (child && typeof child === 'object') visit(child, file);
  };
  for (const file of filesIn(plugin).filter((f) => /\.m?js$/.test(f) && !f.includes('node_modules'))) {
    visit(parse(readFileSync(join(plugin, file), 'utf8'), { sourceType: 'module' }).program, file);
  }
  assert.deepEqual(bare, []);

  if (!available) return t.skip('Chromium is not available');
  const installed = join(temp(), 'plugin');
  cpSync(plugin, installed, { recursive: true, filter: (from) => !from.includes('node_modules') });
  const root = artifact({ A: page('<p>a</p>') });
  const run = (args, data) =>
    promisify(execFile)(process.execPath, [join(installed, 'scripts/save-artboard.js'), ...args], {
      env: { ...process.env, CLAUDE_PLUGIN_DATA: data },
    }).then((done) => ({ code: 0, ...done }), (error) => error);
  const repo = resolve(here, '../..');
  const usage = await run([], repo);
  assert.match(usage.stderr, /--root <dir> is required\nusage:/);
  const args = ['--root', root, '--design', temp(), 'A.dc.html=screens/a/b.html'];
  const good = await run(args, repo);
  assert.equal(good.code, 0, good.stdout + good.stderr);
  const without = await run(args, temp());
  assert.equal(without.code, 2);
  assert.match(JSON.parse(without.stdout).errors[0].message, /is not installed/);
});

test('the second look and the second reading each refuse on their own, in a page and in an SVG', async (t) => {
  if (!available) return t.skip('Chromium is not available');
  const made = await save({ A: page('<p>a</p>') });
  const html = made.read('a');
  const rect = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="4" height="4"><rect width="4" height="4"></rect></svg>');
  let count = 0;
  const leaking = (extra) => (root, options) => {
    const result = cleanSvg(root, options);
    return { ...result, svg: result.svg.replace('<rect', () => `${extra()}<rect`) };
  };
  await withPages(chromium, async (pages) => {
    const check = (text) => verify(pages.inert, text, new Map(), { width: 300, height: 200 }, 'screens/t/a.html');
    await check(html);
    await assert.rejects(check(html.replace('<p>', '<p id="https://evil.test">')), /an address is left/);
    // Copy that only reads as an address loads nothing.
    await check(html.replace('<p>', '<p title="https://evil.test" aria-label="//a.b"><input placeholder="https://tu-sitio.com" value="http://a.b">'));
    await assert.rejects(check(html.replace('<p>', '<p data-x="1">')), /changes meaning/);
    await saveSvg(pages, rect);
    for (const [extra, expected] of [
      [() => '<g id="//evil.test"></g>', /an address is left/],
      [() => `<g data-n="${count++}"></g>`, /changes meaning/],
      [() => '<image href="other.png" width="1" height="1"></image>', /asks for .*other\.png/],
    ]) await assert.rejects(saveSvg(pages, rect, { clean: leaking(extra) }), expected);
  });
});

test('a sheet of another origin is read as its bytes, and cleaned as such', async (t) => {
  if (!available) return t.skip('Chromium is not available');
  const sheets = {
    '/good.css': '.c { color: rgb(0, 128, 0) } @font-face { font-family: Cross; src: url(brand.woff2) } p { font: 30px Cross, serif }',
    '/bad.css': `p { color: red }\n${ATTACK}`,
  };
  const onPage = (loading) =>
    loading.route('https://sheets.test/**', (route) => {
      const { pathname } = new URL(route.request().url());
      return route.fulfill({
        headers: { 'access-control-allow-origin': '*' },
        contentType: pathname.endsWith('.css') ? 'text/css' : 'font/woff2',
        body: sheets[pathname] ?? woff2,
      });
    });
  const linked = (name) => page('<p class="c">Marca</p>', { head: `<link rel="stylesheet" href="https://sheets.test/${name}.css">` });
  const root = artifact({ Good: linked('good'), Bad: linked('bad') });
  const design = temp();
  const pairs = ['Good', 'Bad'].map((name) => ({ artboard: `${name}.dc.html`, target: `screens/t/${name.toLowerCase()}.html` }));
  const r = await saveArtboards(
    { root, design, pairs, allowFonts: [], replace: false, timeout: 15000 },
    chromium,
    { onPage, isFree: (url) => url.startsWith('https://sheets.test/') },
  );
  assert.deepEqual(r.errors.map((e) => e.artboard), ['Bad.dc.html']);
  assert.match(r.errors[0].message, /cannot be read as a browser reads it/);
  assert.equal(r.saved[0].different, null);
  const html = readFileSync(join(design, 'screens/t/good.html'), 'utf8');
  assert.match(html, /color: rgb\(0, 128, 0\);/);
  assert.match(html, /url\("\.\.\/\.\.\/fonts\/cross-\w{16}\.woff2"\)/);
  assert.deepEqual(r.fonts, [{ family: 'Cross', withheld: false, source: 'https://sheets.test/brand.woff2' }]);
});

test('a face that is not saved is told, unless it is a subset of one that is', async (t) => {
  if (!available) return t.skip('Chromium is not available');
  const r = await save({
    Faces: page(
      `<style>@font-face { font-family: "Marca Propia"; src: url(/_blob/brand.woff2) }
@font-face { font-family: "Marca Propia"; src: url(/_blob/brand.woff2?cjk); unicode-range: U+4E00-4E01 }
@font-face { font-family: "Marca Propia"; font-weight: 900; src: url(/_blob/brand.woff2?black) }
@font-face { font-family: Dark; src: local("Nobody Has This"), url(/_blob/brand.woff2?dark) }
p { font: 30px "Marca Propia" }</style><p>abc</p>`,
    ),
  }, { allowFonts: ['marca propia'] });
  assert.deepEqual(r.errors, []);
  assert.deepEqual(r.fonts.map((f) => [f.family, f.source, f.reason]), [
    ['Marca Propia', '/_blob/brand.woff2', undefined],
    ['Marca Propia', '/_blob/brand.woff2?black', 'never fetched'],
    ['Dark', '/_blob/brand.woff2?dark', 'never fetched'],
  ]);
  assert.match(r.read('faces'), /font-family: Dark;\n  src: local\("Nobody Has This"\);/);
  assert.doesNotMatch(r.read('faces'), /cjk|U\+4E00/);
});

test('a font inside an SVG image is withheld and told, or kept when allowed', async (t) => {
  if (!available) return t.skip('Chromium is not available');
  const image = page('<img src="/_blob/typed.svg" width="200" height="60">');
  const without = await save({ Typed: image });
  assert.deepEqual(without.errors, []);
  assert.deepEqual(without.fonts, [{ family: 'In Image', withheld: true, source: 'inside /_blob/typed.svg' }]);
  assert.equal(exitCode(without), 1);
  const svgOf = (r) => readFileSync(join(r.design, r.saved[0].files[0]), 'utf8');
  assert.doesNotMatch(svgOf(without), /data:font/);
  const allowed = await save({ Typed: image }, { allowFonts: ['in image'] });
  assert.deepEqual(allowed.errors, []);
  assert.equal(allowed.fonts[0].withheld, false);
  assert.match(svgOf(allowed), /url\("data:font\/woff2;base64,/);
  assert.equal(allowed.saved[0].different, null);
});

test('a withheld font that had a local() name beside it does not refuse the artboard', async (t) => {
  if (!available) return t.skip('Chromium is not available');
  const r = await save({
    Local: page('<style>@font-face { font-family: Brand; src: local("Nobody Has This"), url(/_blob/brand.woff2) } p { font: 40px Brand, serif }</style><p class="hover:file:mr-4">Marca 123</p>'),
  });
  assert.deepEqual(r.errors, []);
  assert.deepEqual(r.fonts, [{ family: 'Brand', withheld: true, source: '/_blob/brand.woff2' }]);
  assert.doesNotMatch(r.read('local'), /@font-face/);
});

// As Illustrator saves a logo: namespaces named by entities, and a <switch> whose first choice is
// its own data.
const ILLUSTRATOR = `<?xml version="1.0" encoding="utf-8"?>
<!-- Generator: Adobe Illustrator 27.0.0, SVG Export Plug-In . SVG Version: 6.00 Build 0)  -->
<!DOCTYPE svg PUBLIC "-//W3C//DTD SVG 1.1//EN" "http://www.w3.org/Graphics/SVG/1.1/DTD/svg11.dtd" [
	<!ENTITY ns_extend "http://ns.adobe.com/Extensibility/1.0/">
	<!ENTITY ns_ai "http://ns.adobe.com/AdobeIllustrator/10.0/">
	<!ENTITY ns_svg "http://www.w3.org/2000/svg">
	<!ENTITY ns_xlink "http://www.w3.org/1999/xlink">
]>
<svg version="1.1" id="Layer_1" xmlns:x="&ns_extend;" xmlns:i="&ns_ai;" xmlns="&ns_svg;" xmlns:xlink="&ns_xlink;"
	 x="0px" y="0px" width="60px" height="60px" viewBox="0 0 60 60" style="enable-background:new 0 0 60 60;" xml:space="preserve">
<switch>
	<foreignObject requiredExtensions="&ns_ai;" x="0" y="0" width="1" height="1">
		<i:pgfRef xlink:href="#adobe_illustrator_pgf"></i:pgfRef>
	</foreignObject>
	<g i:extraneous="self"><circle fill="#CC0000" cx="30" cy="30" r="28"/></g>
</switch>
<i:pgf id="adobe_illustrator_pgf">eJzsvWmT</i:pgf>
</svg>`;
const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0]).toString('base64');

test('a logo as Illustrator writes it is saved and still drawn', async (t) => {
  if (!available) return t.skip('Chromium is not available');
  const r = await save({ Logo: page('<img src="/_blob/ai.svg"><img src="/_blob/photo.jpg" width="20" height="20">') });
  assert.deepEqual(r.errors, []);
  assert.equal(r.saved[0].different, null);
  // A PNG under a .jpg name is saved as the PNG it is.
  const [logo, photo] = [/ai-\w{16}\.svg$/, /photo-\w{16}\.png$/].map((p) => r.saved[0].files.find((f) => p.test(f)));
  assert.ok(photo, r.saved[0].files.join());
  assert.match(readFileSync(join(r.design, logo), 'utf8'), /<switch>\s*<g><circle fill="#CC0000"/);
});

test('an SVG with a jpg data address is read, a lying one refused, and an entity bomb ends', async (t) => {
  if (!available) return t.skip('Chromium is not available');
  const svg = (body, head = '') => Buffer.from(`${head}<svg xmlns="http://www.w3.org/2000/svg" width="9" height="9">${body}</svg>`);
  const bomb = `<!DOCTYPE svg [<!ENTITY a0 "${'a'.repeat(100)}">${Array.from({ length: 9 }, (_, i) => `<!ENTITY a${i + 1} "${`&a${i};`.repeat(10)}">`).join('')}]>`;
  await withPages(chromium, async (pages) => {
    const saved = await saveSvg(pages, svg(`<image href="data:image/jpg;base64,${JPEG}" width="9" height="9"/>`));
    assert.match(saved.toString(), /href="data:image\/jpeg;base64,/);
    const html = Buffer.from('<html></html>').toString('base64');
    await assert.rejects(saveSvg(pages, svg(`<image href="data:image/png;base64,${html}"/>`)), /bytes are not what its type says/);
    const started = performance.now();
    await assert.rejects(saveSvg(pages, svg('<text>&a9;</text>', bomb)), /cannot be parsed/);
    assert.ok(performance.now() - started < 5000);
  });
});

test('a font or an image that is there with other bytes is not written over', async (t) => {
  if (!available) return t.skip('Chromium is not available');
  const r = await save({ Font: FONT }, { allowFonts: ['Marca Propia'] });
  const [font] = r.saved[0].files;
  writeFileSync(join(r.design, font), 'mine');
  writeFileSync(join(r.design, 'screens/t/font.html'), 'approved');
  const again = await saveArtboards({ ...r.options, replace: true }, chromium);
  assert.match(again.errors[0].message, new RegExp(`${font} is already there with other bytes`));
  assert.equal(readFileSync(join(r.design, font), 'utf8'), 'mine');
  assert.equal(r.read('font'), 'approved');
});

test('pictures that cannot be copied refuse before anything is written', async (t) => {
  if (!available) return t.skip('Chromium is not available');
  const copy = fs.copyFileSync;
  t.mock.method(fs, 'copyFileSync', (from, to) => {
    if (to.endsWith('.saved.png')) throw new Error('no room');
    copy(from, to);
  });
  syncBuiltinESMExports();
  try {
    const r = await save({ A: page('<p>a</p>') }, { shots: temp() });
    assert.match(r.errors[0].message, /no room/);
    assert.deepEqual(readdirSync(r.design), []);
  } finally {
    t.mock.restoreAll();
    syncBuiltinESMExports();
  }
});

test('a few pixels that differ are counted, and not told as a difference', async (t) => {
  if (!available) return t.skip('Chromium is not available');
  const r = await save({
    Dot: page('<p>texto</p><div id="s" style="width: 2px; height: 2px; overflow: hidden"><div style="height: 2px"></div><div style="height: 2px; background: red"></div></div>', {
      logic: "document.getElementById('s').scrollTop = 2;",
    }),
  });
  assert.deepEqual([r.saved[0].different, r.saved[0].noise], [null, 4]);
});

// Everything hostile an artboard can carry and still come out whole. Nothing here may be asked
// for while it renders, or it would not.
const HOSTILE = page(
  `<style>
.none { background: url(https://evil.test/a.png) }
.none2 { background: u\\72l("https://evil.test/b.png"); --x: url(javascript:alert(1)); --y: \\75rl(https://evil.test/c) }
a:hover { cursor: url(https://evil.test/d.cur), pointer }
@media print { body { background-image: image-set("https://evil.test/e.png" 1x) } }
@font-face { font-family: Never; src: url(https://evil.test/f.woff2) }
</style>
<div style="padding: 10px; --z: url(https://evil.test/g.png)" data-leak="javascript:alert(1)" srcdoc="<script>window.hit=1</script>" onclick="window.hit=1" ONMOUSEOVER="window.hit=1">
<p title="</noscript><img src=x onerror=window.hit=1>">texto &amp; &lt;script&gt;window.hit=1&lt;/script&gt;</p>
<a href="javascript:window.hit=1">uno</a>
<a href="&#x6A;AvA&#x09;ScRiPt&#x3A;window.hit=1">dos</a>
<a href="  &#x01;javascript:window.hit=1">tres</a>
<a href="data:text/html,<script>window.hit=1</script>" ping="https://evil.test/ping" target="_top">cuatro</a>
<a href="https://evil.test/go" download>cinco</a>
<form action="javascript:window.hit=1"><button formaction="https://evil.test/post">enviar</button><input type="submit" formaction="javascript:window.hit=1"></form>
<noscript><a href="javascript:window.hit=1">sin</a></noscript>
<template><img src="https://evil.test/t.png" onerror="window.hit=1"></template>
<!-- <script>window.hit=1</script> -->
<img src="/_blob/dot.png" srcset="/_blob/dot.png 1x, https://evil.test/2x.png 2x" onload="window.hit=1" width="20" height="20">
<svg width="60" height="20" onload="window.hit=1" xmlns:xlink="http://www.w3.org/1999/xlink">
<script>window.hit=1</script>
<style>.s { fill: url(https://evil.test/h.svg#a) }</style>
<a xlink:href="javascript:window.hit=1"><rect width="20" height="20" fill="url(#g)"></rect></a>
<linearGradient id="g" href="https://evil.test/j.svg#a"></linearGradient>
<set attributeName="href" to="javascript:window.hit=1"></set>
<animate attributeName="xlink:href" values="javascript:window.hit=1"></animate>
<animate attributeName="opacity" values="url(https://evil.test/k)" dur="1s"></animate>
<foreignObject width="20" height="20"><div onclick="window.hit=1">f</div></foreignObject>
</svg>
<math><mi>x</mi></math>
</div>`,
  {
    head: '<meta http-equiv="refresh" content="99999;url=https://evil.test/r"><link rel="canonical" href="https://evil.test/l">',
    logic: `const base = document.createElement('base'); base.href = 'https://evil.test/base/'; document.body.append(base);
      const meta = document.createElement('meta'); meta.httpEquiv = 'refresh'; meta.content = '99999;url=javascript:1'; document.body.append(meta);
      const late = document.createElement('script'); late.textContent = 'window.ran = 1'; document.body.append(late);
      document.querySelector('p').setAttribute('on' + 'focus', 'window.hit=1');
      const sheet = document.querySelector('style').sheet;
      sheet.insertRule('[title="</style><script>window.hit=1</scr' + 'ipt>"] { color: red }', 0);
      sheet.insertRule('.none3::after { content: "</style><img src=x onerror=window.hit=1>" }', 0);`,
  },
);

describe('a hostile artboard', () => {
  let made;
  let html = '';
  before(async () => {
    if (!available) return;
    made = await save({ Hostile: HOSTILE });
    assert.deepEqual(made.errors, []);
    html = made.read('hostile');
  });

  for (const [left, pattern] of [
    ['a script element', /<script[\s>]/i],
    ['an on* handler', /<[^>]*\son[a-z]+=/i],
    ['a javascript: or data:text/html address', /(href|src|action|to|values)\s*=\s*"[^"]*(javascript|data:text)/i],
    ['a navigation address', /href="(?!#)/i],
    ['a form target', /\s(action|formaction|ping|target|download)=/i],
    ['srcdoc or srcset', /\ssrc(doc|set)=/i],
    ['a base, link or http-equiv', /<(base|link)\b|http-equiv/i],
    ['a frame or a plugin', /<(iframe|frame|object|embed)\b/i],
    ['a noscript or a template', /<(noscript|template)\b/i],
    ['a comment', /<!--/],
    ['a remote address in CSS', /(url\(|image-set\()[^)]*evil/i],
    ['a remote address at all', /evil\.test/i],
    ['the end of the sheet inside a string', /<\/style>[\s\S]*<\/style>/i],
    ['an animation of an address', /attributeName="(xlink:)?href"/],
    ["the runtime's marks", /data-dc-|data-sc-|sc-placeholder/],
  ]) {
    test(`has no ${left} left`, (t) => {
      if (!available) return t.skip('Chromium is not available');
      // A handler's name inside a value or a string is text.
      const searched = left === 'an on* handler' ? html.replace(/="[^"]*"/g, '=""').replace(/<style>[\s\S]*<\/style>/, '') : html;
      assert.doesNotMatch(searched, pattern, `left in the saved file: ${left}`);
    });
  }

  test('keeps what is only text, and counts what went', (t) => {
    if (!available) return t.skip('Chromium is not available');
    assert.match(html, /texto &amp; &lt;script&gt;/);
    assert.match(html, /<html lang="es-AR">/);
    assert.match(html, /<title>Una pantalla<\/title>\n<meta name="playstyle:size" content="300x200">/);
    assert.match(html, /<a href="#">uno<\/a>/);
    const { removed, different } = made.saved[0];
    assert.equal(different, null);
    for (const kind of ['script', 'handler', 'address', 'attribute', 'comment', 'element', 'css', 'animation']) {
      assert.ok(removed[kind] > 0, kind);
    }
  });

  test('opened with JavaScript on, runs nothing and asks only for its own files', async (t) => {
    if (!available) return t.skip('Chromium is not available');
    const browser = await chromium.launch();
    try {
      const opened = await browser.newPage();
      const asked = [];
      opened.on('request', (request) => asked.push(request.url()));
      opened.on('dialog', (dialog) => asked.push(`dialog ${dialog.message()}`));
      const url = pathToFileURL(join(made.design, 'screens/t/hostile.html')).href;
      await opened.goto(url);
      await opened.hover('text=uno');
      for (const text of ['uno', 'dos', 'tres', 'cuatro', 'cinco']) await opened.click(`text=${text}`);
      await opened.evaluate(() => document.fonts.ready);
      assert.equal(await opened.evaluate(() => window.hit ?? window.ran ?? null), null);
      const own = pathToFileURL(made.design).href;
      assert.deepEqual(asked.filter((a) => !a.startsWith(`${own}/`)), []);
      assert.equal(opened.url().split('#')[0], url);
    } finally {
      await browser.close();
    }
  });
});

test('what cannot be kept refuses the artboard, names it and writes nothing', async (t) => {
  if (!available) return t.skip('Chromium is not available');
  const shadow = (mode) => ({ logic: `document.querySelector('#h').attachShadow({ mode: '${mode}' }).innerHTML = '<b>s</b>';` });
  const cases = {
    Canvas: [page('<p>a</p><canvas></canvas>'), /<canvas> draws/],
    Video: [page('<p>a</p><video></video>'), /<video> draws/],
    Frame: [page('<p>a</p><iframe srcdoc="<b>x</b>"></iframe>'), /<iframe> draws/],
    Object: [page('<p>a</p><object></object>'), /<object> draws/],
    Embed: [page('<p>a</p><embed>'), /<embed> draws/],
    Marquee: [page('<p>a</p><marquee>m</marquee>'), /<marquee> draws/],
    Open: [page('<p>a</p><div id="h"></div>', shadow('open')), /<div> has a shadow root/],
    Closed: [page('<p>a</p><div id="h"></div>', shadow('closed')), /<div> has a shadow root/],
    Use: [page('<p>a</p><svg><use href="./canvas.json#x"></use></svg>'), /<use> draws from another file/],
    Liar: [page('<p>a</p><img src="/_blob/liar.jpg">'), /image not loaded: \/_blob\/liar\.jpg/],
    Mask: [page('<p style="mask-image: url(/_blob/logo.svg)">a</p>'), /SVG mask cannot be kept/],
    Named: [page('<p id="https://evil.test">a</p>'), /an address is left in the id of <p>/],
    Inside: [page('<img src="/_blob/url.svg">'), /SVG image cannot be cleaned: an address is left/],
    Twice: [page('<p id="p">a</p>', { logic: "document.getElementById('p').append(document.createElement('div'));" }), /changes meaning when parsed again/],
    Outside: [page('<p>a</p>', { logic: "const d = document.createElement('div'); d.textContent = 'x'; document.documentElement.append(d);" }), /outside <body>/],
  };
  const r = await save(Object.fromEntries(Object.entries(cases).map(([name, [html]]) => [name, html])));
  assert.deepEqual(r.saved, []);
  for (const [name, [, expected]] of Object.entries(cases)) {
    assert.match(r.errors.find((e) => e.artboard === `${name}.dc.html`)?.message ?? 'saved', expected, name);
  }
  assert.deepEqual(readdirSync(r.design), []);
  assert.equal(exitCode(r), 2);
});

test('a page that tampers with its own prototypes is read all the same', async (t) => {
  if (!available) return t.skip('Chromium is not available');
  const r = await save({
    Tamper: page('<p class="c" onclick="x()">verdad</p><input value="v">', {
      logic: `const lie = () => '<script>window.hit=1</scr' + 'ipt>';
        Element.prototype.getAttribute = lie;
        Object.defineProperty(Node.prototype, 'childNodes', { get: () => [] });
        Object.defineProperty(Element.prototype, 'attributes', { get: () => [{ name: 'onload', value: 'x' }] });
        Object.defineProperty(Element.prototype, 'outerHTML', { get: lie });
        Object.defineProperty(HTMLInputElement.prototype, 'value', { get: lie });`,
    }),
  });
  assert.deepEqual(r.errors, []);
  assert.match(r.read('tamper'), /<p class="c">verdad<\/p>/);
  assert.match(r.read('tamper'), /<input value="v">/);
  assert.doesNotMatch(r.read('tamper'), /script|onload/);
});

const STATE = page(
  `<style>details > p { margin: 0 } [data-on="1"] { color: blue }</style>
<input id="t"><input id="c" type="checkbox"><input id="r" type="radio" checked><textarea id="a">antes</textarea>
<select id="s"><option selected>uno</option><option>dos</option></select>
<details id="d"><summary>mas</summary><p data-on="1" data-off="2">dentro</p></details>`,
  {
    logic: `const at = (id) => document.getElementById(id);
      at('t').value = 'escrito'; at('c').checked = true; at('r').checked = false;
      at('a').value = '\\nsegunda'; at('s').selectedIndex = 1; at('d').open = true;`,
  },
);

test('the state of a form is kept, and a data attribute only when a selector reads it', async (t) => {
  if (!available) return t.skip('Chromium is not available');
  const r = await save({ State: STATE }, { shots: temp() });
  assert.deepEqual(r.errors, []);
  assert.equal(r.saved[0].different, null);
  assert.equal(exitCode(r), 0);
  const html = r.read('state');
  assert.match(html, /<input id="t" value="escrito">/);
  assert.match(html, /<input id="c" type="checkbox" checked="">/);
  assert.match(html, /<input id="r" type="radio">/);
  assert.match(html, /<textarea id="a">\n\nsegunda<\/textarea>/);
  assert.match(html, /<option>uno<\/option>\s*<option selected="">dos<\/option>/);
  assert.match(html, /<details id="d" open="">/);
  assert.match(html, /<p data-on="1">/);
  const { canvas, saved } = r.saved[0].shots;
  assert.ok(existsSync(canvas) && existsSync(saved));

  // The same input gives the same bytes; without --replace nothing is written over.
  const again = await saveArtboards({ ...r.options, shots: undefined }, chromium);
  assert.match(again.errors[0].message, /already there/);
  writeFileSync(join(r.design, 'screens/t/state.html'), 'old');
  const replaced = await saveArtboards({ ...r.options, replace: true, shots: undefined }, chromium);
  assert.deepEqual(replaced.errors, []);
  assert.equal(r.read('state'), html);
  assert.deepEqual(filesIn(r.design), ['screens/t/state.html']);
});

const FONT = page('<style>@font-face { font-family: "Marca Propia"; src: url(/_blob/brand.woff2) format("woff2") } p { font: 40px "Marca Propia", serif }</style><p>Marca 123</p>');

test('a font of unknown licence is withheld, listed, and reported as a difference', async (t) => {
  if (!available) return t.skip('Chromium is not available');
  const r = await save({ Font: FONT });
  assert.deepEqual(r.errors, []);
  assert.deepEqual(r.fonts, [{ family: 'Marca Propia', withheld: true, source: '/_blob/brand.woff2' }]);
  assert.doesNotMatch(r.read('font'), /@font-face/);
  assert.equal(existsSync(join(r.design, 'fonts')), false);
  const { different } = r.saved[0];
  assert.ok(different.pixels > 8 && different.ratio > 0 && different.box.width > 0);
  assert.equal(exitCode(r), 1);
});

test('an allowed font is saved once for the artboards that share it, and so is an image', async (t) => {
  if (!available) return t.skip('Chromium is not available');
  const images = page(
    `<style>.b { width: 40px; height: 40px; background: url(/_blob/dot.png) } .m { width: 20px; height: 20px; background: red; mask-image: url(/_blob/dot.png) }</style>
<img src="/_blob/dot.png" width="30" height="30"><img src="/_blob/logo.svg"><div class="b"></div><div class="m"></div>
<svg width="20" height="20"><image href="/_blob/dot.png" width="20" height="20"></image></svg>`,
  );
  const r = await save({ One: FONT, Two: FONT, Images: images }, { allowFonts: ['marca propia'] });
  assert.deepEqual(r.errors, []);
  assert.deepEqual(r.saved.map((s) => s.different), [null, null, null]);
  const files = filesIn(r.design).filter((file) => !file.startsWith('screens/'));
  assert.equal(files.length, 3, files.join());
  const [logo, dot, font] = [/logo-\w{16}\.svg$/, /dot-\w{16}\.png$/, /marca-propia-\w{16}\.woff2$/].map((p) => files.find((f) => p.test(f)));
  assert.deepEqual(r.saved[0].files, [font]);
  assert.deepEqual(r.saved[1].files, [font]);
  assert.deepEqual(r.saved[2].files, [dot, logo]);
  assert.match(r.read('one'), new RegExp(`url\\("\\.\\./\\.\\./${font}"\\)`));
  assert.match(r.read('images'), /mask-image: url\("data:image\/png;base64,/);
  const svg = readFileSync(join(r.design, logo), 'utf8');
  assert.match(svg, /<rect width="10" height="10">/);
  assert.doesNotMatch(svg, /script|onload|evil|javascript|<!--|<\?/i, 'left in the saved SVG');
  assert.match(svg, /<style media="print">/);
});

test('a sheet imported, adopted or under a media query is kept', async (t) => {
  if (!available) return t.skip('Chromium is not available');
  const r = await save({
    Sheets: page(
      `<style>@import url("/_blob/extra.css") screen;</style><style media="print">p { display: none }</style>
<style>@import url("/_blob/extra.css?grid") supports(display: grid);</style>
<style>@keyframes sc-mine { from { opacity: .5 } to { opacity: .5 } } .b { animation: sc-mine 1s both }</style>
<p class="a">uno</p><p class="b">dos</p><picture><source srcset="/_blob/dot.png" media="(min-width: 1px)"><img src="/_blob/logo.svg" width="20" height="20"></picture>`,
      {
        logic: `const sheet = new CSSStyleSheet(); sheet.replaceSync('.b { font-size: 30px }'); document.adoptedStyleSheets = [sheet];`,
      },
    ),
  });
  assert.deepEqual(r.errors, []);
  assert.equal(r.saved[0].different, null);
  const html = r.read('sheets');
  assert.match(html, /@media screen \{\n  \.a \{\n    color: rgb\(200, 0, 0\);/);
  assert.match(html, /@supports \(display: grid\) \{/);
  assert.match(html, /@keyframes sc-mine \{/);
  assert.match(html, /\.b \{\n  font-size: 30px;/);
  assert.match(html, /@media print \{\n  p \{/);
  assert.match(html, /<picture><img src="\.\.\/\.\.\/assets\/images\/dot-\w{16}\.png"/);
});

test('a write that fails leaves the folder as it was', async (t) => {
  if (!available) return t.skip('Chromium is not available');
  const rename = fs.renameSync;
  t.mock.method(fs, 'renameSync', (from, to) => {
    if (to.endsWith('.html')) throw new Error('disk full');
    rename(from, to);
  });
  syncBuiltinESMExports();
  try {
    const r = await save({ Font: FONT }, { allowFonts: ['Marca Propia'] });
    assert.match(r.errors[0].message, /disk full/);
    assert.deepEqual(readdirSync(r.design), []);
  } finally {
    t.mock.restoreAll();
    syncBuiltinESMExports();
  }
});

test('a free font needs no permission', async (t) => {
  if (!available) return t.skip('Chromium is not available');
  const r = await save({ Font: FONT }, { isFree: (url) => url.endsWith('/_blob/brand.woff2') });
  assert.equal(r.fonts[0].withheld, false);
  assert.equal(r.saved[0].different, null);
});

test('a picture that differs is reported', async (t) => {
  if (!available) return t.skip('Chromium is not available');
  const r = await save({
    Scrolled: page('<div id="s" style="height: 60px; overflow: auto"><p>uno</p><p>dos</p><p>tres</p><p>cuatro</p></div>', {
      logic: "document.getElementById('s').scrollTop = 60;",
    }),
  });
  assert.ok(r.saved[0].different.pixels > 8);
});

test('a difference that is not there when the pictures are taken again is not reported', async (t) => {
  if (!available) return t.skip('Chromium is not available');
  const root = artifact({
    Once: page('<div id="s" style="height: 60px; overflow: auto"><p>uno</p><p>dos</p><p>tres</p><p>cuatro</p></div>', {
      logic: "if (window.once) document.getElementById('s').scrollTop = 60;",
    }),
  });
  const pairs = [{ artboard: 'Once.dc.html', target: 'screens/t/once.html' }];
  // Only the page that is read gets it, so only the first picture is scrolled.
  const onPage = (loading) => loading.addInitScript(() => { window.once = true; });
  const r = await saveArtboards({ root, design: temp(), pairs, allowFonts: [], replace: false, timeout: 15000 }, chromium, { onPage });
  assert.deepEqual(r.errors, []);
  assert.equal(r.saved[0].different, null);
});

test('a link does not take a file out of the design folder', async (t) => {
  if (!available) return t.skip('Chromium is not available');
  const outside = temp();
  writeFileSync(join(outside, 'kept'), 'kept');
  for (const [at, to, artboard] of [
    ['screens', outside, page('<p>a</p>')],
    ['screens/t', outside, page('<p>a</p>')],
    ['screens/t/a.html', join(outside, 'kept'), page('<p>a</p>')],
    ['screens/t/a.html', join(outside, 'none'), page('<p>a</p>')],
    ['fonts', outside, FONT],
  ]) {
    const design = temp();
    mkdirSync(join(design, dirname(at)), { recursive: true });
    symlinkSync(to, join(design, at));
    const r = await save({ A: artboard }, { design, replace: true, allowFonts: ['Marca Propia'] });
    assert.match(r.errors[0]?.message ?? 'saved', /symbolic link/, at);
    assert.deepEqual(filesIn(outside), ['kept'], at);
    assert.equal(readFileSync(join(outside, 'kept'), 'utf8'), 'kept');
    assert.equal(existsSync(join(design, 'screens/t/a.html')) && at === 'fonts', false, at);
  }
});

test('the CLI says what was saved, and exits 2 on a usage error or a refusal', async (t) => {
  if (!available) return t.skip('Chromium is not available');
  const run = (args) =>
    promisify(execFile)(process.execPath, [script, ...args]).then(
      (done) => ({ code: 0, ...done }),
      (error) => error,
    );
  const root = artifact({ A: page('<p>a</p>'), B: page('<p>b</p><canvas></canvas>') });
  const base = ['--root', root, '--design', temp()];
  const good = await run([...base, 'A.dc.html=pieces/post/square.html']);
  assert.equal(good.code, 0);
  assert.equal(JSON.parse(good.stdout).saved.length, 1);
  const bad = await run([...base, 'B.dc.html=pieces/post/story.html']);
  assert.equal(bad.code, 2);
  assert.match(JSON.parse(bad.stdout).errors[0].message, /<canvas>/);
  assert.equal((await run([...base, 'A.dc.html=../a.html'])).code, 2);
});
