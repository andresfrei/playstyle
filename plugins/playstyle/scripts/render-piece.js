#!/usr/bin/env node
// Renders graphic pieces (rules-pieces.md of the work local-design): each local HTML file at its
// own size and at the sizes it is seen at, in headless Chromium that reaches no network.
//
//   render-piece.js --out <folder> [--timeout ms] <file.html>...
//
// A file declares <meta name="playstyle-mode" content="piece">, its size in
// <meta name="playstyle:size"> and, for a size out of the table, where it is seen in
// <meta name="playstyle:seen"> (pieces/formats.js). It fixes its own theme. For <name>.html the
// folder takes:
//   <name>.png          the frame at 1:1, as render-file.js writes it
//   <name>-seen.png     that picture reduced to the size it is seen at (the same one at scale 1)
//   <name>-quarter.png  reduced to a quarter of the size it is seen at
//   <name>.pdf          only for paper, with 3 mm of bleed on each side and the cut as its TrimBox
// --timeout (30000 ms) is the budget of the render of each file.
//
// A file that fails leaves none of its four outputs, also none of an earlier run, and the others
// are still rendered. A usage error (also two files whose outputs would share a path) touches no
// file.
//
// Not detected: what render-file.js does not detect; a margin, a text size or anything else a
// rule of pieces asks for, which is the checker's; outputs left in the folder by a file that is no
// longer given or was renamed; names that differ only in case, on a disk that does not tell them
// apart.
//
// Output, on stdout, as JSON (`format` null for a size out of the table, `width` and `height` in
// the px drawn, `seen` as resolvePiece gives it, `file` as given; a file that failed is only in
// `errors`):
//   { pieces: [{ file, format, width, height, seen,
//                outputs: [{ path, format, width, height, unit, bleed? }], warnings }],
//     errors: [{ file?, message }] }
//
// Exit codes: 0 all rendered; 2 a usage error or any failure.
import { readFileSync, realpathSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join, parse, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { tokenize } from '../mock/html.js';
import { declaresPiece } from '../mock/plain.js';
import { oneLine } from '../mock/render.js';
import { resolvePiece } from '../pieces/formats.js';
import { LAUNCH, renderFile } from '../render/file.js';
import { parseArgs as fileArgs, UsageError } from './render-file.js';

const USAGE =
  'usage: render-piece.js --out <folder> [--timeout ms] <file.html>...';

const BLEED = '3mm';

export function parseArgs(argv) {
  let out;
  let timeout = 30000;
  const files = [];
  const value = (i, flag) => {
    if (i + 1 >= argv.length) throw new UsageError(`${flag} needs a value`);
    return argv[i + 1];
  };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--out') {
      if (out !== undefined) throw new UsageError('--out is given once');
      out = value(i++, arg);
      if (!out) throw new UsageError('--out takes a folder');
    } else if (arg === '--timeout') {
      timeout = Number(value(i++, arg));
      if (!Number.isInteger(timeout) || timeout <= 0) throw new UsageError('--timeout takes milliseconds');
    } else if (arg.startsWith('--')) {
      throw new UsageError(`unknown option ${arg}`);
    } else {
      files.push(arg);
    }
  }
  if (out === undefined) throw new UsageError('--out <folder> is required');
  if (files.length === 0) throw new UsageError('give the .html files');

  const inputs = new Set(files.map((file) => resolve(file)));
  const taken = new Map();
  const pieces = files.map((file) => {
    const at = (end) => resolve(join(out, `${parse(file).name}${end}`));
    const paths = { png: at('.png'), seen: at('-seen.png'), quarter: at('-quarter.png'), pdf: at('.pdf') };
    for (const path of Object.values(paths)) {
      if (taken.has(path)) throw new UsageError(`${taken.get(path)} and ${file} would both write ${path}`);
      if (inputs.has(path)) throw new UsageError(`${file} would write over an input: ${path}`);
      taken.set(path, file);
    }
    return { file, html: resolve(file), paths };
  });
  return { pieces, timeout };
}

// What the file says of itself: its size as written and the piece resolvePiece makes of it.
function readPiece(html) {
  if (!/\.html$/i.test(html)) throw new Error(`not an .html file: ${html}`);
  if (!statSync(html, { throwIfNoEntry: false })?.isFile()) throw new Error(`no such file: ${html}`);
  const { elements } = tokenize(readFileSync(html, 'utf8'));
  if (!declaresPiece(elements)) {
    throw new Error('not a piece: write <meta name="playstyle-mode" content="piece"> in its <head>');
  }
  const meta = (name) =>
    elements
      .find((e) => !e.inert && e.name === 'meta' && e.attrs.get('name')?.text.toLowerCase() === name)
      ?.attrs.get('content')?.text;
  const size = meta('playstyle:size')?.trim();
  return { size, piece: resolvePiece(size, meta('playstyle:seen')) };
}

