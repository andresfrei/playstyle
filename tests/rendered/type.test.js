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

test('floor/contrast passes text that meets 4.5:1, large text at 3:1, disabled text and gradients', async () => {
  assert.deepEqual(await run(browser, 'floor/contrast', 'pass', { widths: ALL }), []);
});

test('floor/contrast fails text under 4.5:1', async () => {
  const findings = await run(browser, 'floor/contrast', 'fail');
  assert.equal(findings.length, 2);
  assert.equal(findings[0].selector, '#faint');
  assert.match(findings[0].message, /2\.85:1/);
});

test('floor/min-text-size passes 14 px running text and 11 to 12 px functional text', async () => {
  assert.deepEqual(await run(browser, 'floor/min-text-size', 'pass', { widths: ALL }), []);
});

test('floor/min-text-size fails running text under 13 px and functional text under 11 px', async () => {
  const findings = await run(browser, 'floor/min-text-size', 'fail');
  assert.deepEqual(selectors(findings), ['#running', '#label']);
  assert.match(findings[0].message, /Running/);
  assert.match(findings[1].message, /Functional/);
});

test('reflex/line-length passes a column of 45 to 75 characters on a Read screen', async () => {
  assert.deepEqual(await run(browser, 'reflex/line-length', 'pass', { widths: ALL }), []);
});

test('reflex/line-length fails a line that is too long on a Read screen', async () => {
  const findings = await run(browser, 'reflex/line-length', 'fail', { widths: [1440] });
  assert.deepEqual(selectors(findings), ['#wide']);
  assert.equal(findings[0].tier, 'reflex');
});

test('finish/heading-rhythm passes a heading closer to its content', async () => {
  assert.deepEqual(await run(browser, 'finish/heading-rhythm', 'pass', { widths: ALL }), []);
});

test('finish/heading-rhythm fails a heading closer to what precedes it', async () => {
  const findings = await run(browser, 'finish/heading-rhythm', 'fail');
  assert.deepEqual(selectors(findings), ['body > h2']);
  assert.equal(findings[0].tier, 'finish');
});

test('finish/straggler passes a short heading and a balanced one', async () => {
  assert.deepEqual(await run(browser, 'finish/straggler', 'pass', { widths: ALL }), []);
});

test('finish/straggler fails a heading that ends in one word', async () => {
  const findings = await run(browser, 'finish/straggler', 'fail');
  assert.deepEqual(selectors(findings), ['#alone']);
});
