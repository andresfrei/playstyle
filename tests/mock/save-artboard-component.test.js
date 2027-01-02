// A component drawn on a canvas, saved by save-artboard.js as the repository keeps it: its block of
// components.css and one HTML that links the two shared sheets. No script and no remote address
// reaches either file.
import { before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import fs, {
  cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, symlinkSync, writeFileSync,
} from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { findBlocks, kebab, ownerOf } from '../../plugins/playstyle/mock/blocks.js';
import { cleanBlock } from '../../plugins/playstyle/mock/clean.js';
import { cleanSheet, cleanValue } from '../../plugins/playstyle/mock/clean-css.js';
import { placeBlock, readRepository } from '../../plugins/playstyle/mock/component.js';
import { verify, verifyBlock, withPages } from '../../plugins/playstyle/mock/save.js';
import { parseArgs, saveArtboards, UsageError } from '../../plugins/playstyle/scripts/save-artboard.js';

const here = dirname(fileURLToPath(import.meta.url));
const runtime = resolve(here, '../fixtures/mock/render/dc-runtime.js');
const CANVAS = readFileSync(resolve(here, '../fixtures/mock/save/canvas-components.css'), 'utf8');
const woff2 = readFileSync(resolve(here, '../fixtures/design/fonts/barlow-condensed-latin-600-normal.woff2'));
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGP4z8DwHwAFAAH/iZk9HQAAAABJRU5ErkJggg==',
  'base64',
);
const TOKENS = ':root { --primary: rgb(0, 0, 200); }\n[data-theme="dark"] { --primary: rgb(100, 100, 255); }\n';
const LINKS = '<link rel="stylesheet" href="./tokens.css"><link rel="stylesheet" href="./components.css">';
const BUTTON = '<button class="boton">Guardar</button>';
const DIALOG = '<div class="dialog" role="dialog" aria-label="Borrar"><button class="boton">Si</button></div>';

const temp = () => mkdtempSync(join(tmpdir(), 'playstyle-save-component-'));

let available = false;
before(async () => {
  const browser = await chromium.launch().catch(() => undefined);
  available = browser !== undefined;
  await browser?.close();
});

const page = (body, { head = LINKS, root = '' } = {}) =>
  `<!doctype html><html lang="es"${root}><head><meta charset="utf-8"><title>Botón</title><script src="./support.js"></script>${head}</head><body><x-dc>${body}</x-dc>
<script type="text/x-dc" data-dc-script data-props='{"$preview":{"width":300,"height":200}}'>
class Component extends DCLogic { renderVals(){ return {}; } }
</script></body></html>`;

// A canvas and a design folder. `artboards` are [target, html], saved in that order; `design` is
// the files the folder has before, null for one it must not have.
async function save(artboards, { canvas = CANVAS, tokens = TOKENS, design = {}, folder, replace = false, onPage, shots } = {}) {
  const root = temp();
  for (const dir of ['project', 'artifact-type', '_blob']) mkdirSync(join(root, dir), { recursive: true });
  cpSync(runtime, join(root, 'artifact-type/dc-runtime.js'));
  writeFileSync(join(root, '_blob/dot.png'), PNG);
  writeFileSync(join(root, '_blob/brand.woff2'), woff2);
  writeFileSync(join(root, 'project/canvas.json'), '{"boards":{}}');
  writeFileSync(join(root, 'project/tokens.css'), TOKENS);
  writeFileSync(join(root, 'project/components.css'), canvas);
  const pairs = artboards.map(([target, html], i) => {
    writeFileSync(join(root, `project/A${i}.dc.html`), html);
    return { artboard: `A${i}.dc.html`, target };
  });
  const out = folder ?? temp();
  for (const [rel, text] of Object.entries({ 'tokens.css': tokens, ...design })) {
    if (text === null) continue;
    mkdirSync(dirname(join(out, rel)), { recursive: true });
    writeFileSync(join(out, rel), text);
  }
  const result = await saveArtboards({ root, design: out, pairs, shots, allowFonts: [], replace, timeout: 15000 }, chromium, { onPage });
  const read = (rel) => readFileSync(join(out, rel), 'utf8');
  return { ...result, design: out, read };
}

