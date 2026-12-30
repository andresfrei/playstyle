#!/usr/bin/env node
// Merges the tokens read from the code (`read-tokens.js` output) with the current
// `tokens.json` and prints, as JSON, `{ tokens, changed, added, updated, removed, kept,
// unbuilt, partial, unreadable, conflicts, renamed, previousSource }`. `changed: false` means
// nothing differs. `partial` is `[{ name, lacks, value, unread? }]`: a property of a type style,
// or a theme of a colour, that stays from the file because the code does not give it; `unread`
// when the token is in `unreadable` too, so the code may have it.
// With `--write <tokens.json>` that file is the current one, when it is there, and is written
// only when changed; `tokens` is then left out of the output and `path` added.
// `--remove` drops a token of `removed`, `kept` or `unbuilt`. So that they are not asked about
// again, `--keep` records names in `meta.kept` (the owner keeps one the code dropped) and
// `--keep-all` records the rest of `removed` in `meta.unbuilt` (decided, not built yet).
// Exit codes: 0 planned, 2 usage, parse or write error (a JSON error on stderr).
import { lstatSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { emptyRead, planSync } from '../sync/plan.js';

const USAGE =
  'usage: sync-plan.js --code <file> [--current <file> | --write <tokens.json>] [--remove <name>]... [--keep <name>]... [--keep-all] [--synced YYYY-MM-DD]';

class UsageError extends Error {}

function parseArgs(argv) {
  const opts = { remove: [], keep: [], keepAll: false };
  for (let i = 0; i < argv.length; i += 1) {
    const flag = argv[i];
    if (flag === '--keep-all') {
      opts.keepAll = true;
      continue;
    }
    if (!['--code', '--current', '--synced', '--write', '--remove', '--keep'].includes(flag)) {
      throw new UsageError(`unknown argument ${flag}`);
    }
    const value = argv[(i += 1)];
    if (value === undefined || value.startsWith('--')) throw new UsageError(`${flag} needs a value`);
    const key = flag.slice(2);
    if (Array.isArray(opts[key])) opts[key].push(value);
    else opts[key] = value;
  }
  if (!opts.code) throw new UsageError('--code is required');
  if (opts.write && opts.current) throw new UsageError('--write reads the current file itself; leave --current out');
  if (opts.synced !== undefined && !/^\d{4}-\d{2}-\d{2}$/.test(opts.synced)) throw new UsageError('--synced must be YYYY-MM-DD');
  return opts;
}

function readJson(file, flag) {
  let text;
  try {
    text = readFileSync(file, 'utf8');
  } catch (error) {
    throw new UsageError(`${flag}: cannot read ${file}: ${error.message}`);
  }
  try {
    return JSON.parse(text);
  } catch (error) {
    throw new UsageError(`${flag}: ${file} is not JSON: ${error.message}`);
  }
}

// Whether the file of `--write` is there. A link is not written through: it may lead anywhere.
function exists(path) {
  try {
    if (lstatSync(path).isSymbolicLink()) throw new UsageError(`--write: ${path} is a symbolic link; it is not written`);
    return true;
  } catch (error) {
    if (error.code === 'ENOENT') return false;
    throw error;
  }
}

function main(argv) {
  const opts = parseArgs(argv);
  const code = readJson(opts.code, '--code');
  let current = opts.current ? readJson(opts.current, '--current') : undefined;
  if (opts.write) {
    if (emptyRead(code)) {
      throw new UsageError('--write: the code gave no colour, type, spacing, radius or shadow; check the paths read');
    }
    if (exists(opts.write)) {
      current = readJson(opts.write, '--write');
      if (current === null || typeof current !== 'object' || Array.isArray(current)) {
        throw new UsageError(`--write: ${opts.write} is not a tokens object`);
      }
    }
  }
  const { synced, remove, keep, keepAll } = opts;
  const plan = planSync(code, current, { synced, remove, keep, keepAll });
  if (!opts.write) {
    console.log(JSON.stringify(plan, null, 2));
    return 0;
  }
  const { tokens, ...report } = plan;
  if (plan.changed) {
    mkdirSync(dirname(resolve(opts.write)), { recursive: true });
    writeFileSync(opts.write, `${JSON.stringify(tokens, null, 2)}\n`);
  }
  console.log(JSON.stringify({ path: resolve(opts.write), ...report }, null, 2));
  return 0;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    process.exitCode = main(process.argv.slice(2));
  } catch (error) {
    console.error(JSON.stringify({ error: error.message, usage: USAGE }));
    process.exitCode = 2;
  }
}
