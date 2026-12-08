#!/usr/bin/env node
// Merges the tokens read from the code (`read-tokens.js` output) with the artifact's
// current `project/tokens.json` and prints `{ tokens, changed, added, updated, removed }`
// as JSON. `changed: false` means there is nothing to publish.
// Exit codes: 0 planned, 2 usage or parse error (a JSON error on stderr).
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { planSync } from '../sync/plan.js';

const USAGE = 'usage: sync-plan.js --code <file> [--current <file>] [--synced YYYY-MM-DD]';

class UsageError extends Error {}

function parseArgs(argv) {
  const opts = {};
  for (let i = 0; i < argv.length; i += 1) {
    const flag = argv[i];
    if (!['--code', '--current', '--synced'].includes(flag)) throw new UsageError(`unknown argument ${flag}`);
    const value = argv[(i += 1)];
    if (value === undefined || value.startsWith('--')) throw new UsageError(`${flag} needs a value`);
    opts[flag.slice(2)] = value;
  }
  if (!opts.code) throw new UsageError('--code is required');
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

function main(argv) {
  const opts = parseArgs(argv);
  const code = readJson(opts.code, '--code');
  const current = opts.current ? readJson(opts.current, '--current') : undefined;
  console.log(JSON.stringify(planSync(code, current, { synced: opts.synced }), null, 2));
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
