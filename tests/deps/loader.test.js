import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, sep } from 'node:path';
import { deriveDataDir, dataDir, resolveDependency, loadDependency, useBrowsersFolder } from '../../plugins/playstyle/lib/deps.js';

const scratch = mkdtempSync(join(tmpdir(), 'playstyle-deps-'));
test.after(() => rmSync(scratch, { recursive: true, force: true }));

// A package whose index says where it was installed.
function fakePackage(nodeModules, name, label) {
  const dir = join(nodeModules, name);
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, 'package.json'), JSON.stringify({ name, version: '1.0.0', main: 'index.js' }));
  writeFileSync(join(dir, 'index.js'), `module.exports = { label: ${JSON.stringify(label)} };\n`);
}

test('the data folder is derived from an installed plugin cache folder', () => {
  const file = ['', 'home', 'u', '.claude', 'plugins', 'cache', 'playstyle', 'playstyle', '0.1.0', 'lib', 'deps.js'].join(sep);
  assert.equal(deriveDataDir(file), ['', 'home', 'u', '.claude', 'plugins', 'data', 'playstyle-playstyle'].join(sep));
});

test('the derived id replaces characters outside letters, digits, _ and -', () => {
  const file = ['', 'h', 'plugins', 'cache', 'my.market', 'my plugin', '1.0.0', 'lib', 'deps.js'].join(sep);
  assert.equal(deriveDataDir(file), ['', 'h', 'plugins', 'data', 'my-plugin-my-market'].join(sep));
});

test('nothing is derived outside a plugin cache folder', () => {
  assert.equal(deriveDataDir(['', 'home', 'u', 'dev', 'playstyle', 'plugins', 'playstyle', 'lib', 'deps.js'].join(sep)), null);
  // too short to hold marketplace, plugin, version and a file
  assert.equal(deriveDataDir(['', 'h', 'plugins', 'cache', 'm', 'p'].join(sep)), null);
});

test('CLAUDE_PLUGIN_DATA wins over the derived folder; empty or unexpanded counts as unset', () => {
  const file = ['', 'h', 'plugins', 'cache', 'm', 'p', '1', 'lib', 'deps.js'].join(sep);
  assert.equal(dataDir({ env: { CLAUDE_PLUGIN_DATA: join(scratch, 'd') }, file }), join(scratch, 'd'));
  const derived = ['', 'h', 'plugins', 'data', 'p-m'].join(sep);
  assert.equal(dataDir({ env: {}, file }), derived);
  assert.equal(dataDir({ env: { CLAUDE_PLUGIN_DATA: '' }, file }), derived);
  assert.equal(dataDir({ env: { CLAUDE_PLUGIN_DATA: '${CLAUDE_PLUGIN_DATA}' }, file }), derived);
  assert.equal(dataDir({ env: {}, file: join(scratch, 'x', 'deps.js') }), null);
});

test('the data folder is tried first, then the plugin', () => {
  const data = join(scratch, 'order-data');
  const plugin = join(scratch, 'order-plugin');
  fakePackage(join(data, 'node_modules'), 'both-dep', 'data');
  fakePackage(join(plugin, 'node_modules'), 'both-dep', 'plugin');
  fakePackage(join(plugin, 'node_modules'), 'plugin-only-dep', 'plugin');
  const from = join(plugin, 'lib', 'deps.js');

  const both = resolveDependency('both-dep', { dataDir: data, from });
  assert.equal(both.from, 'data');
  assert.ok(both.file.startsWith(join(data, 'node_modules')));

  const only = resolveDependency('plugin-only-dep', { dataDir: data, from });
  assert.equal(only.from, 'plugin');
  assert.ok(only.file.startsWith(join(plugin, 'node_modules')));

  const noData = resolveDependency('both-dep', { dataDir: null, from });
  assert.equal(noData.from, 'plugin');
});

test('a dependency in neither place throws one error that says where it looked', () => {
  const data = join(scratch, 'none-data');
  mkdirSync(data, { recursive: true });
  assert.throws(
    () => resolveDependency('nowhere-dep', { dataDir: data, from: join(scratch, 'none-plugin', 'deps.js') }),
    /nowhere-dep is not installed.*node_modules or from the plugin/,
  );
});

test('loadDependency imports the module it resolved', async () => {
  const data = join(scratch, 'load-data');
  fakePackage(join(data, 'node_modules'), 'load-dep', 'from-data');
  const module = await loadDependency('load-dep', { dataDir: data, from: join(scratch, 'load-plugin', 'deps.js') });
  assert.equal(module.default.label, 'from-data');
  await assert.rejects(
    loadDependency('load-missing', { dataDir: data, from: join(scratch, 'load-plugin', 'deps.js') }),
    /not installed/,
  );
});

test('the real dependencies resolve in the development repo', async () => {
  const module = await loadDependency('postcss', { dataDir: null });
  assert.equal(typeof (module.default ?? module).parse, 'function');
});

test('PLAYWRIGHT_BROWSERS_PATH is set to <data>/browsers only when that folder exists and the variable is unset', () => {
  const data = join(scratch, 'browsers-data');
  mkdirSync(data, { recursive: true });
  const env = {};
  assert.equal(useBrowsersFolder({ env, dataDir: data }), null);
  assert.equal(env.PLAYWRIGHT_BROWSERS_PATH, undefined);
  mkdirSync(join(data, 'browsers'));
  assert.equal(useBrowsersFolder({ env, dataDir: data }), join(data, 'browsers'));
  assert.equal(env.PLAYWRIGHT_BROWSERS_PATH, join(data, 'browsers'));
  const chosen = { PLAYWRIGHT_BROWSERS_PATH: '/elsewhere' };
  assert.equal(useBrowsersFolder({ env: chosen, dataDir: data }), '/elsewhere');
  assert.equal(chosen.PLAYWRIGHT_BROWSERS_PATH, '/elsewhere');
  assert.equal(useBrowsersFolder({ env: {}, dataDir: null }), null);
});
