import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkArtboards } from '../../plugins/playstyle/mock/check.js';
import { project } from '../static/temp-project.js';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const script = join(root, 'plugins/playstyle/scripts/check-artboard.js');
const fixtures = join(root, 'tests/fixtures/mock/check');
const tokens = join(fixtures, 'tokens.json');
const bare = join(fixtures, 'tokens-bare.json');
const system = JSON.parse(readFileSync(tokens, 'utf8'));
const fixture = (name) => join(fixtures, `${name}.dc.html`);

const check = (name, using = tokens) => checkArtboards({ tokens: using, files: [fixture(name)] });

// An artboard written for one test, checked against the fixture system.
function checkSource(t, body, { using = system, others = {} } = {}) {
  const dir = project(t, { 'a.dc.html': `<x-dc>\n${body}\n</x-dc>\n`, 'tokens.json': using, ...others });
  const files = ['a.dc.html', ...Object.keys(others)].map((f) => join(dir, f));
  return checkArtboards({ tokens: join(dir, 'tokens.json'), files });
}
const logic = (code, props = '{}') => `<script type="text/x-dc" data-dc-script data-props='${props}'>\n${code}\n</script>`;

const found = (result) => result.findings.map((f) => `${f.kind} ${f.property} ${f.value}`);
const unread = (result) => result.notChecked.map((n) => `${n.property} ${n.value}: ${n.reason}`);
const clean = (result) => {
  assert.deepEqual(found(result), []);
  assert.deepEqual(unread(result), []);
  assert.deepEqual(result.summary.errors, []);
};
const says = (result, pattern) => assert.ok(unread(result).some((line) => pattern.test(line)), unread(result).join('\n'));

for (const kind of ['color', 'font-size', 'font-family', 'spacing', 'radius', 'shadow']) {
  test(`${kind}: the passing artboard is clean`, () => clean(check(`${kind}-pass`)));
}

