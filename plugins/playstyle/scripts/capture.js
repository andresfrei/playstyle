#!/usr/bin/env node
// Takes full-page screenshots of a screen, in headless Chromium (never a phone).
//
//   capture.js --out <dir> [--widths 390,820,1440] [--height 800] [--scheme light|dark]
//              [--scale 1..4] [--timeout ms] <url-or-html-file>...
//
// Each http(s) URL, file:// URL or local .html path is rendered at each width (phone 390,
// tablet 820, desktop 1440 unless --widths says otherwise) and saved as a PNG in <dir>.
// --height is the window's: the picture is taller when the page scrolls. --scheme is the
// theme the page sees the system ask for. --scale gives that many pixels for each px (a whole
// number, 1 when none is given), with the same layout: `width` stays the window's, and the file's
// name ends in `-<width>-<scale>x`. --timeout (30000 ms) is the budget of each shot, load included.
//
// A page is taken once its requests end, so that it shows its data and not its loading state.
// When they do not end in 5 s, the shot is taken anyway and says so in `warnings`. `url` is
// where the page ended, which shows a redirect to a login, and `status` what the server
// answered (null for a file). `warnings` also says when the picture is wider than `width`, and
// whether the page then scrolls sideways or cuts what is past the window (overflow hidden or clip).
// Not detected: content cut by a box inside the page, which does not widen the picture.
//
// Output, on stdout, as JSON:
//   { shots:  [{ source, width, path, url, status, warnings: [] }],
//     errors: [{ source, width?, message }] }
//
// Exit codes: 0 every shot was taken; 2 a usage error or any failed shot.
import { createHash } from 'node:crypto';
import { mkdirSync, realpathSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { DEFAULT_WIDTHS } from '../checker/rendered/widths.js';

const USAGE =
  'usage: capture.js --out <dir> [--widths 390,820,1440] [--height 800] [--scheme light|dark] ' +
  '[--scale 1..4] [--timeout ms] <url-or-html-file>...';

const SETTLE_MS = 5000;

export class UsageError extends Error {}

// A source as a URL: http, https and file URLs as they are, a local .html path as a file URL.
export function toUrl(source) {
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(source)) {
    let url;
    try {
      url = new URL(source);
    } catch {
      throw new UsageError(`not a URL: ${source}`);
    }
    if (!['http:', 'https:', 'file:'].includes(url.protocol)) {
      throw new UsageError(`only http, https, file URLs and .html files are rendered: ${source}`);
    }
    return url.href;
  }
  if (!/\.html?$/i.test(source)) {
    throw new UsageError(`not a URL or an .html file: ${source}`);
  }
  return pathToFileURL(resolve(source)).href;
}

export function parseArgs(argv) {
  const options = {
    out: undefined,
    widths: DEFAULT_WIDTHS,
    height: 800,
    scheme: 'light',
    scale: 1,
    timeout: 30000,
    sources: [],
  };
  const value = (i, flag) => {
    if (i + 1 >= argv.length) throw new UsageError(`${flag} needs a value`);
    return argv[i + 1];
  };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--out') {
      options.out = value(i++, arg);
    } else if (arg === '--widths') {
      const widths = value(i++, arg)
        .split(',')
        .map((p) => (/^\d+$/.test(p.trim()) ? Number(p) : NaN));
      if (widths.some((w) => !(w >= 200 && w <= 5000))) {
        throw new UsageError('--widths takes whole numbers from 200 to 5000, separated by commas');
      }
      options.widths = widths;
    } else if (arg === '--height') {
      const height = Number(value(i++, arg));
      if (!Number.isInteger(height) || height < 200 || height > 5000) {
        throw new UsageError('--height takes a whole number from 200 to 5000');
      }
      options.height = height;
    } else if (arg === '--scheme') {
      const scheme = value(i++, arg);
      if (scheme !== 'light' && scheme !== 'dark') throw new UsageError('--scheme takes light or dark');
      options.scheme = scheme;
    } else if (arg === '--scale') {
      const scale = value(i++, arg);
      if (!/^[1-4]$/.test(scale)) throw new UsageError('--scale takes a whole number from 1 to 4');
      options.scale = Number(scale);
    } else if (arg === '--timeout') {
      const ms = Number(value(i++, arg));
      if (!Number.isInteger(ms) || ms <= 0) throw new UsageError('--timeout takes milliseconds');
      options.timeout = ms;
    } else if (arg.startsWith('--')) {
      throw new UsageError(`unknown option ${arg}`);
    } else {
      options.sources.push({ source: arg, url: toUrl(arg) });
    }
  }
  if (!options.out) throw new UsageError('--out <dir> is required');
  if (options.sources.length === 0) throw new UsageError('give at least one URL or .html file');
  return options;
}

