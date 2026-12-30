import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { launch, fixtureUrl } from './browser.js';
import { checkUrls, rules } from '../../plugins/playstyle/checker/rendered/index.js';
import { installHelpers } from '../../plugins/playstyle/checker/rendered/dom.js';
import { atViewport } from '../../plugins/playstyle/checker/rendered/viewport.js';

let browser;
before(async () => {
  browser = await launch();
});
after(async () => {
  await browser.close();
});

const LINE = 'reflex/line-length';
const seen = (more) => ({
  id: 'reflex/example',
  tier: 'reflex',
  check: async () => [{ selector: 'body', message: 'ran' }],
  ...more,
});

// How many times the rule ran on a fixture of reflex/line-length.
async function ran(rule, kind, mode) {
  const { findings, errors } = await checkUrls([fixtureUrl(LINE, kind)], {
    widths: [390],
    settleMs: 0,
    mode,
    browser,
    rules: [rule],
  });
  assert.deepEqual(errors, []);
  return findings.length;
}

test('a rule with modes runs only on a page of one of them, by the option or the meta', async () => {
  const landing = seen({ modes: ['landing'] });
  assert.equal(await ran(landing, 'undeclared', 'landing'), 1);
  assert.equal(await ran(landing, 'landing-meta'), 1);
  for (const mode of ['read', 'operate', undefined]) {
    assert.equal(await ran(landing, 'undeclared', mode), 0, String(mode));
  }
});

test('the option wins over what the page declares', async () => {
  assert.equal(await ran(seen({ modes: ['landing'] }), 'landing-meta', 'operate'), 0);
});

test('a page with one element marked as Landing is not a landing', async () => {
  assert.equal(await ran(seen({ modes: ['landing'] }), 'landing-element'), 0);
  assert.equal(await ran(seen({ modes: ['landing'], elements: true }), 'landing-element'), 1);
});

test('a rule without modes runs on every page', async () => {
  for (const mode of ['landing', 'read', 'operate', undefined]) {
    assert.equal(await ran(seen(), 'undeclared', mode), 1, String(mode));
  }
});

test('a rule that listens to the load is left out of the other modes too', async () => {
  const listening = seen({ modes: ['landing'], setup: () => async () => [{ selector: 'window', message: 'ran' }] });
  assert.equal(await ran(listening, 'undeclared', 'landing'), 1);
  assert.equal(await ran(listening, 'undeclared', 'read'), 0);
});

test('the rules take their modes from rules.json', () => {
  assert.deepEqual(rules.find((r) => r.id === LINE).modes, ['read', 'landing', 'piece']);
  assert.equal(rules.find((r) => r.id === 'floor/contrast').modes, undefined);
});

async function open() {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await context.newPage();
  await page.addInitScript(installHelpers);
  await page.goto(fixtureUrl('cli', 'buttons'));
  return { page, close: () => context.close() };
}

test('isButton takes buttons and padded links with a background or a whole border, never a card', async () => {
  const { page, close } = await open();
  const taken = await page.evaluate(() =>
    [...document.querySelectorAll('button, [role], input, a')]
      .filter((el) => window.__playstyle.isButton(el))
      .map((el) => el.id),
  );
  assert.deepEqual(taken, ['button', 'role', 'submit', 'filled', 'outlined']);
  await close();
});

async function openWide(kind) {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await context.newPage();
  await page.goto(fixtureUrl('cli', kind));
  await page.evaluate(() => {
    for (const a of document.getAnimations()) if (Number.isFinite(a.effect.getComputedTiming().endTime)) a.finish();
  });
  const block = () =>
    page.evaluate(() => {
      const el = document.getElementById('block');
      return [el.textContent, getComputedStyle(el).opacity];
    });
  return { page, block, close: () => context.close() };
}

test('atViewport waits for a late redraw, on the way in and on the way back', async () => {
  const { page, block, close } = await openWide('redraw');
  const phone = await atViewport(page, { width: 390, height: 844 }, block);
  assert.deepEqual(phone, ['phone', '1']);
  assert.deepEqual(await block(), ['desktop', '1']);
  await close();
});

test('atViewport ends the entrance animation it started again, never the endless one', async () => {
  const { page, block, close } = await openWide('entrance');
  await atViewport(page, { width: 390, height: 844 }, async () => {});
  assert.equal((await block())[1], '1');
  const loop = await page.evaluate(() => document.getElementById('loop').getAnimations()[0].playState);
  assert.equal(loop, 'running');
  await close();
});

test('atViewport reads the page at another size, with its transitions ended, and leaves it as it was', async () => {
  const { page, close } = await open();
  const look = () =>
    page.evaluate(() => ({
      width: innerWidth,
      height: innerHeight,
      wide: document.querySelector('#only-wide').checkVisibility(),
      fold: document.querySelector('#fold').getBoundingClientRect().height,
      y: scrollY,
    }));
  await page.evaluate(() => window.scrollTo(0, 500));
  const before = await look();
  const phone = await atViewport(page, { width: 390, height: 844 }, look);
  assert.deepEqual(phone, { width: 390, height: 844, wide: false, fold: 844, y: 0 });
  assert.deepEqual(await look(), before);
  await assert.rejects(
    atViewport(page, { width: 390, height: 844 }, async () => {
      throw new Error('broken');
    }),
    /broken/,
  );
  assert.deepEqual(await look(), before);
  await close();
});