test('color: another value, another alpha and an unknown name are findings', () => {
  const { findings } = check('color-fail');
  assert.deepEqual(findings.map((f) => f.value), ['#333333', '#ffffff80', 'rebeccapurple']);
  assert.deepEqual(findings[0].nearest, { name: 'ink', value: '#222222' });
  assert.match(findings[0].message, /nearest: ink \(#222222\)/);
  assert.match(findings[2].message, /write the value of a colour token/);
});

test('font size and family: the shorthand is read too', () => {
  assert.deepEqual(found(check('font-size-fail')), ['font-size font-size 17px', 'font-size font 15px']);
  assert.deepEqual(found(check('font-family-fail')), ['font-family font-family Roboto', 'font-family font sans-serif']);
});

test('spacing: paddings and negative margins off the scale', () => {
  const { findings } = check('spacing-fail');
  assert.deepEqual(findings.map((f) => f.value), ['10px', '-14px']);
  assert.deepEqual(findings[1].nearest, { name: 'space-3', value: '12px' });
});

test('radius: both sides of the slash, and 98px is not full rounding', () => {
  assert.deepEqual(found(check('radius-fail')), ['radius border-radius 6px', 'radius border-bottom-right-radius 98px']);
});

test('shadow: compared whole, drop-shadow too; a line with no blur only for its colour', () => {
  assert.deepEqual(found(check('shadow-fail')), [
    'shadow box-shadow 0 2px 9px rgba(0, 0, 0, .1)',
    'shadow filter 0 4px 4px #000',
    'color box-shadow #123456',
    'shadow box-shadow inset 0 2px 8px rgba(0, 0, 0, .1)',
  ]);
});

test('a kind with no tokens is not checked, and a note says so', (t) => {
  const result = checkSource(
    t,
    '<p style="padding: 9px; border-radius: 3px; font-size: 9px; font-family: X; box-shadow: 0 1px 9px #abc; color: #222; outline: 0 0 0 1px #222">x</p>',
    { using: JSON.parse(readFileSync(bare, 'utf8')) },
  );
  clean(result);
  assert.equal(result.notes.length, 5);
  assert.ok(result.notes.includes('no spacing scale in the tokens: spacing is not checked'));
  assert.ok(result.notes.some((n) => /shadow \(its colour included\)/.test(n)));
});

test('both themes and an alias are token values', (t) => {
  clean(checkSource(t, '<p style="color: #eeeeee; background: #101010; border-color: #005c3b">x</p>'));
});

test('<style>: at-rules, nesting, keyframes and the runtime\'s pseudo-class attributes', (t) => {
  const result = checkSource(
    t,
    `<style>.a{ @media (min-width: 1px){ gap: 5px } & b{ gap: 6px } }
@keyframes k{ to{ color: #123456 } }</style><p style-hover="gap: 7px">x</p>`,
  );
  assert.deepEqual(result.findings.map((f) => f.value).sort(), ['#123456', '5px', '6px', '7px']);
});

test('line and column in a multi-line style and in a one-line one', (t) => {
  const result = checkSource(t, '<style>\n.a { color: #222 }\n.b {\n  gap: 5px;\n}\n</style>\n<style>.c{color:#222}.d{gap:6px}</style>\n<p style="color: #222;\n   gap: 7px">x</p>');
  assert.deepEqual(result.findings.map((f) => [f.line, f.column]), [[5, 3], [8, 25], [10, 4]]);
});

test('entities in an attribute do not move the column', (t) => {
  const [f] = checkSource(t, '<p style="font-family: &quot;Inter&quot;; gap: 5px">x</p>').findings;
  assert.equal(f.column, '<p style="font-family: &quot;Inter&quot;; '.length + 1);
});

test('var(): resolved from the artboard, a token name passes, the rest is said', (t) => {
  const result = checkSource(
    t,
    '<style>:root{--g: 14px; --c: #ff0000; --a: var(--b); --b: var(--a)}</style><p style="gap: var(--g); color: var(--c); padding: var(--space-4); margin: var(--nope); row-gap: var(--a)">x</p>',
  );
  assert.deepEqual(found(result), ['color --c #ff0000', 'spacing gap 14px']);
  says(result, /--nope\): var\(--nope\) is not defined/);
  says(result, /reference cycle/);
});

test('var(): a variable defined for two themes is checked in both', (t) => {
  const result = checkSource(t, '<style>:root{--g: 12px}.dark{--g: 13px}</style><p style="gap: var(--g)">x</p>');
  assert.deepEqual(found(result), ['spacing gap 13px']);
});

test('a hole is not checked; the rest of the style is', (t) => {
  const result = checkSource(t, '<p style="color: {{ tone }}; gap: 14px; {{ more }}">x</p><p style="{{ all }}">x</p>');
  assert.deepEqual(found(result), ['spacing gap 14px']);
  assert.equal(unread(result).filter((l) => /comes from the script/.test(l)).length, 3);
});

test('each value that cannot be read is said, with why', (t) => {
  const result = checkSource(
    t,
    `<style>.a{ font-size: 2em; padding: calc(100% - 14px); margin: 1vw; background: color-mix(in srgb, #222 50%, #ffffff); color: oklch(0.1 0 0); border-color: rgb(var(--x) 0 0) }
@page { margin: 3px }
@import url(other.css);</style>
<style>.b { color: red</style>
<link rel="stylesheet" href="local.css">
<script src="https://cdn.example.test/x.js"></script>
<dc-import name="Missing"></dc-import><x-import from="./a.jsx"></x-import>`,
  );
  assert.deepEqual(found(result), []);
  for (const reason of [
    /2em: em depends/,
    /calc.*is an expression/,
    /1vw: vw depends/,
    /color-mix\(\) makes/,
    /oklch.*cannot be compared/,
    /built from a value/,
    /inside @page|straight inside @page/,
    /other\.css is not among/,
    /<style>.*does not parse/,
    /local\.css: local\.css is not among/,
    /a script from another file/,
    /Missing\.dc\.html is not among/,
    /a component from a module/,
  ]) says(result, reason);
});

test('a calc() of tokens is fine', (t) => {
  clean(checkSource(t, '<p style="padding: calc(16px * 2) calc(100% - 12px)">x</p>'));
});

test('an import that is among the files is not reported', (t) => {
  clean(checkSource(t, '<dc-import name="Card"></dc-import>', { others: { 'Card.dc.html': '<x-dc><p style="color: #222">x</p></x-dc>' } }));
});

test('SVG paint is never a finding: equal values are said once, with the count', (t) => {
  const result = checkSource(t, '<svg><path fill="#005c3b"/><path fill="#abcabc"/><path fill="#abcabc" stroke="currentColor"/></svg>');
  assert.deepEqual(found(result), []);
  assert.equal(result.notChecked.length, 1);
  assert.match(result.notChecked[0].reason, /\(2 times\)/);
});

test('the script: CSS keys, declaration strings, templates and lone colours', (t) => {
  const result = checkSource(
    t,
    logic(`class Component extends DCLogic {
  renderVals() {
    const a = { gap: 14, borderRadius: this.props.on ? '8px' : '3px', WebkitBoxShadow: '0 0 9px #222', label: 'Total: 5' };
    const b = "background: #fff; gap: 15px";
    const c = \`color: #aaaaaa; margin: \${this.props.m}px\`;
    const d = 'padding: 10px; color: ' + this.props.tone;
    return { a, b, c, d, list: ['#f00', 'see #abc'] };
  }
}`),
  );
  assert.deepEqual(found(result).sort(), [
    'color color #aaaaaa',
    'color color #f00',
    'radius border-radius 3px',
    'shadow box-shadow 0 0 9px #222',
    'spacing gap 14px',
    'spacing gap 15px',
    'spacing padding 10px',
  ]);
  says(result, /margin \{\{…\}\}px: the value comes from the script/);
  says(result, /color \{\{…\}\}: the value comes from the script/);
});

test('the script: a computed value and a built colour are said', (t) => {
  const result = checkSource(t, logic('const a = { fontSize: size }; const b = `#${hex}`;'));
  says(result, /font-size size: the value is computed/);
  says(result, /built in the script/);
});

test('the script: colours offered by data-props', (t) => {
  const result = checkSource(t, logic('', '{"tone":{"editor":"color","default":"#bada55","options":["#222222","#c0ffee"]},"t":{"editor":"text","default":"#000"}}'));
  assert.deepEqual(found(result), ['color data-props tone #bada55', 'color data-props tone #c0ffee']);
});

test('a script or data-props that does not parse is said', (t) => {
  const result = checkSource(t, logic('const = ;', '{nope'));
  says(result, /script.*does not parse/);
  says(result, /data-props is not JSON/);
});

test('a token that cannot be read is an error, not silence', (t) => {
  const using = structuredClone(system);
  using.spacing.tokens.push({ name: 'fluid', value: 'clamp(1px, 2vw, 9px)' });
  const result = checkSource(t, '<p>x</p>', { using });
  assert.equal(result.summary.errors.length, 1);
  assert.match(result.summary.errors[0].message, /`fluid`/);
});

const run = (...args) => {
  const r = spawnSync(process.execPath, [script, ...args], { encoding: 'utf8' });
  return { status: r.status, json: r.stdout ? JSON.parse(r.stdout) : null, stderr: r.stderr };
};

test('CLI: a clean artboard exits 0 with the JSON shape', () => {
  const { status, json } = run('--tokens', tokens, fixture('color-pass'));
  assert.equal(status, 0);
  assert.deepEqual(Object.keys(json), ['findings', 'notChecked', 'existing', 'notes', 'summary']);
  assert.deepEqual(Object.keys(json.summary), ['files', 'checked', 'total', 'byKind', 'existing', 'errors']);
  assert.equal(json.summary.files, 1);
  assert.ok(json.summary.checked.color > 0);
});

test('CLI: a gap of 14px against a scale that lacks it stops with exit 1', () => {
  const { status, json } = run('--tokens', tokens, fixture('gap-14'));
  assert.equal(status, 1);
  assert.equal(json.summary.byKind.spacing, 1);
  assert.deepEqual(Object.keys(json.findings[0]), ['file', 'line', 'column', 'kind', 'property', 'value', 'nearest', 'message']);
});

test('CLI: usage, a missing file and bad tokens exit 2', (t) => {
  assert.equal(run(fixture('color-pass')).status, 2);
  assert.equal(run('--tokens', tokens).status, 2);
  const missing = run('--tokens', tokens, fixture('gap-14'), fixture('nope'));
  assert.equal(missing.status, 2);
  assert.equal(missing.json.findings.length, 1);
  assert.ok(missing.json.summary.errors[0].fatal);
  const dir = project(t, { 'bad.json': '{', 'other.json': { name: 'x' } });
  for (const file of ['bad.json', 'other.json', 'absent.json']) {
    const { status, json } = run('--tokens', join(dir, file), fixture('color-pass'));
    assert.equal(status, 2);
    assert.match(json.summary.errors[0].message, /tokens cannot be read/);
  }
});

// Files written for one test; `now` and `before` are two folders of the same project.
function versions(t, now, before = {}) {
  const files = {};
  for (const [name, body] of Object.entries(now)) files[`now/${name}`] = body;
  for (const [name, body] of Object.entries(before)) files[`before/${name}`] = body;
  const dir = project(t, files);
  mkdirSync(join(dir, 'before'), { recursive: true });
  return {
    dir,
    before: join(dir, 'before'),
    files: Object.keys(now).map((name) => join(dir, 'now', name)),
  };
}
const artboard = (body) => `<x-dc>\n${body}\n</x-dc>\n`;
const linking = (href, body) => artboard(`<link rel="stylesheet" href="${href}">\n${body}`);
const onFiles = (files) => checkArtboards({ tokens, files });
const where = (result) => result.findings.map((f) => `${f.file.split('/').pop()}:${f.line} ${f.value}`);

test('a sheet given: checked once itself, its length reported at each use', (t) => {
  const body = '<p style="color: var(--c); padding: var(--gap)">x</p>';
  const { files } = versions(t, {
    'theme.css': ':root {\n  --c: #ff0000;\n  --gap: 14px;\n}\n',
    'a.dc.html': linking('theme.css', body),
    'b.dc.html': linking('./theme.css?v=2#x', body),
  });
  const result = onFiles(files);
  assert.deepEqual(where(result), ['theme.css:2 #ff0000', 'a.dc.html:3 14px', 'b.dc.html:3 14px']);
  assert.deepEqual(unread(result), []);
});

test('a sheet given with values of the tokens is clean', (t) => {
  const { files } = versions(t, {
    'theme.css': ':root { --c: #222; --gap: 12px }',
    'a.dc.html': linking('theme.css', '<p style="color: var(--c); padding: var(--gap)">x</p>'),
  });
  clean(onFiles(files));
});

test('a sheet not given, or remote, is said', (t) => {
  const { files } = versions(t, {
    'theme.css': ':root { --gap: 12px }',
    'a.dc.html': artboard('<link rel="stylesheet" href="theme.css"><link rel="stylesheet" href="https://x.test/r.css"><link rel="stylesheet" href="https://fonts.googleapis.com/css?family=A">\n<style>@import "//x.test/s.css";</style><p style="gap: var(--gap)">x</p>'),
  });
  const result = onFiles(files.filter((f) => !f.endsWith('.css')));
  assert.equal(result.notChecked.length, 4);
  says(result, /theme\.css: theme\.css is not among the files given: pass that file too/);
  says(result, /r\.css: a remote sheet is not read$/);
  says(result, /s\.css.*a remote sheet is not read$/);
  says(result, /--gap\) is not defined in the artboard/);
});

