import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const script = join(root, 'plugins/playstyle/scripts/check-static.js');

const run = (...args) => {
  const r = spawnSync(process.execPath, [script, ...args], { encoding: 'utf8' });
  let json = null;
  try {
    json = JSON.parse(r.stdout);
  } catch {
    // not JSON: a usage error
  }
  return { status: r.status, json, stderr: r.stderr, stdout: r.stdout };
};

const tmp = () => mkdtempSync(join(tmpdir(), 'playstyle-static-'));
const write = (dir, name, content) => {
  const file = join(dir, name);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, content);
  return file;
};

test('a clean file exits 0 with the JSON shape', () => {
  const dir = tmp();
  write(dir, 'a.css', '.a { color: var(--ink); }\n');
  const { status, json } = run(dir);
  assert.equal(status, 0);
  assert.deepEqual(json.findings, []);
  assert.equal(json.summary.total, 0);
  assert.equal(json.summary.files, 1);
  assert.deepEqual(Object.keys(json.summary.byTier), ['floor', 'reflex', 'finish']);
});

test('a Floor finding exits 1 and carries rule, tier, file, line, column, message', () => {
  const dir = tmp();
  write(dir, 'a.css', '.a {\n  color: #ff0000;\n}\n');
  const { status, json } = run(dir);
  assert.equal(status, 1);
  const f = json.findings.find((x) => x.rule === 'floor/token-color');
  assert.ok(f);
  assert.deepEqual(Object.keys(f).sort(), ['column', 'file', 'line', 'message', 'rule', 'tier']);
  assert.equal(f.tier, 'floor');
  assert.equal(f.line, 2);
  assert.equal(f.column, 3);
  assert.equal(json.summary.byRule['floor/token-color'], 1);
});

test('a Reflex or Finish finding alone exits 0', () => {
  const dir = tmp();
  write(dir, 'a.tsx', 'export const A = () => (<div><h1>a</h1><h3>b</h3></div>);\n');
  const { status, json } = run(dir);
  assert.equal(status, 0);
  assert.equal(json.summary.byTier.reflex, 1);
  assert.equal(json.summary.byTier.floor, 0);
});

test('a file that does not parse exits 2 and is listed in summary.errors', () => {
  const dir = tmp();
  write(dir, 'bad.tsx', 'export const = <div>;\n');
  write(dir, 'bad.css', '.a { color: red;\n');
  const { status, json } = run(dir);
  assert.equal(status, 2);
  assert.equal(json.summary.errors.length, 2);
});

test('usage errors exit 2: no path, a missing path, a bad platform, an unknown rule, an unknown flag', () => {
  const dir = tmp();
  write(dir, 'a.css', '.a {}\n');
  assert.equal(run().status, 2);
  assert.equal(run(join(dir, 'nope')).status, 2);
  assert.equal(run('--platform', 'ios', dir).status, 2);
  assert.equal(run('--rule', 'floor/nope', dir).status, 2);
  assert.equal(run('--wat', dir).status, 2);
  assert.equal(run(write(dir, 'notes.md', '# hi')).status, 2);
});

test('directories are walked for css, tsx, jsx, ts and js; node_modules, dist and build are skipped', () => {
  const dir = tmp();
  const bad = '.a { color: #ff0000; }\n';
  write(dir, 'src/a.css', bad);
  write(dir, 'src/b.tsx', 'export const B = () => <p>hi</p>;\n');
  write(dir, 'src/c.jsx', 'export const C = () => <p>hi</p>;\n');
  write(dir, 'src/d.ts', 'export const d: number = 1;\n');
  write(dir, 'src/e.js', 'export const e = 1;\n');
  write(dir, 'src/readme.md', 'ignored');
  write(dir, 'node_modules/pkg/x.css', bad);
  write(dir, 'dist/x.css', bad);
  write(dir, 'build/x.css', bad);
  const { json } = run(dir);
  assert.equal(json.summary.files, 5);
  assert.deepEqual([...new Set(json.findings.map((f) => f.file))].map((f) => f.split('/').slice(-2).join('/')), ['src/a.css']);
});

test('--tokens makes a file a set of definitions: its literals are not findings', () => {
  const dir = tmp();
  const tokens = write(dir, 'palette-file.css', '.x { color: #ff0000; font-size: 16px; }\n');
  write(dir, 'app.css', '.a { color: var(--x); }\n');
  assert.equal(run('--rule', 'floor/token-color', dir).status, 1);
  const withTokens = run('--tokens', tokens, '--rule', 'floor/token-color', dir);
  assert.equal(withTokens.status, 0);
  assert.equal(withTokens.json.summary.total, 0);
});

test('without --tokens, files called tokens, theme and the like are definitions', () => {
  const dir = tmp();
  write(dir, 'theme.ts', "export const colors = { ink: '#111111' };\n");
  write(dir, 'src/tokens/colors.css', '.x { color: #ff0000; }\n');
  write(dir, 'app.css', '.a { color: var(--x); }\n');
  const { status, json } = run('--rule', 'floor/token-color', dir);
  assert.equal(status, 0);
  assert.equal(json.summary.total, 0);
});

test('custom properties in :root are definitions even outside a token file', () => {
  const dir = tmp();
  write(dir, 'app.css', ':root { --ink: #111111; }\n.a { color: var(--ink); }\n');
  assert.equal(run('--rule', 'floor/token-color', dir).status, 0);
});

test('spacing and radius scales come from the token files and are noted when missing', () => {
  const dir = tmp();
  write(dir, 'app.css', '.a { padding: 16px; margin: 13px; }\n');
  const none = run('--rule', 'floor/spacing-token', '--rule', 'reflex/off-scale', dir);
  assert.equal(none.status, 0);
  assert.ok(none.json.summary.notes.some((n) => n.includes('No spacing scale')));
  write(dir, 'tokens.css', ':root { --space-4: 16px; }\n');
  const withScale = run('--rule', 'floor/spacing-token,reflex/off-scale', dir);
  assert.equal(withScale.status, 1);
  assert.deepEqual(withScale.json.summary.byRule, { 'floor/spacing-token': 1, 'reflex/off-scale': 1 });
});

test('--platform native reads scripts as native and skips css; auto-detection reads react-native imports', () => {
  const dir = tmp();
  write(dir, 'a.css', '.a { color: #ff0000; }\n');
  write(dir, 'web.tsx', 'export const W = () => <h1>hi</h1>;\n');
  write(dir, 'native.tsx', "import { View } from 'react-native';\nexport const N = () => <View />;\n");
  const auto = run(dir);
  assert.deepEqual(auto.json.summary.platforms, { web: 2, native: 1 });
  const native = run('--platform', 'native', dir);
  assert.deepEqual(native.json.summary.platforms, { web: 0, native: 2 });
  assert.equal(native.json.summary.files, 2);
  const web = run('--platform', 'web', dir);
  assert.deepEqual(web.json.summary.platforms, { web: 3, native: 0 });
});

test('a web-only rule does not run on native files', () => {
  const dir = tmp();
  write(dir, 'native.tsx', "import { View, Text } from 'react-native';\nexport const N = () => (<View><Text role=\"heading\" aria-level={1}>a</Text><Text role=\"heading\" aria-level={4}>b</Text></View>);\n");
  const { json } = run('--rule', 'reflex/heading-order', dir);
  assert.equal(json.summary.total, 0);
});
