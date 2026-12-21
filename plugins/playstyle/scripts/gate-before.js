#!/usr/bin/env node
// PreToolUse hook (matcher Edit|Write): keeps the "before" of a file the session is about to edit,
// so gate-stop.js can tell which static findings the change added (tailwind-checker-2) and the
// redesign guard (gate-guard.js) what a redesign dropped (playstyle-29).
//
//   gate-before.js            reads the hook's JSON on stdin: { session_id, cwd, tool_input: { file_path } }
//
// For a file the static checker reads (.css, .tsx, .jsx, .ts, .js; the guard reads only the
// scripts, JSX_EXTENSIONS), the first time it is about to be edited while no copy of it is kept,
// its current content is kept in the session's map <data>/gate/<session_id>.before.json: absolute
// path -> content, or null when the file does not exist yet (a new file's before is empty). A copy
// already kept is never overwritten, and a file already on the list of changed files with no copy
// gets none, so it keeps blocking on all its findings. gate-stop.js keeps every copy while any file stays on the list
// of changed files, and drops them all when none does. Files changed through Bash are not seen.
//
// It never fails a tool call: the exit code is always 0 and nothing goes to stdout.
import { existsSync, readFileSync, realpathSync } from 'node:fs';
import { extname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { EXTENSIONS, readList, sessionFile } from './gate-record.js';
import { readJsonMap, writeJsonMap } from './gate-map.js';

export const JSX_EXTENSIONS = new Set(['.tsx', '.jsx', '.ts', '.js']);

// The file holding the kept copies of a session.
export const beforeFile = (sessionId, data) => sessionFile(sessionId, data).replace(/\.json$/, '.before.json');

export { readJsonMap as readBefore, writeJsonMap as writeBefore };

// Keeps the file of one hook call. `input` is the hook JSON, as text or as an object. Returns the
// absolute path when a copy was kept now, else null. Never throws.
export function keepBefore(input, { data } = {}) {
  try {
    const hook = typeof input === 'string' ? JSON.parse(input) : input;
    const path = hook?.tool_input?.file_path;
    if (typeof path !== 'string' || path === '') return null;
    if (!EXTENSIONS.has(extname(path).toLowerCase())) return null;
    const absolute = resolve(typeof hook.cwd === 'string' && hook.cwd !== '' ? hook.cwd : process.cwd(), path);
    const file = beforeFile(hook.session_id, data);
    const kept = readJsonMap(file);
    if (Object.hasOwn(kept, absolute)) return null;
    // Already changed, and its copy was lost: what it holds now is not its "before".
    if (readList(sessionFile(hook.session_id, data)).includes(absolute)) return null;
    kept[absolute] = existsSync(absolute) ? readFileSync(absolute, 'utf8') : null;
    writeJsonMap(file, kept);
    return absolute;
  } catch {
    return null;
  }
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
    keepBefore(await readStdin());
  } catch {
    // never fail a tool call
  }
  process.exitCode = 0;
}