test('@import: a chain and a cycle are read; one not given is said once', (t) => {
  const { files } = versions(t, {
    'one.css': '@import url("two.css") screen;\n@import "gone.css";\n.a { margin: var(--gap) }',
    'two.css': "@import 'one.css';\n@import url(three.css);",
    'three.css': ':root { --gap: 14px }',
    'a.dc.html': artboard('<style>@import "one.css";</style><p style="gap: var(--gap)">x</p>'),
  });
  const result = onFiles(files);
  assert.deepEqual(where(result), ['one.css:3 14px', 'a.dc.html:2 14px']);
  assert.equal(result.notChecked.length, 1);
  says(result, /gone\.css is not among/);
});

test('a sheet that does not parse is said, and what needs it is not clean', (t) => {
  const { files } = versions(t, {
    'theme.css': ':root { --gap: 12px',
    'a.dc.html': linking('theme.css', '<p style="gap: var(--gap)">x</p>'),
  });
  const result = onFiles(files);
  says(result, /the sheet does not parse/);
  says(result, /--gap\) is not defined in the artboard/);
});

test('a var() a sheet does not define is not checked, unless it names a token', (t) => {
  const { files } = versions(t, { 'theme.css': '.a { gap: var(--nope); margin: var(--space-4) }' });
  const result = onFiles(files);
  assert.equal(result.notChecked.length, 1);
  says(result, /--nope\) is not defined in the sheet/);
});

