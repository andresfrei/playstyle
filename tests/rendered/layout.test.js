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

test('floor/no-sideways-scroll passes a page that fits, and one with an inner scroll box', async () => {
  assert.deepEqual(await run(browser, 'floor/no-sideways-scroll', 'pass', { widths: ALL }), []);
});

test('floor/no-sideways-scroll fails a 900 px box on the phone and the tablet, not on the desktop', async () => {
  const findings = await run(browser, 'floor/no-sideways-scroll', 'fail', { widths: ALL });
  assert.deepEqual(selectors(findings), ['#wide', '#wide']);
  assert.deepEqual(findings.map((f) => f.width), [390, 820]);
  assert.equal(findings[0].rule, 'floor/no-sideways-scroll');
  assert.equal(findings[0].tier, 'floor');
});

test('floor/tap-target passes padded targets, a label around a checkbox, inline links and a grown hit area', async () => {
  assert.deepEqual(await run(browser, 'floor/tap-target', 'pass', { widths: [390, 820] }), []);
});

test('floor/tap-target fails targets under 44 px', async () => {
  const findings = await run(browser, 'floor/tap-target', 'fail');
  assert.deepEqual(selectors(findings), ['#tiny', '#short']);
});

test('floor/tap-target does not apply at desktop width', async () => {
  assert.deepEqual(await run(browser, 'floor/tap-target', 'fail', { widths: [1440] }), []);
});

test('floor/text-overflow passes an ellipsis, a scroll box, a collapsed panel and a clear overlay', async () => {
  assert.deepEqual(await run(browser, 'floor/text-overflow', 'pass', { widths: ALL }), []);
});

test('floor/text-overflow fails clipped text and covered text', async () => {
  const findings = await run(browser, 'floor/text-overflow', 'fail');
  assert.deepEqual(selectors(findings), ['#clipped', '#covered']);
  assert.match(findings[0].message, /cut off/);
  assert.match(findings[1].message, /covered/);
});

test('floor/visible-at-rest passes an animation that ends visible, tooltips, hidden and off-canvas content', async () => {
  assert.deepEqual(await run(browser, 'floor/visible-at-rest', 'pass', { widths: ALL }), []);
});

test('floor/visible-at-rest fails content left at opacity 0 or moved off the page', async () => {
  const findings = await run(browser, 'floor/visible-at-rest', 'fail');
  assert.deepEqual(selectors(findings), ['#reveal', '#gone']);
});
