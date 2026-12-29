// The check of drawn values on plain pages: the HTML of a repository and the sheets it links.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkArtboards } from '../../plugins/playstyle/mock/check.js';
import { tokensToCss } from '../../plugins/playstyle/tokens/to-css.js';
import { project } from '../static/temp-project.js';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const script = join(root, 'plugins/playstyle/scripts/check-artboard.js');
const fixtures = join(root, 'tests/fixtures/mock/plain');
const tokens = join(root, 'tests/fixtures/mock/check/tokens.json');
const fixture = (name) => join(fixtures, name);

const found = (result) => result.findings.map((f) => `${f.file.split('/').pop()} ${f.value}`);
const unread = (result) => result.notChecked.map((n) => `${n.file.split('/').pop()} ${n.property} ${n.value}: ${n.reason}`);
const clean = (result) => {
  assert.deepEqual(found(result), []);
  assert.deepEqual(unread(result), []);
  assert.deepEqual(result.summary.errors, []);
};
const says = (result, pattern) => assert.ok(unread(result).some((line) => pattern.test(line)), unread(result).join('\n'));

// Files written for one test; `given` names the ones passed to the check.
function written(t, files, given, options = {}) {
  const dir = project(t, files);
  const at = (name) => join(dir, name);
  return { dir, at, result: checkArtboards({ tokens, files: given.map(at), ...options }) };
}

test('a clean page: every place, and its sheets found by themselves', () => {
  const result = checkArtboards({ tokens, files: [fixture('screens/login/empty.html')] });
  clean(result);
  // The page, tokens.css, the fonts.css it imports and components.css.
  assert.equal(result.summary.files, 4);
  assert.ok(result.summary.checked.spacing > 0);
});

for (const [page, where] of [
  ['style-attr.html', 'style-attr.html'],
  ['style-tag.html', 'style-tag.html'],
  ['linked.html', 'off-scale.css'],
  ['imported-by-style.html', 'off-scale.css'],
  ['imported-by-sheet.html', 'off-scale.css'],
]) {
  test(`${page}: the value outside the tokens is found in ${where}`, () => {
    const result = checkArtboards({ tokens, files: [fixture(page)] });
    assert.deepEqual(found(result), [`${where} 14px`]);
    assert.deepEqual(unread(result), []);
  });
}

test('SVG paint is notChecked, never a finding, in a page too', (t) => {
  const { result } = written(t, { 'a.html': '<svg><path fill="#abcabc"/></svg>' }, ['a.html']);
  assert.deepEqual(found(result), []);
  assert.deepEqual(unread(result), ['a.html fill #abcabc: SVG paint outside the tokens: an icon should use a token, an illustration need not']);
});

test('the runtime means nothing in a page: .htm too, holes, style-*, data-props and its elements', (t) => {
  const body = `<p style-hover="gap: 7px" data-props='{"t":{"editor":"color","default":"#bada55"}}'>{{ x }}</p>
<dc-import name="Missing"></dc-import><x-import from="./a.jsx"></x-import>`;
  clean(written(t, { 'a.htm': body }, ['a.htm']).result);
  const { result } = written(t, { 'a.html': '<p style="gap: {{ g }}">x</p>' }, ['a.html']);
  assert.ok(!unread(result).some((line) => /comes from the script/.test(line)), unread(result).join('\n'));
});

test('two pages and one shared sheet: checked once, its variables in both pages', (t) => {
  const page = (href) => `<link rel="stylesheet" href="${href}"><p style="padding: var(--gap)">x</p>`;
  const files = {
    'shared.css': ':root { --gap: 14px; --c: #ff0000 }',
    'one/empty.html': page('../shared.css?v=2'),
    'two/empty.html': page('../shared.css'),
  };
  const { result, at } = written(t, files, ['one/empty.html', 'two/empty.html']);
  assert.deepEqual(found(result), ['empty.html 14px', 'empty.html 14px', 'shared.css #ff0000']);
  assert.equal(result.findings[2].file, at('shared.css'));
  assert.equal(result.summary.files, 3);
});

test('a sheet given and linked, or under two names, is checked once', (t) => {
  const dir = project(t, {
    'shared.css': '.a { gap: 14px }',
    'a.html': '<link rel="stylesheet" href="other.css"><link rel="stylesheet" href="shared.css">',
  });
  symlinkSync(join(dir, 'shared.css'), join(dir, 'other.css'));
  const result = checkArtboards({ tokens, files: [join(dir, 'shared.css'), join(dir, 'a.html'), join(dir, 'other.css')] });
  assert.equal(result.findings.length, 1);
  assert.equal(result.findings[0].file, join(dir, 'shared.css'));
  assert.equal(result.summary.files, 2);
});

