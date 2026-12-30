// Runs the rendered rules on URLs in headless Chromium, at several widths.
// Each rule lives in its own module, named by rule id (floor/contrast.js ...) and
// exports: `id`, `check(page, ctx)` returning [{ selector, message }], and optionally
// `appliesAt(ctx)` to skip a width, and `setup(page)` that runs before the page loads
// and returns an async function giving the findings (for what only events can show).
//
// A rule with `modes` in rules.json runs only on a page of one of those modes: the `mode`
// option, `<meta name="playstyle-mode">`, or data-mode on <html> or <body>, in that order.
// A module that exports `elements = true` runs on every page and looks for the elements
// marked with data-mode itself. A rule with `except` is left out of the pages of those modes.
//
// A page of mode `piece` is loaded once more, in a window of its own size (pieces/formats.js),
// and checked there only. Its rules get `ctx.piece`, which a screen does not have.
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadChromium } from '../../lib/deps.js';
import { installHelpers } from './dom.js';
import { DEFAULT_WIDTHS } from './widths.js';
import { PieceError, resolvePiece } from '../../pieces/formats.js';

import * as contrast from './floor/contrast.js';
import * as tapTarget from './floor/tap-target.js';
import * as noSidewaysScroll from './floor/no-sideways-scroll.js';
import * as textOverflow from './floor/text-overflow.js';
import * as visibleAtRest from './floor/visible-at-rest.js';
import * as noLoadErrors from './floor/no-load-errors.js';
import * as liveLinks from './floor/live-links.js';
import * as pageIdentity from './finish/page-identity.js';
import * as steadyPictures from './finish/steady-pictures.js';
import * as minTextSize from './floor/min-text-size.js';
import * as lineLength from './reflex/line-length.js';
import * as firstScreen from './reflex/first-screen.js';
import * as shortOpening from './reflex/short-opening.js';
import * as noPatternGround from './reflex/no-pattern-ground.js';
import * as headingRhythm from './finish/heading-rhythm.js';
import * as straggler from './finish/straggler.js';
import * as noCardTrio from './reflex/no-card-trio.js';
import * as noFalseSteps from './reflex/no-false-steps.js';
import * as labelOnOneLine from './finish/label-on-one-line.js';
import * as reservedHelper from './finish/reserved-helper.js';
import * as noTrackedCaps from './reflex/no-tracked-caps.js';
import * as clearMargins from './reflex/clear-margins.js';
import * as titleFromAfar from './reflex/title-from-afar.js';
import * as fewWords from './reflex/few-words.js';
import * as fewSizes from './finish/few-sizes.js';
import * as focusVisible from './floor/focus-visible.js';
import * as movingContent from './floor/moving-content.js';
import * as sameOnPhone from './finish/same-on-phone.js';
import * as textOnPicture from './floor/text-on-picture.js';
import * as scannableCode from './floor/scannable-code.js';
import * as sharpPictures from './finish/sharp-pictures.js';

export { DEFAULT_WIDTHS };
const HEIGHT = 900;

const here = dirname(fileURLToPath(import.meta.url));
const catalog = JSON.parse(readFileSync(resolve(here, '../../rules/rules.json'), 'utf8'));
const entryOf = new Map(catalog.map((rule) => [rule.id, rule]));

// The first two read the page as it arrives, and what comes after them changes it: contrast and
// visible-at-rest scroll and reveal, which steady-pictures must not see, and visible-at-rest leaves
// the pointer at (0, 0), where it can pause or start a :hover animation, and finishes every finite
// one, which moving-content must not see.
// focus-visible is last: it moves the focus and adds a style to the page.
const modules = [
  steadyPictures,
  movingContent,
  contrast,
  tapTarget,
  noSidewaysScroll,
  textOverflow,
  visibleAtRest,
  noLoadErrors,
  liveLinks,
  pageIdentity,
  // The rules of a piece that read its pixels want it as it arrives: contrast has left it at the
  // top and without its style. They leave it so too, and come after no-load-errors, since
  // sharp-pictures asks for the pictures again.
  textOnPicture,
  scannableCode,
  sharpPictures,
  minTextSize,
  lineLength,
  firstScreen,
  shortOpening,
  noPatternGround,
  headingRhythm,
  sameOnPhone,
  straggler,
  noCardTrio,
  noFalseSteps,
  labelOnOneLine,
  reservedHelper,
  noTrackedCaps,
  clearMargins,
  titleFromAfar,
  fewWords,
  fewSizes,
  focusVisible,
];

