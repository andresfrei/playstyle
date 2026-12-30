// The rendered half of the gate (playstyle-24, -25, -27, -28), used by gate-stop.js.
//
// Reads <cwd>/docs/playbook/design.md for the "Dev server: <app dir> <url>" lines and the
// `## Screen modes` table (its Route and Mode columns), and renders the routes of each app that
// has a changed file, once per Stop, from the app's dev server when it answers.
//
// Never blocks on what it cannot do (playstyle-25): a server that does not answer means static
// checks only for that app; a page that fails, a rule that crashes, a missing Chromium or an
// unreadable design.md become `problems` (a warning) and the changed files of the app stay in the
// list, so a later stop retries.
import { existsSync, readFileSync } from 'node:fs';
import { isAbsolute, join, relative, resolve } from 'node:path';
import { loadChromium } from '../lib/deps.js';
import { DEFAULT_WIDTHS } from '../checker/rendered/widths.js';
import { SCREEN_MODES } from '../rules/schema.js';

export const DESIGN = join('docs', 'playbook', 'design.md');
export const PROBE_TIMEOUT_MS = 2000;
export const PAGE_TIMEOUT_MS = 20000;
export const CLOSE_TIMEOUT_MS = 5000;
export const RETRY_DELAY_MS = 1500;
// The Stop hook has 300 s (hooks.json). A route starts only when the time since the hook began plus
// the reserve for one route (every width at the page timeout plus 5 s) stays under this cap.
export const BUDGET_MS = 240000;
export const reserveMs = (widths = DEFAULT_WIDTHS) => widths.length * (PAGE_TIMEOUT_MS + 5000);

const squash = (s) => String(s).replace(/\s+/g, ' ').trim();
const clean = (cell) => squash(String(cell).replace(/`/g, ''));
const oneLine = (error) => String(error?.message ?? error).split('\n')[0];

// An app folder as the design.md names it: forward slashes, no leading ./ or trailing /; '' is cwd.
export function normalizeDir(dir) {
  let s = String(dir).trim().replace(/\\/g, '/').replace(/\/{2,}/g, '/');
  while (s.startsWith('./')) s = s.slice(2);
  s = s.replace(/\/+$/, '');
  return s === '.' ? '' : s;
}

// The "Dev server" lines of a design.md text, anywhere in it: [{ dir, url }]. The line is
// `Dev server: <app dir> <url>`, optionally a list item, optionally with backticks around either.
export function parseDevServers(text) {
  const servers = [];
  for (const line of String(text).split(/\r?\n/)) {
    const m = /^\s*(?:[-*+]\s+)?Dev server:\s*(.+?)\s*$/i.exec(line);
    if (!m) continue;
    const tokens = m[1].replace(/`/g, ' ').split(/\s+/).filter(Boolean);
    if (tokens.length !== 2 || !/^https?:\/\/\S+$/i.test(tokens[1])) continue;
    servers.push({ dir: normalizeDir(tokens[0]), url: tokens[1] });
  }
  return servers;
}

const cellsOf = (line) =>
  line
    .trim()
    .replace(/^\|/, '')
    .replace(/\|$/, '')
    .split('|')
    .map((c) => c.trim());

