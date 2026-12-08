#!/usr/bin/env node
// PreToolUse hook (matcher Edit|Write): keeps the "before" of a file the session is about to edit,
// so the redesign guard (gate-guard.js, run by gate-stop.js) can tell what a redesign dropped
// (playstyle-29).
//
//   gate-before.js            reads the hook's JSON on stdin: { session_id, cwd, tool_input: { file_path } }
//
// For a file with a JSX-bearing extension (.tsx, .jsx, .ts, .js), the first time it is about to be
// edited since the gate last passed it, its current content is kept in the session's map
// <data>/gate/<session_id>.before.json: absolute path -> content, or null when the file does not
// exist yet (a new file's before is empty). A copy already kept is never overwritten. gate-stop.js
// drops the copy of a file when the file passes, and all of them when the list of changed files is
// cleared. Files changed through Bash are not seen.
//
// It never fails a tool call: the exit code is always 0 and nothing goes to stdout.
import { existsSync, readFileSync, realpathSync } from 'node:fs';
import { extname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { sessionFile } from './gate-record.js';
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
    if (!JSX_EXTENSIONS.has(extname(path).toLowerCase())) return null;
    const absolute = resolve(typeof hook.cwd === 'string' && hook.cwd !== '' ? hook.cwd : process.cwd(), path);
    const file = beforeFile(hook.session_id, data);
    const kept = readJsonMap(file);
    if (Object.hasOwn(kept, absolute)) return null;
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
