import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { launch, run } from './browser.js';

const ALL = [390, 820, 1440];
const TRIO = 'reflex/no-card-trio';
const STEPS = 'reflex/no-false-steps';
const LABEL = 'finish/label-on-one-line';
let browser;
before(async () => {
  browser = await launch();
});
after(async () => {
  await browser.close();
});

const selectors = (findings) => findings.map((f) => f.selector);

for (const rule of [TRIO, STEPS, LABEL]) {
  test(`${rule} passes its passing fixture at every width`, async () => {
    assert.deepEqual(await run(browser, rule, 'pass', { widths: ALL }), []);
  });

  test(`${rule} says nothing on a page that is not a landing`, async () => {
    assert.deepEqual(await run(browser, rule, 'fail', { widths: ALL, mode: 'read' }), []);
  });
}

test('reflex/no-card-trio fails each row once, on its container, with the number of tiles', async () => {
  const findings = await run(browser, TRIO, 'fail', { widths: [1440] });
  assert.deepEqual(
    selectors(findings),
    ['#svg', '#near', '#emoji', '#wrapped', '#glyphs', '#masks', '#big', '#four'],
  );
  assert.match(findings[0].message, /A row of 3 equal tiles/);
  assert.match(findings.at(-1).message, /A row of 4 equal tiles/);
});

test('reflex/no-card-trio leaves tiles stacked on a phone', async () => {
  assert.deepEqual(await run(browser, TRIO, 'fail', { widths: [390] }), []);
});

test('reflex/no-false-steps fails each run once, with its numbers', async () => {
  const findings = await run(browser, STEPS, 'fail', { widths: [390, 1440] });
  const runs = ['#alone', '#slash', '#headings', '#flex', '#counters'];
  assert.deepEqual(selectors(findings), [...runs, ...runs]);
  assert.match(findings[0].message, /^3 labels numbered 01, 02, 03 /);
  assert.match(findings[1].message, /^4 labels numbered 01 to 04 .* put them in an ol$/);
});

test('finish/label-on-one-line fails buttons and main navigation links that wrap, at every width', async () => {
  const findings = await run(browser, LABEL, 'fail', { widths: ALL });
  const wrapped = ['#navlink', '#button', '#link', '#nested', '#flexed', '#sixty', '#footer'];
  assert.deepEqual(selectors(findings), [...wrapped, ...wrapped, ...wrapped]);
  assert.match(findings[0].message, /^The label "What it brings" wraps onto 2 lines/);
  assert.match(findings[1].message, /^The label "Join the waiting list today" wraps onto 2 lines/);
  assert.match(findings[5].message, /^The label "Join the waiting list today and hear fro\.\.\." wraps/);
});
