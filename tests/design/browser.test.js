import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { cpSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { promisify } from 'node:util';
import { chromium } from 'playwright';
import { buildPage } from '../../plugins/playstyle/scripts/design-page.js';

const run = promisify(execFile);

const here = dirname(fileURLToPath(import.meta.url));
const FULL = resolve(here, '../fixtures/design/full');

// Chromium's own notice that the sandbox stopped the script of a drawing.
const BLOCKED = /^Blocked script execution in .*sandboxed/;

test('the page opened from the disk, in the browser', async (t) => {
  let browser;
  try {
    browser = await chromium.launch();
  } catch (error) {
    return t.skip(`Chromium is not available: ${String(error.message).split('\n')[0]}`);
  }
  t.after(() => browser.close());

  const folder = mkdtempSync(join(tmpdir(), 'design page #'));
  cpSync(FULL, folder, { recursive: true });
  const file = join(folder, 'index.html');
  writeFileSync(file, buildPage(folder).html);

  const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, colorScheme: 'dark' });
  const problems = [];
  page.on('requestfailed', (request) => problems.push(`failed ${request.url()}`));
  page.on('pageerror', (error) => problems.push(error.message));
  page.on('console', (message) => {
    if (message.type() === 'error' && !BLOCKED.test(message.text())) problems.push(message.text());
  });
  await page.goto(pathToFileURL(file).href);
  await page.evaluate(() => document.querySelectorAll('iframe').forEach((frame) => (frame.loading = 'eager')));
  await page.waitForLoadState('networkidle');

  // The drawings are loaded with their sheets, and no script of theirs has run. A file is its
  // own origin, so the page cannot read a frame: the test reads each one through the browser.
  const frames = page.frames().slice(1);
  assert.equal(frames.length, 5);
  const button = frames.find((frame) => frame.url().endsWith('components/button.html'));
  assert.deepEqual(
    await button.evaluate(() => ({
      button: document.querySelector('button').textContent,
      ground: getComputedStyle(document.body).backgroundColor,
      ran: document.body.dataset.ran ?? null,
    })),
    { button: 'Add to cart', ground: 'rgb(16, 20, 15)', ran: null },
  );

  // Each swatch has the colour of its theme, whatever the system says.
  const swatches = await page.evaluate(() =>
    [...document.querySelectorAll('.ps-swatch[style*="var(--action)"]')].map((swatch) => [
      swatch.closest('[data-theme]').dataset.theme,
      getComputedStyle(swatch).backgroundColor,
    ]),
  );
  assert.deepEqual(swatches, [['light', 'rgb(31, 107, 58)'], ['dark', 'rgb(111, 207, 143)']]);

  for (const width of [390, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    const { scroll, gaps } = await page.evaluate(() => ({
      scroll: document.documentElement.scrollWidth,
      // A scaled frame fills its box exactly.
      gaps: [...document.querySelectorAll('.ps-fit')].map((box) =>
        Math.abs(box.firstElementChild.getBoundingClientRect().width - box.getBoundingClientRect().width),
      ),
    }));
    assert.equal(scroll, width, `no sideways scroll at ${width}`);
    for (const gap of gaps) assert.ok(gap < 1, `gap ${gap} at ${width}`);
    // And lays out at the width it is drawn at, whatever the size it is shown at.
    const layouts = await Promise.all(frames.slice(1).map((frame) => frame.evaluate(() => innerWidth)));
    assert.deepEqual(layouts, [390, 390, 390, 1080]);
  }
  assert.deepEqual(problems, []);
});

test('the page keeps the rendered rules it is there to help others keep', async (t) => {
  const folder = mkdtempSync(join(tmpdir(), 'design-page-'));
  cpSync(FULL, folder, { recursive: true });
  const file = join(folder, 'index.html');
  writeFileSync(file, buildPage(folder).html);
  const checker = resolve(here, '../../plugins/playstyle/scripts/check-rendered.js');
  const { stdout } = await run(process.execPath, [checker, '--widths', '390,1440', pathToFileURL(file).href]).catch((error) => error);
  const { findings, errors } = JSON.parse(stdout);
  if (errors.some((e) => /Executable doesn't exist|playwright install/.test(e.message))) return t.skip('Chromium is not available');
  assert.deepEqual({ findings, errors }, { findings: [], errors: [] });
});
