import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { installDeps, main } from '../../plugins/playstyle/scripts/install-deps.js';

const scratch = mkdtempSync(join(tmpdir(), 'playstyle-install-'));
test.after(() => rmSync(scratch, { recursive: true, force: true }));

const PACKAGE = JSON.stringify({ dependencies: { alpha: '1.0.0', beta: '2.0.0' } });
let counter = 0;

// A plugin folder with a package.json, and an empty data folder.
function setup(pkg = PACKAGE) {
  const dir = join(scratch, `case-${counter++}`);
  const root = join(dir, 'root');
  const data = join(dir, 'data');
  mkdirSync(root, { recursive: true });
  writeFileSync(join(root, 'package.json'), pkg);
  return { root, data };
}

// Records each command; npm "installs" the dependencies, the Chromium install makes the folder.
function fakeRunner({ failNpm = false, failBrowser = false } = {}) {
  const calls = [];
  const exec = (command, args, { cwd, env } = {}) => {
    calls.push({ command, args, cwd, env });
    if (command === 'npm') {
      if (failNpm) return { status: 1, message: 'ENOTFOUND registry' };
      for (const name of ['alpha', 'beta']) {
        mkdirSync(join(cwd, 'node_modules', name), { recursive: true });
        writeFileSync(join(cwd, 'node_modules', name, 'package.json'), '{}');
      }
      return { status: 0, message: '' };
    }
    if (failBrowser) return { status: 1, message: 'download failed' };
    mkdirSync(join(cwd, 'browsers'), { recursive: true });
    return { status: 0, message: '' };
  };
  return { calls, exec };
}

const hasBrowser = (data) => existsSync(join(data, 'browsers'));

test('installs when the data folder is empty: copies package.json, runs npm, then installs Chromium', async () => {
  const { root, data } = setup();
  const { calls, exec } = fakeRunner();
  const result = await installDeps({ root, data, exec, hasBrowser });
  assert.deepEqual({ installed: result.installed, browser: result.browser, warnings: result.warnings }, { installed: true, browser: true, warnings: [] });
  assert.equal(readFileSync(join(data, 'package.json'), 'utf8'), PACKAGE);
  assert.equal(calls.length, 2);
  assert.deepEqual([calls[0].command, ...calls[0].args], ['npm', 'install', '--omit=dev', '--no-audit', '--no-fund']);
  assert.equal(calls[0].cwd, data);
  assert.equal(calls[1].command, process.execPath);
  assert.deepEqual(calls[1].args, [join(data, 'node_modules', 'playwright', 'cli.js'), 'install', '--only-shell', 'chromium']);
  assert.equal(calls[1].env.PLAYWRIGHT_BROWSERS_PATH, join(data, 'browsers'));
});

test('does nothing when package.json matches and the browser is present', async () => {
  const { root, data } = setup();
  await installDeps({ root, data, ...fakeRunner(), hasBrowser });
  const { calls, exec } = fakeRunner();
  const result = await installDeps({ root, data, exec, hasBrowser });
  assert.equal(calls.length, 0);
  assert.deepEqual({ installed: result.installed, browser: result.browser }, { installed: false, browser: false });
});

test('installs again when package.json differs', async () => {
  const { root, data } = setup();
  await installDeps({ root, data, ...fakeRunner(), hasBrowser });
  const changed = JSON.stringify({ dependencies: { alpha: '1.0.1', beta: '2.0.0' } });
  writeFileSync(join(root, 'package.json'), changed);
  const { calls, exec } = fakeRunner();
  const result = await installDeps({ root, data, exec, hasBrowser });
  assert.equal(result.installed, true);
  assert.deepEqual(calls.map((c) => c.command), ['npm']);
  assert.equal(readFileSync(join(data, 'package.json'), 'utf8'), changed);
});

test('installs again when package.json matches but a dependency is gone', async () => {
  const { root, data } = setup();
  await installDeps({ root, data, ...fakeRunner(), hasBrowser });
  rmSync(join(data, 'node_modules', 'beta'), { recursive: true });
  const { calls, exec } = fakeRunner();
  await installDeps({ root, data, exec, hasBrowser });
  assert.deepEqual(calls.map((c) => c.command), ['npm']);
});

