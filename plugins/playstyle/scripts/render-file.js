#!/usr/bin/env node
// Renders one local HTML file, opened as file://, to a PNG and/or a PDF of an exact size, in
// headless Chromium that reaches no network.
//
//   render-file.js --size <W>x<H>[px|mm|in] --out <file.png|file.pdf> [--out ...]
//                  [--bleed <n>[px|mm|in]] [--scale 1..4] [--theme <id>] [--timeout ms] <file.html>
//
// --size applies its unit to both sides, px when none is given; only mm and in take decimals.
// Each side is at most 20000 px. --out is repeated for a PNG and a PDF of the same page; the
// extension is the format. --theme sets data-theme="<id>" on the root element and asks for the
// dark colour scheme when <id> is `dark`, the light one otherwise; without it the page is as it
// is, in the light scheme. --timeout (30000 ms) is the budget of the whole render.
//
// The PNG is the frame at device scale 1, unless --scale says another: mm and in become CSS px at
// 96 per inch, rounded. The PDF is one page of the size asked, no margins, backgrounds printed,
// colours not adjusted, as the screen shows it; the page's own @page does not change it.
// Animations are taken at their end, and an endless one is stopped, which leaves what it moved at
// its own style. Nothing is scaled down to fit: content larger than the frame is cut, and
// `warnings` says both sizes.
//
// --scale gives a PNG with that many pixels for each px (a whole number up to 4, 1 when none is
// given; no side over 20000), with the same layout: for a picture of a screen that is shown larger
// than it is drawn, in a poster or a post. It is not taken with a PDF, which has no pixels.
//
// --bleed is for a piece printed on paper: the PDF's page is larger than the cut (--size) by
// that much on each side, up to 25 mm, so a cut slightly off leaves no white line. It needs a
// .pdf among the --out; a PNG of the same run is the cut, as without it. Units and decimals as
// in --size. Inside the cut the PDF is the same as without it: the layout is that of the cut.
// The PDF marks the cut as its TrimBox and the sheet as its BleedBox, or a warning says it does not.
// The bleed shows what the drawing places beyond its own edge (a photo with `inset: -3mm`), and
// the page's background, the root's or the body's: a colour as it is, a gradient or an image
// mirrored at each edge, so nothing inside is stretched. Where the ground does not reach, a
// warning names the side. The side is read in runs of 16 px along the cut; a run differs when the
// mean colour just outside the cut is more than 32 of 255 in a channel from the one just inside,
// each mean taken up to 12 px across it, no more than the bleed. It counts when the edge between
// the two, the depth where the colour changes most, is at the same px as in a differing run next
// to it: a ground that stops leaves an edge parallel to the cut, and the slanted or rounded edge of
// a shape that goes on does not. The counted runs must be more than 3% of the side (and 16 px).
// With --bleed, content is "larger than the frame" only when it goes past the bleed too.
//
// The body is moved into boxes of our own to print, so a selector that asks for it as a child of
// the root (`html > body`: write `body`) no longer matches. Whatever changes the drawing inside
// the cut, that or any other cause, is an error: the window with the boxes is compared with the
// PNG, and more than 64 px that differ by over 64 of 255 in a channel fail the run. Not detected
// by it: a fainter or smaller change, and one that only the print makes.
//
// Not carried into the bleed: what an element's own overflow cuts (a wrapper of the frame's
// size with overflow hidden). A repeated pattern is mirrored at the edge, not repeated.
// Not detected by the warning: a ground close in colour to what shows beyond it, and a stretch
// of less than 3% of a side; an edge that stops short of the bleed but is 3.6 degrees or more off
// parallel to the cut (a ground tilted or ragged, the edge of a large curve); small shapes that
// stop at the cut, each in one run of 16 px and spaced apart (8 or 14 px wide, 48 px from one to
// the next). The warning is judged on screen, not on the PDF. It may be given although a shape
// goes on: an edge under 3.6 degrees off parallel (none was given from 3.6 to 45), the flat top of
// a large curve that ends less than about 10 px past the cut (a circle of 1000 px radius), and a
// regular pattern of hard shapes several px wide, lined up along a side.
//
// A page that did not come out whole (no such file, a sheet, script, image or font that did not
// load, a remote address, a page error, one single colour, the timeout) is an error that names
// every cause, and no --out is left, also none of an earlier run. A usage error touches no file.
//
// Not detected: content cut by an element's own overflow (a body and html both hidden, a box of a
// fixed height) or placed above or left of the frame; a font or image that the page declares and
// never uses; an empty or wrong file that answers as a style sheet.
//
// Output, on stdout, as JSON (the PNG's size in the px used, the PDF's as asked; with --bleed
// the size of the PDF's page, and the bleed as written):
//   { outputs: [{ path, format, width, height, unit, bleed? }], warnings: [],
//     errors: [{ message }] }
//
// Exit codes: 0 rendered; 2 a usage error or any failure.
import { realpathSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { MAX_SIDE, oneLine } from '../mock/render.js';
import { clearOutputs, LAUNCH, renderFile } from '../render/file.js';

const USAGE =
  'usage: render-file.js --size <W>x<H>[px|mm|in] --out <file.png|file.pdf> [--out ...] ' +
  '[--bleed <n>[px|mm|in]] [--scale 1..4] [--theme <id>] [--timeout ms] <file.html>';

const PX = { px: 1, mm: 96 / 25.4, in: 96 };
// Printers ask for 2 to 5 mm, large formats for a little more.
const MAX_BLEED = 25 * PX.mm;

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

function parseBleed(text) {
  const found = /^(\d+(?:\.\d+)?)(px|mm|in)?$/.exec(text);
  if (!found) throw new UsageError(`--bleed takes <n>[px|mm|in], not ${text}`);
  const [, n, unit = 'px'] = found;
  if (unit === 'px' && n.includes('.')) throw new UsageError('--bleed in px takes whole numbers');
  const px = Number(n) * PX[unit];
  if (!(px > 0 && px <= MAX_BLEED)) throw new UsageError(`--bleed takes more than 0 and up to 25 mm, not ${text}`);
  return { px, text: `${n}${unit}` };
}

export function parseArgs(argv) {
  const options = { html: undefined, outs: [], size: undefined, scale: 1, theme: undefined, timeout: 30000 };
  const value = (i, flag) => {
    if (i + 1 >= argv.length) throw new UsageError(`${flag} needs a value`);
    return argv[i + 1];
  };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--size') {
      options.size = parseSize(value(i++, arg));
    } else if (arg === '--bleed') {
      options.bleed = parseBleed(value(i++, arg));
    } else if (arg === '--out') {
      // Only these two extensions, so that clearing an output never removes a source.
      const path = resolve(value(i++, arg));
      const format = /\.(png|pdf)$/i.exec(path)?.[1].toLowerCase();
      if (!format) throw new UsageError(`--out takes a .png or a .pdf file: ${path}`);
      if (!options.outs.some((out) => out.path === path)) options.outs.push({ path, format });
    } else if (arg === '--scale') {
      const scale = value(i++, arg);
      if (!/^[1-4]$/.test(scale)) throw new UsageError('--scale takes a whole number from 1 to 4');
      options.scale = Number(scale);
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
  if (options.bleed && !options.outs.some((out) => out.format === 'pdf')) {
    throw new UsageError('--bleed is for a PDF: give an --out <file.pdf>');
  }
  if (options.scale > 1) {
    if (options.outs.some((out) => out.format === 'pdf')) throw new UsageError('--scale is for a PNG alone');
    if (Object.values(options.size.px).some((side) => side * options.scale > MAX_SIDE)) {
      throw new UsageError(`--scale ${options.scale} gives a side over ${MAX_SIDE} px`);
    }
  }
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