// The `## Screen modes` section (up to the next `## ` heading), read by header name: a header cell
// whose text starts with the word "route" or "mode" (such as "Mode (Read/Operate)") is that column.
// Returns { rows: [{ cell: Route cell as written, mode: 'operate' | 'read' | 'landing' | undefined }],
// noRoute } where `noRoute` says the section has a table with no Route column. A row with an empty
// Route cell is left out. A Mode cell with any other word gives no mode.
export function parseScreenModes(text) {
  const lines = String(text).split(/\r?\n/);
  const start = lines.findIndex((l) => /^##\s+screen modes\b/i.test(l.trim()));
  const found = { rows: [], noRoute: false };
  if (start < 0) return found;
  let routeAt = -1;
  let modeAt = -1;
  let header = false;
  for (const raw of lines.slice(start + 1)) {
    if (/^##(?!#)\s/.test(raw)) break;
    const line = raw.trim();
    if (!line.startsWith('|')) continue;
    const cells = cellsOf(line);
    if (cells.every((c) => /^:?-{1,}:?$/.test(c))) continue; // separator row
    if (!header) {
      header = true;
      const names = cells.map((c) => clean(c).toLowerCase());
      routeAt = names.findIndex((n) => /^route\b/.test(n));
      modeAt = names.findIndex((n) => /^mode\b/.test(n));
      if (routeAt < 0) {
        found.noRoute = true;
        break;
      }
      continue;
    }
    const cell = clean(cells[routeAt] ?? '');
    if (cell === '') continue;
    const word = modeAt < 0 ? '' : clean(cells[modeAt] ?? '').toLowerCase();
    found.rows.push({ cell, mode: SCREEN_MODES.includes(word) ? word : undefined });
  }
  return found;
}

export const parseScreenRows = (text) => parseScreenModes(text).rows;

// The routes of a design.md text, with its Dev server lines. Returns
//   { servers, routes: [{ app, path, mode, written, bare }], ignored: [{ written, why }], notes: [text] }
// A route is `<app dir> <path>`, or a bare `<path>` when there is exactly one Dev server line
// (playstyle-27). A row whose app has no Dev server line, or a bare path with none or several, is
// ignored. `written` is the Route cell with its whitespace collapsed (the File of a waiver row,
// playstyle-28).
export function parseDesign(text) {
  const servers = parseDevServers(text);
  const routes = [];
  const ignored = [];
  const notes = [];
  const seen = new Set();
  const screen = parseScreenModes(text);
  if (screen.noRoute) notes.push('Screen modes has no Route column');
  for (const { cell, mode } of screen.rows) {
    let app;
    let path;
    let bare = false;
    let m;
    if ((m = /^(\S+)\s+(\/\S*)$/.exec(cell))) {
      app = normalizeDir(m[1]);
      path = m[2];
    } else if (/^\/\S*$/.test(cell)) {
      bare = true;
      path = cell;
    } else {
      ignored.push({ written: cell, why: 'not an app folder and a path' });
      continue;
    }
    if (bare) {
      if (servers.length !== 1) {
        ignored.push({ written: cell, why: servers.length === 0 ? 'no Dev server line' : 'several Dev server lines' });
        continue;
      }
      app = servers[0].dir;
    } else if (!servers.some((s) => s.dir === app)) {
      ignored.push({ written: cell, why: `no Dev server line for ${app || '.'}` });
      continue;
    }
    if (seen.has(`${app}\0${path}`)) continue;
    seen.add(`${app}\0${path}`);
    routes.push({ app, path, mode, written: cell, bare });
  }
  return { servers, routes, ignored, notes };
}

// The URL of a route: the dev server's origin and own path, joined without a double slash, then
// the route's path.
export function routeUrl(serverUrl, path) {
  const u = new URL(serverUrl);
  return `${u.origin}${u.pathname.replace(/\/+$/, '')}${path}`;
}

// True when anything answers a GET at `url` within the timeout, whatever the status.
export async function probeUrl(url, timeoutMs = PROBE_TIMEOUT_MS) {
  try {
    const res = await fetch(url, { method: 'GET', signal: AbortSignal.timeout(timeoutMs) });
    await res.body?.cancel().catch(() => {});
    return true;
  } catch {
    return false;
  }
}

const label = (dir) => dir || '.';
const routeLabel = (route) => [route.app, route.path].filter(Boolean).join(' ');

// A waiver row holds for a rendered finding when its rule matches and its File is the route as
// written in the table (a bare path also as `<app dir> <path>`).
export function isWaived(waivers, rule, route) {
  const names = new Set([route.written, routeLabel(route)].map(squash));
  if (route.bare) names.add(route.path);
  return waivers.some((w) => w.rule === rule && names.has(squash(String(w.file).replace(/`/g, ''))));
}

const inside = (file, dir) => {
  const rel = relative(dir, file);
  return !rel.startsWith('..') && !isAbsolute(rel);
};

// What ran, in a few words, for the pass message and the end of a block reason.
function ranNote({ rendered, unanswered, ignored, notes = [] }) {
  const head =
    rendered.length > 0
      ? `static checks; rendered ${rendered.map((r) => `${label(r.app)}: ${r.routes} route(s)`).join(', ')}`
      : 'static checks only';
  const extras = unanswered.map((u) => `${label(u.dir)} dev server ${u.url} did not answer, static only`);
  if (ignored.length > 0) {
    const shown = ignored.slice(0, 3).map((i) => `${i.written} (${i.why})`);
    const more = ignored.length > 3 ? `, and ${ignored.length - 3} more` : '';
    extras.push(`not rendered: ${shown.join(', ')}${more}`);
  }
  extras.push(...notes);
  if (extras.length === 0) return head;
  return `${head}${rendered.length > 0 ? '; ' : ': '}${extras.join('; ')}`;
}

// Renders what the session changed.
//   cwd, changed (absolute paths), waivers (parseWaivers output);
//   renderUrls(urls, options) replaces checkUrls plus its browser (a test passes a fake);
//   probe(url) -> Promise<boolean> replaces the GET to the dev server;
//   budgetMs is the cap on the time since the hook began (startedAt, a `now()` value): a route
//   starts only when the elapsed time plus the reserve for one route stays under it;
//   retryMs is the wait before a route with a floor/no-load-errors finding is rendered once more.
// Returns { blocking: [{ tier, text }], blockedFiles, failedFiles, problems, waived, note, active },
// where `active` says design.md has Dev server lines (the gate has something to say about them).
export async function runRendered({ cwd, changed, waivers = [], renderUrls = null, probe = probeUrl, budgetMs = BUDGET_MS, now = Date.now, startedAt = now(), retryMs = RETRY_DELAY_MS }) {
  const out = { blocking: [], blockedFiles: new Set(), failedFiles: new Set(), problems: [], waived: 0, note: 'static checks only', active: false };
  const file = join(cwd, DESIGN);
  if (!existsSync(file)) return out;

  let design;
  try {
    design = parseDesign(readFileSync(file, 'utf8'));
  } catch (error) {
    out.problems.push(`${DESIGN.split('\\').join('/')} could not be read: ${oneLine(error)}`);
    for (const f of changed) out.failedFiles.add(f);
    return out;
  }
  if (design.servers.length === 0) return out;
  out.active = true;

  // The apps that have a changed file (the first Dev server line of a folder wins).
  const apps = [];
  for (const server of design.servers) {
    if (apps.some((a) => a.dir === server.dir)) continue;
    const dir = resolve(cwd, server.dir);
    const files = changed.filter((f) => inside(f, dir));
    if (files.length > 0) apps.push({ ...server, files, routes: design.routes.filter((r) => r.app === server.dir) });
  }

  const rendered = [];
  const unanswered = [];
  const pending = []; // [{ app, route }] in the order of the table
  for (const app of apps) {
    if (app.routes.length === 0) continue;
    let answers = false;
    try {
      answers = await probe(app.url);
    } catch {
      answers = false;
    }
    if (!answers) {
      unanswered.push(app);
      continue;
    }
    for (const route of app.routes) pending.push({ app, route });
  }

  const fail = (app, message) => {
    if (!out.problems.includes(message)) out.problems.push(message);
    for (const f of app.files) out.failedFiles.add(f);
  };

  let browser = null;
  let render = renderUrls;
  try {
    if (pending.length > 0 && !render) {
      try {
        const chromium = await loadChromium();
        browser = await chromium.launch();
        const { checkUrls } = await import('../checker/rendered/index.js');
        render = (urls, options) => checkUrls(urls, { ...options, browser });
      } catch (error) {
        for (const app of new Set(pending.map((p) => p.app))) fail(app, `Chromium could not start: ${oneLine(error)}`);
        pending.length = 0;
      }
    }

    const reserve = reserveMs();
    const fits = () => now() - startedAt + reserve < budgetMs;
    const skipped = [];
    const counts = new Map(); // app -> routes rendered
    const entries = new Map(); // collapsed findings
    const errorWidths = new Map(); // app + route + message -> { app, text, widths }
    for (const { app, route } of pending) {
      if (!fits()) {
        skipped.push({ app, route });
        continue;
      }
      let result;
      try {
        const url = routeUrl(app.url, route.path);
        const options = { mode: route.mode, timeout: PAGE_TIMEOUT_MS };
        result = await render([url], options);
        // A dev server that reloads after an edit (HMR) can make a script fail to load for a moment:
        // floor/no-load-errors is rendered once more and only the second result counts.
        if ((result.findings ?? []).some((f) => f.rule === 'floor/no-load-errors')) {
          if (retryMs > 0) await new Promise((done) => setTimeout(done, retryMs));
          if (fits()) {
            result = await render([url], options);
          } else {
            fail(app, `${routeLabel(route)}: floor/no-load-errors not confirmed, no time left to render it again`);
            continue;
          }
        }
      } catch (error) {
        fail(app, `${label(app.dir)} ${route.path} could not be rendered: ${oneLine(error)}`);
        continue;
      }
      if ((result.errors ?? []).length === 0) counts.set(app, (counts.get(app) ?? 0) + 1);
      for (const e of result.errors ?? []) {
        const key = `${app.dir}\0${route.path}\0${e.rule ?? ''}\0${e.message}`;
        if (!errorWidths.has(key)) errorWidths.set(key, { app, route, e, widths: [] });
        if (e.width != null) errorWidths.get(key).widths.push(e.width);
      }
      for (const f of result.findings ?? []) {
        if (f.tier !== 'floor' && f.tier !== 'reflex') continue; // Finish never blocks
        const key = `${app.dir}\0${route.path}\0${f.rule}\0${f.selector}`;
        if (!entries.has(key)) entries.set(key, { app, route, f, widths: [] });
        entries.get(key).widths.push(f.width);
      }
    }

    for (const { app, route, e, widths } of errorWidths.values()) {
      const at = widths.length > 0 ? ` @${[...new Set(widths)].join(',')}px` : '';
      fail(app, `${routeLabel(route)}${at}: ${e.message}`);
    }
    if (skipped.length > 0) {
      for (const app of new Set(skipped.map((s) => s.app))) for (const f of app.files) out.failedFiles.add(f);
      out.problems.push(
        `rendering budget of ${Math.round(budgetMs / 1000)} s used up, not rendered: ${skipped.map((s) => routeLabel(s.route)).join(', ')}`,
      );
    }

    for (const { app, route, f, widths } of entries.values()) {
      if (f.tier === 'reflex' && isWaived(waivers, f.rule, route)) {
        out.waived += 1;
        continue;
      }
      const at = [...new Set(widths)].sort((a, b) => a - b).join(',');
      out.blocking.push({ tier: f.tier, text: `${routeLabel(route)} @${at}px ${f.rule} (${f.tier}): ${f.selector} ${f.message}` });
      for (const file of app.files) out.blockedFiles.add(file);
    }
    for (const [app, routes] of counts) rendered.push({ app: app.dir, routes });
  } finally {
    if (browser) {
      let guard;
      await Promise.race([
        browser.close().catch(() => {}),
        new Promise((done) => {
          guard = setTimeout(done, CLOSE_TIMEOUT_MS);
        }),
      ]);
      clearTimeout(guard);
    }
  }

  out.note = ranNote({ rendered, unanswered, ignored: design.ignored, notes: design.notes });
  return out;
}
