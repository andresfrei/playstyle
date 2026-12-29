#!/usr/bin/env node
// Stop hook: the gate. Checks the files the session changed (recorded by gate-record.js) and
// blocks the end of the turn on the static Floor and unwaived Reflex findings that the change added
// (tailwind-checker-2), and on the rendered ones (playstyle-21 to -25, -27, -28). Static checks
// always; rendered checks too for a web app whose dev server is running.
//
//   gate-stop.js              reads the hook's JSON on stdin: { session_id, cwd, stop_hook_active }
//
// "cwd" below is the project root: CLAUDE_PROJECT_DIR when set, else the hook's cwd.
//
// Steps:
//   1. Load the session's list (<data>/gate/<session_id>.json); drop files that no longer exist, and
//      those under docs/playbook/design/ with their copies (a list written by an older version of the
//      plugin may hold them). Nothing left: no output, exit 0. The content of each listed file is read before the checks;
//      one that holds something else when they end (edited or deleted while they ran) stays on the
//      list with the copies, whatever its result, for the next stop.
//   2. Group the files by app root: the nearest folder, the file's own included, with a package.json,
//      not going above cwd; cwd when there is none. The static checker runs on the whole root, so the
//      token files of the app are seen, and only the findings in the changed files are kept. A changed
//      file the walk skips (tests, stories, ignored folders) is not checked. The checker also runs on
//      the copies kept before the edits (gate-before.js), against the tokens as they are now.
//   3. Waivers: <cwd>/docs/playbook/design-waivers.md, a markdown table with the columns
//      Rule | File | Reason | Date | Decided by. File is relative to cwd. A row with an empty reason
//      does not count. A waiver holds for a Reflex finding of that rule in that file only; a Floor
//      row is ignored (Floor cannot be waived). A file in .claude/worktrees/<name>/ takes
//      the rows of its path inside the worktree. Finish findings never block. The static findings
//      not waived are then split (gate-compare.js) into new ones and older ones by rule and message:
//      a file with no copy, or whose copy cannot be compared, has only new ones. Older findings are
//      counted by tier in the gate's message, never block, and `/playstyle:audit` lists them.
//      Rendered findings and the guard's are not compared. When the app of a changed file uses
//      Tailwind, the message also says which Floor and Reflex rules did not read its classes and
//      which files of its theme were not found (summary.tailwind); it changes nothing that blocks.
//   4. Rendered (gate-rendered.js): <cwd>/docs/playbook/design.md names each web app's dev server
//      ("Dev server: <app dir> <url>") and the routes of `## Screen modes` (Route and Mode columns).
//      An app with a changed file whose dev server answers a GET (2 s) has all its routes rendered
//      once, in one Chromium, each with its mode, at phone, tablet and desktop widths (20 s a page,
//      240 s since the hook began: a route starts only when it still fits with the time one route
//      can take; the hook's own timeout is 300 s). A route with a floor/no-load-errors finding is
//      rendered once more after 1.5 s (a dev server reloading after an edit), and the second result
//      counts. A server that does not answer means static checks only for that app, said in
//      the message. A rendered Reflex finding is waived by a row whose File is the route as written
//      in the table (such as `apps/panel /lugares`). The gate never starts a dev server.
//   5. The redesign guard (gate-guard.js, playstyle-29, -30): the "before" copies kept by
//      gate-before.js (<data>/gate/<session_id>.before.json) are compared with the files now: a link,
//      field, handler or heading that was in a copy and is in none of the files changed is a Reflex
//      finding `redesign/dropped`, in the file it was in. A row of design-waivers.md with that Rule
//      and that File waives all the drops of that file. A copy or a file that does not parse: no
//      verdict, a warning, the copies kept. The guard reads the scripts only. Every copy stays while
//      any file is on the list; all go when it is cleared.
//   6. New static Floor and unwaived Reflex findings, and all rendered ones, block: stdout is
//      {"decision":"block","reason":...}. The files that pass leave the list, the files that block
//      stay (all the changed files of an app with a blocking rendered finding). When nothing blocks
//      the list is cleared and stdout is a one-line {"systemMessage": "playstyle gate: N changed
//      file(s) pass (static checks only)."} that says what ran. It keeps blocking while a finding
//      stands, also when stop_hook_active is true: Claude Code ends the loop itself after a few
//      blocks in a row.
//   7. When the gate cannot run (the checker does not load, a dependency or Chromium is missing, a
//      changed file does not parse, a rule crashes, a page does not load, design.md is unreadable,
//      anything throws), it never blocks (playstyle-25): stdout is
//      {"systemMessage": "playstyle gate could not run: <error>"} and the files affected are kept,
//      so a later stop tries again.
//
// The exit code is always 0.
import { existsSync, readFileSync, realpathSync } from 'node:fs';
import { dirname, extname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { isGated, readList, sessionFile, writeList } from './gate-record.js';
import { beforeFile, JSX_EXTENSIONS, readBefore, writeBefore } from './gate-before.js';
import { runRendered } from './gate-rendered.js';
import { splitNew } from './gate-compare.js';

export const WAIVERS = join('docs', 'playbook', 'design-waivers.md');

// The path as the checker prints it: relative to cwd, or absolute when outside cwd.
const display = (file, cwd) => {
  const rel = relative(cwd, file);
  return (rel.startsWith('..') ? file : rel).split(sep).join('/');
};

// True when `file` is cwd or sits under it.
const inside = (file, cwd) => {
  const rel = relative(cwd, file);
  return !rel.startsWith('..') && !isAbsolute(rel);
};

// What a file holds now; null when it cannot be read.
const contentOf = (file) => {
  try {
    return readFileSync(file, 'utf8');
  } catch {
    return null;
  }
};

// The app root of a file: the nearest folder with a package.json up to cwd, else cwd. A file
// outside cwd is its own group (null root).
export function appRoot(file, cwd) {
  if (file === cwd || !inside(file, cwd)) return null;
  let dir = dirname(file);
  for (;;) {
    if (existsSync(join(dir, 'package.json'))) return dir;
    if (dir === cwd) return cwd;
    dir = dirname(dir);
  }
}

const cleanCell = (cell) => cell.trim().replace(/^`+|`+$/g, '').trim();

// A worktree of Claude Code is the same project: its files take the waivers written for the project's own paths.
const WORKTREE = /^\.claude\/worktrees\/[^/]+\//;

const isWaived = (waivers, rule, name) =>
  waivers.some((w) => w.rule === rule && (w.file === name || w.file === name.replace(WORKTREE, '')));

// The waivers of a design-waivers.md text: [{ rule, file, reason }] with a reason and a file.
export function parseWaivers(text) {
  const waivers = [];
  for (const line of String(text).split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed.startsWith('|')) continue;
    const cells = trimmed.replace(/^\|/, '').replace(/\|$/, '').split('|').map((c) => c.trim());
    if (cells.length < 3) continue;
    if (cells.every((c) => /^:?-{1,}:?$/.test(c))) continue; // separator row
    if (cells[0].toLowerCase() === 'rule') continue; // header row
    const [rule, file, reason] = [cleanCell(cells[0]), cleanCell(cells[1]), cells[2]];
    if (rule === '' || file === '' || reason === '') continue;
    waivers.push({ rule, file: file.replace(/\\/g, '/').replace(/^\.\//, ''), reason });
  }
  return waivers;
}

function loadWaivers(cwd) {
  const file = join(cwd, WAIVERS);
  return existsSync(file) ? parseWaivers(readFileSync(file, 'utf8')) : [];
}

const line = (f) => ({ tier: f.tier, text: `${f.file}:${f.line} ${f.rule} (${f.tier}): ${f.message}` });

const capital = (text) => `${text.charAt(0).toUpperCase()}${text.slice(1)}`;

// What stays from before the change, or '' when there is nothing.
function olderText({ floor, reflex }) {
  if (floor + reflex === 0) return '';
  return `${floor + reflex} older finding(s) stay in the files changed, not blocking (Floor: ${floor}, Reflex: ${reflex}); /playstyle:audit lists them.`;
}

// The folder of the nearest package.json above a file, however far up: the app the checker reads a
// Tailwind theme for.
function packageDir(file) {
  for (let dir = dirname(file); ; dir = dirname(dir)) {
    if (existsSync(join(dir, 'package.json'))) return dir;
    if (dir === dirname(dir)) return null;
  }
}

// Adds to `apps` (app -> { unread, missing }) the entries of summary.tailwind that are of the app of
// a changed file. Finish never blocks, so its rules are not named.
function addTailwind(apps, entries, files, cwd) {
  const changed = new Set(files.map(packageDir));
  for (const { app, unread, missing } of entries) {
    if (!changed.has(resolve(cwd, app))) continue;
    if (!apps.has(app)) apps.set(app, { unread: new Set(), missing: new Set() });
    for (const id of unread) if (!id.startsWith('finish/')) apps.get(app).unread.add(id);
    for (const file of missing) apps.get(app).missing.add(file);
  }
}

// What was not checked in the classes of those apps, a sentence per fact.
function tailwindText(apps) {
  return [...apps].flatMap(([app, { unread, missing }]) => {
    const name = app === '.' ? 'this project' : app;
    const said = [];
    if (unread.size > 0) said.push(`Tailwind classes in ${name} were not checked by ${[...unread].join(', ')}.`);
    if (missing.size > 0) {
      said.push(
        `Tailwind theme of ${name}: not found: ${[...missing].join(', ')}, so its palette colours, default text sizes ` +
          'and off-scale values were not checked.',
      );
    }
    return said;
  });
}

// `message` followed by the sentences on what did not block or was not checked (older findings,
// Tailwind); unchanged when there are none.
const withNotes = (message, notes) => (notes.length === 0 ? message : `${message.replace(/\.$/, '')}. ${notes.join(' ')}`);

function blockReason(blocking, note, errors, unchecked = [], notes = []) {
  const floor = blocking.filter((f) => f.tier === 'floor');
  const reflex = blocking.filter((f) => f.tier === 'reflex' && !f.guard);
  const dropped = blocking.filter((f) => f.guard);
  const parts = [`playstyle gate: ${blocking.length} finding(s) in the files changed this turn.`, ...blocking.map((f) => f.text)];
  if (floor.length > 0) parts.push('A Floor finding must be fixed; it cannot be waived.');
  if (reflex.length > 0) {
    parts.push(
      'A Reflex finding is fixed or, only when the owner agrees, waived with a row in docs/playbook/design-waivers.md ' +
        '(columns Rule | File | Reason | Date | Decided by, with the owner\'s words as the reason).',
    );
    if (reflex.some((f) => f.rendered)) {
      parts.push('For a rendered finding, File is the route as written in design.md\'s Screen modes, such as `apps/panel /lugares`.');
    }
  }
  if (dropped.length > 0) {
    parts.push(
      'A dropped link, field, handler or heading is fixed by putting it back (in this file or in another file changed this turn). ' +
        'Only when the owner agrees is it waived, with a row in docs/playbook/design-waivers.md for the rule `redesign/dropped` ' +
        'and that file (it waives all the drops of that file), with the owner\'s words as the reason.',
    );
  }
  if (errors.length > 0) parts.push(`Not rendered, not blocking: ${errors.join('; ')}`);
  if (unchecked.length > 0) parts.push(`Not checked, not blocking: ${unchecked.join('; ')}`);
  parts.push(...notes);
  parts.push(`${capital(note)}.`);
  return parts.join('\n');
}

const say = (out, value) => out.write(`${JSON.stringify(value)}\n`);
const warn = (out, message) => say(out, { systemMessage: `playstyle gate could not run: ${message}` });
const oneLine = (error) => String(error?.message ?? error).split('\n')[0];

async function loadChecker() {
  const module = await import('../checker/static/run.js');
  return module.runStatic;
}

// Does the work of the hook. `input` is the hook JSON as text or an object; `runStatic` replaces
// the checker (a test passes a failing one); `loadGuard` replaces the import of the guard module; `renderUrls` replaces checkUrls and its browser and
// `probe` the GET to a dev server (url -> Promise<boolean>); `data` is the data folder. Returns the exit code, 0.
export async function main({ input, runStatic = null, renderUrls = null, loadGuard = null, probe, budgetMs, now = Date.now, retryMs, out = process.stdout, data } = {}) {
  const startedAt = now();
  try {
    const hook = typeof input === 'string' ? (input.trim() === '' ? {} : JSON.parse(input)) : (input ?? {});
    // The project root: CLAUDE_PROJECT_DIR, which a `cd` in the session does not move; else the
    // hook's cwd.
    const fromEnv = process.env.CLAUDE_PROJECT_DIR;
    const base = fromEnv && !fromEnv.includes('${') ? fromEnv : typeof hook.cwd === 'string' && hook.cwd !== '' ? hook.cwd : process.cwd();
    const cwd = resolve(base);
    const listFile = sessionFile(hook.session_id, data);
    const recorded = new Set(readList(listFile));
    const changed = [...recorded].filter((p) => isGated(p) && existsSync(p));
    if (changed.length === 0) {
      if (existsSync(listFile)) writeList(listFile, []);
      const beforeFilePath = beforeFile(hook.session_id, data);
      if (existsSync(beforeFilePath)) writeBefore(beforeFilePath, {});
      return 0;
    }

    const checked = new Map(changed.map((f) => [f, contentOf(f)])); // as the checks are about to read them
    const groups = new Map(); // root (or the file itself) -> changed files
    for (const file of changed) {
      const root = appRoot(file, cwd) ?? file;
      groups.set(root, [...(groups.get(root) ?? []), file]);
    }

    const waivers = loadWaivers(cwd);
    const check = runStatic ?? (await loadChecker());
    const blocking = [];
    const blocked = new Set();
    const problems = [];
    const failed = new Set();
    let waived = 0;
    const older = { floor: 0, reflex: 0 };
    const tailwind = new Map(); // app -> what its classes were not checked for
    const beforePath = beforeFile(hook.session_id, data);
    const before = Object.fromEntries(Object.entries(readBefore(beforePath)).filter(([p]) => isGated(p)));

    for (const [root, files] of groups) {
      try {
        const result = check({ paths: [root], cwd, before });
        const names = new Map(files.map((f) => [display(f, cwd), f]));
        // An error with no file stops the whole group; an error in a changed file stops that file
        // only, so the findings of the other changed files still count (playstyle-25).
        const broken = (result.summary?.errors ?? []).filter((e) => e.file == null || names.has(String(e.file).split(sep).join('/')));
        for (const e of broken) problems.push(`${e.file ? `${e.file}: ` : ''}${e.message}`);
        if (broken.some((e) => e.file == null)) {
          for (const f of files) failed.add(f);
          continue;
        }
        const brokenNames = new Set(broken.map((e) => String(e.file).split(sep).join('/')));
        for (const n of brokenNames) failed.add(names.get(n));
        const counted = new Map(); // name -> the findings that would block if the change added them
        for (const finding of result.findings ?? []) {
          const name = String(finding.file).split(sep).join('/');
          if (!names.has(name) || brokenNames.has(name)) continue;
          if (finding.tier !== 'floor' && finding.tier !== 'reflex') continue;
          if (finding.tier === 'reflex' && isWaived(waivers, finding.rule, name)) waived += 1;
          else counted.set(name, [...(counted.get(name) ?? []), finding]);
        }
        for (const [name, findings] of counted) {
          const was = (result.before?.findings ?? []).filter((f) => String(f.file).split(sep).join('/') === name);
          const split = splitNew(findings, was);
          for (const finding of split.older) older[finding.tier] += 1;
          for (const finding of split.added) {
            blocking.push(line(finding));
            blocked.add(names.get(name));
          }
        }
        addTailwind(tailwind, result.summary?.tailwind ?? [], files, cwd);
      } catch (error) {
        problems.push(oneLine(error));
        for (const f of files) failed.add(f);
      }
    }

    // The rendered part: a failure of its own never blocks (playstyle-25).
    let rendered;
    try {
      rendered = await runRendered({ cwd, changed, waivers, renderUrls, probe, budgetMs, now, startedAt, retryMs });
    } catch (error) {
      rendered = { blocking: [], blockedFiles: new Set(), failedFiles: new Set(changed), problems: [`rendering failed: ${oneLine(error)}`], waived: 0, note: 'static checks only', active: false };
    }
    blocking.push(...rendered.blocking.map((f) => ({ ...f, rendered: true })));
    for (const f of rendered.blockedFiles) blocked.add(f);
    for (const f of rendered.failedFiles) failed.add(f);
    waived += rendered.waived;
    const renderProblems = rendered.problems;
    problems.push(...renderProblems);

    // The redesign guard: a failure of its own never blocks (playstyle-25).
    try {
      const guardModule = await (loadGuard ?? (() => import('./gate-guard.js')))();
      const guard = guardModule.runGuard({ before, changed, display: (f) => display(f, cwd) });
      for (const f of guard.failedFiles) failed.add(f);
      problems.push(...guard.problems);
      for (const finding of guard.findings) {
        const name = display(finding.file, cwd);
        if (isWaived(waivers, finding.rule, name)) {
          waived += 1;
        } else {
          blocking.push({ ...line({ ...finding, file: name }), guard: true });
          blocked.add(finding.file);
        }
      }
    } catch (error) {
      problems.push(`redesign guard did not run: ${oneLine(error)}`);
      for (const f of Object.keys(before)) if (JSX_EXTENSIONS.has(extname(f).toLowerCase())) failed.add(f);
    }

    // Read again: a subagent may have changed files while this stop ran, and those stay for the next
    // one, also the ones already listed, for which gate-record.js adds nothing.
    const keep = [...new Set(readList(listFile))].filter(
      (f) => !recorded.has(f) || (checked.has(f) && (blocked.has(f) || failed.has(f) || contentOf(f) !== checked.get(f))),
    );
    try {
      writeList(listFile, keep);
    } catch (error) {
      problems.push(`the list of changed files was not saved: ${oneLine(error)}`);
    }
    try {
      // All or nothing: while a file stays on the list, every copy stays (also those of files that
      // passed), so the next stop reads the same "before" for all of them.
      const holds = keep.length > 0 || [...failed].some((p) => Object.hasOwn(before, p));
      if (!holds) writeBefore(beforePath, {});
    } catch (error) {
      problems.push(`the copies kept before the edits were not saved: ${oneLine(error)}`);
    }
    const notes = [olderText(older), ...tailwindText(tailwind)].filter(Boolean);
    if (blocking.length > 0) {
      say(out, { decision: 'block', reason: blockReason(blocking, rendered.note, renderProblems, problems.filter((p) => !renderProblems.includes(p)), notes) });
    } else if (problems.length > 0) {
      const ran = rendered.note === 'static checks only' ? '' : ` (${rendered.note})`;
      warn(out, withNotes(`${problems.join('; ')}${ran}`, notes));
    } else {
      const passed = changed.length;
      const extra = waived > 0 ? `, ${waived} waived Reflex finding(s)` : '';
      say(out, { systemMessage: withNotes(`playstyle gate: ${passed} changed file(s) pass${extra} (${rendered.note}).`, notes) });
    }
  } catch (error) {
    warn(out, oneLine(error));
  }
  return 0;
}

async function readStdin() {
  let text = '';
  process.stdin.setEncoding('utf8');
  for await (const chunk of process.stdin) text += chunk;
  return text;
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

if (isMain()) {
  try {
    process.exitCode = await main({ input: await readStdin() });
  } catch (error) {
    process.stdout.write(`${JSON.stringify({ systemMessage: `playstyle gate could not run: ${oneLine(error)}` })}\n`);
    process.exitCode = 0;
  }
}
