#!/usr/bin/env node
// SessionStart hook: installs the plugin's npm dependencies and Playwright's Chromium into the
// plugin's data folder, the pattern Claude Code documents for plugins (playstyle-20).
//
//   install-deps.js [<data folder>]
//
// The data folder is the argument, else CLAUDE_PLUGIN_DATA, else derived from where the plugin
// is installed (lib/deps.js). The steps:
//   1. package.json in the plugin differs from the copy recorded after the last successful install
//      (<data>/.playstyle-installed), or that record is missing, or an installed dependency is
//      missing: copy it in and run `npm install` there. When the
//      install fails the copy is removed, so the next session tries again.
//   2. Chromium is not in <data>/browsers: install it there with the installed Playwright's CLI.
// When both are in place it does nothing and ends at once.
//
// It never blocks or breaks a session (playstyle-25): the exit code is always 0, and a failure is
// one warning line, printed on stdout as the hook's JSON {"systemMessage"} so the owner sees it,
// and on stderr. Nothing else goes to stdout (a SessionStart hook's stdout is read as context). The scripts that need what failed say so themselves, as JSON with exit 2.
import { spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, readFileSync, realpathSync, rmSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { dataDir as findDataDir, loadDependency } from '../lib/deps.js';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');

// Runs a command in `cwd` and returns { status, message }; a failure carries the last line it
// printed on stderr.
export function run(command, args, { cwd, env = process.env } = {}) {
  const result = spawnSync(command, args, {
    cwd,
    env,
    encoding: 'utf8',
    stdio: ['ignore', 'ignore', 'pipe'],
    shell: process.platform === 'win32' && command === 'npm',
  });
  if (result.error) return { status: 1, message: result.error.message };
  const last = (result.stderr ?? '').trim().split(/\r?\n/).filter(Boolean).at(-1) ?? '';
  return { status: result.status ?? 1, message: last };
}

// True when Chromium's headless shell, the revision of the installed Playwright, are in
// <data>/browsers.
export async function browserPresent(data) {
  try {
    const playwright = await loadDependency('playwright', { dataDir: data });
    const chromium = playwright.chromium ?? playwright.default.chromium;
    const saved = process.env.PLAYWRIGHT_BROWSERS_PATH;
    process.env.PLAYWRIGHT_BROWSERS_PATH = join(data, 'browsers');
    let executable;
    try {
      executable = chromium.executablePath();
    } finally {
      if (saved === undefined) delete process.env.PLAYWRIGHT_BROWSERS_PATH;
      else process.env.PLAYWRIGHT_BROWSERS_PATH = saved;
    }
    // The checker launches headless, which runs the headless shell only (installed with
    // --only-shell); the full browser's path just names the revision.
    const revision = /chromium-(\d+)/.exec(executable)?.[1];
    if (!revision) return existsSync(executable);
    const shell = join(data, 'browsers', `chromium_headless_shell-${revision}`);
    return existsSync(join(shell, 'INSTALLATION_COMPLETE'));
  } catch {
    return false;
  }
}

const sameFile = (a, b) => {
  try {
    return readFileSync(a, 'utf8') === readFileSync(b, 'utf8');
  } catch {
    return false;
  }
};

const dependenciesOf = (file) => Object.keys(JSON.parse(readFileSync(file, 'utf8')).dependencies ?? {});

// Does what is described at the top. `root` is the plugin folder, `data` its data folder; `exec`
// and `hasBrowser` are the steps with side effects, so a test can replace them. Returns
// { installed, browser, warnings }: what it did, and why anything failed.
export async function installDeps({ root = ROOT, data, exec = run, hasBrowser = browserPresent } = {}) {
  const warnings = [];
  const wanted = join(root, 'package.json');
  const kept = join(data, 'package.json');
  // Written only after npm succeeds, so an install that was killed half way (a timeout, a closed
  // session) does not look finished to the next session.
  const marker = join(data, '.playstyle-installed');
  const done = { installed: false, browser: false, warnings };
  mkdirSync(data, { recursive: true });

  const missing = () =>
    dependenciesOf(wanted).some((name) => !existsSync(join(data, 'node_modules', name, 'package.json')));
  if (!sameFile(wanted, marker) || missing()) {
    rmSync(marker, { force: true });
    copyFileSync(wanted, kept);
    const npm = exec('npm', ['install', '--omit=dev', '--no-audit', '--no-fund'], { cwd: data });
    if (npm.status !== 0) {
      rmSync(kept, { force: true });
      warnings.push(`npm install failed${npm.message ? `: ${npm.message}` : ''}`);
      return done;
    }
    copyFileSync(wanted, marker);
    done.installed = true;
  }

  if (!(await hasBrowser(data))) {
    const cli = join(data, 'node_modules', 'playwright', 'cli.js');
    const env = { ...process.env, PLAYWRIGHT_BROWSERS_PATH: join(data, 'browsers') };
    const install = exec(process.execPath, [cli, 'install', '--only-shell', 'chromium'], { cwd: data, env });
    if (install.status !== 0) {
      warnings.push(`Chromium install failed${install.message ? `: ${install.message}` : ''}`);
      return done;
    }
    done.browser = true;
  }
  return done;
}

// Always returns 0.
const showWarning = (line) => {
  console.error(line);
  process.stdout.write(`${JSON.stringify({ systemMessage: line })}\n`);
};

export async function main(argv, { root = ROOT, env = process.env, warn = showWarning, ...steps } = {}) {
  try {
    const given = argv[0] && !argv[0].includes('${') ? resolve(argv[0]) : null;
    const data = given ?? findDataDir({ env });
    if (!data) {
      warn('playstyle: dependencies not installed: no plugin data folder is known');
      return 0;
    }
    const { warnings } = await installDeps({ root, data, ...steps });
    for (const message of warnings) {
      warn(`playstyle: ${message}; the checks will not run until it succeeds (retried next session)`);
    }
  } catch (error) {
    warn(`playstyle: dependencies not installed: ${String(error.message).split('\n')[0]}`);
  }
  return 0;
}

// Runs when executed, also through a symlink.
function isMain() {
  if (!process.argv[1]) return false;
  try {
    return realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url));
  } catch {
    return false;
  }
}

if (isMain()) process.exitCode = await main(process.argv.slice(2));
