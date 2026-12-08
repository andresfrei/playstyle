import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { toPx } from '../../plugins/playstyle/checker/static/lib/units.js';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const script = join(root, 'plugins/playstyle/scripts/check-static.js');

const run = (...args) => {
  const r = spawnSync(process.execPath, [script, ...args], { encoding: 'utf8' });
  let json = null;
  try {
    json = JSON.parse(r.stdout);
  } catch {
    // not JSON
  }
  return { status: r.status, json, stderr: r.stderr, stdout: r.stdout };
};
const tmp = () => mkdtempSync(join(tmpdir(), 'playstyle-fix-'));
const write = (dir, name, content) => {
  const file = join(dir, name);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, content);
  return file;
};
const rulesOf = (json) => Object.keys(json.summary.byRule).sort();

test('the script runs through a symlink', () => {
  const dir = tmp();
  const link = join(dir, 'check-static-link.js');
  symlinkSync(script, link);
  const css = write(dir, 'a.css', '.a { color: #ff0000; }\n');
  const r = spawnSync(process.execPath, [link, css], { encoding: 'utf8' });
  assert.equal(r.status, 1);
  assert.equal(JSON.parse(r.stdout).findings[0].rule, 'floor/token-color');
});

test('a missing dependency gives JSON and exit 2, never exit 1', () => {
  // A copy of the plugin in a folder with no node_modules above it: @babel/parser and postcss
  // cannot be found.
  const dir = tmp();
  cpSync(join(root, 'plugins/playstyle'), join(dir, 'playstyle'), { recursive: true });
  const css = write(dir, 'a.css', '.a { color: #ff0000; }\n');
  const r = spawnSync(process.execPath, [join(dir, 'playstyle/scripts/check-static.js'), css], { encoding: 'utf8' });
  assert.equal(r.status, 2);
  const json = JSON.parse(r.stdout);
  assert.deepEqual(json.findings, []);
  assert.equal(json.summary.errors[0].fatal, true);
  assert.match(json.summary.errors[0].message, /did not run/);
});

test('a project-wide reduced-motion fallback in another file covers every file', () => {
  const dir = tmp();
  write(dir, 'a.css', '.spin { animation: spin 1s linear infinite; }\n');
  assert.equal(run('--rule', 'floor/reduced-motion', dir).status, 1);
  write(dir, 'reset.css', '@media (prefers-reduced-motion: reduce) {\n  *, *::before, *::after { animation: none !important; }\n}\n');
  assert.equal(run('--rule', 'floor/reduced-motion', dir).status, 0);
});

test('a fallback for one class in another file does not cover the project', () => {
  const dir = tmp();
  write(dir, 'a.css', '.spin { animation: spin 1s linear infinite; }\n');
  write(dir, 'other.css', '@media (prefers-reduced-motion: reduce) {\n  .other { animation: none; }\n}\n');
  assert.equal(run('--rule', 'floor/reduced-motion', dir).status, 1);
});

test('MotionConfig reducedMotion="user" in any file covers the project', () => {
  const dir = tmp();
  write(dir, 'a.tsx', "import { motion } from 'framer-motion';\nexport const A = () => <motion.div animate={{ opacity: 1 }} />;\n");
  assert.equal(run('--rule', 'floor/reduced-motion', dir).status, 1);
  write(dir, 'root.tsx', "import { MotionConfig } from 'framer-motion';\nexport const R = ({ children }) => <MotionConfig reducedMotion=\"user\">{children}</MotionConfig>;\n");
  assert.equal(run('--rule', 'floor/reduced-motion', dir).status, 0);
});

test('a variable defined with different values in light and dark themes is not used for contrast', () => {
  const dir = tmp();
  write(
    dir,
    'tokens.css',
    ':root { --ink: #111111; --paper: #ffffff; }\n.dark { --ink: #eeeeee; --paper: #ffffff; }\n',
  );
  write(dir, 'app.css', '.note { color: var(--ink); background-color: var(--paper); }\n');
  const r = run('--rule', 'floor/contrast', dir);
  assert.equal(r.status, 0);
  assert.equal(r.json.summary.total, 0);
});

