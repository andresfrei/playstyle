import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { chromium } from 'playwright';
import { LAUNCH, renderFile } from '../../plugins/playstyle/render/file.js';
import { buildPage } from '../../plugins/playstyle/scripts/design-page.js';

const here = dirname(fileURLToPath(import.meta.url));
const CSS_SCRIPT = resolve(here, '../../plugins/playstyle/scripts/tokens-css.js');
// Barlow Condensed 600, OFL (see LICENSE beside it). The family is renamed in the tokens, so a
// copy installed on the machine cannot stand in for the file.
const FONT = resolve(here, '../fixtures/design/fonts/barlow-condensed-latin-600-normal.woff2');

const SAMPLE = '<span style="font: 40px var(--font-title); white-space: nowrap">mmmmiiii</span>';
const FALLBACK = '<span style="font: 40px monospace; white-space: nowrap">mmmmiiii</span>';

// A design folder whose tokens.css the script wrote, with one drawing that uses the font.
function design(fonts, families) {
  const folder = mkdtempSync(join(tmpdir(), 'design fonts #'));
  mkdirSync(join(folder, 'fonts'));
  copyFileSync(FONT, join(folder, 'fonts', 'Test Condensed.woff2'));
  const tokens = { type: { fonts, families } };
  writeFileSync(join(folder, 'tokens.json'), JSON.stringify(tokens));
  execFileSync(process.execPath, [CSS_SCRIPT, join(folder, 'tokens.json')]);
  mkdirSync(join(folder, 'screens', 'home'), { recursive: true });
  writeFileSync(join(folder, 'screens', 'home', 'README.md'), '# Home\n\nStatus: Draft\n');
  writeFileSync(
    join(folder, 'screens', 'home', 'default.html'),
    `<!doctype html><meta charset="utf-8"><title>Home</title><link rel="stylesheet" href="../../tokens.css"><p>${SAMPLE}</p><p>${FALLBACK}</p>`,
  );
  return folder;
}

const written = { family: 'Playstyle Test', file: 'fonts/Test Condensed.woff2', weight: 400 };
const missingFile = { family: 'Gone', file: 'fonts/gone.woff2' };
const noteOf = (html) => /With no font file in this folder: ([^<]*)\.<\/p>/.exec(html)?.[1] ?? null;

test('the page names the families with no file, and lists the fonts not written', () => {
  const folder = design([written, missingFile], {
    title: '"playstyle TEST", serif',
    text: 'Inter, sans-serif',
    other: "'Gone', serif",
    ui: 'ui-rounded, sans-serif',
    base: 'system-ui, Arial',
  });
  const { html, warnings } = buildPage(folder);
  // A font file that is missing is left out by both, so the sheet still matches.
  assert.deepEqual(warnings, []);
  assert.equal(noteOf(html), 'Inter, Gone');
  assert.match(html, /<strong>Gone<\/strong>: the file is not there/);
});

test('with every family covered or generic, the page says nothing of installed fonts', () => {
  const folder = design([written], { title: 'Playstyle Test, serif', text: 'monospace' });
  assert.doesNotMatch(buildPage(folder).html, /installed on this computer/);
});

test('a font file removed after the sheet was written is reported as a mismatch', () => {
  const folder = design([written], { title: 'Playstyle Test' });
  writeFileSync(join(folder, 'tokens.json'), JSON.stringify({ type: { fonts: [{ ...written, file: 'fonts/gone.woff2' }] } }));
  assert.match(buildPage(folder).warnings.join('\n'), /does not match tokens\.json/);
});

test('the font is drawn from the disk, in the page, in its frame and in a render', async (t) => {
  let browser;
  try {
    browser = await chromium.launch(LAUNCH);
  } catch (error) {
    return t.skip(`Chromium is not available: ${String(error.message).split('\n')[0]}`);
  }
  t.after(() => browser.close());

  const folder = design([written], { title: '"Playstyle Test", monospace' });
  writeFileSync(join(folder, 'index.html'), buildPage(folder).html);
  const page = await browser.newPage();
  const problems = [];
  page.on('requestfailed', (request) => problems.push(`failed ${request.url()}`));
  page.on('console', (message) => message.type() === 'error' && problems.push(message.text()));
  await page.goto(pathToFileURL(join(folder, 'index.html')).href);
  await page.evaluate(() => document.querySelectorAll('iframe').forEach((frame) => (frame.loading = 'eager')));
  await page.waitForLoadState('networkidle');

  const sample = await page.evaluate(async () => {
    await document.fonts.ready;
    const own = document.querySelector('.ps-sample');
    const drawn = own.cloneNode(true);
    const fallback = own.cloneNode(true);
    for (const [span, family] of [[drawn, 'var(--font-title)'], [fallback, 'monospace']]) {
      span.style.cssText = `font: 40px ${family}; white-space: nowrap; position: absolute`;
      document.body.append(span);
    }
    await document.fonts.ready;
    return [drawn.offsetWidth, fallback.offsetWidth];
  });
  assert.ok(sample[0] < sample[1] * 0.9, `page: ${sample}`);

  const [frame] = page.frames().slice(1);
  const inFrame = await frame.evaluate(async () => {
    await document.fonts.ready;
    return [...document.querySelectorAll('span')].map((span) => span.offsetWidth);
  });
  assert.ok(inFrame[0] < inFrame[1] * 0.9, `frame: ${inFrame}`);
  assert.deepEqual(problems, []);

  const render = () =>
    renderFile(
      {
        html: join(folder, 'screens', 'home', 'default.html'),
        outs: [{ path: join(folder, 'out.png'), format: 'png' }],
        size: { unit: 'px', value: { width: 400, height: 200 }, exact: { width: 400, height: 200 }, px: { width: 400, height: 200 } },
        timeout: 30000,
      },
      browser,
    );
  assert.deepEqual((await render()).errors, []);
  writeFileSync(join(folder, 'fonts', 'Test Condensed.woff2'), 'not a font');
  assert.match((await render()).errors.map((e) => e.message).join('\n'), /font not loaded: .*Playstyle Test/);
});