const button = (body = BUTTON, options) => ['components/boton.html', page(body, options)];
const dialog = (body = DIALOG) => ['components/dialog.html', page(body)];
const files = (folder) =>
  readdirSync(folder, { recursive: true, withFileTypes: true })
    .filter((entry) => !entry.isDirectory())
    .map((entry) => join(entry.parentPath, entry.name).slice(folder.length + 1))
    .sort();
const messages = (r) => r.errors.map((e) => e.message).join('\n');

test('a target in components/ is one level, in kebab-case, and two may go in one run', () => {
  const root = temp();
  const base = ['--root', root, '--design', root];
  const { pairs } = parseArgs([...base, 'A.dc.html=components/button.html', 'B.dc.html=components/date-field.html']);
  assert.deepEqual(pairs.map((p) => p.target), ['components/button.html', 'components/date-field.html']);
  for (const target of ['components/a/b.html', 'components/A.html', 'components/a_b.html', 'components.css', 'components/.html', 'screens/a.html']) {
    assert.throws(() => parseArgs([...base, `A.dc.html=${target}`]), UsageError, target);
  }
});

test('a block opens at a comment whose name its rules use as a class', () => {
  assert.equal(kebab('Botón primario'), 'boton-primario');
  const css = `/* Intro */
/* Botón */
.boton { a: 1 }
/* Sizes */
.boton-sm { a: 2 }
/* Dialog */
@media print { @supports (a: b) { .dialog:hover .x { a: 3 } } }
/* Card */
.card-title { a: 4 }
[data-x=".card"] { content: ".card" }
`;
  const { blocks } = findBlocks(css);
  assert.deepEqual([...blocks.keys()], ['boton', 'dialog']);
  assert.match(blocks.get('boton').text, /^\/\* Botón \*\/[\s\S]*a: 2 \}$/);
  assert.match(blocks.get('dialog').text, /\.card-title[\s\S]*content: "\.card" \}$/);
  assert.throws(() => findBlocks('/* A */\n.a{}\n/* a */\n.a{}'), /two blocks are named a/);
  assert.equal(ownerOf('button-panel-x', ['button', 'button-panel']), 'button-panel');
  assert.equal(ownerOf('button-icon', ['button', 'button-panel']), 'button');
  assert.equal(ownerOf('buttons', ['button']), null);
});

test('only the block is written over, and every other byte stays', () => {
  const before = '\ufeff/* mine */\r\n:root{x:1}\r\n\r\n/* Boton */\r\n.boton{a:1}\r\n\r\n\r\n/* Card */\r\n.card{ b : 2 }   \r\n';
  const repository = readRepository(Buffer.from(before));
  const written = '/* Botón */\n.boton {\n  a: 2;\n}';
  const replaced = placeBlock(repository, 'boton', written);
  assert.equal(replaced.block, 'replaced');
  assert.equal(replaced.css.toString(), before.replace('/* Boton */\r\n.boton{a:1}', written.replace(/\n/g, '\r\n')));
  // The same rules written by hand are the same block, and nothing is touched.
  const same = placeBlock(repository, 'boton', '/* Botón */\n.boton {\n  a: 1;\n}');
  assert.deepEqual([same.block, same.css.toString()], ['same', before]);
  const added = placeBlock(repository, 'tag', '/* Tag */\n.tag {\n}');
  assert.deepEqual([added.block, added.css.toString()], ['added', `${before}\r\n/* Tag */\r\n.tag {\r\n}\r\n`]);
  assert.equal(placeBlock(readRepository(null), 'tag', '/* Tag */\n.tag {\n}').css.toString(), '/* Tag */\n.tag {\n}\n');
  assert.equal(placeBlock(readRepository(Buffer.from('a{}')), 'tag', '/* Tag */\n.tag{}').css.toString(), 'a{}\n\n/* Tag */\n.tag{}\n');
  // A repository's block that holds what the cleaner drops is never taken for the same.
  const remote = readRepository(Buffer.from('/* Boton */\n.boton{a:1}\n@import "https://evil.test/a.css";'));
  assert.equal(placeBlock(remote, 'boton', '/* Botón */\n.boton {\n  a: 1;\n}').block, 'replaced');

  assert.throws(() => placeBlock(readRepository(Buffer.from('.tag:hover{}')), 'tag', '/* Tag */\n.tag{}'), /already uses the class \.tag/);
  assert.throws(() => placeBlock(readRepository(Buffer.from('@import "a.css"')), 'tag', '/* Tag */\n.tag{}'), /without changing/);
  assert.throws(() => readRepository(Buffer.from('.a {')), /components\.css: .*cannot be parsed/);
  assert.throws(() => readRepository(Buffer.from([0x2f, 0x2a, 0xff, 0x2a, 0x2f])), /not UTF-8/);
});