export const rules = modules.map((module) => {
  const entry = entryOf.get(module.id);
  if (!entry) throw new Error(`rendered rule ${module.id} is not in rules.json`);
  return { ...module, tier: entry.tier, modes: entry.modes, except: entry.except };
});

// Lets the animations that end finish, so that what is still hidden is waiting for
// something else. Looping animations are ignored. Waits at most 3 s.
async function settle(page, ms) {
  await page
    .evaluate(async () => {
      const finite = document
        .getAnimations()
        .filter((a) => Number.isFinite(a.effect?.getComputedTiming().endTime));
      await Promise.race([
        Promise.all(finite.map((a) => a.finished.catch(() => {}))),
        new Promise((done) => setTimeout(done, 3000)),
      ]);
    })
    .catch(() => {});
  await page.waitForTimeout(ms);
}

// Puts the theme on the root element and takes every transition it starts to its end, however
// long it is. Ending a parent's can start one on a child that inherits the value, hence the rounds.
async function applyTheme(page, theme) {
  await page.evaluate((id) => {
    document.documentElement.setAttribute('data-theme', id);
    for (let round = 0; round < 100; round++) {
      const running = document.getAnimations().filter((a) => a instanceof CSSTransition);
      if (running.length === 0) return;
      for (const transition of running) transition.finish();
    }
  }, theme);
}

// One page in one window: a screen at one width, or a piece at its size. `timeout` is a budget
// for everything the page takes (the load and every rule), so a page that goes busy cannot hang
// the run: when it runs out, the context is closed and the page is reported in `errors`. Gives
// `declared`, with no rule run, when the page says it is a piece and `piece` was not given.
async function checkPage(browser, url, viewport, options, piece) {
  const { timeout } = options;
  const { width } = viewport;
  const findings = [];
  const errors = [];
  const context = await browser.newContext({
    viewport,
    colorScheme: options.theme === 'dark' ? 'dark' : 'light', // light is Playwright's default
  });
  let timer;
  let over = false;
  const limit = new Promise((resolve) => {
    timer = setTimeout(() => resolve('timeout'), timeout);
  });
  const work = runPage(context, url, width, options, piece, findings, errors, () => over);
  let declared;
  try {
    const first = await Promise.race([work.then((value) => ({ value })), limit]);
    declared = first.value;
    if (first === 'timeout') {
      over = true;
      errors.length = 0;
      findings.length = 0;
      errors.push({ url, width, message: `The page did not finish within ${timeout} ms` });
      work.catch(() => {});
    }
  } finally {
    clearTimeout(timer);
    let guard;
    await Promise.race([
      context.close().catch(() => {}),
      new Promise((done) => {
        guard = setTimeout(done, 5000);
      }),
    ]);
    clearTimeout(guard);
  }
  return { findings, errors, declared };
}

