#!/usr/bin/env node
// Runs the rendered rules on one or more URLs in headless Chromium (never a phone).
//
//   check-rendered.js [--widths 390,820,1440] [--mode read|operate|landing|piece] [--theme <id>]
//                     [--timeout ms] <url>...
//
// Each URL (http, https or file://) is rendered at phone 390, tablet 820 and desktop
// 1440 px unless --widths says otherwise. --mode tells the rules which kind of screen
// it is; reflex/line-length runs only on a Read or Landing screen.
//
// A graphic piece (--mode piece, or <meta name="playstyle-mode" content="piece">) is rendered
// once, in a window of its own size, whatever --widths says: <meta name="playstyle:size"
// content="1080x1350"> (on paper, such as "297x420mm"). A size out of the formats of
// pieces/formats.js also needs <meta name="playstyle:seen" content="...">: "phone", "hand" or
// "1m title 3m". A piece that lacks what it needs is an entry of `errors`.
//
// --theme sets data-theme="<id>" on the
// root element after the load and asks for the dark colour scheme when <id> is `dark`, the light
// one otherwise; without it the page is as it is, in the light scheme. One theme per run.
// --timeout (30000 ms) is the total budget of each URL at each width, load and rules together:
// a page that goes busy is closed and reported in `errors`.
//
// Output, on stdout, as JSON:
//   { findings: [{ rule, tier, url, width, selector, message }],
//     errors:   [{ url, width, rule?, message }],
//     summary:  { urls, widths, total, byTier, byRule, errors, theme?, pieces? } }
// (theme: only if given; pieces: [{ url, format, width, height }], only when the run has some,
// with format null for a size out of the table. `widths` holds the widths of the screens, so it
// is empty when every URL is a piece; a finding of a piece has the piece's width.)
//
// Exit codes:
//   0  no Floor finding (Reflex and Finish findings do not change the code)
//   1  at least one Floor finding
//   2  a usage error, a page that cannot load or runs out of time, or a rule that failed to run
//      (it wins over 1: the result is not complete)
import { realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { DEFAULT_WIDTHS } from '../checker/rendered/widths.js';
import { MODES } from '../rules/schema.js';

const USAGE =
  'usage: check-rendered.js [--widths 390,820,1440] [--mode read|operate|landing|piece] [--theme <id>] ' +
  '[--timeout ms] <url>...';

class UsageError extends Error {}

export function parseArgs(argv) {
  const options = { widths: DEFAULT_WIDTHS, mode: undefined, timeout: 30000, urls: [] };
  const value = (i, flag) => {
    if (i + 1 >= argv.length) throw new UsageError(`${flag} needs a value`);
    return argv[i + 1];
  };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--widths') {
      const parts = value(i++, arg).split(',');
      const widths = parts.map((p) => (/^\d+$/.test(p.trim()) ? Number(p) : NaN));
      if (widths.some((w) => !(w >= 200 && w <= 5000))) {
        throw new UsageError('--widths takes whole numbers from 200 to 5000, separated by commas');
      }
      options.widths = widths;
    } else if (arg === '--mode') {
      const mode = value(i++, arg);
      if (!MODES.includes(mode)) throw new UsageError('--mode is read, operate, landing or piece');
      options.mode = mode;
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
    } else {
      let url;
      try {
        url = new URL(arg);
      } catch {
        throw new UsageError(`not a URL: ${arg}`);
      }
      if (!['http:', 'https:', 'file:'].includes(url.protocol)) {
        throw new UsageError(`only http, https and file URLs are rendered: ${arg}`);
      }
      options.urls.push(url.href);
    }
  }
  if (options.urls.length === 0) throw new UsageError('give at least one URL');
  return options;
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
  const { urls, ...rest } = options;
  try {
    // Loaded here, not at the top, so that a missing dependency (Playwright, or its
    // browser) is reported as JSON with exit 2, never as a crash or as exit 1.
    const { checkUrls } = await import('../checker/rendered/index.js');
    const { findings, errors, summary } = await checkUrls(urls, rest);
    console.log(JSON.stringify({ findings, errors, summary }, null, 2));
    if (errors.length > 0) return 2;
    return findings.some((f) => f.tier === 'floor') ? 1 : 0;
  } catch (error) {
    const message = `The checker could not run: ${String(error.message).split('\n')[0]}`;
    const summary = { urls: urls.length, widths: rest.widths, total: 0, byTier: { floor: 0, reflex: 0, finish: 0 }, byRule: {}, errors: 1 };
    if (rest.theme) summary.theme = rest.theme;
    console.log(JSON.stringify({ findings: [], errors: [{ message }], summary }, null, 2));
    return 2;
  }
}

// Runs when executed, also through a symlink (the plugin may be installed that way).
const here = fileURLToPath(import.meta.url);
if (process.argv[1] && realpathSync(process.argv[1]) === realpathSync(here)) {
  try {
    process.exitCode = await main(process.argv.slice(2));
  } catch (error) {
    console.error(error.message);
    process.exitCode = 2;
  }
}
