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

const lines = (kind, options) => run(browser, 'reflex/line-length', kind, options);

test('reflex/line-length counts no minimum at phone width, on Read and on Landing', async () => {
  for (const mode of ['read', 'landing']) {
    assert.deepEqual(await lines('short', { mode, widths: [390, 480] }), [], mode);
    for (const width of [481, 1440]) {
      const findings = await lines('short', { mode, widths: [width] });
      assert.deepEqual(selectors(findings), ['#short'], `${mode} ${width}`);
      assert.match(findings[0].message, /prose should have 45 to 75$/);
    }
  }
});

test('reflex/line-length keeps the maximum at phone width', async () => {
  for (const mode of ['read', 'landing']) {
    for (const width of [390, 480]) {
      const findings = await lines('phone-long', { mode, widths: [width] });
      assert.deepEqual(selectors(findings), ['#small'], `${mode} ${width}`);
      assert.match(findings[0].message, /prose should have at most 75$/);
    }
  }
});

test('reflex/line-length runs on a Landing declared by the option or the meta', async () => {
  assert.deepEqual(selectors(await lines('undeclared', { mode: 'landing', widths: [1440] })), ['#wide']);
  assert.deepEqual(selectors(await lines('landing-meta', { widths: [1440] })), ['#wide']);
});

test('reflex/line-length checks only the element marked as Landing, also with operate forced', async () => {
  for (const mode of [undefined, 'operate']) {
    assert.deepEqual(selectors(await lines('landing-element', { mode, widths: [1440] })), ['#inside']);
  }
});

test('reflex/line-length finds nothing on Operate or with no mode', async () => {
  for (const mode of [undefined, 'operate']) {
    assert.deepEqual(await lines('undeclared', { mode, widths: ALL }), []);
  }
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

test('floor/contrast skips text over an image, and uses the dark canvas of color-scheme: dark', async () => {
  assert.deepEqual(await run(browser, 'floor/contrast', 'pass-over-image', { widths: ALL }), []);
  assert.deepEqual(await run(browser, 'floor/contrast', 'pass-dark', { widths: ALL }), []);
});

test('floor/contrast reads text inside display: contents elements', async () => {
  assert.deepEqual(await run(browser, 'floor/contrast', 'pass-contents', { widths: ALL }), []);
  const findings = await run(browser, 'floor/contrast', 'fail-contents');
  assert.deepEqual(selectors(findings), ['#in-wrapper', '#own']);
});

test('floor/contrast passes icons, field edges and focus rings that reach 3:1', async () => {
  assert.deepEqual(await run(browser, 'floor/contrast', 'pass-controls', { widths: ALL }), []);
});

test('floor/contrast fails a faint icon-only button, a faint field edge and a faint focus ring', async () => {
  const findings = await run(browser, 'floor/contrast', 'fail-controls');
  assert.deepEqual(selectors(findings), ['#icon > svg', '#edge', '#ring']);
  assert.match(findings[0].message, /Icon/);
  assert.match(findings[1].message, /Field edge/);
  assert.match(findings[2].message, /Focus ring/);
});

test('floor/min-text-size does not check text inside an svg', async () => {
  assert.deepEqual(await run(browser, 'floor/min-text-size', 'pass-svg', { widths: ALL }), []);
});

test('floor/contrast skips text over a ::before that paints a background', async () => {
  assert.deepEqual(await run(browser, 'floor/contrast', 'pass-pseudo', { widths: ALL }), []);
});

test('floor/contrast takes the canvas colour from body when html has no background', async () => {
  assert.deepEqual(await run(browser, 'floor/contrast', 'pass-body-canvas', { widths: ALL }), []);
});

test('floor/contrast treats a transparent border as no edge', async () => {
  assert.deepEqual(await run(browser, 'floor/contrast', 'pass-transparent-border', { widths: ALL }), []);
});
