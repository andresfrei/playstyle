import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { launch, fixtureUrl, run } from './browser.js';
import { checkUrls, rules } from '../../plugins/playstyle/checker/rendered/index.js';

let browser;
before(async () => {
  browser = await launch();
});
after(async () => {
  await browser.close();
});

const ALL = [390, 820, 1440];
const FIRST = 'reflex/first-screen';
const SHORT = 'reflex/short-opening';
const GROUND = 'reflex/no-pattern-ground';

// Findings of one rule on the cases.html of its fixtures, with a query.
async function cases(id, query, widths = [390]) {
  const { findings, errors } = await checkUrls([`${fixtureUrl(id, 'cases')}?${query}`], {
    widths,
    settleMs: 0,
    browser,
    rules: rules.filter((r) => r.id === id),
  });
  assert.deepEqual(errors, []);
  return findings;
}

const brief = (findings) => findings.map((f) => [f.width, f.selector, f.message]);

test('the three rules run only on a landing', async () => {
  for (const id of [FIRST, SHORT, GROUND]) {
    assert.notDeepEqual(await run(browser, id, 'fail'), [], id);
    assert.deepEqual(await run(browser, id, 'fail', { mode: 'read' }), [], id);
  }
});

test(`${FIRST} passes a heading and an action on the first screen`, async () => {
  assert.deepEqual(await run(browser, FIRST, 'pass', { widths: ALL }), []);
});

test(`${FIRST} looks at 390 x 844 and at 1280 x 800, and says by how much`, async () => {
  const findings = await run(browser, FIRST, 'fail', { widths: ALL });
  assert.deepEqual(findings.map((f) => [f.width, f.selector]), [[390, '#main'], [1440, '#main']]);
  assert.match(findings[0].message, /At 390 x 844 the main action \("Book a bike"\) starts 16 px below the first screen and ends 64 px below it/);
  assert.match(findings[1].message, /At 1280 x 800 the main action .* starts 60 px below .* ends 108 px below/);
});

test(`${FIRST} allows 1 px on each size`, async () => {
  // The action ends at 148 + gap.
  assert.deepEqual(await cases(FIRST, 'gap=653', [1440]), []);
  const [wide] = await cases(FIRST, 'gap=654', [1440]);
  assert.match(wide.message, /is cut: it ends 2 px below/);
  assert.deepEqual(await cases(FIRST, 'gap=697'), []);
  assert.equal((await cases(FIRST, 'gap=698')).length, 1);
});

test(`${FIRST} judges the heading too, below and past the edge`, async () => {
  const low = await cases(FIRST, 'case=low&gap=760');
  assert.deepEqual(low.map((f) => f.selector), ['#title']);
  assert.match(low[0].message, /main heading is cut: it ends 16 px below/);
  assert.deepEqual(await cases(FIRST, 'case=wide&w=391'), []);
  const [wide] = await cases(FIRST, 'case=wide&w=400');
  assert.match(wide.message, /main heading goes 10 px past the right edge/);
});

test(`${FIRST} takes the solid action, else the first one, else the first after the heading`, async () => {
  assert.deepEqual(brief(await cases(FIRST, 'case=ghostFirst&gap=900')).map((f) => f[1]), ['#main']);
  assert.deepEqual(brief(await cases(FIRST, 'case=onlyGhost&gap=900')).map((f) => f[1]), ['#main']);
  assert.deepEqual(brief(await cases(FIRST, 'case=after&gap=900')).map((f) => f[1]), ['#main']);
  assert.deepEqual(await cases(FIRST, 'case=none'), []);
  assert.deepEqual(await cases(FIRST, 'case=navOnly'), []);
});

test(`${FIRST} runs on a phone and at the widest width from 1024`, async () => {
  assert.equal((await cases(FIRST, 'gap=900', [480])).length, 1);
  assert.deepEqual(await cases(FIRST, 'gap=900', [481]), []);
  assert.deepEqual(await cases(FIRST, 'gap=900', [1023]), []);
  assert.equal((await cases(FIRST, 'gap=900', [1024])).length, 1);
  assert.deepEqual((await cases(FIRST, 'gap=900', [1440, 1920])).map((f) => f.width), [1920]);
});

test(`${FIRST} says nothing without an h1 or without a first section`, async () => {
  assert.deepEqual(await cases(FIRST, 'case=noH1&gap=900'), []);
  assert.deepEqual(await cases(FIRST, 'case=whole&gap=900'), []);
});

