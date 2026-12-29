#!/usr/bin/env node
// PostToolUse hook (matcher Edit|Write): records the files a session changes, so the Stop hook
// (gate-stop.js) knows which ones to check (playstyle-21), and gives back a lost "before" copy.
//
//   gate-record.js            reads the hook's JSON on stdin:
//                             { session_id, cwd, tool_input: { file_path }, tool_response: { type, originalFile } }
//
// When the file has an extension the static checker reads (.css, .tsx, .jsx, .ts, .js), its absolute
// path (resolved against cwd) is added, once, to the session's list <data>/gate/<session_id>.json,
// a JSON array of paths. <data> is the plugin's data folder (lib/deps.js), else
// <os.tmpdir()>/playstyle. Files changed through Bash are not seen. A file under
// docs/playbook/design/ is not recorded: it is the project's design, not the app's code.
//
// A file not on the list yet with no copy kept (a stop cleared it after gate-before.js, or another
// hook's write of the map lost it) takes one from the input, written before the list:
// tool_response.originalFile when it is a string, null when it is null for a created file, else
// none. A file already listed gets none: what the input holds is not its "before".
//
// It never fails a tool call: the exit code is always 0 and nothing goes to stdout.
import { mkdirSync, readFileSync, realpathSync, renameSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, extname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { inDesignDir } from '../checker/static/lib/files.js';
import { dataDir } from '../lib/deps.js';
import { readJsonMap, writeJsonMap } from './gate-map.js';

export const EXTENSIONS = new Set(['.css', '.tsx', '.jsx', '.ts', '.js']);

// Whether the gate looks at a file at all; `path` may be relative to the process's folder.
export const isGated = (path) => EXTENSIONS.has(extname(path).toLowerCase()) && !inDesignDir(path);

// The folder holding the session lists.
export const gateDir = (data = dataDir() ?? join(tmpdir(), 'playstyle')) => join(data, 'gate');

// The session id as a file name.
export const sessionFile = (sessionId, data) =>
  join(gateDir(data), `${String(sessionId ?? '').replace(/[^a-zA-Z0-9_-]/g, '_') || 'default'}.json`);

// The file holding the kept copies of a session.
export const beforeFile = (sessionId, data) => sessionFile(sessionId, data).replace(/\.json$/, '.before.json');

// The recorded paths of a session; [] when there is no list or it is unreadable.
export function readList(file) {
  try {
    const list = JSON.parse(readFileSync(file, 'utf8'));
    return Array.isArray(list) ? list.filter((p) => typeof p === 'string') : [];
  } catch {
    return [];
  }
}

export function writeList(file, list) {
  mkdirSync(dirname(file), { recursive: true });
  const temp = `${file}.${process.pid}.tmp`;
  writeFileSync(temp, `${JSON.stringify(list, null, 2)}\n`);
  renameSync(temp, file);
}

// Keeps the copy the hook's input carries, when none is kept. A failure does not stop the recording.
function keepOriginal(hook, absolute, data) {
  try {
    const { type, originalFile } = hook.tool_response ?? {};
    if (typeof originalFile !== 'string' && !(originalFile === null && type === 'create')) return;
    const file = beforeFile(hook.session_id, data);
    const kept = readJsonMap(file);
    if (!Object.hasOwn(kept, absolute)) writeJsonMap(file, { ...kept, [absolute]: originalFile });
  } catch {
    // no copy: the file blocks on all its findings
  }
}

// Records the file of one hook call. `input` is the hook JSON, as text or as an object. Returns
// the absolute path recorded, or null. Never throws.
export function record(input, { data } = {}) {
  try {
    const hook = typeof input === 'string' ? JSON.parse(input) : input;
    const path = hook?.tool_input?.file_path;
    if (typeof path !== 'string' || path === '') return null;
    const absolute = resolve(typeof hook.cwd === 'string' && hook.cwd !== '' ? hook.cwd : process.cwd(), path);
    if (!isGated(absolute)) return null;
    const file = sessionFile(hook.session_id, data);
    const list = readList(file);
    if (!list.includes(absolute)) {
      keepOriginal(hook, absolute, data);
      writeList(file, [...list, absolute]);
    }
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
    record(await readStdin());
  } catch {
    // never fail a tool call
  }
  process.exitCode = 0;
}
