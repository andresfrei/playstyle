#!/usr/bin/env node
// Says which claude.ai Design artboards still use a value of an old tokens.json that the current
// one of the Design System changed or removed.
//
// usage: stale-artboards.js --installed <old tokens.json> --current <new tokens.json> [<artboard.dc.html | sheet.css>...]
//
//   --installed <file>   the tokens.json the artboards were drawn with.
//   --current <file>     the tokens.json of the Design System now.
//   --help               print this text.
//
// With no artboard, only the two tokens.json are compared. A sheet given is checked itself, listed
// under its own file, and its variables resolve in the artboards that link or import it.
//
// Output (stdout): { tokens: { changed: [{ kind, name, theme?, from, to }], removed, added:
// [{ kind, name, theme?, value }], reused: [{ kind, name, theme?, value, by }] }, artboards:
// [{ file, values: [{ kind, value, tokens, now, count, lines }] }], notChecked: [{ file, count }],
// notes, summary: { files, stale, errors } }. reused are the changed or removed tokens whose old
// value another current token of the kind still holds: their uses cannot be told from right ones
// and are not listed. artboards holds only the stale ones; now is in the order of tokens, null
// for a removed one; count is the declarations and paint attributes that use the value.
// notChecked is what the check could not read: a file is not clean because it is not listed.
//
// Exit codes:
//   0  no stale artboard (with no artboard: no value changed or removed)
//   1  a stale artboard (with no artboard: a value changed or removed)
//   2  usage error; a file that cannot be read; or the check not loading (the JSON, with the
//      error, is still printed)
//
// The logic is in plugins/playstyle/mock/.
import { parseArgs } from 'node:util';
import { realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const USAGE = 'usage: stale-artboards.js --installed <old tokens.json> --current <new tokens.json> [<artboard.dc.html | sheet.css>...]';

export async function main(argv, out = process.stdout) {
  let args;
  try {
    args = parseArgs({
      args: argv,
      allowPositionals: true,
      options: { installed: { type: 'string' }, current: { type: 'string' }, help: { type: 'boolean', short: 'h' } },
    });
  } catch (error) {
    console.error(`${error.message}\n${USAGE}`);
    return 2;
  }
  if (args.values.help) {
    out.write(`${USAGE}\n`);
    return 0;
  }
  const { installed, current } = args.values;
  if (!installed || !current) {
    console.error(USAGE);
    return 2;
  }
  let result;
  try {
    // Loaded here so a missing @babel/parser or postcss ends as JSON and exit 2, never exit 1.
    const { staleArtboards } = await import('../mock/stale.js');
    result = staleArtboards({ installed, current, files: args.positionals });
  } catch (error) {
    const message = `the artboard check did not run: ${error.message}`;
    result = {
      tokens: { changed: [], removed: [], added: [], reused: [] },
      artboards: [],
      notChecked: [],
      notes: [],
      summary: { files: 0, stale: 0, errors: [{ file: null, fatal: true, message, line: null, column: null }] },
    };
  }
  out.write(`${JSON.stringify(result, null, 2)}\n`);
  if (result.summary.errors.some((e) => e.fatal)) return 2;
  if (args.positionals.length > 0) return result.artboards.length > 0 ? 1 : 0;
  return result.tokens.changed.length + result.tokens.removed.length > 0 ? 1 : 0;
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
  process.exitCode = await main(process.argv.slice(2));
}
