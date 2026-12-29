// Reads CSS and React Native files (or folders of them) and returns `{ tokens, skipped }`.
// `tokens` is the Design System `tokens.json` object; `skipped` lists every value the
// reader did not place, with a reason and a location. `skipped` is not part of tokens.json.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { extname, join } from 'node:path';
import { isDesignDir } from '../checker/static/lib/files.js';
import { readCss } from './css-reader.js';
import { readRn } from './rn-reader.js';
import { mergeTokens } from './merge.js';

const CSS = new Set(['.css']);
const SCRIPT = new Set(['.ts', '.tsx', '.js', '.jsx']);
const IGNORED_DIRS = new Set(['node_modules', 'dist', 'build', '.git', '.expo', '.next', 'out', 'coverage', 'test', 'tests', '__tests__']);
const TEST_FILE = /\.(test|spec)\.[jt]sx?$|\.d\.ts$/;

// The files under a path, as { file, direct }: the path itself when it is a file (direct),
// else the CSS and script files below it, in name order. The design folder is left out below it:
// its files are written from what is read here.
function filesUnder(path, direct = true) {
  const stat = statSync(path);
  if (stat.isFile()) return [{ file: path, direct }];
  const found = [];
  for (const entry of readdirSync(path, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
    if (entry.isDirectory()) {
      const dir = join(path, entry.name);
      if (!IGNORED_DIRS.has(entry.name) && !isDesignDir(dir)) found.push(...filesUnder(dir, false));
    } else if ((CSS.has(extname(entry.name)) || SCRIPT.has(extname(entry.name))) && !TEST_FILE.test(entry.name)) {
      found.push({ file: join(path, entry.name), direct: false });
    }
  }
  return found;
}

// A file named directly that cannot be read throws; one found while reading a folder is
// listed in `skipped` and the read goes on.
export function readTokens(paths, options = {}) {
  const declarations = [];
  const skipped = [];
  for (const path of paths) {
    for (const { file, direct } of filesUnder(path)) {
      const extension = extname(file);
      const reader = CSS.has(extension) ? readCss : readRn;
      if (!CSS.has(extension) && !SCRIPT.has(extension)) {
        throw new Error(`${file}: not a CSS, TypeScript or JavaScript file`);
      }
      try {
        const read = reader(readFileSync(file, 'utf8'), file);
        declarations.push(...read.declarations);
        skipped.push(...read.skipped);
      } catch (error) {
        if (direct) throw new Error(`${file}: ${error.message}`, { cause: error });
        skipped.push({ name: file, value: null, reason: `could not be parsed: ${error.message.split('\n')[0]}`, location: file });
      }
    }
  }
  const merged = mergeTokens(declarations, { ...options, paths });
  return { tokens: merged.tokens, skipped: [...skipped, ...merged.skipped] };
}
