import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { launch, run } from './browser.js';

const ALL = [390, 820, 1440];
let browser;
before(async () => {
  browser = await launch();
});
after(async () => {
  await browser.close();
});

const selectors = (findings) => findings.map((f) => f.selector);

test('floor/focus-visible passes a default ring, a custom outline and a box-shadow ring', async () => {
  assert.deepEqual(await run(browser, 'floor/focus-visible', 'pass', { widths: ALL }), []);
});

test('floor/focus-visible fails an element with no ring and a ring that fades in', async () => {
  const findings = await run(browser, 'floor/focus-visible', 'fail');
  assert.deepEqual(selectors(findings), ['#bare', '#fade']);
  assert.match(findings[0].message, /No visible focus ring/);
  assert.match(findings[1].message, /fades in over 500 ms/);
});

test('finish/reserved-helper passes helpers and error slots that keep their space', async () => {
  assert.deepEqual(await run(browser, 'finish/reserved-helper', 'pass', { widths: ALL }), []);
});

test('finish/reserved-helper fails hidden, display none and zero-height helpers', async () => {
  const findings = await run(browser, 'finish/reserved-helper', 'fail');
  assert.equal(findings.length, 3);
  assert.ok(findings.every((f) => f.tier === 'finish'));
});

test('floor/no-load-errors passes a page with no script error and a working image', async () => {
  assert.deepEqual(await run(browser, 'floor/no-load-errors', 'pass', { widths: ALL }), []);
});

test('floor/no-load-errors fails a script error, a missing script and a broken image', async () => {
  const findings = await run(browser, 'floor/no-load-errors', 'fail');
  assert.equal(findings.length, 3);
  assert.ok(findings.some((f) => /boom on load/.test(f.message)));
  assert.ok(findings.some((f) => /missing-script\.js/.test(f.message)));
  assert.ok(findings.some((f) => f.selector === '#missing'));
});

test('floor/focus-visible passes rings drawn by :focus-within, by a ::after and inside a shadow root', async () => {
  assert.deepEqual(await run(browser, 'floor/focus-visible', 'pass-elsewhere', { widths: ALL }), []);
});

test('floor/focus-visible follows the focus into a shadow root', async () => {
  const findings = await run(browser, 'floor/focus-visible', 'fail-shadow');
  assert.deepEqual(selectors(findings), ['button']);
});

test('floor/focus-visible ignores a slow transition on a property that did not change', async () => {
  assert.deepEqual(await run(browser, 'floor/focus-visible', 'pass-other-transition', { widths: ALL }), []);
});

test('floor/no-load-errors does not report an svg image', async () => {
  assert.deepEqual(await run(browser, 'floor/no-load-errors', 'pass-svg', { widths: ALL }), []);
});

test('floor/focus-visible looks at the next siblings and skips a hidden input', async () => {
  assert.deepEqual(await run(browser, 'floor/focus-visible', 'pass-siblings', { widths: ALL }), []);
});