test('installs only the browser when the dependencies are in place and the browser is not', async () => {
  const { root, data } = setup();
  await installDeps({ root, data, ...fakeRunner(), hasBrowser });
  rmSync(join(data, 'browsers'), { recursive: true });
  const { calls, exec } = fakeRunner();
  const result = await installDeps({ root, data, exec, hasBrowser });
  assert.deepEqual(calls.map((c) => c.command), [process.execPath]);
  assert.equal(result.browser, true);
});

test('an install killed half way is redone: package.json copied but no success record', async () => {
  const { root, data } = setup();
  // The listed dependencies are in place, but npm was killed before it finished their own.
  for (const name of ['alpha', 'beta']) {
    mkdirSync(join(data, 'node_modules', name), { recursive: true });
    writeFileSync(join(data, 'node_modules', name, 'package.json'), '{}');
  }
  writeFileSync(join(data, 'package.json'), readFileSync(join(root, 'package.json'), 'utf8'));
  const runner = fakeRunner();
  const result = await installDeps({ root, data, exec: runner.exec, hasBrowser: async () => true });
  assert.equal(result.installed, true);
  assert.equal(existsSync(join(data, '.playstyle-installed')), true);
});

test('a failed npm install removes the copied package.json, skips the browser and warns', async () => {
  const { root, data } = setup();
  const { calls, exec } = fakeRunner({ failNpm: true });
  const result = await installDeps({ root, data, exec, hasBrowser });
  assert.equal(existsSync(join(data, 'package.json')), false);
  assert.equal(calls.length, 1);
  assert.equal(result.installed, false);
  assert.match(result.warnings[0], /npm install failed: ENOTFOUND registry/);
  // the next session tries again
  const retry = fakeRunner();
  await installDeps({ root, data, exec: retry.exec, hasBrowser });
  assert.equal(retry.calls[0].command, 'npm');
});

test('a failed Chromium install keeps the dependencies, warns, and is retried', async () => {
  const { root, data } = setup();
  const result = await installDeps({ root, data, exec: fakeRunner({ failBrowser: true }).exec, hasBrowser });
  assert.equal(result.installed, true);
  assert.equal(existsSync(join(data, 'package.json')), true);
  assert.match(result.warnings[0], /Chromium install failed: download failed/);
  const retry = fakeRunner();
  await installDeps({ root, data, exec: retry.exec, hasBrowser });
  assert.deepEqual(retry.calls.map((c) => c.command), [process.execPath]);
});

test('main always returns 0 and warns on one line: failure, no data folder, or a crash', async () => {
  const { root, data } = setup();
  const warnings = [];
  const warn = (line) => warnings.push(line);

  assert.equal(await main([data], { root, warn, exec: fakeRunner({ failNpm: true }).exec, hasBrowser }), 0);
  assert.equal(warnings.length, 1);
  assert.match(warnings[0], /^playstyle: npm install failed/);
  assert.ok(!warnings[0].includes('\n'));

  warnings.length = 0;
  assert.equal(await main([], { root, warn, env: {}, exec: fakeRunner().exec, hasBrowser }), 0);
  // a derived or absent data folder: either installs or warns, never throws
  assert.ok(warnings.length <= 1);

  warnings.length = 0;
  const crash = () => {
    throw new Error('boom\nsecond line');
  };
  assert.equal(await main([join(scratch, 'crash')], { root, warn, exec: crash, hasBrowser }), 0);
  assert.deepEqual(warnings, ['playstyle: dependencies not installed: boom']);

  warnings.length = 0;
  assert.equal(await main([join(scratch, 'nopkg')], { root: join(scratch, 'no-such-root'), warn, hasBrowser }), 0);
  assert.equal(warnings.length, 1);
});

test('main with the data folder as an argument ignores an unexpanded placeholder', async () => {
  const { root } = setup();
  const warnings = [];
  const code = await main(['${CLAUDE_PLUGIN_DATA}'], { root, warn: (l) => warnings.push(l), env: {} });
  assert.equal(code, 0);
});