// The file name of one shot: a readable slug of the source, a short hash of the whole source
// (two sources with the same slug stay apart), the width, and the scale when it is not 1.
export function shotName(source, width, scale = 1) {
  const slug =
    String(source)
      .replace(/^[a-z][a-z0-9+.-]*:\/\//i, '')
      .replace(/\.html?$/i, '')
      .replace(/[^a-zA-Z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(-60)
      .replace(/^-+/, '') || 'page';
  const hash = createHash('sha256').update(String(source)).digest('hex').slice(0, 8);
  return `${slug}-${hash}-${width}${scale === 1 ? '' : `-${scale}x`}.png`;
}

const oneLine = (error) => String(error?.message ?? error).split('\n')[0];

// Whether the reader cannot scroll sideways: the window takes the root's overflow, or the body's
// when the root has none.
const clipsSideways = (page) =>
  page.evaluate(() => {
    const root = getComputedStyle(document.documentElement).overflowX;
    const x = root !== 'visible' || !document.body ? root : getComputedStyle(document.body).overflowX;
    return x === 'hidden' || x === 'clip';
  });

export async function capture({ out, widths, height, scheme, scale = 1, timeout, sources }, browser) {
  mkdirSync(out, { recursive: true });
  const shots = [];
  const errors = [];
  for (const { source, url } of sources) {
    for (const width of widths) {
      const path = join(resolve(out), shotName(source, width, scale));
      let context;
      try {
        const deadline = Date.now() + timeout;
        const left = () => Math.max(1, deadline - Date.now());
        context = await browser.newContext({
          viewport: { width, height },
          deviceScaleFactor: scale,
          colorScheme: scheme,
        });
        const page = await context.newPage();
        page.setDefaultTimeout(timeout);
        const response = await page.goto(url, { waitUntil: 'load', timeout });
        const warnings = [];
        await page
          .waitForLoadState('networkidle', { timeout: Math.min(SETTLE_MS, left()) })
          .catch(() => {
            warnings.push('its requests did not end, so the picture may show a loading state');
          });
        // Animations that end are taken at their end, so an entrance does not hide a part.
        const png = await page.screenshot({ path, fullPage: true, animations: 'disabled', timeout: left() });
        // The picture is as wide as the widest of the root and the body, also when the page cuts
        // that overflow, so its width alone does not say that the page scrolls.
        const pixels = png.readUInt32BE(16);
        if (pixels > width * scale) {
          warnings.push(
            `the page is ${Math.round(pixels / scale)} px wide in a window of ${width} px, so the picture is wider: ` +
              ((await clipsSideways(page))
                ? 'the page cuts what is past the window, and a person does not see it'
                : 'it scrolls sideways'),
          );
        }
        shots.push({ source, width, path, url: page.url(), status: response?.status() || null, warnings });
      } catch (error) {
        errors.push({ source, width, message: oneLine(error) });
      } finally {
        await context?.close().catch(() => {});
      }
    }
  }
  return { shots, errors };
}

async function main(argv) {
  let options;
  try {
    options = parseArgs(argv);
  } catch (error) {
    if (!(error instanceof UsageError)) throw error;
    console.error(`${error.message}\n${USAGE}`);
    return 2;
  }
  let browser;
  try {
    const { loadChromium } = await import('../lib/deps.js');
    browser = await (await loadChromium()).launch();
    const result = await capture(options, browser);
    console.log(JSON.stringify(result, null, 2));
    return result.errors.length > 0 ? 2 : 0;
  } catch (error) {
    const message = `The capture could not run: ${oneLine(error)}`;
    console.log(JSON.stringify({ shots: [], errors: [{ source: '', message }] }, null, 2));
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
