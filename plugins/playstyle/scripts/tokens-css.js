#!/usr/bin/env node
// Writes `tokens.css` from a Design System `tokens.json` and prints `{ path, changed, skipped }`
// as JSON. Without `--out` the file is `tokens.css` next to the JSON. `changed` is false, and
// the file is not touched, when it already holds the same content. `skipped` lists each value
// that was not written, with a reason.
// Each entry of `type.fonts` is an `@font-face` when its file is a regular file of `fonts/` inside
// the folder of the JSON. The url is relative to that folder, so with a font `--out` must be in it.
// Exit codes: 0 written or unchanged (also with skipped), 2 usage error, a JSON that cannot be
// read or is not a tokens.json, or fonts with `--out` in another folder.
import { readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { openFolder } from '../design/read.js';
import { tokensToCss } from '../tokens/to-css.js';

const USAGE = 'usage: tokens-css.js <tokens.json> [--out <tokens.css>]';

function parseArgs(argv) {
  const paths = [];
  let out;
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] === '--out') {
      out = argv[(i += 1)];
      if (!out || out.startsWith('--')) return null;
    } else if (argv[i].startsWith('--')) {
      return null;
    } else {
      paths.push(argv[i]);
    }
  }
  if (paths.length !== 1) return null;
  const [input] = paths;
  out ??= join(dirname(input), 'tokens.css');
  // Never write over the JSON it reads.
  return resolve(input) === resolve(out) ? null : { input, out };
}

function currentContent(path) {
  try {
    return readFileSync(path, 'utf8');
  } catch (error) {
    if (error.code === 'ENOENT') return null;
    throw error;
  }
}

function folderOf(path) {
  const folder = dirname(resolve(path));
  try {
    return realpathSync(folder);
  } catch {
    return folder;
  }
}

function main(argv) {
  const args = parseArgs(argv);
  if (!args) {
    console.error(USAGE);
    return 2;
  }
  let result;
  try {
    const tokens = JSON.parse(readFileSync(args.input, 'utf8'));
    result = tokensToCss(tokens, { fontProblem: openFolder(dirname(args.input)).fileProblem });
  } catch (error) {
    console.error(`${args.input}: ${error.message}`);
    return 2;
  }
  if (result.css.includes('@font-face {') && folderOf(args.input) !== folderOf(args.out)) {
    console.error(`${args.out}: the fonts are linked from the folder of ${args.input}; write the CSS in that folder`);
    return 2;
  }
  const changed = currentContent(args.out) !== result.css;
  if (changed) writeFileSync(args.out, result.css);
  console.log(JSON.stringify({ path: resolve(args.out), changed, skipped: result.skipped }, null, 2));
  return 0;
}

// True when this file is the script being run, also when it is run through a symlink.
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
    process.exitCode = main(process.argv.slice(2));
  } catch (error) {
    console.error(error.message);
    process.exitCode = 2;
  }
}
