// Finds the file an import names, as the bundlers of a Tailwind project would, without running
// anything: relative paths, and packages by walking up node_modules with their package.json.
import { readFileSync, realpathSync, statSync } from 'node:fs';
import { dirname, extname, isAbsolute, join, resolve } from 'node:path';

const SCRIPT_EXTENSIONS = ['.js', '.cjs', '.mjs', '.ts', '.tsx', '.json'];
const SCRIPT_CONDITIONS = new Set(['require', 'node', 'import', 'default']);
const CSS_CONDITIONS = new Set(['import', 'default']);

export const isFile = (path) => {
  try {
    return statSync(path).isFile();
  } catch {
    return false;
  }
};

const readJson = (path) => {
  try {
    return JSON.parse(readFileSync(path, 'utf8'));
  } catch {
    return null;
  }
};

export const isRelative = (specifier) =>
  specifier === '.' || specifier === '..' || specifier.startsWith('./') || specifier.startsWith('../') || isAbsolute(specifier);

// { name, subpath } of a package specifier: '@a/b/c.css' -> '@a/b' and './c.css'.
export function splitSpecifier(specifier) {
  const parts = specifier.split('/');
  const count = specifier.startsWith('@') ? 2 : 1;
  const rest = parts.slice(count).join('/');
  return { name: parts.slice(0, count).join('/'), subpath: rest ? `./${rest}` : '.' };
}

function packageDir(name, from) {
  let dir = dirname(from);
  for (;;) {
    const candidate = join(dir, 'node_modules', name);
    if (isFile(join(candidate, 'package.json'))) return candidate;
    const up = dirname(dir);
    if (up === dir) return null;
    dir = up;
  }
}

// The relative target of an exports entry under `conditions`; `style` wins over them when asked.
function pickTarget(target, conditions, preferStyle) {
  if (typeof target === 'string') return target;
  if (Array.isArray(target)) {
    for (const item of target) {
      const found = pickTarget(item, conditions, preferStyle);
      if (found) return found;
    }
    return null;
  }
  if (!target || typeof target !== 'object') return null;
  const keys = Object.keys(target).filter((k) => conditions.has(k) || (preferStyle && k === 'style'));
  if (preferStyle) keys.sort((a, b) => (b === 'style') - (a === 'style'));
  for (const key of keys) {
    const found = pickTarget(target[key], conditions, preferStyle);
    if (found) return found;
  }
  return null;
}

function exportsTarget(exports, subpath, conditions, preferStyle) {
  const bySubpath = typeof exports === 'object' && !Array.isArray(exports) && Object.keys(exports).some((k) => k.startsWith('.'));
  const map = bySubpath ? exports : { '.': exports };
  if (Object.hasOwn(map, subpath)) return pickTarget(map[subpath], conditions, preferStyle);
  let best = null;
  for (const key of Object.keys(map)) {
    const star = key.indexOf('*');
    if (star === -1) continue;
    const [head, tail] = [key.slice(0, star), key.slice(star + 1)];
    if (subpath.length < key.length - 1 || !subpath.startsWith(head) || !subpath.endsWith(tail)) continue;
    // As in Node: the longest part before the *, then the longest key ('./*.css' over './*').
    if (!best || head.length > best.head.length || (head.length === best.head.length && key.length > best.key.length)) best = { key, head, match: subpath.slice(head.length, subpath.length - tail.length) };
  }
  if (!best) return null;
  return pickTarget(map[best.key], conditions, preferStyle)?.split('*').join(best.match) ?? null;
}

// The file a path stands for: itself, with an extension, the .ts behind a .js, or its index.
function scriptFile(path) {
  if (isFile(path)) return path;
  for (const ext of SCRIPT_EXTENSIONS) if (isFile(path + ext)) return path + ext;
  const ext = extname(path);
  if (ext === '.js' || ext === '.jsx') {
    const stem = path.slice(0, -ext.length);
    for (const other of ['.ts', '.tsx']) if (isFile(stem + other)) return stem + other;
  }
  const main = readJson(join(path, 'package.json'))?.main;
  if (typeof main === 'string' && resolve(path, main) !== path) {
    const found = scriptFile(resolve(path, main));
    if (found) return found;
  }
  for (const e of SCRIPT_EXTENSIONS) if (isFile(join(path, `index${e}`))) return join(path, `index${e}`);
  return null;
}

const real = (path) => (path ? realpathSync(path) : null);

// The real path of the module `specifier` names from the file `from`, or null.
export function resolveScript(specifier, from) {
  if (isRelative(specifier)) return real(scriptFile(resolve(dirname(from), specifier)));
  const { name, subpath } = splitSpecifier(specifier);
  const dir = packageDir(name, from);
  if (!dir) return null;
  const json = readJson(join(dir, 'package.json'));
  if (json?.exports != null) {
    const target = exportsTarget(json.exports, subpath, SCRIPT_CONDITIONS, false);
    return target && isFile(join(dir, target)) ? real(join(dir, target)) : null;
  }
  return real(scriptFile(subpath === '.' ? dir : join(dir, subpath)));
}

const cssFile = (path) => [path, `${path}.css`, join(path, 'index.css')].find(isFile) ?? null;

// The real path of the stylesheet `specifier` names in an @import of the file `from`, or null.
// A bare name is tried beside the file first, as CSS reads it.
export function resolveCss(specifier, from) {
  const beside = resolve(dirname(from), specifier);
  if (isRelative(specifier)) return real(cssFile(beside));
  if (isFile(beside)) return real(beside);
  const { name, subpath } = splitSpecifier(specifier);
  const dir = packageDir(name, from);
  if (!dir) return null;
  const json = readJson(join(dir, 'package.json'));
  if (json?.exports != null) {
    const target = exportsTarget(json.exports, subpath, CSS_CONDITIONS, true);
    return target && isFile(join(dir, target)) ? real(join(dir, target)) : null;
  }
  if (subpath !== '.') return real(cssFile(join(dir, subpath)));
  const fields = [json?.style, typeof json?.main === 'string' && json.main.endsWith('.css') ? json.main : null, 'index.css'];
  const found = fields.find((f) => typeof f === 'string' && isFile(join(dir, f)));
  return found ? real(join(dir, found)) : null;
}