test('pages given by a relative path name their sheets the same way', () => {
  const page = relative(process.cwd(), fixture('linked.html'));
  const result = checkArtboards({ tokens, files: [page] });
  assert.equal(result.findings[0].file, relative(process.cwd(), fixture('off-scale.css')));
});

test('a missing, a remote and a non-.css sheet are said, linked or imported', (t) => {
  const files = {
    'folder.css/keep': '',
    'a.html': `<link rel="stylesheet" href="gone.css"><link rel="stylesheet" href="folder.css">
<link rel="stylesheet" href="https://fonts.googleapis.com/css?family=A"><link rel="stylesheet" href="look.scss">
<link rel="stylesheet" href="deep.css"><link rel="icon" href="x.png">
<style>@import "//x.test/s.css"; @import url(data:text/css,a);</style>`,
    'deep.css': '@import "lost.css";',
  };
  const { result } = written(t, files, ['a.html']);
  assert.equal(result.notChecked.length, 7);
  says(result, /a\.html <link> gone\.css: gone\.css does not exist on the disk/);
  says(result, /folder\.css is a folder/);
  says(result, /fonts\.googleapis.*a remote sheet is not read/);
  says(result, /look\.scss is not a \.css file/);
  says(result, /s\.css.*a remote sheet is not read/);
  says(result, /a data: address is not read/);
  says(result, /deep\.css @import "lost\.css": lost\.css does not exist/);
});

test('Google Fonts imported by a given sheet is remote when a page links the sheet', (t) => {
  const files = {
    'a.css': '@import url("https://fonts.googleapis.com/css?family=A");',
    'a.html': '<link rel="stylesheet" href="a.css">',
  };
  says(written(t, files, ['a.html', 'a.css']).result, /a\.css @import .*a remote sheet is not read/);
});

test('an import cycle ends, and each sheet is checked once', (t) => {
  const files = {
    'one.css': '@import "two.css";\n.a { gap: 14px }',
    'two.css': '@import "one.css";\n.b { gap: 9px }',
    'a.html': '<link rel="stylesheet" href="one.css">',
  };
  const { result } = written(t, files, ['a.html']);
  assert.deepEqual(found(result), ['one.css 14px', 'two.css 9px']);
  assert.equal(result.summary.files, 3);
  assert.deepEqual(unread(result), []);
});

test('scripts and embedded pages are said; JSON data blocks are not', (t) => {
  const body = `<script>let a = 1;</script><script src="x.js"></script><script type="application/json">{}</script><script></script>
<iframe src="b.html"></iframe><object data="c.svg"></object><embed src="d.pdf">`;
  const { result } = written(t, { 'a.html': body }, ['a.html']);
  assert.deepEqual(result.notChecked.map((n) => `${n.property} ${n.value.replace(/ \[\w+\]$/, '')}`), ['<script> let a = 1;', '<script> x.js', '<iframe> b.html', '<object> c.svg', '<embed> d.pdf']);
});

test('<base href> is said, and no sheet of the page is read', (t) => {
  const files = { 'a.html': '<base href="sub/"><link rel="stylesheet" href="a.css"><style>@import "a.css";</style>', 'a.css': '.a { gap: 14px }' };
  const { result } = written(t, files, ['a.html']);
  assert.deepEqual(found(result), []);
  assert.equal(result.notChecked.length, 3);
  says(result, /<base> sub\/: <base href> changes where addresses resolve/);
  says(result, /<link> a\.css: not read: the page has a <base href>/);
});

test('a page that cannot be read is exit 2; a missing sheet is not', (t) => {
  const dir = project(t, { 'a.html': '<link rel="stylesheet" href="gone.css">' });
  const run = (...files) => spawnSync(process.execPath, [script, '--tokens', tokens, ...files], { encoding: 'utf8' });
  assert.equal(run(join(dir, 'a.html')).status, 0);
  const failed = run(join(dir, 'nope.html'));
  assert.equal(failed.status, 2);
  assert.match(JSON.parse(failed.stdout).summary.errors[0].message, /the page was not checked/);
});

