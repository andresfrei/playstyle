#!/usr/bin/env node
// Stop hook: the static gate. Checks the files the session changed (recorded by gate-record.js)
// and blocks the end of the turn while a Floor rule or an unwaived Reflex rule is broken
// (playstyle-21, -22, -23, -25). Static checks only: the rendered checks are not part of it yet.
//
//   gate-stop.js              reads the hook's JSON on stdin: { session_id, cwd, stop_hook_active }
//
// "cwd" below is the project root: CLAUDE_PROJECT_DIR when set, else the hook's cwd.
//
// Steps:
//   1. Load the session's list (<data>/gate/<session_id>.json); drop files that no longer exist.
//      Nothing left: no output, exit 0.
//   2. Group the files by app root: the nearest folder, the file's own included, with a package.json,
//      not going above cwd; cwd when there is none. The static checker runs on the whole root, so the
//      token files of the app are seen, and only the findings in the changed files are kept. A changed
//      file the walk skips (tests, stories, ignored folders) is not checked.
//   3. Waivers: <cwd>/docs/playbook/design-waivers.md, a markdown table with the columns
//      Rule | File | Reason | Date | Decided by. File is relative to cwd. A row with an empty reason
//      does not count. A waiver holds for a Reflex finding of that rule in that file only; a Floor
//      row is ignored (Floor cannot be waived). Finish findings never block.
//   4. Floor findings and unwaived Reflex findings block: stdout is {"decision":"block","reason":...}.
//      The files that pass leave the list, the files that block stay. When nothing blocks the list
//      is cleared and stdout is {"systemMessage": "playstyle gate: N changed file(s) pass (static checks only)."}.
//      It keeps blocking while a finding stands, also when stop_hook_active is true: Claude Code
//      ends the loop itself after a few blocks in a row.
//   5. When the checker cannot run (it does not load, a dependency is missing, a changed file does not
//      parse, a rule crashes, anything throws), it never blocks (playstyle-25): stdout is
//      {"systemMessage": "playstyle gate could not run: <error>"} and the list is kept, so a later
//      stop tries again.
//
// The exit code is always 0.
import { existsSync, readFileSync, realpathSync } from 'node:fs';
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readList, sessionFile, writeList } from './gate-record.js';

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

const line = (f) => `${f.file}:${f.line} ${f.rule} (${f.tier}): ${f.message}`;

function blockReason(blocking) {
  const floor = blocking.filter((f) => f.tier === 'floor');
  const reflex = blocking.filter((f) => f.tier === 'reflex');
  const parts = [`playstyle gate: ${blocking.length} finding(s) in the files changed this turn.`, ...blocking.map(line)];
  if (floor.length > 0) parts.push('A Floor finding must be fixed; it cannot be waived.');
  if (reflex.length > 0) {
    parts.push(
      'A Reflex finding is fixed or, only when the owner agrees, waived with a row in docs/playbook/design-waivers.md ' +
        '(columns Rule | File | Reason | Date | Decided by, with the owner\'s words as the reason).',
    );
  }
  parts.push('Static checks only.');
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
// the checker (a test passes a failing one); `data` is the data folder. Returns the exit code, 0.
export async function main({ input, runStatic = null, out = process.stdout, data } = {}) {
  try {
    const hook = typeof input === 'string' ? (input.trim() === '' ? {} : JSON.parse(input)) : (input ?? {});
    // The project root: CLAUDE_PROJECT_DIR, which a `cd` in the session does not move; else the
    // hook's cwd.
    const fromEnv = process.env.CLAUDE_PROJECT_DIR;
    const base = fromEnv && !fromEnv.includes('${') ? fromEnv : typeof hook.cwd === 'string' && hook.cwd !== '' ? hook.cwd : process.cwd();
    const cwd = resolve(base);
    const listFile = sessionFile(hook.session_id, data);
    const changed = [...new Set(readList(listFile))].filter((p) => existsSync(p));
    if (changed.length === 0) {
      if (existsSync(listFile)) writeList(listFile, []);
      return 0;
    }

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

    for (const [root, files] of groups) {
      try {
        const result = check({ paths: [root], cwd });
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
        for (const finding of result.findings ?? []) {
          const name = String(finding.file).split(sep).join('/');
          if (!names.has(name) || brokenNames.has(name)) continue;
          if (finding.tier === 'floor') {
            blocking.push(finding);
            blocked.add(names.get(name));
          } else if (finding.tier === 'reflex') {
            if (waivers.some((w) => w.rule === finding.rule && w.file === name)) waived += 1;
            else {
              blocking.push(finding);
              blocked.add(names.get(name));
            }
          }
        }
      } catch (error) {
        problems.push(oneLine(error));
        for (const f of files) failed.add(f);
      }
    }

    const keep = changed.filter((f) => blocked.has(f) || failed.has(f));
    try {
      writeList(listFile, keep);
    } catch (error) {
      problems.push(`the list of changed files was not saved: ${oneLine(error)}`);
    }
    if (blocking.length > 0) {
      say(out, { decision: 'block', reason: blockReason(blocking) });
    } else if (problems.length > 0) {
      warn(out, problems.join('; '));
    } else {
      const passed = changed.length;
      const extra = waived > 0 ? `, ${waived} waived Reflex finding(s)` : '';
      say(out, { systemMessage: `playstyle gate: ${passed} changed file(s) pass${extra} (static checks only).` });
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