const against = (t, now, before, system = tokens) => {
  const v = versions(t, now, before);
  return { ...v, result: checkArtboards({ tokens: system, files: v.files, before: v.before }) };
};

test('--before: only the added value stops, the older one is in existing', (t) => {
  const old = '<p style="gap: 14px">x</p>';
  const { result, files } = against(t, { 'a.dc.html': artboard(`${old}<p style="gap: 9px">y</p>`) }, { 'a.dc.html': artboard(old) });
  assert.deepEqual(found(result), ['spacing gap 9px']);
  assert.deepEqual(result.existing, [{ kind: 'spacing', value: '14px', nearest: { name: 'space-3', value: '12px' }, count: 1, files }]);
  assert.equal(result.summary.total, 1);
  assert.equal(result.summary.byKind.spacing, 1);
  assert.deepEqual(result.summary.existing, { findings: 1, notChecked: 0 });
});

test('--before: what was there, moved to another line, exits 0; most used first', (t) => {
  const a = '<p style="gap: 14px">x</p><p style="margin: 9px">x</p>';
  const { dir, before, files } = versions(
    t,
    { 'a.dc.html': artboard(`\n\n${a}`), 'b.dc.html': artboard('<p style="margin: 9px">x</p>') },
    { 'a.dc.html': artboard(a), 'b.dc.html': artboard('<p style="margin: 9px">x</p>') },
  );
  const { status, json } = run('--tokens', tokens, '--before', before, ...files);
  assert.equal(status, 0, dir);
  assert.deepEqual(json.findings, []);
  assert.deepEqual(json.existing.map((e) => [e.value, e.count, e.files.length]), [['9px', 2, 2], ['14px', 1, 1]]);
});

