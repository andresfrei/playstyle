// Runs the rendered rules on URLs in headless Chromium, at several widths.
// Each rule lives in its own module, named by rule id (floor/contrast.js ...) and
// exports: `id`, `check(page, ctx)` returning [{ selector, message }], and optionally
// `appliesAt(ctx)` to skip a width, and `setup(page)` that runs before the page loads
// and returns an async function giving the findings (for what only events can show).
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { installHelpers } from './dom.js';

import * as contrast from './floor/contrast.js';
import * as tapTarget from './floor/tap-target.js';
import * as noSidewaysScroll from './floor/no-sideways-scroll.js';
import * as textOverflow from './floor/text-overflow.js';
import * as visibleAtRest from './floor/visible-at-rest.js';
import * as noLoadErrors from './floor/no-load-errors.js';
import * as minTextSize from './floor/min-text-size.js';
import * as lineLength from './reflex/line-length.js';
import * as headingRhythm from './finish/heading-rhythm.js';
import * as straggler from './finish/straggler.js';
import * as reservedHelper from './finish/reserved-helper.js';
import * as focusVisible from './floor/focus-visible.js';

export const DEFAULT_WIDTHS = [390, 820, 1440];
const HEIGHT = 900;

const here = dirname(fileURLToPath(import.meta.url));
const catalog = JSON.parse(readFileSync(resolve(here, '../../rules/rules.json'), 'utf8'));
const tierOf = new Map(catalog.map((rule) => [rule.id, rule.tier]));

// focus-visible is last: it moves the focus and adds a style to the page.
const modules = [
  contrast,
  tapTarget,
  noSidewaysScroll,
  textOverflow,
  visibleAtRest,
  noLoadErrors,
  minTextSize,
  lineLength,
  headingRhythm,
  straggler,
  reservedHelper,
  focusVisible,
];

export const rules = modules.map((module) => {
  const tier = tierOf.get(module.id);
  if (!tier) throw new Error(`rendered rule ${module.id} is not in rules.json`);
  return { ...module, tier };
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

async function checkPage(browser, url, width, options) {
  const { rules: chosen, mode, timeout, settleMs } = options;
  const findings = [];
  const errors = [];
  const context = await browser.newContext({ viewport: { width, height: HEIGHT } });
  try {
    const page = await context.newPage();
    await page.addInitScript(installHelpers);
    const ctx = { width, mode };
    const active = chosen.filter((rule) => !rule.appliesAt || rule.appliesAt(ctx));
    const collectors = new Map();
    for (const rule of active) if (rule.setup) collectors.set(rule, rule.setup(page));

    let response;
    try {
      response = await page.goto(url, { waitUntil: 'load', timeout });
    } catch (error) {
      errors.push({ url, width, message: `The page did not load: ${error.message.split('\n')[0]}` });
      return { findings, errors };
    }
    if (response && response.status() >= 400) {
      errors.push({ url, width, message: `The page answered ${response.status()}` });
      return { findings, errors };
    }
    if (url.startsWith('http')) {
      await page.waitForLoadState('networkidle', { timeout: 3000 }).catch(() => {});
    }
    await settle(page, settleMs);

    for (const rule of active) {
      try {
        const result = collectors.has(rule) ? await collectors.get(rule)() : await rule.check(page, ctx);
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
        errors.push({ url, width, rule: rule.id, message: `The rule failed to run: ${error.message.split('\n')[0]}` });
      }
    }
  } finally {
    await context.close();
  }
  return { findings, errors };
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

// options: widths, mode ('read' or 'operate'), rules, browser, timeout (ms), settleMs.
export async function checkUrls(urls, options = {}) {
  const widths = options.widths ?? DEFAULT_WIDTHS;
  const settings = {
    rules: options.rules ?? rules,
    mode: options.mode,
    timeout: options.timeout ?? 30000,
    settleMs: options.settleMs ?? 100,
  };
  const browser = options.browser ?? (await chromium.launch());
  const findings = [];
  const errors = [];
  try {
    for (const url of urls) {
      for (const width of widths) {
        const result = await checkPage(browser, url, width, settings);
        findings.push(...result.findings);
        errors.push(...result.errors);
      }
    }
  } finally {
    if (!options.browser) await browser.close();
  }
  return { findings, errors, summary: summarize(findings, errors, urls, widths) };
}
