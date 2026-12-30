import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { cpSync, mkdtempSync, rmSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { fixtureUrl } from './browser.js';
import { parseArgs } from '../../plugins/playstyle/scripts/check-rendered.js';

const script = resolve(
  dirname(fileURLToPath(import.meta.url)),
  '../../plugins/playstyle/scripts/check-rendered.js',
);
const clean = pathToFileURL(
  resolve(dirname(fileURLToPath(import.meta.url)), '../fixtures/rendered/cli/clean.html'),
).href;

const cli = (...args) => spawnSync(process.execPath, [script, ...args], { encoding: 'utf8' });

test('exit 0 and JSON with no findings on a page that passes every rule', () => {
  const result = cli('--widths', '390,820', clean);
  assert.equal(result.status, 0, result.stderr);
  const out = JSON.parse(result.stdout);
  assert.deepEqual(out.findings, []);
  assert.equal(out.summary.total, 0);
  assert.deepEqual(out.summary.widths, [390, 820]);
});

test('exit 1 when a Floor rule fails, with the findings in the documented shape', () => {
  const result = cli('--widths', '390', fixtureUrl('floor/no-sideways-scroll', 'fail'));
  assert.equal(result.status, 1, result.stderr);
  const out = JSON.parse(result.stdout);
  assert.deepEqual(Object.keys(out.findings[0]).sort(), [
    'message',
    'rule',
    'selector',
    'tier',
    'url',
    'width',
  ]);
  assert.equal(out.summary.byTier.floor, out.findings.length);
  assert.equal(out.summary.byRule['floor/no-sideways-scroll'], 1);
});

test('exit 0 when only a Finish rule fails', () => {
  const result = cli('--widths', '390', fixtureUrl('finish/heading-rhythm', 'fail'));
  assert.equal(result.status, 0, result.stderr);
  const out = JSON.parse(result.stdout);
  assert.ok(out.findings.length > 0);
  assert.ok(out.findings.every((f) => f.tier !== 'floor'));
});

test('exit 2 with no URL, with a bad option and with a path that is not a URL', () => {
  for (const args of [[], ['--nope', clean], ['--widths', 'abc', clean], ['--mode', 'x', clean], ['./page.html']]) {
    const result = cli(...args);
    assert.equal(result.status, 2, `args ${JSON.stringify(args)}`);
    assert.match(result.stderr, /usage:/);
    assert.equal(result.stdout, '');
  }
});

test('exit 2 when a page cannot load', () => {
  const result = cli('--widths', '390', 'file:///no/such/page.html');
  assert.equal(result.status, 2);
  const out = JSON.parse(result.stdout);
  assert.match(out.errors[0].message, /did not load/);
  assert.equal(out.summary.errors, 1);
});

test('parseArgs reads widths, mode and timeout, and defaults to the three widths', () => {
  assert.deepEqual(parseArgs([clean]).widths, [390, 820, 1440]);
  const options = parseArgs(['--widths', '320,600', '--mode', 'read', '--timeout', '5000', clean]);
  assert.deepEqual(options.widths, [320, 600]);
  assert.equal(options.mode, 'read');
  assert.equal(options.timeout, 5000);
  assert.deepEqual(options.urls, [clean]);
});

test('parseArgs takes each of the three modes', () => {
  for (const mode of ['read', 'operate', 'landing']) {
    assert.equal(parseArgs(['--mode', mode, clean]).mode, mode);
  }
});

test('runs through a symlink to the script', () => {
  const dir = mkdtempSync(join(tmpdir(), 'check-rendered-'));
  try {
    const link = join(dir, 'check-rendered.js');
    symlinkSync(script, link);
    const result = spawnSync(process.execPath, [link, '--widths', '390', clean], { encoding: 'utf8' });
    assert.equal(result.status, 0, result.stderr);
    assert.equal(JSON.parse(result.stdout).summary.total, 0);
    // With no URL it must still run main and answer with the usage error.
    const usage = spawnSync(process.execPath, [link], { encoding: 'utf8' });
    assert.equal(usage.status, 2);
    assert.match(usage.stderr, /usage:/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('exit 2 and an error in `errors` when a page goes busy and runs out of time', () => {
  const busy = pathToFileURL(
    resolve(dirname(fileURLToPath(import.meta.url)), '../fixtures/rendered/cli/busy.html'),
  ).href;
  const started = Date.now();
  const result = cli('--widths', '390', '--timeout', '3000', busy);
  assert.equal(result.status, 2, result.stderr);
  const out = JSON.parse(result.stdout);
  assert.match(out.errors[0].message, /did not finish within 3000 ms/);
  assert.equal(out.summary.errors, 1);
  assert.ok(Date.now() - started < 20000, 'the run must not hang');
});

test('a missing dependency gives a JSON error and exit 2, never exit 1', () => {
  // A copy of the plugin in a folder with no node_modules above it: Playwright is missing.
  const dir = mkdtempSync(join(tmpdir(), 'check-rendered-nodeps-'));
  try {
    cpSync(resolve(dirname(script), '..'), join(dir, 'playstyle'), { recursive: true });
    const copy = join(dir, 'playstyle/scripts/check-rendered.js');
    const result = spawnSync(process.execPath, [copy, '--widths', '390', clean], { encoding: 'utf8' });
    assert.equal(result.status, 2, result.stderr);
    const out = JSON.parse(result.stdout);
    assert.deepEqual(out.findings, []);
    assert.match(out.errors[0].message, /could not run/);
    assert.equal(out.summary.errors, 1);
    assert.ok(!('theme' in out.summary));
    const themed = spawnSync(process.execPath, [copy, '--theme', 'dark', clean], { encoding: 'utf8' });
    assert.equal(themed.status, 2, themed.stderr);
    assert.equal(JSON.parse(themed.stdout).summary.theme, 'dark');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('a page with 120 links that have `transition: all .3s` ends well within the budget, not with exit 2', () => {
  const links = pathToFileURL(
    resolve(dirname(fileURLToPath(import.meta.url)), '../fixtures/rendered/cli/many-links.html'),
  ).href;
  const started = Date.now();
  const result = cli('--widths', '390,1440', links);
  assert.notEqual(result.status, 2, result.stderr + result.stdout.slice(0, 500));
  assert.ok([0, 1].includes(result.status));
  assert.deepEqual(JSON.parse(result.stdout).errors, []);
  assert.ok(Date.now() - started < 15000, `took ${Date.now() - started} ms`);
});
