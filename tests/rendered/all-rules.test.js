import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { launch, fixtureUrl } from './browser.js';
import { checkUrls } from '../../plugins/playstyle/checker/rendered/index.js';

let browser;
before(async () => {
  browser = await launch();
});
after(async () => {
  await browser.close();
});

// Every rule runs, one after the other, on the same page. A rule must leave the page as
// it found it: no animation restarted, no focus or scroll left behind.
const everything = (url, widths) => checkUrls([url], { widths, settleMs: 20, browser });

test('all rules together pass a page with a slide-in heading under overflow-x hidden and a rise-in text in a mask', async () => {
  const url = fixtureUrl('cli', 'animated');
  const { findings, errors } = await everything(url, [390, 820, 1440]);
  assert.deepEqual(errors, []);
  assert.deepEqual(findings, []);
});

test('all rules together pass the clean page at every width', async () => {
  const { findings, errors } = await everything(fixtureUrl('cli', 'clean'), [390, 820, 1440]);
  assert.deepEqual(errors, []);
  assert.deepEqual(findings, []);
});
