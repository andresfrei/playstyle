#!/usr/bin/env node
// Audit: the deterministic part of the `audit` skill (playstyle-31, -33, -34). Runs the static and
// the rendered rules on an app or on one route and reports the findings in priority order.
//
// usage: audit.js [--cwd <project>] <app-dir | route> [--files <f1,f2,...>]
//
//   <app-dir>   an app folder, such as `apps/panel`: the static rules over the whole folder (all
//               findings kept) and the rendered rules over every row of `## Screen modes` of that app.
//   <route>     a Route cell of `## Screen modes`: `apps/panel /lugares`, or `/lugares` when design.md
//               has a single `Dev server:` line (playstyle-27). The static findings kept are those in
//               --files (the screen's files, found by the skill); the rendered rules run on that route.
//   --cwd       the project root (default: the current folder).
//
// Reads <cwd>/docs/playbook/design.md (required) and design-waivers.md (optional). A Reflex finding
// matching a waiver (static: rule + file; rendered: rule + the route as written in the table) goes to
// `waived` with the waiver's reason; Floor is never waived; Finish is just reported (playstyle-23, -28,
// -34). Never writes inside the project and never starts a dev server.
//
// Output (stdout): { scope: { app, route, files }, findings, waived, screens, notes, errors }.
// findings are sorted Floor, Reflex, Finish; a static one has file and line, a rendered one has
// route, url, widths (and width, the first) and selector. screens lists each row in scope with
// rendered: 'checked' | 'no dev server' | 'not answering' | 'error'.
// Exit 0 when the audit ran, whatever it found; 2 on a usage error or when it could not run (the
// JSON then has `error`).
import { parseArgs } from 'node:util';
import { existsSync, readFileSync, realpathSync, statSync } from 'node:fs';
import { isAbsolute, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DESIGN, PAGE_TIMEOUT_MS, isWaived, normalizeDir, parseDesign, parseScreenModes, probeUrl, routeUrl } from './gate-rendered.js';
import { WAIVERS, parseWaivers } from './gate-stop.js';
import { loadChromium } from '../lib/deps.js';

const USAGE = 'usage: audit.js [--cwd <project>] <app-dir | route> [--files <f1,f2,...>]';
const TIERS = ['floor', 'reflex', 'finish'];
const oneLine = (error) => String(error?.message ?? error).split('\n')[0];
const slashes = (p) => p.split(sep).join('/');

class Fail extends Error {}

const display = (file, cwd) => {
  const rel = relative(cwd, file);
  return slashes(rel.startsWith('..') || isAbsolute(rel) ? file : rel);
};

// Reads the target: an app folder or a route (see the header).
function parseTarget(text) {
  let m;
  if ((m = /^(\S+)\s+(\/\S*)$/.exec(text))) return { kind: 'route', app: normalizeDir(m[1]), path: m[2] };
  if (/^\/\S*$/.test(text)) return { kind: 'route', app: null, path: text };
  return { kind: 'app', app: normalizeDir(text) };
}

// The screens in scope: [{ app, path, mode, written, bare, server: { dir, url } | null }].
function resolveScreens(design, rows, target) {
  const screens = design.routes.map((r) => ({ ...r, server: design.servers.find((s) => s.dir === r.app) ?? null }));
  // Rows left out by parseDesign because their app has no Dev server line are still screens, "no dev server".
  for (const ig of design.ignored) {
    const m = /^(\S+)\s+(\/\S*)$/.exec(ig.written);
    if (!m || !ig.why.startsWith('no Dev server line for')) continue;
    const row = rows.find((r) => r.cell === ig.written);
    screens.push({ app: normalizeDir(m[1]), path: m[2], mode: row?.mode, written: ig.written, bare: false, server: null });
  }
  if (target.kind === 'app') return screens.filter((s) => s.app === target.app);
  const hit = screens.filter((s) => s.path === target.path && (target.app === null || s.app === target.app));
  if (hit.length === 0) {
    const known = screens.map((s) => s.written).join(', ') || 'none';
    throw new Fail(`unknown route ${target.app === null ? '' : `${target.app} `}${target.path}: not a row of Screen modes with a usable app (known: ${known})`);
  }
  if (hit.length > 1) throw new Fail(`the route ${target.path} is in several apps (${hit.map((s) => s.app || '.').join(', ')}): name the app folder first`);
  return hit;
}

async function openRenderer(renderUrls) {
  if (renderUrls) return { render: renderUrls, close: async () => {} };
  const chromium = await loadChromium();
  const browser = await chromium.launch();
  const { checkUrls } = await import('../checker/rendered/index.js');
  return {
    render: (urls, options) => checkUrls(urls, { ...options, browser }),
    close: () => browser.close().catch(() => {}),
  };
}

async function loadChecker() {
  return (await import('../checker/static/run.js')).runStatic;
}