test('a first save writes the block and the page that links the two sheets', async (t) => {
  if (!available) return t.skip('Chromium is not available');
  const r = await save([button(`<style>.sheet { padding: 20px; }</style><div class="sheet">${BUTTON}</div>`)]);
  assert.deepEqual(r.errors, []);
  const [saved] = r.saved;
  assert.deepEqual(saved.component, { name: 'boton', block: 'added' });
  assert.deepEqual([saved.different, saved.warnings, saved.files], [null, [], []]);
  assert.deepEqual(files(r.design), ['components.css', 'components/boton.html', 'tokens.css']);
  const css = r.read('components.css');
  assert.match(css, /^\/\* Botón \*\/\n\.boton \{\n {2}display: inline-block;/);
  assert.match(css, /@media \(min-width: 100px\) \{\n {2}\.boton-secondary/);
  assert.doesNotMatch(css, /dialog|A note/);
  const html = r.read('components/boton.html');
  assert.match(
    html,
    /<meta name="playstyle:size" content="300x200">\n<link rel="stylesheet" href="\.\.\/tokens\.css">\n<link rel="stylesheet" href="\.\.\/components\.css">\n<style>\n\.sheet \{\n {2}padding: 20px;\n\}\n<\/style>/,
  );
  assert.equal(r.read('tokens.css'), TOKENS);
});

test('a save that cannot be a component of the repository is refused, and writes nothing', async (t) => {
  if (!available) return t.skip('Chromium is not available');
  const cases = [
    [await save([button()], { tokens: null }), /has no tokens\.css/],
    [await save([button(BUTTON, { head: '<link rel="stylesheet" href="./tokens.css">' })]), /does not link the canvas's components\.css/],
    [await save([['components/card.html', page(BUTTON)]]), /has no block for card/],
    [await save([button()], { canvas: `${CANVAS}\n/* Boton */\n.boton{}` }), /two blocks are named boton/],
    [await save([button()], { design: { 'components.css': '.boton:hover { color: red; }\n' } }), /already uses the class \.boton/, '.boton:hover { color: red; }\n'],
    [await save([button()], { design: { 'components.css': '.x {' } }), /cannot be parsed/, '.x {'],
  ];
  for (const [r, expected, sheet] of cases) {
    assert.match(messages(r), expected);
    assert.deepEqual(r.saved, []);
    const there = expected.source.includes('tokens') ? [] : ['tokens.css'];
    assert.deepEqual(files(r.design), sheet ? ['components.css', ...there] : there);
    if (sheet) assert.equal(r.read('components.css'), sheet);
  }
  const elsewhere = temp();
  writeFileSync(join(elsewhere, 'shared.css'), 'mine');
  const design = temp();
  symlinkSync(join(elsewhere, 'shared.css'), join(design, 'components.css'));
  const linked = await save([button()], { folder: design });
  assert.match(messages(linked), /symbolic link/);
  assert.equal(readFileSync(join(elsewhere, 'shared.css'), 'utf8'), 'mine');
});

test('a block is replaced only with --replace, and an equal one is not a change', async (t) => {
  if (!available) return t.skip('Chromium is not available');
  const kept = ['/* Card */\n.card{ color : red }\n', '/* Tag */\n.tag{}\n'];
  const old = `${kept[0]}\n/* Botón */\n.boton { color: red; }\n\n${kept[1]}`;
  const refused = await save([button()], { design: { 'components.css': old } });
  assert.match(messages(refused), /another block for boton: --replace/);
  assert.equal(refused.read('components.css'), old);
  assert.equal(existsSync(join(refused.design, 'components')), false);

  const replaced = await save([button()], { design: { 'components.css': old }, replace: true });
  assert.deepEqual(replaced.errors, []);
  assert.equal(replaced.saved[0].component.block, 'replaced');
  const css = replaced.read('components.css');
  assert.ok(css.startsWith(`${kept[0]}\n/* Botón */\n.boton {\n  display`), css);
  assert.ok(css.endsWith(`}\n}\n\n${kept[1]}`), css);

  // The page is there: refused, equal block or not.
  const again = await save([button()], { folder: replaced.design });
  assert.match(messages(again), /components\/boton\.html is already there/);
  // The block is there and equal: saved, and the sheet as it was.
  const same = await save([button()], { folder: temp(), design: { 'components.css': css } });
  assert.deepEqual(same.errors, []);
  assert.equal(same.saved[0].component.block, 'same');
  assert.equal(same.read('components.css'), css);
});

test('a component drawn inside another is saved first', async (t) => {
  if (!available) return t.skip('Chromium is not available');
  const wrong = await save([dialog(), button()]);
  assert.match(messages(wrong), /dialog draws boton, which components\.css does not have: save components\/boton\.html first/);
  assert.deepEqual(wrong.saved.map((s) => s.component.name), ['boton']);
  assert.equal(existsSync(join(wrong.design, 'components/dialog.html')), false);

  const right = await save([button(), dialog()]);
  assert.deepEqual(right.errors, []);
  assert.deepEqual(right.saved.map((s) => [s.component, s.warnings, s.different]), [
    [{ name: 'boton', block: 'added' }, [], null],
    [{ name: 'dialog', block: 'added' }, [], null],
  ]);
  assert.match(right.read('components.css'), /\/\* Botón \*\/[\s\S]*\n\n\/\* Dialog \*\/\n\.dialog \{/);

  const differing = await save([dialog()], { design: { 'components.css': '/* Boton */\n.boton { color: red; }\n' } });
  assert.deepEqual(differing.errors, []);
  assert.match(differing.saved[0].warnings.join('\n'), /^boton in components\.css is not as on the canvas/);
  assert.notEqual(differing.saved[0].different, null);
});

test('the theme a sheet reads is kept, and the picture is that of the repository', async (t) => {
  if (!available) return t.skip('Chromium is not available');
  const dark = await save([button(BUTTON, { root: ' data-theme="dark" data-other="1"' })]);
  assert.deepEqual(dark.errors, []);
  assert.match(dark.read('components/boton.html'), /<html lang="es" data-theme="dark">/);
  assert.equal(dark.saved[0].different, null);
  const other = await save([button()], { tokens: ':root { --primary: rgb(200, 0, 0); }\n' });
  assert.deepEqual(other.errors, []);
  assert.notEqual(other.saved[0].different, null);
});

test('what is changed outside the component is told', async (t) => {
  if (!available) return t.skip('Chromium is not available');
  const inline = await save([button('<button class="boton boton-secondary" style="color: red">x</button>')]);
  assert.deepEqual(inline.errors, []);
  assert.match(inline.saved[0].warnings.join('\n'), /an element of boton has a style of its own/);
  assert.doesNotMatch(inline.read('components.css'), /color: red/);
  const own = await save([button(`<style>.boton-secondary { margin: 4px }</style>${BUTTON}`)]);
  assert.match(own.saved[0].warnings.join('\n'), /artboard's own selects a class of boton/);
  assert.match(own.read('components/boton.html'), /margin: 4px/);
  const neither = await save([button(`<style>.other { margin: 4px }</style><p class="other" style="color: red">y</p>${BUTTON}`)]);
  assert.deepEqual(neither.saved[0].warnings, []);
});

test('the images and fonts of a block are saved at the root of the design folder', async (t) => {
  if (!available) return t.skip('Chromium is not available');
  const canvas = `/* Boton */\n@font-face { font-family: Brand; src: url(../_blob/brand.woff2) }\n.boton { width: 60px; height: 40px; font: 12px Brand, serif; background: url("/_blob/dot.png"); }`;
  const r = await save([button()], { canvas });
  assert.deepEqual(r.errors, []);
  const [image, font] = r.saved[0].files;
  assert.match(image, /^assets\/images\/dot-\w{16}\.png$/);
  // Its licence is not known, so the font is withheld.
  assert.equal(font, undefined);
  assert.deepEqual(r.fonts.map((f) => [f.family, f.withheld]), [['Brand', true]]);
  assert.ok(r.read('components.css').includes(`url("${image}")`));
  assert.doesNotMatch(r.read('components.css'), /@font-face|_blob/);
  // The picture is the repository's, without the font.
  assert.notEqual(r.saved[0].different, null);
});

test('a write that fails leaves both files as they were', async (t) => {
  if (!available) return t.skip('Chromium is not available');
  const old = { 'components.css': '/* Boton */\n.boton { color: red; }\n', 'components/boton.html': 'old' };
  const rename = fs.renameSync;
  t.mock.method(fs, 'renameSync', (from, to) => {
    if (to.endsWith('boton.html')) throw new Error('no room');
    rename(from, to);
  });
  syncBuiltinESMExports();
  try {
    const r = await save([button()], { design: old, replace: true });
    assert.match(messages(r), /no room/);
    for (const [rel, text] of Object.entries(old)) assert.equal(r.read(rel), text, rel);
    assert.deepEqual(files(r.design), ['components.css', 'components/boton.html', 'tokens.css']);
  } finally {
    t.mock.restoreAll();
    syncBuiltinESMExports();
  }
});

// The selectors of the style rules a browser finds in `css`, at any depth.
async function selectorsIn(css) {
  const browser = await chromium.launch();
  try {
    const tab = await browser.newPage();
    return await tab.evaluate((text) => {
      const sheet = new CSSStyleSheet();
      sheet.replaceSync(text);
      const walk = (rules) => [...rules].flatMap((rule) => (rule.selectorText ? [rule.selectorText] : walk(rule.cssRules ?? [])));
      return walk(sheet.cssRules);
    }, css);
  } finally {
    await browser.close();
  }
}

const EMPTY = { classes: new Set(), elements: new Set(), attributes: new Set() };
const context = { ref: () => null, facts: EMPTY, drop: () => {} };

test('a value, a selector or a head with brackets a browser would not close is not written', () => {
  for (const value of [
    '({)', '([)', ')', '(', 'a]', '{', '\\', 'calc(1px', '[(]', '};', 'url("a.png"', '(;',
  ]) assert.equal(cleanValue(value, () => 'x.png'), null, value);
  for (const value of ['{ a: b; }', 'calc((1px + 2px) * [a])', 'a\\;b', '"({"', '/* { */ red']) {
    assert.notEqual(cleanValue(value, () => null), null, value);
  }
  for (const css of ['.boton([) {}', '@media ([) {}', '@supports ({) { a { b: c } }', '.a] { b: c }']) {
    assert.throws(() => cleanSheet(css, context), /cannot be read|parsed/, css);
  }
});

test('a broken value of one block does not kill the blocks after it', async (t) => {
  if (!available) return t.skip('Chromium is not available');
  const canvas = '/* Boton */\n.boton { color: red; --x: ({); --y: ([); --z: \\/* { */; --ok: { a: b; }; }\n';
  const r = await save([button(), ['components/tag.html', page('<p class="tag">t</p>')]], {
    canvas: `${canvas}/* Tag */\n.tag { color: blue; }\n`,
  });
  assert.deepEqual(r.errors, []);
  assert.deepEqual(await selectorsIn(r.read('components.css')), ['.boton', '.tag']);
  assert.match(r.read('components.css'), /--ok: \{ a: b; \};/);
  assert.match(r.saved[0].warnings.join('\n'), /cleaning the block of boton dropped css \(3\): it is saved without them/);
});

test('every later block is still read by a browser after a replace', async (t) => {
  if (!available) return t.skip('Chromium is not available');
  const old = '/* Card */\n.card{ color : red }\n\n/* Botón */\n.boton { color: red; }\n\n/* Tag */\n.tag{}\n';
  const r = await save([button()], { design: { 'components.css': old }, replace: true });
  assert.deepEqual(await selectorsIn(r.read('components.css')), ['.card', '.boton', '.boton-secondary', '.tag']);
});

test('a link in the design folder is never written through while the file is staged', async (t) => {
  if (!available) return t.skip('Chromium is not available');
  const canvas = '/* Boton */\n.boton { width: 60px; height: 40px; background: url("/_blob/dot.png"); }';
  // Refused once it is staged and rendered, as the repository's tokens ask for a remote sheet.
  const broken = `@import url(https://evil.test/t.css);\n${TOKENS}`;
  const cases = [
    { at: 'assets', inside: false, expected: /symbolic link/ },
    { at: 'assets/images', inside: false, expected: /symbolic link/ },
    { at: 'assets', inside: true, expected: /does not render/ },
    { at: 'assets/images', inside: true, expected: /does not render/ },
  ];
  for (const { at, inside, expected } of cases) {
    const design = temp();
    const target = inside ? join(design, 'real') : temp();
    mkdirSync(target, { recursive: true });
    writeFileSync(join(target, 'kept.txt'), 'kept');
    mkdirSync(dirname(join(design, at)), { recursive: true });
    symlinkSync(target, join(design, at));
    const r = await save([button()], { canvas, folder: design, tokens: inside ? broken : TOKENS });
    assert.match(messages(r), expected, `${at} ${inside}`);
    assert.deepEqual(readdirSync(target, { recursive: true }), ['kept.txt'], `${at} ${inside}`);
    assert.equal(existsSync(join(design, 'components.css')), false);
  }
  // A link that stays inside is followed, and the file goes where it leads.
  const design = temp();
  mkdirSync(join(design, 'real'));
  symlinkSync(join(design, 'real'), join(design, 'assets'));
  const r = await save([button()], { canvas, folder: design });
  assert.deepEqual(r.errors, []);
  assert.equal(r.saved[0].different, null);
  assert.equal(readdirSync(join(design, 'real/images')).length, 1);
});

test('a components.css changed while the save runs is not written over', async (t) => {
  if (!available) return t.skip('Chromium is not available');
  const mine = '/* mine */\n';
  for (const old of [null, '.other {}\n', '/* Boton */\n.boton { display: inline-block; padding: 8px 12px; border: 0px; background: var(--primary); color: rgb(255, 255, 255); font: 16px sans-serif; }\n']) {
    const design = temp();
    const canvas = old?.startsWith('/*') ? old : CANVAS;
    const copy = fs.copyFileSync;
    // The pictures are copied last, right before the folder is written.
    t.mock.method(fs, 'copyFileSync', (from, to) => {
      if (to.endsWith('.saved.png')) writeFileSync(join(design, 'components.css'), mine);
      copy(from, to);
    });
    syncBuiltinESMExports();
    try {
      const r = await save([button()], {
        canvas, folder: design, shots: temp(), design: old === null ? {} : { 'components.css': old },
      });
      assert.match(messages(r), /components\.css changed while saving, run again/, old);
      assert.equal(r.read('components.css'), mine);
      assert.equal(existsSync(join(design, 'components/boton.html')), false);
    } finally {
      t.mock.restoreAll();
      syncBuiltinESMExports();
    }
  }
});

test('a note under the name does not hide a block, and a rule of another class opens none', () => {
  const css = `/* Boton */
/* The first four are for a link. */
.boton { a: 1 }
/* Dialog */
.dialog { a: 2 }
/* Boton */
.dialog .boton { a: 3 }
`;
  const { blocks } = findBlocks(css);
  assert.deepEqual([...blocks.keys()], ['boton', 'dialog']);
  assert.match(blocks.get('boton').text, /a: 1 \}$/);
  assert.match(blocks.get('dialog').text, /\.dialog \.boton \{ a: 3 \}$/);
  const repository = readRepository(Buffer.from('/* Dialog */\n.dialog .boton{a:1}\n.x,.dialog.boton{}\n'));
  assert.equal(placeBlock(repository, 'boton', '/* Boton */\n.boton {\n}').block, 'added');
});

test('a rule that is not of the component is refused in its block', async (t) => {
  if (!available) return t.skip('Chromium is not available');
  for (const [rule, selector] of [
    ['.tarjeta { a: b }', '.tarjeta'], [':root { --a: 1 }', ':root'], ['@media print { body { a: b } }', 'body'],
    ['.boton, .tarjeta-boton { a: b }', '.tarjeta-boton'],
  ]) {
    const r = await save([button()], { canvas: `/* Boton */\n.boton { color: red; }\n${rule}\n` });
    assert.match(messages(r), new RegExp(`the rule ${JSON.stringify(selector).replace(/[.]/g, '\\.')} in the block of boton.*its own comment`), rule);
    assert.deepEqual(files(r.design), ['tokens.css']);
  }
  const longest = await save([button()], {
    canvas: '/* Boton */\n.boton{ color: red; }\n.boton-grande-y{}\n/* Boton grande */\n.boton-grande{}\n',
  });
  assert.match(messages(longest), /"\.boton-grande-y" in the block of boton/);
  // Steps, faces and a rule nested in one of the component are not rules of their own.
  const own = await save([button()], {
    canvas: '/* Boton */\n.boton { color: red; & span { color: blue; } }\n@keyframes a { from { opacity: 0 } to { opacity: 1 } }\n@font-face { font-family: A; src: local("A") }\n',
  });
  assert.deepEqual(own.errors, []);

  // A replace would delete what follows the block with no comment of its own name.
  const old = '/* Boton */\n.boton { color: red; }\n\n/* Utilities */\n.mt { margin-top: 4px; }\n';
  const replaced = await save([button()], { design: { 'components.css': old }, replace: true });
  assert.match(messages(replaced), /"\.mt" in the block of boton/);
  assert.equal(replaced.read('components.css'), old);
});

test('an artboard that does not draw the component is refused', async (t) => {
  if (!available) return t.skip('Chromium is not available');
  const r = await save([['components/dialog.html', page(BUTTON)], ['components/boton.html', page('<p class="dialog">x</p>')]]);
  assert.deepEqual(r.errors.map((e) => e.message.replace(/:.*/, '')), [
    'no element of the artboard has a class of dialog', 'no element of the artboard has a class of boton',
  ]);
  assert.deepEqual(files(r.design), ['tokens.css']);
});

test('a style inside the component is told, and one inside another component is not', async (t) => {
  if (!available) return t.skip('Chromium is not available');
  const inside = await save([button('<button class="boton"><span style="color: red">x</span></button>')]);
  assert.match(inside.saved[0].warnings.join('\n'), /an element of boton has a style of its own/);
  const other = await save([button(), dialog('<div class="dialog"><button class="boton"><b style="color: red">x</b></button></div>')]);
  assert.deepEqual(other.errors, []);
  assert.deepEqual(other.saved[1].warnings, []);
});

test('a class of the sheet that only sounds like another component asks for none', async (t) => {
  if (!available) return t.skip('Chromium is not available');
  const r = await save([button(`<style>.dialog-row { display: flex }</style><div class="dialog-row">${BUTTON}</div>`)]);
  assert.deepEqual(r.errors, []);
});

test('an animation in use stays, and a comment in a selector does not split it', () => {
  const css = '.boton { animation: sc-spin 1s; }\n@keyframes sc-spin { to { opacity: 0 } }';
  assert.match(cleanBlock(css, { resolve: () => null, base: null }).css, /@keyframes sc-spin/);
  for (const selector of ['.boton/**/.is-hover', '.boton/**//**/.is-hover', '.boton/* https://x */.is-hover']) {
    const out = cleanSheet(`${selector} { a: b }`, context);
    assert.equal(out, '.boton/**/.is-hover {\n  a: b;\n}\n', selector);
    assert.equal(cleanSheet(out, context), out);
  }
});

test('a block written with other line ends is the same block', () => {
  const repository = readRepository(Buffer.from('/* Boton */\r\n.boton\r\n.boton-a{a:1}\r\n'));
  assert.equal(placeBlock(repository, 'boton', '/* Boton */\n.boton\n.boton-a {\n  a: 1;\n}').block, 'same');
});

test('what cleaning drops from a block is told', async (t) => {
  if (!available) return t.skip('Chromium is not available');
  const canvas = '/* Boton */\n.boton { color: red; }\n.boton:hover { background: url("/_blob/dot.png"); }';
  const r = await save([button()], { canvas });
  assert.deepEqual(r.errors, []);
  assert.deepEqual(r.saved[0].warnings, ['cleaning the block of boton dropped css (1): it is saved without them']);
});

const HOSTILE = `@import "https://evil.test/import.css";
/* Boton */
@import url(https://evil.test/late.css);
.boton { color: red; }
.boton:hover { background: url(https://evil.test/a.png); }
.boton-a { background: u\\72l("https://evil.test/b.png"); --x: url(javascript:alert(1)); --y: \\75rl(//evil.test/c) }
.boton-b { background-image: image-set("https://evil.test/d.png" 1x); behavior: url(a.htc) }
.boton-c::after { content: "</style><script>window.hit=1</script>" }
[title="</style><img src=x onerror=window.hit=1>"] .boton { color: blue }
`;

describe('hostile input', () => {
  test('in the block, none of it reaches a saved file', async (t) => {
    if (!available) return t.skip('Chromium is not available');
    const remote = '<link rel="stylesheet" href="https://sheets.test/remote.css"><link rel="preconnect" href="https://evil.test">';
    const body = `<script>window.hit=1</script><button class="boton" onclick="window.hit=1">x</button>`;
    const r = await save([button(body, { head: `${LINKS}${remote}` })], {
      canvas: HOSTILE,
      onPage: async (loading) => {
        await loading.route('https://evil.test/**', (route) => route.fulfill({ contentType: 'text/css', body: '' }));
        await loading.route('https://sheets.test/**', (route) =>
          route.fulfill({
            headers: { 'access-control-allow-origin': '*' },
            contentType: 'text/css',
            body: 'p { background: url(https://evil.test/r.png) }',
          }));
      },
    });
    assert.deepEqual(r.errors, []);
    for (const rel of ['components.css', 'components/boton.html']) {
      const text = r.read(rel);
      assert.doesNotMatch(text, /evil\.test|sheets\.test|javascript|<script|<\/style>[\s\S]*<\/style>|onclick|@import|<img|behavior/i, rel);
    }
    assert.match(r.read('components.css'), /color: red;/);
  });

  test('in the name of a block, cannot end its comment', async (t) => {
    if (!available) return t.skip('Chromium is not available');
    const canvas = '/* Botón </style> https://<script> ** / */\n.boton-style-https-script { color: red; }';
    const r = await save([['components/boton-style-https-script.html', page('<p class="boton-style-https-script">x</p>')]], { canvas });
    assert.deepEqual(r.errors, []);
    assert.equal(r.read('components.css').split('\n')[0], '/* Botón style https script */');
  });

  test('that the second look finds, it refuses with the cleaner taken out', async (t) => {
    if (!available) return t.skip('Chromium is not available');
    await withPages(chromium, async ({ inert }) => {
      const block = (rules) => `/* Boton */\n${rules}`;
      await verifyBlock(inert, block('.boton {\n  color: red;\n}'), new Map());
      for (const [rules, expected] of [
        ['.boton {\n  background: url("https://evil.test/a");\n}', /url\(https:\/\/evil/],
        ['.boton {\n  --x: u\\72l(//evil.test/a);\n}', /an address is left|url\(/],
        ['@import "a.css";\n.boton {\n  color: red;\n}', /@import/],
        ['.boton{color:red}', /changes meaning/],
        ['.boton {\n  content: "</style>";\n}', /changes meaning/],
      ]) await assert.rejects(verifyBlock(inert, block(rules), new Map()), expected, rules);
      await assert.rejects(verifyBlock(inert, '/* */ a{} /* */\n.boton {\n}', new Map()), /changes meaning/);

      // Of a page: only the two links, with their two attributes, and only where asked.
      const options = { links: ['../tokens.css', '../components.css'] };
      const html = [
        '<!doctype html>', '<html>', '<head>', '<meta charset="utf-8">',
        '<meta name="viewport" content="width=device-width, initial-scale=1">', '<title>t</title>',
        '<meta name="playstyle:size" content="300x200">', '<link rel="stylesheet" href="../tokens.css">',
        '<link rel="stylesheet" href="../components.css">', '<style>', '</style>', '</head>', '<body></body></html>', '',
      ].join('\n');
      const check = (text, how = options) => verify(inert, text, new Map(), { width: 300, height: 200 }, 'components/boton.html', how);
      await check(html);
      for (const text of [
        html.replace('<style>', '<link rel="stylesheet" href="https://evil.test/a.css">\n<style>'),
        html.replace('<style>', '<link rel="stylesheet" href="../tokens.css">\n<style>'),
        html.replace('href="../tokens.css"', 'href="../tokens.css" media="print"'),
        html.replace('rel="stylesheet" href="../tokens.css"', 'rel="preload" href="../tokens.css"'),
        html.replace('<body>', '<body><link rel="stylesheet" href="../tokens.css">'),
      ]) await assert.rejects(check(text), /<link>/, text);
      await assert.rejects(check(html, {}), /<link>/);
    });
  });
});
