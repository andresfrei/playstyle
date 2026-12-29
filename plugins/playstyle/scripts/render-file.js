#!/usr/bin/env node
// Renders one local HTML file, opened as file://, to a PNG and/or a PDF of an exact size, in
// headless Chromium that reaches no network.
//
//   render-file.js --size <W>x<H>[px|mm|in] --out <file.png|file.pdf> [--out ...]
//                  [--theme <id>] [--timeout ms] <file.html>
//
// --size applies its unit to both sides, px when none is given; only mm and in take decimals.
// Each side is at most 20000 px. --out is repeated for a PNG and a PDF of the same page; the
// extension is the format. --theme sets data-theme="<id>" on the root element and asks for the
// dark colour scheme when <id> is `dark`, the light one otherwise; without it the page is as it
// is, in the light scheme. --timeout (30000 ms) is the budget of the whole render.
//
// The PNG is the frame at device scale 1: mm and in become CSS px at 96 per inch, rounded. The
// PDF is one page of the size asked, no margins, backgrounds printed, colours not adjusted, as
// the screen shows it; the page's own @page does not change it. Animations are taken at their
// end, and an endless one is stopped, which leaves what it moved at its own style. Nothing is
// scaled down to fit: content larger than the frame is cut, and `warnings` says both sizes.
//
// A page that did not come out whole (no such file, a sheet, script, image or font that did not
// load, a remote address, a page error, one single colour, the timeout) is an error that names
// every cause, and no --out is left, also none of an earlier run. A usage error touches no file.
//
// Not detected: content cut by an element's own overflow (a body and html both hidden, a box of a
// fixed height) or placed above or left of the frame; a font or image that the page declares and
// never uses; an empty or wrong file that answers as a style sheet.
//
// Output, on stdout, as JSON (the PNG's size in the px used, the PDF's as asked):
//   { outputs: [{ path, format, width, height, unit }], warnings: [], errors: [{ message }] }
//
// Exit codes: 0 rendered; 2 a usage error or any failure.
import { realpathSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { MAX_SIDE, oneLine } from '../mock/render.js';
import { clearOutputs, LAUNCH, renderFile } from '../render/file.js';

const USAGE =
  'usage: render-file.js --size <W>x<H>[px|mm|in] --out <file.png|file.pdf> [--out ...] ' +
  '[--theme <id>] [--timeout ms] <file.html>';

const PX = { px: 1, mm: 96 / 25.4, in: 96 };

export class UsageError extends Error {}

export function parseSize(text) {
  const found = /^(\d+(?:\.\d+)?)x(\d+(?:\.\d+)?)(px|mm|in)?$/.exec(text);
  if (!found) throw new UsageError(`--size takes <W>x<H>[px|mm|in], not ${text}`);
  const [, w, h, unit = 'px'] = found;
  if (unit === 'px' && `${w}${h}`.includes('.')) throw new UsageError('--size in px takes whole numbers');
  const value = { width: Number(w), height: Number(h) };
  const exact = { width: value.width * PX[unit], height: value.height * PX[unit] };
  const px = { width: Math.round(exact.width), height: Math.round(exact.height) };
  if (!Object.values(px).every((side) => side >= 1 && side <= MAX_SIDE)) {
    throw new UsageError(`--size takes sides from 1 to ${MAX_SIDE} px, not ${text}`);
  }
  return { unit, value, exact, px };
}

export function parseArgs(argv) {
  const options = { html: undefined, outs: [], size: undefined, theme: undefined, timeout: 30000 };
  const value = (i, flag) => {
    if (i + 1 >= argv.length) throw new UsageError(`${flag} needs a value`);
    return argv[i + 1];
  };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--size') {
      options.size = parseSize(value(i++, arg));
    } else if (arg === '--out') {
      // Only these two extensions, so that clearing an output never removes a source.
      const path = resolve(value(i++, arg));
      const format = /\.(png|pdf)$/i.exec(path)?.[1].toLowerCase();
      if (!format) throw new UsageError(`--out takes a .png or a .pdf file: ${path}`);
      if (!options.outs.some((out) => out.path === path)) options.outs.push({ path, format });
    } else if (arg === '--theme') {
      const theme = value(i++, arg);
      if (!/^[A-Za-z0-9_-]+$/.test(theme)) throw new UsageError('--theme takes letters, digits, - and _');
      options.theme = theme;
    } else if (arg === '--timeout') {
      const ms = Number(value(i++, arg));
      if (!Number.isInteger(ms) || ms <= 0) throw new UsageError('--timeout takes milliseconds');
      options.timeout = ms;
    } else if (arg.startsWith('--')) {
      throw new UsageError(`unknown option ${arg}`);
    } else if (options.html !== undefined) {
      throw new UsageError('one .html file per run');
    } else {
      options.html = resolve(arg);
    }
  }
  if (!options.size) throw new UsageError('--size is required');
  if (options.outs.length === 0) throw new UsageError('--out <file.png|file.pdf> is required');
  if (options.html === undefined) throw new UsageError('give the .html file');
  return options;
}

const report = (result) => console.log(JSON.stringify(result, null, 2));
const failed = (message) => report({ outputs: [], warnings: [], errors: [{ message }] });

async function main(argv) {
  let options;
  try {
    options = parseArgs(argv);
  } catch (error) {
    if (!(error instanceof UsageError)) throw error;
    console.error(`${error.message}\n${USAGE}`);
    failed(error.message);
    return 2;
  }
  let browser;
  try {
    // Before the browser: a run that cannot start must not leave an earlier picture either.
    clearOutputs(options.outs);
    const { loadChromium } = await import('../lib/deps.js');
    browser = await (await loadChromium()).launch(LAUNCH);
    const result = await renderFile(options, browser);
    report(result);
    return result.errors.length > 0 ? 2 : 0;
  } catch (error) {
    failed(`The render could not run: ${oneLine(error)}`);
    return 2;
  } finally {
    await browser?.close().catch(() => {});
  }
}

const here = fileURLToPath(import.meta.url);
if (process.argv[1] && realpathSync(process.argv[1]) === realpathSync(here)) {
  try {
    process.exitCode = await main(process.argv.slice(2));
  } catch (error) {
    console.error(error.message);
    process.exitCode = 2;
  }
}
