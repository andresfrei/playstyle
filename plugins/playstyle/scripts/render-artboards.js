#!/usr/bin/env node
// Renders claude.ai Design artboards, already downloaded, to one PNG each at its frame's size.
//
//   render-artboards.js --root <dir> --out <dir> [--timeout ms] <artboard>...
//
// <root> holds the artifact's files under their served paths: project/ (artboards, canvas.json),
// artifact-type/dc-runtime.js and _blob/. An artboard is named as in canvas.json, relative to
// project/. --timeout (30000 ms) is each artboard's whole budget.
//
// Output, on stdout, as JSON:
//   { shots:  [{ artboard, width, height, path, warnings: [] }],
//     errors: [{ artboard, message }] }
// A mock that did not render whole is an error, and leaves no PNG.
//
// Exit codes: 0 every shot was taken; 2 a usage error or any failure.
import { createHash } from 'node:crypto';
import { mkdirSync, realpathSync, rmSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { renderArtboard } from '../mock/render.js';
import { serve } from '../mock/render-server.js';

const USAGE = 'usage: render-artboards.js --root <dir> --out <dir> [--timeout ms] <artboard>...';

export class UsageError extends Error {}

const isFolder = (path) => statSync(path, { throwIfNoEntry: false })?.isDirectory() === true;

export function parseArgs(argv) {
  const options = { root: undefined, out: undefined, timeout: 30000, artboards: [] };
  const value = (i, flag) => {
    if (i + 1 >= argv.length) throw new UsageError(`${flag} needs a value`);
    return argv[i + 1];
  };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--root' || arg === '--out') {
      options[arg.slice(2)] = value(i++, arg);
    } else if (arg === '--timeout') {
      const ms = Number(value(i++, arg));
      if (!Number.isInteger(ms) || ms <= 0) throw new UsageError('--timeout takes milliseconds');
      options.timeout = ms;
    } else if (arg.startsWith('--')) {
      throw new UsageError(`unknown option ${arg}`);
    } else {
      const parts = arg.split('/');
      if (!arg.endsWith('.dc.html') || parts.some((p) => p === '' || p === '.' || p === '..')) {
        throw new UsageError(`not an artboard's path under project/: ${arg}`);
      }
      if (!options.artboards.includes(arg)) options.artboards.push(arg);
    }
  }
  if (!options.root) throw new UsageError('--root <dir> is required');
  if (!options.out) throw new UsageError('--out <dir> is required');
  if (!isFolder(options.root)) throw new UsageError(`not a folder: ${options.root}`);
  if (options.artboards.length === 0) throw new UsageError('give at least one artboard');
  return options;
}

// The PNG's name: the artboard's path, as it is when that is already a safe file name. Otherwise
// (or when asked to stay apart) a slug and a hash of the whole path, joined by `~`, which no
// name of the first kind holds.
export function shotName(artboard, apart = false) {
  const stem = artboard.replace(/\.dc\.html$/, '');
  if (!apart && /^[A-Za-z0-9_-][A-Za-z0-9._-]{0,149}$/.test(stem)) return `${stem}.png`;
  const slug = stem.replace(/[^A-Za-z0-9_-]+/g, '-').slice(-80);
  const hash = createHash('sha256').update(artboard).digest('hex').slice(0, 8);
  return `${slug}~${hash}.png`;
}

// The PNG's name of each artboard of one run.
export function shotNames(artboards) {
  // Some disks do not tell `Main.png` from `main.png`.
  const lower = artboards.map((a) => shotName(a).toLowerCase());
  return artboards.map((artboard, i) =>
    shotName(artboard, lower.indexOf(lower[i]) !== lower.lastIndexOf(lower[i])),
  );
}

// Where each PNG goes, with whatever an earlier run left there removed: after a failure there
// must be nothing to take for the current mock.
function clearShots({ out, artboards }) {
  mkdirSync(out, { recursive: true });
  const names = shotNames(artboards);
  return artboards.map((artboard, i) => {
    const path = join(resolve(out), names[i]);
    rmSync(path, { force: true });
    return { artboard, path };
  });
}

// Chromium itself reaches our server and nothing else: every other connection goes to a proxy
// that is not there. That covers what request routing does not see (workers' sockets, WebRTC);
// the public https a page may use is fetched by Node, in the route guard. These are launch
// arguments because Playwright's `proxy` option would apply to that fetch too.
export const confined = (origin) => ({
  args: [
    '--proxy-server=http://127.0.0.1:9',
    `--proxy-bypass-list=<-loopback>;${new URL(origin).host}`,
    '--force-webrtc-ip-handling-policy=disable_non_proxied_udp',
  ],
});

// `chromium` is Playwright's launcher: the browser is confined to this run's server.
export async function renderArtboards(options, chromium) {
  const targets = clearShots(options);
  const root = realpathSync(options.root);
  const server = await serve(root);
  const shots = [];
  const errors = [];
  let browser;
  try {
    browser = await chromium.launch(confined(server.origin));
    for (const { artboard, path } of targets) {
      const { shot, message } = await renderArtboard(browser, {
        origin: server.origin,
        root,
        artboard,
        path,
        timeout: options.timeout,
      });
      if (shot) shots.push(shot);
      else errors.push({ artboard, message });
    }
  } finally {
    await browser?.close().catch(() => {});
    await server.close();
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
  try {
    clearShots(options);
    const { loadChromium } = await import('../lib/deps.js');
    const result = await renderArtboards(options, await loadChromium());
    console.log(JSON.stringify(result, null, 2));
    return result.errors.length > 0 ? 2 : 0;
  } catch (error) {
    const message = `The render could not run: ${String(error.message).split('\n')[0]}`;
    console.log(JSON.stringify({ shots: [], errors: [{ artboard: '', message }] }, null, 2));
    return 2;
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
