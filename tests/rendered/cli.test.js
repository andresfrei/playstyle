import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { dirname, resolve } from 'node:path';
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