// Does the work. `runStatic` replaces the checker, `renderUrls(urls, options)` the browser and
// `probe(url)` the GET to the dev server. Returns the exit code.
export async function main(argv, { out = process.stdout, runStatic = null, renderUrls = null, probe = probeUrl } = {}) {
  const say = (value) => out.write(`${JSON.stringify(value, null, 2)}\n`);
  const fail = (message) => {
    say({ error: message, usage: USAGE });
    return 2;
  };
  let args;
  try {
    args = parseArgs({ args: argv, allowPositionals: true, options: { cwd: { type: 'string' }, files: { type: 'string' }, help: { type: 'boolean', short: 'h' } } });
  } catch (error) {
    return fail(error.message);
  }
  if (args.values.help) {
    out.write(`${USAGE}\n`);
    return 0;
  }
  const targetText = args.positionals.join(' ').trim();
  if (targetText === '') return fail('give an app folder or a route');
  const target = parseTarget(targetText);
  const cwd = resolve(args.values.cwd ?? process.cwd());
  const designFile = join(cwd, DESIGN);
  if (!existsSync(designFile)) return fail(`${slashes(DESIGN)} is missing: run playstyle's init first`);

  try {
    const text = readFileSync(designFile, 'utf8');
    const design = parseDesign(text);
    const screens = resolveScreens(design, parseScreenModes(text).rows, target);
    const app = target.kind === 'app' ? target.app : screens[0].app;
    const appDir = resolve(cwd, app);
    if (!existsSync(appDir) || !statSync(appDir).isDirectory()) throw new Fail(`no such app folder: ${app || '.'}`);
    const files = (args.values.files ?? '').split(',').map((f) => f.trim()).filter(Boolean).map((f) => display(resolve(cwd, f), cwd));
    const route = target.kind === 'route' ? screens[0].written : null;
    const scope = { app: app || '.', route, files };

    const waivers = existsSync(join(cwd, WAIVERS)) ? parseWaivers(readFileSync(join(cwd, WAIVERS), 'utf8')) : [];
    const findings = [];
    const waived = [];
    const notes = [];
    const errors = [];
    const waiverFor = (rule, matches) => waivers.find((w) => w.rule === rule && matches(w));

    // Static: the whole app, so token files and scales are seen.
    let result;
    try {
      result = (runStatic ?? (await loadChecker()))({ paths: [appDir], cwd });
    } catch (error) {
      throw new Fail(`the static checker did not run: ${oneLine(error)}`);
    }
    for (const e of result.summary?.errors ?? []) {
      if (e.file == null && e.fatal) throw new Fail(`the static checker did not run: ${e.message}`);
      errors.push(`${e.file ? `${e.file}: ` : ''}${e.message}`);
    }
    notes.push(...(result.summary?.notes ?? []));
    const keep = new Set(files);
    if (target.kind === 'route' && files.length === 0) notes.push('no files given for the route: no static findings kept');
    for (const f of result.findings ?? []) {
      const file = slashes(String(f.file));
      if (target.kind === 'route' && !keep.has(file)) continue;
      const finding = { source: 'static', tier: f.tier, rule: f.rule, file, line: f.line, message: f.message };
      const w = f.tier === 'reflex' ? waiverFor(f.rule, (x) => x.file === file) : null;
      if (w) waived.push({ ...finding, reason: w.reason });
      else findings.push(finding);
    }

    // Rendered: each screen in scope, when its dev server answers.
    const report = [];
    const answers = new Map();
    const pending = [];
    for (const s of screens) {
      const entry = { route: s.written, mode: s.mode ?? null, url: null, rendered: 'no dev server' };
      report.push(entry);
      if (!s.server) continue;
      entry.url = routeUrl(s.server.url, s.path);
      if (!answers.has(s.server.dir)) {
        let ok = false;
        try {
          ok = await probe(s.server.url);
        } catch {
          ok = false;
        }
        answers.set(s.server.dir, ok);
      }
      if (!answers.get(s.server.dir)) entry.rendered = 'not answering';
      else pending.push({ s, entry });
    }
    if (pending.length > 0) {
      let renderer = null;
      try {
        renderer = await openRenderer(renderUrls);
      } catch (error) {
        for (const { entry } of pending) entry.rendered = 'error';
        errors.push(`Chromium could not start: ${oneLine(error)}`);
      }
      if (renderer) {
        try {
          for (const { s, entry } of pending) {
            let res;
            try {
              res = await renderer.render([entry.url], { mode: s.mode, timeout: PAGE_TIMEOUT_MS });
            } catch (error) {
              entry.rendered = 'error';
              errors.push(`${s.written} could not be rendered: ${oneLine(error)}`);
              continue;
            }
            entry.rendered = 'checked';
            for (const e of res.errors ?? []) errors.push(`${s.written}${e.width != null ? ` @${e.width}px` : ''}: ${e.message}`);
            const merged = new Map();
            for (const f of res.findings ?? []) {
              const key = `${f.rule}\0${f.selector}`;
              if (!merged.has(key)) merged.set(key, { f, widths: [] });
              merged.get(key).widths.push(f.width);
            }
            for (const { f, widths } of merged.values()) {
              const ws = [...new Set(widths)].sort((a, b) => a - b);
              const finding = { source: 'rendered', tier: f.tier, rule: f.rule, route: s.written, url: entry.url, width: ws[0], widths: ws, selector: f.selector, message: f.message };
              const w = f.tier === 'reflex' && isWaived(waivers, f.rule, s) ? waivers.find((x) => x.rule === f.rule && isWaived([x], f.rule, s)) : null;
              if (w) waived.push({ ...finding, reason: w.reason });
              else findings.push(finding);
            }
          }
        } finally {
          await renderer.close();
        }
      }
    }
    for (const ig of design.ignored) {
      if (target.kind === 'app' && ig.written.startsWith(`${target.app} `) && !/^no Dev server line for/.test(ig.why)) notes.push(`not a screen: ${ig.written} (${ig.why})`);
    }
    notes.push(...design.notes);

    findings.sort((a, b) => TIERS.indexOf(a.tier) - TIERS.indexOf(b.tier));
    say({ scope, findings, waived, screens: report, notes, errors });
    return 0;
  } catch (error) {
    if (error instanceof Fail) return fail(error.message);
    return fail(`the audit could not run: ${oneLine(error)}`);
  }
}

// True when this file is the script being run, also through a symlink.
function isMain() {
  if (!process.argv[1]) return false;
  try {
    return realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url));
  } catch {
    return false;
  }
}

if (isMain()) process.exitCode = await main(process.argv.slice(2));
