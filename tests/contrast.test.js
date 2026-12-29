import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { contrastOf } from '../plugins/playstyle/scripts/contrast.js';

const SCRIPT = resolve(dirname(fileURLToPath(import.meta.url)), '../plugins/playstyle/scripts/contrast.js');
const run = (...args) => spawnSync(process.execPath, [SCRIPT, ...args], { encoding: 'utf8' });

test('a pair that passes and one that fails, in the order given', () => {
  const { status, stdout } = run('#000', '#fff', '#777777', 'white');
  assert.equal(status, 0);
  assert.deepEqual(JSON.parse(stdout), [
    { foreground: '#000', background: '#fff', ratio: 21, text: true, large: true },
    // 4.478: the grey known for missing 4.5 by a hair.
    { foreground: '#777777', background: 'white', ratio: 4.47, text: false, large: true },
  ]);
});

test('large text needs 3, and the order of the colours does not matter', () => {
  assert.equal(contrastOf('#949494', '#fff').large, true); // 3.03
  assert.equal(contrastOf('#959595', '#fff').large, false); // 2.99
  assert.equal(contrastOf('#fff', '#949494').ratio, contrastOf('#949494', '#fff').ratio);
});

test('a foreground with alpha is laid over its background', () => {
  // Half black over white is the grey 127.5.
  const half = contrastOf('rgba(0, 0, 0, 0.5)', '#fff');
  assert.ok(half.ratio > 3.9 && half.ratio < 4.05, String(half.ratio));
  assert.equal(contrastOf('transparent', '#fff').ratio, 1);
});

test('what cannot be answered is an error that names the colour, not a number', () => {
  for (const [args, message] of [
    [[], /usage/],
    [['#000'], /usage/],
    [['oklch(0.5 0.1 200)', '#fff'], /cannot read the colour `oklch/],
    [['#000', 'rgba(255, 255, 255, 0.5)'], /not opaque/],
  ]) {
    const { status, stdout, stderr } = run(...args);
    assert.equal(status, 2);
    assert.equal(stdout, '');
    assert.match(stderr, message);
  }
});