test('--before: one more use of a value that was there is added', (t) => {
  const use = '<p style="gap: 14px">x</p>';
  const { result } = against(t, { 'a.dc.html': artboard(`${use}\n${use}`) }, { 'a.dc.html': artboard(use) });
  assert.deepEqual(found(result), ['spacing gap 14px']);
  assert.match(result.findings[0].message, /on lines 2, 3; 1 was there before/);
  assert.equal(result.existing[0].count, 1);
});

test('--before: a new file is listed whole', (t) => {
  const { result } = against(t, { 'a.dc.html': artboard('<p style="gap: 14px">x</p>') });
  assert.deepEqual(found(result), ['spacing gap 14px']);
  assert.deepEqual(result.existing, []);
  assert.deepEqual(result.notes, []);
});

test('--before: a counterpart that cannot be read is said, and all is listed', (t) => {
  const { dir, before, files } = versions(t, { 'a.dc.html': artboard('<p style="gap: 14px">x</p>') });
  mkdirSync(join(dir, 'before', 'a.dc.html'), { recursive: true });
  const result = checkArtboards({ tokens, files, before });
  assert.deepEqual(found(result), ['spacing gap 14px']);
  assert.ok(result.notes.some((n) => /a\.dc\.html: not compared/.test(n)), result.notes.join());
});

test('--before: a folder that does not exist is exit 2', () => {
  const { status, json } = run('--tokens', tokens, '--before', join(fixtures, 'nope'), fixture('gap-14'));
  assert.equal(status, 2);
  assert.ok(json.summary.errors[0].fatal);
});

test('--before: notChecked and SVG paint, the older counted and the added listed', (t) => {
  const old = '<p style="margin: var(--old)">x</p><svg><path fill="#abcabc"/><path fill="#abcabc"/></svg>';
  const { result } = against(
    t,
    { 'a.dc.html': artboard(`${old}<p style="margin: var(--new)">x</p><svg><path fill="#abcabc"/></svg>`) },
    { 'a.dc.html': artboard(old) },
  );
  assert.equal(result.notChecked.length, 2);
  says(result, /--new\)/);
  says(result, /fill #abcabc: SVG paint outside the tokens[^(]*$/);
  assert.deepEqual(result.summary.existing, { findings: 0, notChecked: 2 });
});

test('--before: the published sheet is read with the published artboard', (t) => {
  const page = linking('theme.css', '<p style="gap: var(--gap)">x</p>');
  const sheet = (gap) => `:root { --gap: ${gap} }`;
  const changed = against(t, { 'theme.css': sheet('14px'), 'a.dc.html': page }, { 'theme.css': sheet('12px'), 'a.dc.html': page });
  assert.deepEqual(found(changed.result), ['spacing gap 14px']);
  const kept = against(t, { 'theme.css': sheet('14px'), 'a.dc.html': page }, { 'a.dc.html': page });
  assert.deepEqual(found(kept.result), []);
  assert.equal(kept.result.existing[0].value, '14px');
});
