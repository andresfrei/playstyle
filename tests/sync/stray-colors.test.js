// The colours of the code that the design does not get from its token files, on apps written
// to a temporary folder.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const SCRIPT = fileURLToPath(new URL('../../plugins/playstyle/scripts/stray-colors.js', import.meta.url));

const tokensOf = (colors, { themes = ['light'], paths = [] } = {}) => ({
  color: { themes: themes.map((id) => ({ id })), tokens: Object.entries(colors).map(([name, value]) => ({ name, value })) },
  meta: { paths: { tokens: paths } },
});

function app(t, files, tokens) {
  const root = mkdtempSync(join(tmpdir(), 'stray-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  for (const [path, text] of Object.entries({ 'tokens.json': JSON.stringify(tokens), ...files })) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), text);
  }
  return root;
}

const run = (root, args = ['--tokens', 'tokens.json', '.']) =>
  spawnSync(process.execPath, [SCRIPT, ...args], { cwd: root, encoding: 'utf8' });

function report(t, files, tokens = tokensOf({ primary: '#17803a' })) {
  const result = run(app(t, files, tokens));
  assert.equal(result.status, 0, result.stderr);
  return JSON.parse(result.stdout);
}

const values = (list) => list.map((entry) => entry.value);

test('names a colour that no token has, with its places, most used first', (t) => {
  const out = report(t, {
    'src/brand.ts': "export const brand = { accent: '#ffcc00', other: '#123456' };\n",
    'src/map.ts': "export const pin = '#FC0';\n",
    'src/a.css': '.a {\n  box-shadow:\n    0 0 1px red,\n    0 0 2px #fc0;\n}\n',
  });
  assert.deepEqual(out.outside, [
    { value: '#fc0', places: ['src/a.css:4', 'src/brand.ts:1', 'src/map.ts:1'], count: 3 },
    { value: '#123456', places: ['src/brand.ts:1'], count: 1 },
    { value: 'red', places: ['src/a.css:3'], count: 1 },
  ]);
  assert.deepEqual(out.copies, []);
  assert.equal(out.files, 3);
});

test('names a copy of a token written in another notation', (t) => {
  const out = report(
    t,
    { 'a.css': '.a { color: rgb(23, 128, 58); border-color: RGB(23 128 58 / 100%) }\n', 'b.tsx': "const c = '#17803AFF';\n" },
    tokensOf({ primary: '#17803a', action: '#17803a' }),
  );
  assert.deepEqual(out.outside, []);
  assert.deepEqual(out.copies, [{ value: 'rgb(23, 128, 58)', token: 'primary, action', places: ['a.css:1', 'a.css:1', 'b.tsx:1'], count: 3 }]);
});

test('says nothing of an app that uses its tokens, black, white and transparent', (t) => {
  const out = report(t, {
    'a.css': '.a { color: var(--primary); background: #FFF; border-color: rgb(0 0 0 / 0.2); outline-color: transparent; fill: currentColor; stroke: rgb(var(--x)); animation-name: red }\n',
    'b.ts': "export const s = { a: '#000000', b: 'rgba(255, 255, 255, .5)', c: 'transparent', d: 'red', e: 'hsl(0 0% 100%)', f: 'oklch(1 0 0)' };\n",
  });
  assert.deepEqual([out.outside, out.copies, out.unread, out.files], [[], [], [], 2]);
});

test('gives the first five places and the whole count', (t) => {
  const out = report(t, { 'a.css': '.a { color: #abc }\n'.repeat(7) });
  assert.equal(out.outside[0].places.length, 5);
  assert.equal(out.outside[0].count, 7);
});

test('leaves out the token files and folders, the design, and tests, specs and stories', (t) => {
  const colour = '.a { color: #abcdef }\n';
  const tokens = ':root { --a: #abcdef }\n@theme { --color-b: #abcdef }\n';
  const out = report(
    t,
    {
      'src/theme.css': tokens,
      'src/theme/dark.css': tokens,
      'src/theme.ts': "export const c = '#abcdef';\n",
      'docs/playbook/design/components.css': colour,
      'node_modules/x/a.css': colour,
      'src/a.test.ts': "const c = '#abcdef';\n",
      'src/a.spec.js': "const c = '#abcdef';\n",
      'src/a.stories.tsx': "const c = '#abcdef';\n",
    },
    tokensOf({}, { paths: ['src/theme.css', 'src/theme', 'src/theme.ts'] }),
  );
  assert.deepEqual([out.outside, out.copies, out.files], [[], [], 2]);
});

test('names what a sheet with the tokens also writes by hand in its rules', (t) => {
  const out = report(
    t,
    { 'src/styles.css': ':root { --primary: #17803a; --card: #abcdef }\n.a { color: #17803a; background: #fff6cc }\n' },
    tokensOf({ primary: '#17803a' }, { paths: ['src/styles.css'] }),
  );
  assert.deepEqual(out.outside, [{ value: '#fff6cc', places: ['src/styles.css:2'], count: 1 }]);
  assert.deepEqual(out.copies, [{ value: '#17803a', token: 'primary', places: ['src/styles.css:2'], count: 1 }]);
});

test('compares with every theme, follows an alias and keeps alpha apart', (t) => {
  const out = report(
    t,
    { 'a.css': '.a { color: #6fcf8f; background: #1f6b3a; border-color: #1f6b3a80; fill: rgb(31 107 58 / 50%) }\n' },
    tokensOf({ primary: { light: '#1f6b3a', dark: '#6fcf8f' }, focus: '{primary}', veil: 'rgba(31, 107, 58, 0.25)' }, { themes: ['light', 'dark'] }),
  );
  assert.deepEqual(out.copies.map((c) => [c.value, c.token]), [
    ['#1f6b3a', 'primary, focus'],
    ['#6fcf8f', 'primary, focus'],
  ]);
  assert.deepEqual(out.outside, [{ value: '#1f6b3a80', places: ['a.css:1', 'a.css:1'], count: 2 }]);
});

test('takes oklch() and hex for one colour, and reads no function built from others', (t) => {
  const out = report(
    t,
    { 'a.css': '.a { color: #ff0000; background: rgb(from #123456 r g b); border-color: rgb(calc(1) 2 3); fill: color(display-p3 1 0 0) }\n' },
    tokensOf({ alarm: 'oklch(0.627955 0.257683 29.2339)' }),
  );
  assert.deepEqual(values(out.copies), ['#ff0000']);
  assert.deepEqual(values(out.outside), ['color(display-p3 1 0 0)']);
});

test('lists a token value that is not a colour, and an alias to nothing', (t) => {
  const out = report(t, {}, tokensOf({ a: 'soft green', b: '{missing}', c: '{c}' }));
  assert.deepEqual(out.unread.map((u) => u.file), ['tokens.json', 'tokens.json', 'tokens.json']);
  assert.match(out.unread[0].reason, /token `a` \(theme `light`\)/);
});

test('a token defined only in the dark theme is known, and nothing is said of the light one', (t) => {
  const tokens = tokensOf({ glow: { dark: '#1f6b3a' }, halo: '{glow}' }, { themes: ['light', 'dark'] });
  const out = report(t, { 'a.css': '.a { color: #1f6b3a }\n' }, tokens);
  assert.deepEqual([out.unread, out.outside, out.copies.map((c) => c.token)], [[], [], ['glow, halo']]);
});

test('does not read comments, longer strings, class names or templates with parts', (t) => {
  const out = report(t, {
    'a.css': '/* #111111 */\n#add { content: "#222222"; background: url(x.svg#bad) /* #333333 */ }\n',
    'b.tsx': [
      '// #444444',
      "/* '#555555' */",
      "const a = 'see #666666';",
      'const b = <div className="bg-[#abc]" style={{ border: \'1px solid #777\' }}>#888888</div>;',
      'const c = `#999${x}`;',
      'const d = `#998877`;',
    ].join('\n'),
  });
  assert.deepEqual(out.outside, [{ value: '#998877', places: ['b.tsx:6'], count: 1 }]);
});

test('takes a selector or a URL fragment for an address, not a colour', (t) => {
  const out = report(t, {
    'a.tsx': [
      'const a = <a href="#add" aria-controls={\'#bed\'}>x</a>;',
      "const b = <Link to={open ? '#bad' : '#dad'} />;",
      "document.querySelector('#cab');",
      "router.push('#dab');",
      "if (location.hash === '#fab') {}",
      "location.hash = '#ace';",
      "const nav = [{ href: '#bee' }];",
      "switch (location.hash) { case '#fee': break; }",
      "list.push('#cafe');",
      'const c = <path fill="#face" />;',
    ].join('\n'),
  });
  assert.deepEqual(values(out.outside), ['#cafe', '#face']);
});

test('lists a file that does not parse and reads the rest', (t) => {
  const out = report(t, { 'bad.ts': 'const = ;\n', 'bad.css': '.a { color: #123456\n', 'good.mjs': "export const c = '#123456';\n" });
  assert.deepEqual(out.unread.map((u) => u.file), ['bad.css', 'bad.ts']);
  assert.equal(out.files, 1);
  assert.equal(out.outside[0].count, 1);
});

test('exits 2 with a message on a usage error, or with a file or folder that is not there', (t) => {
  const root = app(t, { 'broken.json': '{', 'a.css': '' }, tokensOf({}));
  for (const args of [
    [],
    ['.'],
    ['--tokens', 'tokens.json'],
    ['--tokens', 'tokens.json', '--x', '.'],
    ['--tokens', 'none.json', '.'],
    ['--tokens', 'broken.json', '.'],
    ['--tokens', 'tokens.json', 'none'],
    ['--tokens', 'tokens.json', 'a.css'],
  ]) {
    const result = run(root, args);
    assert.equal(result.status, 2, args.join(' '));
    assert.equal(result.stdout, '');
    assert.notEqual(result.stderr, '');
  }
});

test('takes what read-tokens.js prints as it takes a tokens.json', (t) => {
  const files = {
    'src/theme.css': ':root { --color-primary: #17803a; }\n',
    'src/brand.ts': "export const brand = { sign: '#ffcc00', primary: '#17803a' };\n",
  };
  const root = app(t, files, {});
  const reader = fileURLToPath(new URL('../../plugins/playstyle/scripts/read-tokens.js', import.meta.url));
  const read = spawnSync(process.execPath, [reader, '--name', 'Shop', 'src/theme.css'], { cwd: root, encoding: 'utf8' });
  assert.equal(read.status, 0, read.stderr);
  writeFileSync(join(root, 'code.json'), read.stdout);
  const result = run(root, ['--tokens', 'code.json', 'src']);
  assert.equal(result.status, 0, result.stderr);
  const out = JSON.parse(result.stdout);
  assert.deepEqual([values(out.outside), values(out.copies), out.files], [['#ffcc00'], ['#17803a'], 2]);
});

test('gives the same bytes twice', (t) => {
  const root = app(t, { 'b.css': '.a { color: #222222 }\n', 'a.css': '.a { color: #111111 }\n' }, tokensOf({}));
  const first = run(root).stdout;
  assert.equal(run(root).stdout, first);
  assert.deepEqual(values(JSON.parse(first).outside), ['#111111', '#222222']);
});
