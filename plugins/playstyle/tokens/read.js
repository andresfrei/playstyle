// Reads CSS and React Native files (or folders of them) and returns `{ tokens, skipped }`.
// `tokens` is the Design System `tokens.json` object; `skipped` lists every value the
// reader did not place, with a reason and a location. `skipped` is not part of tokens.json.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { extname, join } from 'node:path';
import { readCss } from './css-reader.js';
import { readRn } from './rn-reader.js';
import { mergeTokens } from './merge.js';

const CSS = new Set(['.css']);
const SCRIPT = new Set(['.ts', '.tsx', '.js', '.jsx']);
const IGNORED_DIRS = new Set(['node_modules', 'dist', 'build', '.git', '.expo', 'coverage', 'test', 'tests', '__tests__']);
const TEST_FILE = /\.(test|spec)\.[jt]sx?$|\.d\.ts$/;

// The files under a path: the path itself when it is a file, else the CSS and script
// files below it, in name order.
function filesUnder(path) {
  const stat = statSync(path);
  if (stat.isFile()) return [path];
  const found = [];
  for (const entry of readdirSync(path, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
    if (entry.isDirectory()) {
      if (!IGNORED_DIRS.has(entry.name)) found.push(...filesUnder(join(path, entry.name)));
    } else if ((CSS.has(extname(entry.name)) || SCRIPT.has(extname(entry.name))) && !TEST_FILE.test(entry.name)) {
      found.push(join(path, entry.name));
    }
  }
  return found;
}

export function readTokens(paths, options = {}) {
  const declarations = [];
  const skipped = [];
  for (const path of paths) {
    for (const file of filesUnder(path)) {
      const extension = extname(file);
      let reader;
      if (CSS.has(extension)) reader = readCss;
      else if (SCRIPT.has(extension)) reader = readRn;
      else throw new Error(`${file}: not a CSS, TypeScript or JavaScript file`);
      try {
        const read = reader(readFileSync(file, 'utf8'), file);
        declarations.push(...read.declarations);
        skipped.push(...read.skipped);
      } catch (error) {
        throw new Error(`${file}: ${error.message}`, { cause: error });
      }
    }
  }
  const merged = mergeTokens(declarations, { ...options, paths });
  return { tokens: merged.tokens, skipped: [...skipped, ...merged.skipped] };
}