test('--before: a sheet found by itself is compared by its base name', (t) => {
  const page = '<link rel="stylesheet" href="../theme.css"><p style="gap: var(--gap)">x</p>';
  const files = {
    'now/s/a.html': page,
    'now/theme.css': ':root { --gap: 14px }\n.a { margin: 9px }',
    'before/a.html': page,
    'before/theme.css': ':root { --gap: 12px }\n.a { margin: 9px }',
  };
  const dir = project(t, files);
  const result = checkArtboards({ tokens, files: [join(dir, 'now/s/a.html')], before: join(dir, 'before') });
  assert.deepEqual(found(result), ['a.html 14px']);
  assert.deepEqual(result.existing.map((e) => e.value), ['9px']);
  assert.deepEqual(result.notes, []);
});

test('--before: a sheet missing now but published is read for the published page', (t) => {
  const page = '<link rel="stylesheet" href="theme.css"><p style="gap: var(--space-3)">x</p>';
  const dir = project(t, { 'now/a.html': page, 'before/a.html': page, 'before/theme.css': ':root { --space-3: 12px }' });
  const result = checkArtboards({ tokens, files: [join(dir, 'now/a.html')], before: join(dir, 'before') });
  says(result, /theme\.css does not exist/);
});

test('--before: two files of one name get the note and are listed whole', (t) => {
  const files = { 'one/empty.html': '<p style="gap: 14px">x</p>', 'two/empty.html': '<p>x</p>' };
  const dir = project(t, files);
  mkdirSync(join(dir, 'before'));
  const result = checkArtboards({ tokens, files: Object.keys(files).map((f) => join(dir, f)), before: join(dir, 'before') });
  assert.deepEqual(found(result), ['empty.html 14px']);
  assert.equal(result.notes.filter((n) => /more than one file given is named empty\.html/.test(n)).length, 2);
});

test('a mixed run: the page finds its sheet, the artboard still needs it given', (t) => {
  const link = '<link rel="stylesheet" href="theme.css"><p style="gap: var(--gap)">x</p>';
  const files = { 'theme.css': ':root { --gap: 14px }', 'a.html': link, 'b.dc.html': `<x-dc>${link}</x-dc>` };
  const alone = written(t, files, ['b.dc.html', 'a.html']).result;
  assert.deepEqual(found(alone), ['a.html 14px']);
  says(alone, /b\.dc\.html <link> theme\.css: theme\.css is not among the files given/);
  assert.equal(alone.summary.files, 3);
  const both = written(t, files, ['b.dc.html', 'a.html', 'theme.css']).result;
  assert.deepEqual(found(both), ['b.dc.html 14px', 'a.html 14px']);
  assert.equal(both.summary.files, 3);
});

// The layout of a project's design: pages link the generated tokens.css and the components.css,
// which uses the variables of the first without importing it.
const generated = tokensToCss(JSON.parse(readFileSync(tokens, 'utf8'))).css;
const components = `.button { font-size: var(--font-size-body); font-family: var(--font-text); padding: var(--space-3) var(--space-4);
  border-radius: var(--radius-md); color: var(--surface); background: var(--action); box-shadow: var(--sm) }`;
const linking = (...sheets) => sheets.map((s) => `<link rel="stylesheet" href="../../${s}.css">`).join('');
const screen = 'screens/login/empty.html';

test('components.css uses the variables of the generated tokens.css its page links: clean', (t) => {
  const files = { 'tokens.css': generated, 'components.css': components, [screen]: `${linking('tokens', 'components')}<button class="button">x</button>` };
  const { result } = written(t, files, [screen]);
  clean(result);
  assert.ok(result.summary.checked['font-size'] > 0 && result.summary.checked['font-family'] > 0);
});

test('a variable off the scale in tokens.css is caught where components.css uses it', (t) => {
  const off = generated.replace('--font-size-body: 16px', '--font-size-body: 17px');
  const files = { 'tokens.css': off, 'components.css': components, [screen]: linking('tokens', 'components') };
  const { result } = written(t, files, [screen]);
  assert.deepEqual(found(result), ['components.css 17px']);
  assert.deepEqual(unread(result), []);
});

test('two pages with their own definitions: both are readings, and a page <style> counts', (t) => {
  const page = (theme) => `<link rel="stylesheet" href="${theme}.css"><link rel="stylesheet" href="c.css"><style>:root { --own: 17px }</style>`;
  const files = {
    'x.css': ':root { --g: 13px }',
    'y.css': ':root { --g: 15px }',
    'c.css': '.a { gap: var(--g); margin: var(--own) }',
    'x.html': page('x'),
    'y.html': page('y'),
  };
  const { result } = written(t, files, ['x.html', 'y.html']);
  assert.deepEqual(found(result), ['c.css 13px', 'c.css 15px', 'c.css 17px']);
  assert.deepEqual(unread(result), []);
});