async function runPage(context, url, width, options, piece, findings, errors, isOver) {
  const { rules: chosen, mode, widths, timeout, settleMs, theme } = options;
  const page = await context.newPage();
  await page.addInitScript(installHelpers);
  const ctx = piece ? { width, widths: [width], mode, piece } : { width, widths, mode };
  const active = chosen.filter((rule) => !rule.appliesAt || rule.appliesAt(ctx));
  const collectors = new Map();
  for (const rule of active) if (rule.setup) collectors.set(rule, rule.setup(page));

  let response;
  try {
    response = await page.goto(url, { waitUntil: 'load', timeout });
  } catch (error) {
    if (!isOver()) errors.push({ url, width, message: `The page did not load: ${error.message.split('\n')[0]}` });
    return;
  }
  if (response && response.status() >= 400) {
    errors.push({ url, width, message: `The page answered ${response.status()}` });
    return;
  }
  if (url.startsWith('http')) {
    await page.waitForLoadState('networkidle', { timeout: 3000 }).catch(() => {});
  }
  if (theme) {
    try {
      await applyTheme(page, theme);
    } catch (error) {
      if (!isOver()) errors.push({ url, width, message: `The theme could not be set: ${error.message.split('\n')[0]}` });
      return;
    }
  }
  await settle(page, settleMs);

  let pageMode = 'piece';
  try {
    if (!piece) {
      pageMode = await page.evaluate((forced) => window.__playstyle.pageMode(forced), mode ?? null);
      if (pageMode === 'piece') {
        return await page.evaluate(() => ({
          size: document.querySelector('meta[name="playstyle:size"]')?.content,
          seen: document.querySelector('meta[name="playstyle:seen"]')?.content,
        }));
      }
    }
  } catch (error) {
    if (!isOver()) errors.push({ url, width, message: `The mode of the page could not be read: ${error.message.split('\n')[0]}` });
    return;
  }

  // What the helpers cannot tell from the page: a piece may be one by the --mode option alone.
  if (piece) await page.evaluate(() => (window.__playstyle.onPiece = true)).catch(() => {});

  for (const rule of active) {
    if (isOver()) return;
    if (rule.modes && !rule.elements && !rule.modes.includes(pageMode)) continue;
    if (rule.except?.includes(pageMode)) continue;
    try {
      const result = collectors.has(rule) ? await collectors.get(rule)() : await rule.check(page, ctx);
      if (isOver()) return;
      for (const item of result) {
        findings.push({
          rule: rule.id,
          tier: rule.tier,
          url,
          width,
          selector: item.selector,
          message: item.message,
        });
      }
    } catch (error) {
      if (isOver()) return;
      errors.push({ url, width, rule: rule.id, message: `The rule failed to run: ${error.message.split('\n')[0]}` });
    }
  }
}

export function summarize(findings, errors, urls, widths) {
  const byRule = {};
  const byTier = { floor: 0, reflex: 0, finish: 0 };
  for (const f of findings) {
    byRule[f.rule] = (byRule[f.rule] ?? 0) + 1;
    byTier[f.tier]++;
  }
  return { urls: urls.length, widths, total: findings.length, byTier, byRule, errors: errors.length };
}

// options: widths, mode ('read', 'operate', 'landing' or 'piece'), rules, browser, settleMs, and
// timeout (ms): the total budget of each load of a page, rules included. theme: an id set as
// data-theme on the root after the load, with the dark colour scheme when it is `dark`; then in
// `summary` too. `summary.pieces` is there when a URL is a piece, and `summary.widths` then holds
// the widths only if another URL is a screen.
export async function checkUrls(urls, options = {}) {
  const widths = options.widths ?? DEFAULT_WIDTHS;
  const settings = {
    rules: options.rules ?? rules,
    mode: options.mode,
    timeout: options.timeout ?? 30000,
    settleMs: options.settleMs ?? 100,
    widths,
    theme: options.theme,
  };
  const browser = options.browser ?? (await (await loadChromium()).launch());
  const findings = [];
  const errors = [];
  const pieces = [];
  let screens = 0;
  const add = (result) => {
    findings.push(...result.findings);
    errors.push(...result.errors);
  };
  const checkPiece = async (url, width, { size, seen }) => {
    let piece;
    try {
      piece = resolvePiece(size, seen);
    } catch (error) {
      if (!(error instanceof PieceError)) throw error;
      errors.push({ url, width, message: error.message });
      return;
    }
    pieces.push({ url, format: piece.format, width: piece.width, height: piece.height });
    add(await checkPage(browser, url, { width: piece.width, height: piece.height }, settings, piece));
  };
  try {
    for (const url of urls) {
      let declared;
      for (const width of widths) {
        const result = await checkPage(browser, url, { width, height: HEIGHT }, settings);
        add(result);
        declared = result.declared;
        if (declared) {
          await checkPiece(url, width, declared);
          break;
        }
      }
      if (!declared) screens++;
    }
  } finally {
    if (!options.browser) await browser.close();
  }
  const summary = summarize(findings, errors, urls, screens > 0 ? widths : []);
  if (settings.theme) summary.theme = settings.theme;
  if (pieces.length > 0) summary.pieces = pieces;
  return { findings, errors, summary };
}