// Made from the finished PNG: with a small deviceScaleFactor Chromium bunches the letters.
async function reduce(page, png, width, height) {
  const base64 = await page.evaluate(
    async ([data, w, h]) => {
      const bytes = Uint8Array.from(atob(data), (c) => c.charCodeAt(0));
      const bitmap = await createImageBitmap(new Blob([bytes], { type: 'image/png' }), {
        resizeWidth: w,
        resizeHeight: h,
        resizeQuality: 'high',
      });
      const canvas = new OffscreenCanvas(w, h);
      canvas.getContext('2d').drawImage(bitmap, 0, 0);
      const blob = await canvas.convertToBlob({ type: 'image/png' });
      const url = await new Promise((done) => {
        const reader = new FileReader();
        reader.onload = () => done(reader.result);
        reader.readAsDataURL(blob);
      });
      return url.slice(url.indexOf(',') + 1);
    },
    [png.toString('base64'), width, height],
  );
  return Buffer.from(base64, 'base64');
}

// Removes the four outputs of a file, each one even when another cannot be removed.
function clear(paths) {
  let failure;
  for (const path of Object.values(paths)) {
    try {
      rmSync(path, { force: true });
    } catch (error) {
      failure ??= error;
    }
  }
  if (failure) throw failure;
}

// { result } for a file that rendered, else { messages }, with none of its outputs left.
async function renderPiece({ file, html, paths }, timeout, browser, page) {
  try {
    const { size, piece } = readPiece(html);
    const paper = piece.seen.on === 'paper';
    const options = fileArgs([
      '--size', size, '--out', paths.png, ...(paper ? ['--out', paths.pdf, '--bleed', BLEED] : []),
      '--timeout', String(timeout), html,
    ]);
    const { outputs, warnings, errors } = await renderFile(options, browser);
    if (errors.length > 0) {
      clear(paths);
      return { messages: errors.map((error) => error.message) };
    }
    const [drawn, pdf] = outputs;
    const png = readFileSync(paths.png);
    const reduced = async (path, scale) => {
      const side = (px) => Math.max(1, Math.round(px * scale));
      const [width, height] = [side(piece.width), side(piece.height)];
      const same = width === piece.width && height === piece.height;
      writeFileSync(path, same ? png : await reduce(page, png, width, height));
      return { path, format: 'png', width, height, unit: 'px' };
    };
    const seen = await reduced(paths.seen, piece.scale);
    const quarter = await reduced(paths.quarter, piece.scale / 4);
    return {
      result: {
        file,
        format: piece.format,
        width: piece.width,
        height: piece.height,
        seen: piece.seen,
        outputs: [drawn, seen, quarter, ...(pdf ? [pdf] : [])],
        warnings,
      },
    };
  } catch (error) {
    try {
      clear(paths);
    } catch {
      // The first error is the one to tell.
    }
    return { messages: [oneLine(error)] };
  }
}

const report = (pieces, errors) => console.log(JSON.stringify({ pieces, errors }, null, 2));

async function main(argv) {
  let options;
  try {
    options = parseArgs(argv);
  } catch (error) {
    if (!(error instanceof UsageError)) throw error;
    console.error(`${error.message}\n${USAGE}`);
    report([], [{ message: error.message }]);
    return 2;
  }
  const pieces = [];
  const errors = [];
  let browser;
  try {
    // Before the browser: a run that cannot start must not leave an earlier picture either.
    const ready = options.pieces.filter((entry) => {
      try {
        clear(entry.paths);
        return true;
      } catch (error) {
        errors.push({ file: entry.file, message: oneLine(error) });
        return false;
      }
    });
    const { loadChromium } = await import('../lib/deps.js');
    browser = await (await loadChromium()).launch(LAUNCH);
    const page = await browser.newPage();
    for (const entry of ready) {
      const { result, messages } = await renderPiece(entry, options.timeout, browser, page);
      if (result) pieces.push(result);
      else errors.push(...messages.map((message) => ({ file: entry.file, message })));
    }
  } catch (error) {
    errors.push({ message: `The render could not run: ${oneLine(error)}` });
  } finally {
    await browser?.close().catch(() => {});
  }
  report(pieces, errors);
  return errors.length > 0 ? 2 : 0;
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
