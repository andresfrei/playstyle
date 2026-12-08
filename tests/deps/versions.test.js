import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const readJson = (path) => JSON.parse(readFileSync(resolve(root, path), 'utf8'));

test('the plugin and the root package.json declare the same dependency versions', () => {
  const rootDeps = readJson('package.json').dependencies;
  const pluginDeps = readJson('plugins/playstyle/package.json').dependencies;
  assert.deepEqual(pluginDeps, rootDeps);
});

test('the plugin dependency versions are exact', () => {
  for (const [name, version] of Object.entries(readJson('plugins/playstyle/package.json').dependencies)) {
    assert.match(version, /^\d+\.\d+\.\d+$/, `${name} is not an exact version`);
  }
});

test('the plugin package.json is private, ESM, and has no dev dependencies', () => {
  const pkg = readJson('plugins/playstyle/package.json');
  assert.equal(pkg.private, true);
  assert.equal(pkg.type, 'module');
  assert.equal(pkg.devDependencies, undefined);
});

test('the SessionStart hook runs install-deps.js and passes the data folder', () => {
  const hooks = readJson('plugins/playstyle/hooks/hooks.json').hooks.SessionStart;
  const command = hooks.flatMap((entry) => entry.hooks).map((h) => h.command).join('\n');
  assert.match(command, /\$\{CLAUDE_PLUGIN_ROOT\}\/scripts\/install-deps\.js/);
  assert.match(command, /\$\{CLAUDE_PLUGIN_DATA\}/);
});
