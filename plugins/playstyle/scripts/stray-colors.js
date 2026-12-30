#!/usr/bin/env node
// Names the literal colours of an app's code that the design does not get from its token files.
//
//   stray-colors.js --tokens <tokens.json> <app folder>...
//
// The tokens are a `tokens.json`, or what `read-tokens.js` prints (`{ tokens, skipped }`).
// Run from the repository root: `meta.paths.tokens` and the places printed are relative to it.
// Prints `{ outside, copies, unread, files }` as JSON. `outside` lists the colours no colour
// token has in any theme; `copies` the ones equal to a token's (`token` names it), written by
// hand. Each is `{ value, places, count }`: the first five places as
// `file:line`, and how many there are. `unread` lists `{ file, reason }`, `files` counts the
// files read. Black, white and fully transparent colours, and `currentColor`, are left out.
// Read: CSS declarations, and in js, jsx, ts, tsx, mjs and cjs the strings whose whole text is
// one hex or functional colour. Of the files of `meta.paths.tokens`, only the CSS ones, without
// their custom properties, which are the tokens. Left out: the design folder, the folders the
// checker ignores, and test, spec and story files.
// Exit codes: 0 read (also with findings), 2 a usage error, a tokens.json that cannot be read,
// or a folder that is not there.
// Not detected: a colour inside a longer string (`'1px solid #ccc'`, a shadow, a Tailwind class
// such as `bg-[#abc]`), JSX text, CSS in a template with `${}`, `@apply`, named colours in
// scripts, numbers such as `0x17803a`, other file types (scss, html, svg, json), and functions
// built with `calc()`, `var()` or from another colour. A hex string that is an address is told
// apart only by where it stands (an `href`, `to` or `id`, a selector or router call, a `.hash`
// comparison): elsewhere `'#add'` is taken for a colour. `hwb()`, `lab()`, `lch()`, `color()`
// and the less common names are compared by their text, not converted.
import { readFileSync, realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const USAGE = 'usage: stray-colors.js --tokens <tokens.json> <app folder>...';

function parseArgs(argv) {
  const folders = [];
  let tokens;
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] === '--tokens') {
      tokens = argv[(i += 1)];
    } else if (argv[i].startsWith('--')) {
      return null;
    } else {
      folders.push(argv[i]);
    }
  }
  return tokens && !tokens.startsWith('--') && folders.length > 0 ? { tokens, folders } : null;
}

function readTokensJson(path) {
  let tokens;
  try {
    tokens = JSON.parse(readFileSync(path, 'utf8').replace(/^\uFEFF/, ''));
  } catch (error) {
    throw new Error(`${path}: ${error.message}`);
  }
  const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
  if (isObject(tokens) && isObject(tokens.tokens) && !('version' in tokens)) tokens = tokens.tokens;
  if (!isObject(tokens)) throw new Error(`${path}: not a tokens object`);
  return tokens;
}

async function main(argv) {
  const args = parseArgs(argv);
  if (!args) {
    console.error(USAGE);
    return 2;
  }
  const tokens = readTokensJson(args.tokens);
  // Loaded here, so a missing @babel/parser or postcss ends as exit 2 with the reason on stderr.
  const { strayColors } = await import('../sync/stray-colors.js');
  console.log(JSON.stringify(strayColors(tokens, args.folders), null, 2));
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
    process.exitCode = await main(process.argv.slice(2));
  } catch (error) {
    console.error(error.message);
    process.exitCode = 2;
  }
}
