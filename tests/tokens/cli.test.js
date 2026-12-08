import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const script = resolve(root, 'plugins/playstyle/scripts/read-tokens.js');
const fixtures = resolve(root, 'tests/fixtures/tokens');
const run = (...args) => spawnSync(process.execPath, [script, ...args], { encoding: 'utf8' });

test('prints { tokens, skipped } as JSON and exits 0', () => {
  const r = run(`${fixtures}/css/theme.css`, `${fixtures}/rn/nested.tsx`);
  assert.equal(r.status, 0);
  const out = JSON.parse(r.stdout);
  assert.deepEqual(Object.keys(out), ['tokens', 'skipped']);
  assert.equal(out.tokens.meta.source, 'code');
  assert.match(out.tokens.meta.synced, /^\d{4}-\d{2}-\d{2}$/);
  assert.equal(out.tokens.meta.paths.tokens.length, 2);
  assert.ok(Array.isArray(out.skipped));
  assert.equal(out.tokens.skipped, undefined);
});

test('a folder is read: every CSS and script file under it', () => {
  const r = run(`${fixtures}/css`);
  assert.equal(r.status, 0);
  const { tokens } = JSON.parse(r.stdout);
  assert.ok(tokens.color.tokens.some((t) => t.name === 'ground'));
  assert.ok(tokens.color.tokens.some((t) => t.name === 'surface-100'));
});

test('a folder with files that do not parse exits 0 and lists them in skipped', () => {
  const r = run(`${fixtures}/broken`);
  assert.equal(r.status, 0);
  const { skipped } = JSON.parse(r.stdout);
  assert.equal(skipped.length, 2);
  assert.ok(skipped.every((s) => /could not be parsed/.test(s.reason)));
});

test('--name sets the name of the system', () => {
  const r = run('--name', 'Acme', `${fixtures}/css/media.css`);
  assert.equal(r.status, 0);
  assert.equal(JSON.parse(r.stdout).tokens.name, 'Acme');
});

test('no paths is a usage error, exit 2', () => {
  const r = run();
  assert.equal(r.status, 2);
  assert.match(r.stderr, /usage/);
});

test('an unknown option is a usage error, exit 2', () => {
  assert.equal(run('--wat', `${fixtures}/css/media.css`).status, 2);
});

test('a missing file is an error, exit 2', () => {
  assert.equal(run(`${fixtures}/css/nope.css`).status, 2);
});

test('a file that is not CSS or a script is an error, exit 2', () => {
  const r = run(resolve(root, 'package.json'));
  assert.equal(r.status, 2);
  assert.match(r.stderr, /not a CSS/);
});

test('a parse error exits 2 and names the file', () => {
  const css = run(`${fixtures}/broken/broken.css`);
  assert.equal(css.status, 2);
  assert.match(css.stderr, /broken\.css/);
  const rn = run(`${fixtures}/broken/broken.ts`);
  assert.equal(rn.status, 2);
  assert.match(rn.stderr, /broken\.ts/);
});
