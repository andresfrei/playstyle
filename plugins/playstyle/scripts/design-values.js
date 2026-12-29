#!/usr/bin/env node
// Writes the values of a tokens.json in the tables of design.md and prints, as JSON,
// `{ path, changed, updated, unread, empty, pending, unknown, undocumented, elsewhere, notRead }`.
// Only value cells change. `changed` is false, and the file is not touched, when every value
// it can write is already there.
//
//   design-values.js <design.md> <tokens.json> [--before <old tokens.json>] [--check]
//
// --check prints the same report and writes nothing.
// Exit codes: 0 written or unchanged (also with things listed); 2 a usage error, a file that
// cannot be read or written, or a JSON that is not a tokens.json.
import { lstatSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { planValues } from '../sync/values.js';

const USAGE = 'usage: design-values.js <design.md> <tokens.json> [--before <old tokens.json>] [--check]';

function parseArgs(argv) {
  const paths = [];
  let before;
  let check = false;
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] === '--before') {
      before = argv[(i += 1)];
      if (!before || before.startsWith('--')) return null;
    } else if (argv[i] === '--check') {
      check = true;
    } else if (argv[i].startsWith('--')) {
      return null;
    } else {
      paths.push(argv[i]);
    }
  }
  return paths.length === 2 ? { markdown: paths[0], tokens: paths[1], before, check } : null;
}

// A file that is not UTF-8 would not come back byte for byte, so it is refused. The BOM stays.
const readText = (path) => new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(readFileSync(path));

function readInput(path, read) {
  try {
    return read(readText(path));
  } catch (error) {
    throw new Error(`${path}: ${error.message}`);
  }
}

const json = (text) => JSON.parse(text.replace(/^\uFEFF/, ''));

function main(argv) {
  const args = parseArgs(argv);
  if (!args) {
    console.error(USAGE);
    return 2;
  }
  const markdown = readInput(args.markdown, (text) => text);
  const tokens = readInput(args.tokens, json);
  const before = args.before === undefined ? undefined : readInput(args.before, json);
  const { text, report } = planValues(markdown, tokens, before);
  const changed = text !== markdown;
  if (changed && !args.check) {
    // A link is not written through: it may lead anywhere.
    if (lstatSync(args.markdown).isSymbolicLink()) throw new Error(`${args.markdown} is a symbolic link; it is not written`);
    writeFileSync(args.markdown, text);
  }
  console.log(JSON.stringify({ path: resolve(args.markdown), changed, ...report }, null, 2));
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
