#!/usr/bin/env node
// Runs the rendered rules on one or more URLs in headless Chromium (never a phone).
//
//   check-rendered.js [--widths 390,820,1440] [--mode read|operate] [--timeout ms] <url>...
//
// Each URL (http, https or file://) is rendered at phone 390, tablet 820 and desktop
// 1440 px unless --widths says otherwise. --mode tells the rules which kind of screen
// it is; reflex/line-length runs only on a Read screen.
//
// Output, on stdout, as JSON:
//   { findings: [{ rule, tier, url, width, selector, message }],
//     errors:   [{ url, width, rule?, message }],
//     summary:  { urls, widths, total, byTier, byRule, errors } }
//
// Exit codes:
//   0  no Floor finding (Reflex and Finish findings do not change the code)
//   1  at least one Floor finding
//   2  a usage error, a page that cannot load, or a rule that failed to run
//      (it wins over 1: the result is not complete)
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkUrls, DEFAULT_WIDTHS } from '../checker/rendered/index.js';

const USAGE =
  'usage: check-rendered.js [--widths 390,820,1440] [--mode read|operate] [--timeout ms] <url>...';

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
      if (mode !== 'read' && mode !== 'operate') throw new UsageError('--mode is read or operate');
      options.mode = mode;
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
  const { findings, errors, summary } = await checkUrls(urls, rest);
  console.log(JSON.stringify({ findings, errors, summary }, null, 2));
  if (errors.length > 0) return 2;
  return findings.some((f) => f.tier === 'floor') ? 1 : 0;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    process.exitCode = await main(process.argv.slice(2));
  } catch (error) {
    console.error(error.message);
    process.exitCode = 2;
  }
}