test('a sheet given with no page resolves only its own variables', (t) => {
  const { result } = written(t, { 'tokens.css': generated, 'components.css': components }, ['components.css', 'tokens.css']);
  says(result, /--font-size-body\) is not defined in the sheet$/);
});

test('--before: a published sheet is read beside the published ones', (t) => {
  const page = linking('tokens', 'components');
  const off = generated.replace('--font-size-body: 16px', '--font-size-body: 17px');
  const dir = project(t, {
    [`now/${screen}`]: page,
    'now/tokens.css': off,
    'now/components.css': components,
    'before/empty.html': page,
    'before/tokens.css': off,
    'before/components.css': components,
  });
  const run = () => checkArtboards({ tokens, files: [join(dir, 'now', screen)], before: join(dir, 'before') });
  const kept = run();
  assert.deepEqual(found(kept), []);
  assert.deepEqual(kept.existing.map((e) => e.value), ['17px']);
  writeFileSync(join(dir, 'before/tokens.css'), generated);
  assert.deepEqual(found(run()), ['components.css 17px']);
});

const button = { 'tokens.css': ':root { --space-3: 12px }', 'components.css': '.button { padding: var(--space-3) }' };
const links = '<link rel="stylesheet" href="tokens.css"><link rel="stylesheet" href="components.css">';

for (const [how, override] of [
  ['<style>', '<style>:root { --space-3: 14px }</style>'],
  ['a style attribute', '<button class="button" style="--space-3: 14px">x</button>'],
]) {
  test(`a page overrides in ${how} a variable a linked sheet uses`, (t) => {
    const { result } = written(t, { ...button, 'a.html': links + override }, ['a.html']);
    assert.deepEqual(found(result), ['components.css 14px']);
  });
}

test('a sheet is judged for each page: what one defines does not stand in for another', (t) => {
  const c = '<link rel="stylesheet" href="c.css">';
  const files = {
    'x.css': ':root { --g: 12px; --h: 4px }',
    'c.css': '.a { gap: var(--g, 14px) }\n.b { margin: var(--h) }',
    'a.html': `<link rel="stylesheet" href="x.css">${c}`,
    'b.html': c,
  };
  const { result } = written(t, files, ['a.html', 'b.html']);
  assert.deepEqual(found(result), ['c.css 14px']);
  assert.equal(result.notChecked.length, 1);
  says(result, /c\.css margin .*var\(--h\) is not defined/);
});

test('a sheet of many pages is listed and counted once', (t) => {
  const files = { 'c.css': '.a { gap: 14px; margin: var(--nope) }' };
  for (let i = 0; i < 3; i += 1) files[`${i}.html`] = `<link rel="stylesheet" href="c.css"><p style="--own-${i}: 1px">x</p>`;
  const { result } = written(t, files, ['0.html', '1.html', '2.html']);
  assert.equal(result.findings.length, 1);
  assert.equal(result.notChecked.length, 1);
  assert.equal(result.summary.checked.spacing, 1);
});

// `now` and `before` of one project; `given` are the files of now/.
function changed(t, now, before, given) {
  const files = {};
  for (const [name, body] of Object.entries(now)) files[`now/${name}`] = body;
  for (const [name, body] of Object.entries(before)) files[`before/${name}`] = body;
  const dir = project(t, files);
  return checkArtboards({ tokens, files: given.map((f) => join(dir, 'now', f)), before: join(dir, 'before') });
}
const noVersion = (result, name) => result.notes.filter((n) => n.includes(name) && /published version/.test(n));

test('--before: a new page and its new sheet take no part in the published reading', (t) => {
  const c = '<link rel="stylesheet" href="c.css">';
  const published = { 'a.html': c, 'c.css': '.a { gap: var(--g) }' };
  const now = { ...published, 'x.css': ':root { --g: 13px }', 'b.html': `<link rel="stylesheet" href="x.css">${c}` };
  const result = changed(t, now, published, ['a.html', 'b.html']);
  assert.deepEqual(found(result), ['c.css 13px']);
  assert.equal(noVersion(result, 'x.css').length, 1);
});

