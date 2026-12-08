#!/usr/bin/env node
// Reads design tokens from CSS custom properties and React Native theme objects and
// prints `{ tokens, skipped }` as JSON. `tokens` is the Design System `tokens.json`;
// `skipped` lists each value that was not placed, with a reason and a location.
// Exit codes: 0 read, 2 usage or parse error.
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const USAGE = 'usage: read-tokens.js [--name <name>] <file-or-folder>...';

async function main(argv) {
  const paths = [];
  let name;
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] === '--name') {
      name = argv[(i += 1)];
      if (!name) {
        console.error(USAGE);
        return 2;
      }
    } else if (argv[i].startsWith('--')) {
      console.error(`unknown option ${argv[i]}\n${USAGE}`);
      return 2;
    } else {
      paths.push(argv[i]);
    }
  }
  if (paths.length === 0) {
    console.error(USAGE);
    return 2;
  }
  // Loaded here, not at the top, so a missing @babel/parser or postcss ends as exit 2 with the
  // reason on stderr, never as an uncaught crash (exit 1).
  const { readTokens } = await import('../tokens/read.js');
  const result = readTokens(paths, { name });
  console.log(JSON.stringify(result, null, 2));
  return 0;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    process.exitCode = await main(process.argv.slice(2));
  } catch (error) {
    console.error(error.message);
    process.exitCode = 2;
  }
}
