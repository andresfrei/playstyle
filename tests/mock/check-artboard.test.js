import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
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
    /imported sheet/,
    /<style>.*does not parse/,
    /local\.css: a linked sheet/,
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
  assert.deepEqual(Object.keys(json), ['findings', 'notChecked', 'notes', 'summary']);
  assert.deepEqual(Object.keys(json.summary), ['files', 'checked', 'total', 'byKind', 'errors']);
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