test(`${SHORT} passes 60 words and two actions, without the bar, the pictures and hidden text`, async () => {
  assert.deepEqual(await run(browser, SHORT, 'pass', { widths: ALL }), []);
});

test(`${SHORT} gives one finding for each limit passed, with the number`, async () => {
  const findings = await run(browser, SHORT, 'fail');
  assert.deepEqual(findings.map((f) => f.selector), ['#opening', '#opening', '#opening']);
  assert.match(findings[0].message, /holds 2 headings/);
  assert.match(findings[1].message, /holds 3 actions/);
  assert.match(findings[2].message, /holds 63 words; cut it to 60/);
});

test(`${SHORT} allows 60 words and not 61`, async () => {
  assert.deepEqual(await cases(SHORT, 'words=60', ALL), []);
  const [finding] = await cases(SHORT, 'words=61');
  assert.match(finding.message, /holds 61 words/);
});

test('the opening is found among boxes, in a main and around a header', async () => {
  const at = async (name) => (await cases(SHORT, `case=${name}`, [1440])).map((f) => [f.selector, f.message.match(/\d+ words/)?.[0]]);
  assert.deepEqual(await at('divs'), [['#root > div.hero:nth-of-type(2)', '70 words']]);
  assert.deepEqual(await at('main'), [['body > main > div.hero', '70 words']]);
  assert.deepEqual(await at('single'), [['#only', '70 words']]);
  assert.deepEqual(await at('headerInside'), [['#all', '70 words']]);
  assert.deepEqual(await at('wrapping'), [['#first', '70 words']]);
});

test('no opening is told when the page does not show where it ends', async () => {
  for (const name of ['whole', 'loose', 'looseAfter', 'noH1']) {
    assert.deepEqual(await cases(SHORT, `case=${name}`), [], name);
  }
});

test(`${GROUND} passes a hatch, a single line, wide stripes, glows, images, noise and small grids`, async () => {
  assert.deepEqual(await run(browser, GROUND, 'pass', { widths: ALL }), []);
});

test(`${GROUND} fails a grid behind the first section`, async () => {
  const findings = await run(browser, GROUND, 'fail', { widths: ALL });
  assert.deepEqual(findings.map((f) => f.selector), ['#opening', '#opening', '#opening']);
  assert.match(findings[0].message, /A grid of lines \(40 px tile\)/);
});

test(`${GROUND} sees it on the page, a wrapper, a pseudo-element, a layer and an svg`, async () => {
  const seen = {
    dots: ['body', 'dots'],
    html: ['html', 'lines'],
    wrapper: ['#wrap', 'lines'],
    repeating: ['#opening::after', 'lines'],
    layer: ['#layer', 'lines'],
    tileSvg: ['#opening', 'lines'],
    dotSvg: ['#opening', 'dots'],
    inline: ['#art', 'lines'],
  };
  for (const [name, [selector, kind]] of Object.entries(seen)) {
    const findings = await cases(GROUND, `case=${name}`);
    assert.deepEqual(findings.map((f) => f.selector), [selector], name);
    assert.match(findings[0].message, new RegExp(`grid of ${kind}`), name);
  }
});

test(`${GROUND} leaves lines in one direction`, async () => {
  assert.deepEqual(await cases(GROUND, 'case=split'), []);
  assert.deepEqual(await cases(GROUND, 'case=oneWaySvg'), []);
});

test(`${GROUND} thresholds: tile 120 px, line and dot 4 px, layer 60% by half`, async () => {
  const count = async (query) => (await cases(GROUND, query)).length;
  assert.equal(await count('case=grid&tile=120'), 1);
  assert.equal(await count('case=grid&tile=121'), 0);
  assert.equal(await count('case=inline&tile=120'), 1);
  assert.equal(await count('case=inline&tile=121'), 0);
  assert.equal(await count('case=grid&line=4'), 1);
  assert.equal(await count('case=grid&line=5'), 0);
  // At least three times the line's width of something else between two lines.
  assert.equal(await count('case=grid&line=4&tile=16'), 1);
  assert.equal(await count('case=grid&line=4&tile=15'), 0);
  assert.equal(await count('case=dots&line=4'), 1);
  assert.equal(await count('case=dots&line=5'), 0);
  assert.equal(await count('case=layer&w=61&h=51'), 1);
  assert.equal(await count('case=layer&w=55&h=100'), 0);
  assert.equal(await count('case=layer&w=100&h=45'), 0);
});
