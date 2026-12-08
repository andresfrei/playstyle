import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { chromium } from 'playwright';
import { parseArgs, shotName, capture, UsageError } from '../../plugins/playstyle/scripts/capture.js';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const fixture = resolve(root, 'tests/fixtures/rendered/cli/clean.html');

test('parseArgs reads out, widths, timeout and sources', () => {
  const o = parseArgs(['--out', 'x', '--widths', '390,1440', '--timeout', '5000', 'https://a.test/p', fixture]);
  assert.equal(o.out, 'x');
  assert.deepEqual(o.widths, [390, 1440]);
  assert.equal(o.timeout, 5000);
  assert.deepEqual(o.sources.map((s) => s.source), ['https://a.test/p', fixture]);
  assert.equal(o.sources[1].url, pathToFileURL(fixture).href);
});

test('parseArgs defaults to phone, tablet and desktop', () => {
  assert.deepEqual(parseArgs(['--out', 'x', 'http://localhost:3000/']).widths, [390, 820, 1440]);
});

test('parseArgs rejects bad input', () => {
  const bad = [
    [],
    ['--out', 'x'],
    ['http://a.test'],
    ['--out'],
    ['--out', 'x', '--widths', '10', 'http://a.test'],
    ['--out', 'x', '--widths', 'a,b', 'http://a.test'],
    ['--out', 'x', '--timeout', '0', 'http://a.test'],
    ['--out', 'x', '--nope', 'http://a.test'],
    ['--out', 'x', 'ftp://a.test/f'],
    ['--out', 'x', 'notes.txt'],
  ];
  for (const argv of bad) assert.throws(() => parseArgs(argv), UsageError, JSON.stringify(argv));
});

test('shotName is a safe png name, stable, and apart for different sources and widths', () => {
  const a = shotName('http://localhost:3000/lugares', 390);
  assert.match(a, /^[A-Za-z0-9-]+-[0-9a-f]{8}-390\.png$/);
  assert.equal(a, shotName('http://localhost:3000/lugares', 390));
  assert.notEqual(a, shotName('http://localhost:3000/lugares', 820));
  assert.notEqual(a, shotName('http://localhost:3000/lugares/', 390));
  assert.match(shotName('///', 390), /^page-/);
});

test('capture writes a PNG of a local html fixture', async (t) => {
  let browser;
  try {
    browser = await chromium.launch();
  } catch (error) {
    t.skip(`Chromium is not available: ${String(error.message).split('\n')[0]}`);
    return;
  }
  try {
    const out = mkdtempSync(join(tmpdir(), 'playstyle-capture-'));
    const { shots, errors } = await capture(parseArgs(['--out', out, '--widths', '390', fixture]), browser);
    assert.deepEqual(errors, []);
    assert.equal(shots.length, 1);
    assert.equal(shots[0].width, 390);
    assert.ok(existsSync(shots[0].path));
    assert.ok(statSync(shots[0].path).size > 0);
    assert.equal(readFileSync(shots[0].path).subarray(1, 4).toString(), 'PNG');
  } finally {
    await browser.close();
  }
});

test('capture reports a source that cannot load, without a shot', async (t) => {
  let browser;
  try {
    browser = await chromium.launch();
  } catch {
    t.skip('Chromium is not available');
    return;
  }
  try {
    const out = mkdtempSync(join(tmpdir(), 'playstyle-capture-'));
    const { shots, errors } = await capture(
      parseArgs(['--out', out, '--widths', '390', '--timeout', '3000', 'http://127.0.0.1:1/']),
      browser,
    );
    assert.deepEqual(shots, []);
    assert.equal(errors.length, 1);
    assert.equal(errors[0].width, 390);
  } finally {
    await browser.close();
  }
});

test('the critic agent can only read', () => {
  const text = readFileSync(resolve(root, 'plugins/playstyle/agents/critic.md'), 'utf8');
  const front = /^---\n([\s\S]*?)\n---/.exec(text)[1];
  assert.match(front, /^name: critic$/m);
  assert.match(front, /^description: .+/m);
  assert.equal(/^tools:\s*(.+)$/m.exec(front)[1].split(',').map((s) => s.trim()).join(','), 'Read,Glob,Grep');
});

test('the critique skill has a name and a description', () => {
  const text = readFileSync(resolve(root, 'plugins/playstyle/skills/critique/SKILL.md'), 'utf8');
  const front = /^---\n([\s\S]*?)\n---/.exec(text)[1];
  assert.match(front, /^name: critique$/m);
  assert.match(front, /^description: .{40,}/m);
});
