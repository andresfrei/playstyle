import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { launch, run, fixtureUrl } from './browser.js';
import { checkUrls, rules } from '../../plugins/playstyle/checker/rendered/index.js';

const ALL = [390, 820, 1440];
let browser;
before(async () => {
  browser = await launch();
});
after(async () => {
  await browser.close();
});

const LINKS = 'floor/live-links';
const IDENTITY = 'finish/page-identity';
const PICTURES = 'finish/steady-pictures';
const selectors = (findings) => findings.map((f) => f.selector);

test('floor/live-links passes links that lead somewhere and the ones it cannot judge', async () => {
  assert.deepEqual(await run(browser, LINKS, 'pass', { widths: ALL }), []);
  assert.deepEqual(await run(browser, LINKS, 'base'), []);
});

test('floor/live-links fails empty, hash, script and missing links, also in what is closed', async () => {
  const findings = await run(browser, LINKS, 'fail');
  assert.deepEqual(
    selectors(findings),
    ['#empty', '#spaces', '#hash', '#js', '#semi', '#void', '#missing', '#samefile', '#closed', '#menu', '#area', '#text', '#field'],
  );
  assert.equal(findings[0].tier, 'floor');
  assert.match(findings[0].message, /^The link "Empty" has an empty href;/);
  assert.match(findings[2].message, /^The link "Get started" points to "#" alone/);
  assert.match(findings[5].message, /"JavaScript:void\(0\);", which does nothing/);
  assert.match(findings[6].message, /points to "#pricing" and no element/);
  assert.match(findings[9].message, /^The link "Home"/);
});

test('floor/live-links fails addresses that hold nothing, and the link of a drawing', async () => {
  const findings = await run(browser, LINKS, 'more');
  assert.deepEqual(
    selectors(findings),
    ['#bang', '#end', '#nohost', '#mail', '#tel', '#undef', '#voidq', '#voidu', '#svg-hash', '#svg-missing',
      '#percent', '#controls'],
  );
  assert.match(findings[0].message, /points to "#!" alone/);
  assert.match(findings[1].message, /"more\.html#", with nothing after the "#"/);
  assert.match(findings[2].message, /"https:\/\/", which no browser can read/);
  assert.match(findings[3].message, /"mailto:" with nothing after it/);
});

test('floor/live-links does not report a part that an open shadow root has, nested ones too', async () => {
  assert.deepEqual(selectors(await run(browser, LINKS, 'shadow')), ['#other', '#hash']);
});

test('floor/live-links gives at most 20 findings, at every width', async () => {
  const findings = await run(browser, LINKS, 'many', { widths: ALL });
  assert.equal(findings.length, 60);
  assert.equal(new Set(selectors(findings)).size, 20);
});

test('finish/page-identity passes a page with the four, by property or name', async () => {
  for (const kind of ['pass', 'twitter', 'og-url', 'og-secure', 'drawing']) {
    assert.deepEqual(await run(browser, IDENTITY, kind, { widths: ALL }), [], kind);
  }
});

test('finish/page-identity fails each empty one, once, at the first width', async () => {
  const findings = await run(browser, IDENTITY, 'fail', { widths: ALL });
  assert.deepEqual(selectors(findings), ['html', 'head', 'head', 'head']);
  assert.ok(findings.every((f) => f.width === 390));
  const said = findings.map((f) => f.message);
  assert.match(said[0], /no language/);
  assert.match(said[1], /no title/);
  assert.match(said[2], /no description/);
  assert.match(said[3], /no picture/);
});

test('finish/steady-pictures passes pictures that keep their place or cannot be judged', async () => {
  assert.deepEqual(await run(browser, PICTURES, 'pass', { widths: ALL }), []);
});

test('finish/steady-pictures fails each picture with no place of its own', async () => {
  const findings = await run(browser, PICTURES, 'fail');
  assert.deepEqual(
    selectors(findings),
    ['#bare', '#width-only', '#both-auto', '#height-undone', '#ratio-no-width', '#percent', '#percent-chain',
      '#min-height', '#row-centred', '#forty', '#waiting', '#video', '#video-poster'],
  );
  assert.match(findings[0].message, /this picture of 390 x 293 px/);
  assert.match(findings[9].message, /40 x 40 px/);
  assert.match(findings[11].message, /this video of 390 x 150 px/);
});

test('finish/steady-pictures fails one not loaded, short rows, implicit grid rows and growth by content', async () => {
  const findings = await run(browser, PICTURES, 'more');
  assert.deepEqual(
    selectors(findings),
    ['#far-bare', '#row-short', '#pair-a', '#pair-b', '#svg-no-size', '#auto-row', '#implicit-row', '#grow-content'],
  );
  assert.match(findings[0].message, /has not loaded yet and takes 0 x 0 px/);
});

test('finish/steady-pictures gives at most 20 findings', async () => {
  assert.equal((await run(browser, PICTURES, 'many')).length, 20);
});

test('finish/steady-pictures takes a picture in a fixed box as in the first screen', async () => {
  assert.deepEqual(selectors(await run(browser, PICTURES, 'fixed')), ['#floating']);
});

test('finish/steady-pictures fails lazy pictures seen in the first screen, by a third or 100 px', async () => {
  const findings = await run(browser, PICTURES, 'lazy');
  assert.deepEqual(selectors(findings), ['#seen', '#a-third', '#hundred', '#icon-40']);
  assert.match(findings[1].message, /50 of its 150 px/);
  assert.match(findings[2].message, /100 of its 600 px/);
});

test('finish/steady-pictures reads the page before the rules that scroll, with all the rules', async () => {
  const { findings, errors } = await checkUrls([fixtureUrl(PICTURES, 'scrolled')], {
    widths: [390],
    settleMs: 20,
    browser,
  });
  assert.deepEqual(errors, []);
  assert.deepEqual(findings.filter((f) => f.rule === PICTURES), []);
});

test('the three rules run only on a landing', async () => {
  for (const [rule, kind] of [[LINKS, 'fail'], [IDENTITY, 'fail'], [PICTURES, 'fail']]) {
    assert.deepEqual(await run(browser, rule, kind, { mode: 'read' }), [], rule);
  }
});