test('--before: a sheet with no published version is not stood in for by the current one', (t) => {
  const page = '<link rel="stylesheet" href="theme.css"><p style="gap: var(--gap); margin: var(--m, 14px)">x</p>';
  const theme = ':root { --gap: 14px; --m: 14px }';
  const result = changed(t, { 'a/a.html': page, 'a/theme.css': theme }, { 'a.html': page }, ['a/a.html']);
  assert.deepEqual(found(result), ['a.html 14px', 'a.html 14px']);
  assert.deepEqual(result.existing, []);
  assert.equal(noVersion(result, 'theme.css').length, 1);
});

test('--before: nor is one of a repeated name', (t) => {
  const page = '<link rel="stylesheet" href="theme.css"><p style="gap: var(--gap)">x</p>';
  const now = { 'a/a.html': page, 'a/theme.css': ':root { --gap: 14px }', 'b/b.html': page, 'b/theme.css': ':root { --gap: 12px }' };
  const result = changed(t, now, { 'a.html': page, 'b.html': page, 'theme.css': ':root { --gap: 12px }' }, ['a/a.html', 'b/b.html']);
  assert.deepEqual(found(result), ['a.html 14px']);
  assert.equal(noVersion(result, 'theme.css').length, 2);
});

test('more combinations than can be compared are said', (t) => {
  const values = [0, '4px', '12px', '16px', ...Array.from({ length: 13 }, (_, i) => `${i + 1}%`), '14px'];
  const css = values.map((v, i) => `.v${i} { --g: ${v} }`).join('') + '.a { gap: var(--g) }';
  const { result } = written(t, { 'a.html': `<style>${css}</style>` }, ['a.html']);
  says(result, /gap var\(--g\): too many combinations of its variables to compare them all/);
});

test('at-rule names have no case', (t) => {
  const files = { 'a.html': '<style>@IMPORT "x.css";</style>', 'x.css': '.a { gap: 14px }\n@Font-Face { font-family: Inter }\n@KEYFRAMES k { to { gap: 4px } }' };
  const { result } = written(t, files, ['a.html']);
  assert.deepEqual(found(result), ['x.css 14px']);
  assert.deepEqual(unread(result), []);
});

test('on* attributes are scripts, and a script is told by its text', (t) => {
  const long = `go(${'1,'.repeat(60)}`;
  const { result } = written(t, { 'a.html': `<body onload="${long}1)"><p onclick="${long}2)" onfocus="">x</p><script>\n  let a = 1;\n</script></body>` }, ['a.html']);
  assert.deepEqual(result.notChecked.map((n) => n.property), ['onload', 'onclick', '<script>']);
  const [load, click, inline] = result.notChecked.map((n) => n.value);
  assert.notEqual(load, click);
  assert.ok(load.length < 100 && load.startsWith('go(1,1,'), load);
  assert.match(inline, /^let a = 1; /);
});

test('--before: a changed script is an added one', (t) => {
  const page = (a, b) => `<p onclick="${a}">x</p><script>${b}</script>`;
  const result = changed(t, { 'a.html': page('one()', 'two(2)') }, { 'a.html': page('one()', 'two(1)') }, ['a.html']);
  assert.deepEqual(result.notChecked.map((n) => n.property), ['<script>']);
  assert.equal(result.summary.existing.notChecked, 1);
});

test('--before: a published sheet that does not parse does not leave its fallbacks as old', (t) => {
  const page = '<link rel="stylesheet" href="theme.css"><link rel="stylesheet" href="c.css">';
  const c = '.a { gap: var(--g, 14px) }';
  const now = { 'a.html': page, 'theme.css': ':root { --g: 14px }', 'c.css': c };
  const result = changed(t, now, { 'a.html': page, 'theme.css': ':root { --g: 12px', 'c.css': c }, ['a.html']);
  assert.deepEqual(found(result), ['c.css 14px']);
  assert.equal(noVersion(result, 'theme.css').length, 1);
});

test('--before: what has too many combinations is listed again, since it was not all compared', (t) => {
  const css = Array.from({ length: 17 }, (_, i) => `.v${i} { --g: ${i + 1}% }`).join('') + '.a { gap: var(--g) }';
  const page = { 'a.html': `<style>${css}</style>` };
  const result = changed(t, page, page, ['a.html']);
  says(result, /too many combinations/);
});