test('a spacing scale defined in a theme class is collected', () => {
  const dir = tmp();
  write(dir, 'app.css', '.dark { --space-4: 16px; }\n.box { padding: 16px; }\n');
  const r = run('--rule', 'floor/spacing-token', dir);
  assert.equal(r.status, 1);
  assert.deepEqual(rulesOf(r.json), ['floor/spacing-token']);
});

test('a web file gets no tap-target finding: the web half is rendered', () => {
  const dir = tmp();
  write(dir, 'a.tsx', 'export const A = () => <button style={{ height: 30 }}>Go</button>;\n');
  assert.equal(run('--rule', 'floor/tap-target', dir).json.summary.total, 0);
});

test('em lengths are not resolved: a shadow in em is not called a glow, a size in em is not too small', () => {
  const dir = tmp();
  write(dir, 'a.css', '.a { box-shadow: 0 0 1em rgba(0, 255, 200, 0.6); }\n.b { font-size: 0.5em; }\n');
  const r = run('--rule', 'reflex/no-glow', '--rule', 'floor/min-text-size', dir);
  assert.equal(r.json.summary.total, 0);
  assert.equal(toPx('1em', false), null);
  assert.equal(toPx('1rem', false), 16);
});

test('letter-spacing tokens do not join the spacing scale', () => {
  const dir = tmp();
  write(dir, 'tokens.ts', 'export const type = { letterSpacing: { tight: 2 } };\n');
  write(dir, 'app.css', '.a { padding: 2px; }\n');
  const r = run('--rule', 'floor/spacing-token', dir);
  assert.equal(r.status, 0);
  assert.ok(r.json.summary.notes.some((n) => n.includes('No spacing scale')));
});

test('decorators parse', () => {
  const dir = tmp();
  const file = write(dir, 'a.ts', '@Component({ a: 1 })\nclass A { @Input() x: number = 1; constructor(@Inject(T) private t: T) {} }\n');
  const r = run(file);
  assert.equal(r.status, 0);
  assert.deepEqual(r.json.summary.errors, []);
});

test('a file that fails to parse in a directory walk is listed and the run goes on', () => {
  const dir = tmp();
  write(dir, 'good.css', '.a { color: #ff0000; }\n');
  write(dir, 'bad.tsx', 'export const = <div>;\n');
  const r = run(dir);
  assert.equal(r.json.summary.errors.length, 1);
  assert.equal(r.json.summary.errors[0].fatal, false);
  assert.equal(r.status, 1); // the Floor finding in good.css, not exit 2
});

test('a file named directly that fails to parse is exit 2, and so is a walk where every file fails', () => {
  const dir = tmp();
  const bad = write(dir, 'bad.tsx', 'export const = <div>;\n');
  write(dir, 'good.css', '.a { color: var(--x); }\n');
  assert.equal(run(bad).status, 2);
  assert.equal(run(bad, join(dir, 'good.css')).status, 2);
  const all = tmp();
  write(all, 'bad.tsx', 'export const = <div>;\n');
  write(all, 'bad.css', '.a { color: red;\n');
  assert.equal(run(all).status, 2);
});

test('a walk skips build output, caches, tool folders, tests, mocks, stories and fixtures', () => {
  const dir = tmp();
  const bad = '.a { color: #ff0000; }\n';
  for (const skipped of [
    '.next/x.css', '.expo/x.css', 'web-build/x.css', 'out/x.css', '.turbo/x.css', 'storybook-static/x.css',
    'coverage/x.css', 'ios/Pods/x.css', 'android/build/x.css', '.claude/x.css', '__tests__/x.css',
    '__mocks__/x.css', 'e2e/x.css', 'fixtures/x.css', 'src/a.test.css', 'src/a.spec.css', 'src/a.stories.css',
  ]) {
    write(dir, skipped, bad);
  }
  write(dir, 'ios/App.css', bad);
  write(dir, 'src/kept.css', bad);
  const r = run(dir);
  const files = [...new Set(r.json.findings.map((f) => f.file.split('/').slice(-2).join('/')))].sort();
  assert.deepEqual(files, ['ios/App.css', 'src/kept.css']);
});

test('a test or story file named directly is still checked', () => {
  const dir = tmp();
  const file = write(dir, 'a.test.css', '.a { color: #ff0000; }\n');
  assert.equal(run(file).status, 1);
});