// --root: a design folder `d` and its earlier copy `before`, the same paths in both.
function copied(t, now, before, extra = {}) {
  const files = { 'd/keep': '', 'before/keep': '', ...extra };
  for (const [name, body] of Object.entries(now)) files[`d/${name}`] = body;
  for (const [name, body] of Object.entries(before)) files[`before/${name}`] = body;
  const dir = project(t, files);
  const run = (given, options = {}) =>
    checkArtboards({ tokens, files: given.map((f) => join(dir, 'd', f)), root: join(dir, 'd'), before: join(dir, 'before'), ...options });
  return { dir, run };
}
const where = (result, dir) => result.findings.map((f) => `${relative(join(dir, 'd'), f.file)} ${f.value}`);
const kept = (result) => result.existing.map((e) => e.value);

const cart = 'screens/cart/empty.html';
const login = 'screens/login/empty.html';
const gap = (value) => `<p style="gap: ${value}">x</p>`;

test('--root: two files of one name are two files, each compared with its own version', (t) => {
  const before = { [cart]: gap('14px'), [login]: gap('9px') };
  const { dir, run } = copied(t, { [cart]: gap('14px'), [login]: gap('14px') }, before);
  const result = run([cart, login]);
  assert.deepEqual(where(result, dir), [`${login} 14px`]);
  assert.deepEqual(kept(result), ['14px']);
  assert.deepEqual(result.notes, []);
});

test('--root: a file with no earlier version is listed whole, whatever another of its name had', (t) => {
  const { dir, run } = copied(t, { [cart]: gap('14px') }, { [login]: gap('14px'), 'empty.html': gap('14px') });
  const result = run([cart]);
  assert.deepEqual(where(result, dir), [`${cart} 14px`]);
  assert.deepEqual(kept(result), []);
});

const themed = '<link rel="stylesheet" href="theme.css"><p style="gap: var(--gap, 14px)">x</p>';

for (const [how, earlier] of [
  ['missing from the earlier folder', {}],
  ['only in another folder of the earlier version', { 'theme.css': ':root { --gap: 14px }', 'other/theme.css': ':root { --gap: 14px }' }],
  ['whose earlier version does not parse', { 'a/theme.css': ':root { --gap: 12px' }],
]) {
  test(`--root: a sheet ${how} leaves what it defines as added`, (t) => {
    const now = { 'a/a.html': themed, 'a/theme.css': ':root { --gap: 14px }' };
    const { dir, run } = copied(t, now, { 'a/a.html': themed, ...earlier });
    const result = run(['a/a.html']);
    assert.deepEqual(where(result, dir), ['a/a.html 14px']);
    assert.deepEqual(kept(result), []);
    assert.equal(noVersion(result, 'theme.css').length, 1);
  });
}

test('--root: a new page on old sheets: what components.css had is existing, its own values are added', (t) => {
  const sheets = { 'components.css': '.button { gap: 14px }' };
  const link = '<link rel="stylesheet" href="../../components.css">';
  const { dir, run } = copied(t, { ...sheets, [cart]: link + gap('9px') }, sheets);
  const result = run([cart]);
  assert.deepEqual(where(result, dir), [`${cart} 9px`]);
  assert.deepEqual(kept(result), ['14px']);
  writeFileSync(join(dir, 'd', cart), link);
  const clean_ = spawnSync(process.execPath, [script, '--tokens', tokens, '--root', join(dir, 'd'), '--before', join(dir, 'before'), join(dir, 'd', cart)], { encoding: 'utf8' });
  assert.equal(clean_.status, 0);
});

test('--root: a file outside it has no earlier version, also a linked sheet and one behind a link', (t) => {
  const page = '<link rel="stylesheet" href="../out.css"><link rel="stylesheet" href="in.css"><p>x</p>';
  const outside = { 'out.css': '.a { gap: 14px }', 'away.css': '.b { gap: 9px }', 'before/out.css': '.a { gap: 14px }' };
  const { dir, run } = copied(t, { 'a.html': page }, { 'a.html': page, 'in.css': '.b { gap: 9px }', 'out.css': '.a { gap: 14px }' }, outside);
  symlinkSync(join(dir, 'away.css'), join(dir, 'd/in.css'));
  const result = run(['a.html']);
  assert.deepEqual(result.findings.map((f) => f.value).sort(), ['14px', '9px']);
  assert.deepEqual(kept(result), []);
  assert.equal(result.notes.filter((n) => /not inside the --root folder/.test(n)).length, 2);
});

test('--root: a link that led elsewhere before has no earlier version', (t) => {
  const { dir, run } = copied(t, { 'big.css': '.a { gap: 14px }' }, { 'big.css': '.a { gap: 12px }', 'old.css': '.a { gap: 14px }' });
  symlinkSync('big.css', join(dir, 'd/theme.css'));
  symlinkSync('old.css', join(dir, 'before/theme.css'));
  const result = run(['theme.css']);
  assert.deepEqual(result.findings.map((f) => f.value), ['14px']);
  assert.equal(result.notes.filter((n) => /does not lead to the same place/.test(n)).length, 1);
});

test('--root: relative, absolute and symlinked paths give the same answer', (t) => {
  const files = { [cart]: gap('14px'), [login]: gap('9px') };
  const { dir, run } = copied(t, files, { [cart]: gap('14px') });
  symlinkSync(join(dir, 'd'), join(dir, 'linked'));
  symlinkSync(join(dir, 'd/screens'), join(dir, 'screens-link'));
  const rel = (path) => relative(process.cwd(), join(dir, path));
  for (const options of [
    {},
    { files: [rel(`d/${cart}`), rel(`d/${login}`)], root: rel('d'), before: rel('before') },
    { files: [join(dir, 'linked', cart), join(dir, 'linked', login)] },
    { root: join(dir, 'linked') },
    { files: [join(dir, 'screens-link/cart/empty.html'), join(dir, 'screens-link/login/empty.html')] },
  ]) {
    const result = run([cart, login], options);
    assert.deepEqual(result.findings.map((f) => f.value), ['9px'], JSON.stringify(options));
    assert.deepEqual(kept(result), ['14px'], JSON.stringify(options));
    assert.deepEqual(result.notes, []);
  }
});

test('--root: an artboard is refused', (t) => {
  const { dir } = copied(t, { 'a.dc.html': '<x-dc></x-dc>' }, {});
  const failed = spawnSync(process.execPath, [script, '--tokens', tokens, '--root', join(dir, 'd'), '--before', join(dir, 'before'), join(dir, 'd/a.dc.html')], { encoding: 'utf8' });
  assert.equal(failed.status, 2);
  assert.match(JSON.parse(failed.stdout).summary.errors[0].message, /--root compares plain pages and sheets, not artboards/);
});

test('--root: --before that is the same folder is refused, also through a link', (t) => {
  const { dir, run } = copied(t, { 'a.html': gap('14px') }, {});
  symlinkSync(join(dir, 'd'), join(dir, 'same'));
  for (const before of [join(dir, 'd'), join(dir, 'same')]) {
    const result = run(['a.html'], { before });
    assert.ok(result.summary.errors.some((e) => e.fatal && /the same folder/.test(e.message)), before);
  }
});

const sheetLink = (...names) => names.map((n) => `<link rel="stylesheet" href="${n}.css">`).join('');
const found14 = (result) => found(result).filter((f) => f.endsWith(' 14px'));
const none = (result) => {
  assert.deepEqual(result.existing, []);
  assert.equal(result.summary.existing.findings, 0);
};

for (const [how, own] of [['keeps', '14px'], ['no longer has', '12px']]) {
  test(`--root: a new page adds what it draws in a shared sheet, when the old page ${how} it`, (t) => {
    const page = (value) => `${sheetLink('c')}<style>:root { --space-3: ${value} }</style>`;
    const c = '.a { gap: var(--space-3) }';
    const { run } = copied(t, { 'c.css': c, 'a.html': page(own), 'new.html': page('14px') }, { 'c.css': c, 'a.html': page('14px') });
    const result = run(['a.html', 'new.html']);
    assert.deepEqual(found14(result).filter((f) => f.startsWith('c.css')), ['c.css 14px']);
    assert.equal(result.summary.existing.notChecked, 0);
  });
}

test('--root: a new page on unchanged tokens and components adds nothing', (t) => {
  const sheets = { 'tokens.css': ':root { --space-3: 12px }', 'components.css': '.a { padding: 14px var(--space-3) }' };
  const { dir, run } = copied(t, { ...sheets, 'new.html': sheetLink('tokens', 'components') }, sheets);
  const result = run(['new.html']);
  assert.deepEqual(found(result), []);
  assert.deepEqual(unread(result), []);
  assert.deepEqual(kept(result), ['14px']);
  assert.equal(result.summary.existing.notChecked, 0);
  const cli = spawnSync(process.execPath, [script, '--tokens', tokens, '--root', join(dir, 'd'), '--before', join(dir, 'before'), join(dir, 'd/new.html')], { encoding: 'utf8' });
  assert.equal(cli.status, 0);
});

const sized = (value) => ({ 'tokens.css': ':root { --font-size-body: 16px }', 'components.css': `.b { font-size: ${value} }` });

test('--root: a variable a new page leaves undefined is in notChecked', (t) => {
  const sheets = sized('var(--font-size-body)');
  const { run } = copied(t, { ...sheets, 'new.html': sheetLink('components') }, sheets);
  const result = run(['new.html']);
  says(result, /components\.css font-size .*--font-size-body\) is not defined/);
  assert.equal(result.summary.existing.notChecked, 0);
});

test('--root: nor does its fallback pass as there before', (t) => {
  const sheets = sized('var(--font-size-body, 17px)');
  const { run } = copied(t, { ...sheets, 'new.html': sheetLink('components') }, sheets);
  const result = run(['new.html']);
  assert.deepEqual(found(result), ['components.css 17px']);
  none(result);
  assert.equal(result.summary.existing.notChecked, 0);
});

const fallback = 'gap: var(--g, 14px)';

// A refused <link> is itself in notChecked, and was there before too.
for (const [how, href, before, now, extra, refused] of [
  ['outside the root', '../out.css', {}, {}, { 'out.css': '.x {}' }, 0],
  ['whose earlier version does not parse', 'theme.css', { 'theme.css': ':root{--g:12px' }, { 'theme.css': '.x{}' }, {}, 0],
  ['that is gone', 'theme.css', {}, {}, {}, 1],
  ['that is remote', 'https://x.test/a.css', {}, {}, {}, 1],
]) {
  test(`--root: with a sheet ${how}, a fallback is not taken as already there`, (t) => {
    const page = `<link rel="stylesheet" href="${href}"><p style="${fallback}">x</p>`;
    const { run } = copied(t, { ...now, 'a.html': page }, { ...before, 'a.html': page }, extra);
    const result = run(['a.html']);
    assert.deepEqual(found(result), ['a.html 14px']);
    none(result);
    assert.equal(result.summary.existing.notChecked, refused);
  });
}

// The <base> is said in both; the <style> that does not parse is never already there.
for (const [how, extra, older] of [['a <style> that does not parse', '<style>:root{--g:12px</style>', 0], ['<base href>', '<base href="sub/">', 1]]) {
  test(`--before: a page with ${how} has no fallback that was there before`, (t) => {
    const page = `${extra}<p style="${fallback}">x</p>`;
    const result = changed(t, { 'a.html': page }, { 'a.html': page }, ['a.html']);
    assert.deepEqual(found(result), ['a.html 14px']);
    none(result);
    assert.equal(result.summary.existing.notChecked, older);
  });
}

test('--root: a sheet given with no page does not let a missing import answer', (t) => {
  const c = `@import "theme.css";\n.a { ${fallback} }`;
  const { run } = copied(t, { 'c.css': c, 'theme.css': '.x {}' }, { 'c.css': c });
  const result = run(['c.css', 'theme.css']);
  assert.deepEqual(found(result), ['c.css 14px']);
  none(result);
  assert.equal(result.summary.existing.notChecked, 0);
});

test('--before: CSS that does not parse is never already there', (t) => {
  const result = changed(t, { 'a.html': '<style>.a{gap:14px</style>' }, { 'a.html': '<style>.a{gap:12px</style>' }, ['a.html']);
  says(result, /does not parse/);
  assert.equal(result.summary.existing.notChecked, 0);
});

test('--root: the script exits 1 on an added value, and 2 without --before or with no folder', (t) => {
  const { dir } = copied(t, { [cart]: gap('14px'), [login]: gap('9px') }, { [cart]: gap('14px') });
  const run = (...args) => spawnSync(process.execPath, [script, '--tokens', tokens, ...args, join(dir, 'd', cart), join(dir, 'd', login)], { encoding: 'utf8' });
  const both = run('--root', join(dir, 'd'), '--before', join(dir, 'before'));
  assert.equal(both.status, 1);
  assert.deepEqual(JSON.parse(both.stdout).findings.map((f) => f.value), ['9px']);
  for (const [args, message] of [
    [['--root', join(dir, 'd')], /give --before too/],
    [['--root', join(dir, 'nope'), '--before', join(dir, 'before')], /--root folder does not exist/],
    [['--root', join(dir, 'd', cart), '--before', join(dir, 'before')], /is not a folder/],
  ]) {
    const failed = run(...args);
    assert.equal(failed.status, 2);
    assert.match(JSON.parse(failed.stdout).summary.errors[0].message, message);
  }
});
