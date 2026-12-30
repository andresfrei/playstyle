// The literal colours of an app's code, told apart from the colour tokens of its tokens.json.
// What is read and what is not is in scripts/stray-colors.js.
import { readFileSync, statSync } from 'node:fs';
import { extname, relative, resolve, sep } from 'node:path';
import { loadPostcss } from '../lib/deps.js';
import { memberPath, staticString, walk } from '../checker/static/lib/ast.js';
import { findColorLiterals, isColorProp, parseColor } from '../checker/static/lib/color.js';
import { unprefix } from '../checker/static/lib/css-model.js';
import { inDesignDir, walkDir } from '../checker/static/lib/files.js';
import { buildScriptModel } from '../checker/static/lib/script-model.js';
import { parseValue } from '../checker/static/lib/value.js';

// Loaded once, when this module is first imported; a missing postcss throws from the import.
const postcss = await loadPostcss();

const EXTENSIONS = new Set(['.css', '.js', '.jsx', '.ts', '.tsx', '.mjs', '.cjs']);
const PLACES = 5;
const ALIAS = /^\{([^{}]+)\}$/;
const NOT_A_COLOUR = new Set(['transparent', 'currentcolor', 'inherit', 'initial', 'unset', 'revert', 'none']);

// Where a string that looks like a hex colour is an address instead ("#add" is also an anchor).
const ADDRESS_NAMES = new Set(['href', 'xlinkhref', 'to', 'id', 'htmlfor', 'for', 'name', 'key', 'hash', 'anchor', 'url', 'path', 'selector']);
const SELECTOR_CALLS = new Set([
  'querySelector', 'querySelectorAll', 'closest', 'matches', 'getElementById', '$', '$$', 'locator', 'waitForSelector',
  'navigate', 'redirect', 'pushState', 'replaceState',
]);
const ROUTER_CALL = /(?:^|\.)(?:router|history|navigation)\.(?:push|replace|navigate)$/i;
const WRAPPERS = new Set([
  'ConditionalExpression', 'LogicalExpression', 'JSXExpressionContainer', 'ParenthesizedExpression',
  'TSAsExpression', 'TSSatisfiesExpression', 'TSNonNullExpression', 'ArrayExpression',
]);

const posix = (path) => relative(process.cwd(), path).split(sep).join('/');

const collapse = (text) => text.split(/\s+/).filter(Boolean).join(' ');

// OKLab to sRGB (0-255), so that an oklch() token and a hex copy of it are one colour.
function oklabToRgb(L, a, b) {
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
  return [
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
  ].map((v) => {
    const c = v <= 0.0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055;
    return Math.min(255, Math.max(0, c * 255));
  });
}

function parseOk(text) {
  const found = /^(oklab|oklch)\((.*)\)$/i.exec(text);
  if (!found) return null;
  const words = found[2].split('/').join(' / ').split(' ').filter(Boolean);
  if (words.length !== 3 && !(words.length === 5 && words[3] === '/')) return null;
  // What 100% stands for; NaN for a unit this does not read.
  const number = (word, whole) => {
    if (word === 'none') return 0;
    if (word.endsWith('%')) return (Number(word.slice(0, -1)) / 100) * whole;
    return Number(word.replace(/deg$/i, ''));
  };
  const lch = found[1].toLowerCase() === 'oklch';
  const L = number(words[0], 1);
  let x = number(words[1], 0.4);
  let y = number(words[2], 0.4);
  if (lch) [x, y] = [x * Math.cos((y * Math.PI) / 180), x * Math.sin((y * Math.PI) / 180)];
  const a = words.length === 5 ? number(words[4], 1) : 1;
  if ([L, x, y, a].some(Number.isNaN)) return null;
  const [r, g, b] = oklabToRgb(L, x, y);
  return { r, g, b, a };
}

// The colour a literal stands for, as a key two notations of it share; null for the colours
// that are left out (black, white and fully transparent).
function keyOf(text) {
  const plain = collapse(text);
  const colour = parseColor(plain) ?? parseOk(plain);
  // hwb(), lab(), lch(), color() and the rarer names are compared by their text.
  if (!colour) return plain.toLowerCase().split(', ').join(',');
  const [r, g, b] = [colour.r, colour.g, colour.b].map(Math.round);
  const a = Math.round(Math.min(1, Math.max(0, colour.a)) * 255);
  if (a === 0 || (r === g && g === b && (r === 0 || r === 255))) return null;
  return `${r} ${g} ${b} ${a}`;
}

// The same text with quoted text and url() blanked, so that nothing is found inside them.
const blank = (text) =>
  text.replace(/"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|url\([^)]*\)/gi, (found) => found.replace(/[^\n]/g, ' '));

const ARGUMENT = /^(?:[-+]?(?:\d*\.)?\d+(?:e[-+]?\d+)?(?:%|deg|rad|grad|turn)?|none)$/i;
const SPACES = new Set(['srgb', 'srgb-linear', 'display-p3', 'a98-rgb', 'prophoto-rgb', 'rec2020', 'xyz', 'xyz-d50', 'xyz-d65']);

// A colour function built with calc() or from another colour is not a literal.
const isLiteralFunc = (node) =>
  node.args.every((arg) => arg.type === 'comma' || arg.type === 'div' || (arg.type === 'word' && (ARGUMENT.test(arg.value) || (node.name === 'color' && SPACES.has(arg.value.toLowerCase())))));

// The colour literals of a value as they are written: [{ text, at }], `at` the offset.
function literalsOf(value, names) {
  const clean = blank(value);
  const lower = clean.toLowerCase();
  const found = [];
  let cursor = 0;
  const visit = (nodes) => {
    for (const node of nodes) {
      const [literal] = findColorLiterals([node], { names });
      if (node.type === 'word') {
        const at = clean.indexOf(node.value, cursor);
        cursor = at + node.value.length;
        if (literal) found.push({ text: node.value, at });
      } else if (node.type === 'func' && node.name !== 'url') {
        const at = lower.indexOf(`${node.name}(`, cursor);
        cursor = at + node.name.length + 1;
        if (literal?.kind === 'function' && literal.text === `${node.name}(...)`) {
          let depth = 1;
          let end = cursor;
          for (; end < clean.length && depth > 0; end += 1) {
            if (clean[end] === '(') depth += 1;
            else if (clean[end] === ')') depth -= 1;
          }
          if (isLiteralFunc(node) && depth === 0) found.push({ text: value.slice(at, end), at });
          cursor = end;
        } else {
          visit(node.args);
        }
      }
    }
  };
  visit(parseValue(clean));
  return found;
}

const linesIn = (text) => text.split('\n').length - 1;

// In a token file the custom properties are the tokens, and the rest is the app's own style.
function cssColours(file, source, isSource) {
  const found = [];
  postcss.parse(source, { from: file }).walkDecls((decl) => {
    const prop = decl.prop.toLowerCase();
    if (isSource && prop.startsWith('--')) return;
    const names = prop.startsWith('--') || isColorProp(unprefix(prop));
    const first = decl.source.start.line + linesIn(decl.raws.between ?? '');
    for (const { text, at } of literalsOf(decl.value, names)) {
      found.push({ text, line: first + linesIn(decl.value.slice(0, at)) });
    }
  });
  return found;
}

// The text when the whole of it is one hex or functional colour, never a named one.
function wholeColour(text) {
  const trimmed = text.trim();
  const [first] = literalsOf(trimmed, false);
  return first && first.at === 0 && first.text.length === trimmed.length ? trimmed : null;
}

const lastName = (node) => memberPath(node)?.split('.').pop() ?? null;

// Is the string at the end of `chain` (its ancestors, nearest last) an address, not a value?
function isAddress(node, chain) {
  let child = node;
  let i = chain.length - 1;
  while (i >= 0 && WRAPPERS.has(chain[i].type)) child = chain[i--];
  const parent = chain[i];
  if (!parent) return false;
  switch (parent.type) {
    case 'JSXAttribute': {
      const name = String(parent.name.name?.name ?? parent.name.name).toLowerCase();
      return ADDRESS_NAMES.has(name) || name.startsWith('aria-') || name.startsWith('data-');
    }
    case 'ObjectProperty': {
      if (parent.key === child && !parent.computed) return true;
      const key = parent.key.name ?? parent.key.value;
      return ADDRESS_NAMES.has(String(key).toLowerCase());
    }
    case 'AssignmentExpression':
      return ['hash', 'href'].includes(lastName(parent.left));
    case 'BinaryExpression':
      return ['hash', 'href'].includes(lastName(parent.left === child ? parent.right : parent.left));
    case 'SwitchCase':
      return ['hash', 'href'].includes(lastName(chain[i - 1]?.discriminant));
    case 'CallExpression':
    case 'OptionalCallExpression':
      return SELECTOR_CALLS.has(lastName(parent.callee)) || ROUTER_CALL.test(memberPath(parent.callee) ?? '');
    default:
      return false;
  }
}

function scriptColours(file, source) {
  const found = [];
  const chain = [];
  walk(
    buildScriptModel(file, source).ast,
    (node) => {
      if (node.type === 'StringLiteral' || node.type === 'TemplateLiteral') {
        const value = staticString(node);
        const text = value === null ? null : wholeColour(value);
        if (text && !(text.startsWith('#') && isAddress(node, chain))) found.push({ text, line: node.loc.start.line });
      }
      chain.push(node);
    },
    () => chain.pop(),
  );
  return found;
}

// The colour tokens as Map(key -> names), and what of them could not be read.
function tokenColours(tokens, unread) {
  const list = Array.isArray(tokens.color?.tokens) ? tokens.color.tokens : [];
  const declared = (Array.isArray(tokens.color?.themes) ? tokens.color.themes : [])
    .map((theme) => theme?.id)
    .filter((id) => typeof id === 'string');
  const byName = new Map(list.map((token) => [token?.name, token]));
  const themed = (value) => value !== null && typeof value === 'object';
  // A theme with no value of its own takes the first theme's, as tokens/to-css.js does.
  const valueIn = (token, theme) => (themed(token?.value) ? (token.value[theme] ?? token.value[declared[0]]) : token?.value);
  const colours = new Map();
  for (const token of list) {
    const own = themed(token?.value) ? Object.keys(token.value) : [];
    for (const theme of new Set([...(declared.length ? declared : ['light']), ...own])) {
      let value = valueIn(token, theme);
      const seen = new Set([token?.name]);
      let alias;
      let from = token;
      while (typeof value === 'string' && (alias = ALIAS.exec(value.trim())) && !seen.has(alias[1])) {
        seen.add(alias[1]);
        from = byName.get(alias[1]);
        value = valueIn(from, theme);
      }
      // Defined only in another theme, which is read in its own turn.
      if (value === undefined && themed(from?.value)) continue;
      const text = typeof value === 'string' ? value.trim() : '';
      if (NOT_A_COLOUR.has(text.toLowerCase())) continue;
      const [first] = literalsOf(text, true);
      if (!first || first.at !== 0 || first.text.length !== text.length) {
        const written = JSON.stringify(valueIn(token, theme) ?? null);
        unread.push({ file: 'tokens.json', reason: `token \`${token?.name}\` (theme \`${theme}\`): ${written} is not read as a colour` });
        continue;
      }
      const key = keyOf(text);
      if (key === null) continue;
      if (!colours.has(key)) colours.set(key, new Set());
      colours.get(key).add(token.name);
    }
  }
  return colours;
}

const byCountThenValue = (a, b) => b.count - a.count || (a.value < b.value ? -1 : a.value > b.value ? 1 : 0);

export function strayColors(tokens, folders) {
  const unread = [];
  const known = tokenColours(tokens, unread);
  const listed = Array.isArray(tokens.meta?.paths?.tokens) ? tokens.meta.paths.tokens : [];
  const sources = listed.filter((path) => typeof path === 'string' && path !== '').map((path) => resolve(path));
  const isSource = (file) => sources.some((path) => file === path || file.startsWith(path.endsWith(sep) ? path : path + sep));

  const found = [];
  for (const folder of folders) {
    if (!statSync(folder).isDirectory()) throw new Error(`${folder} is not a folder`);
    walkDir(resolve(folder), found, {
      extensions: EXTENSIONS,
      onError: (dir, error) => unread.push({ file: posix(dir), reason: error.message }),
    });
  }
  const files = [...new Set(found)]
    .filter((file) => (!isSource(file) || extname(file).toLowerCase() === '.css') && !inDesignDir(file))
    .map((file) => ({ file, shown: posix(file) }))
    .sort((a, b) => (a.shown < b.shown ? -1 : 1));

  const outside = new Map();
  const copies = new Map();
  let read = 0;
  for (const { file, shown } of files) {
    let colours;
    try {
      const source = readFileSync(file, 'utf8');
      colours = extname(file).toLowerCase() === '.css' ? cssColours(file, source, isSource(file)) : scriptColours(file, source);
    } catch (error) {
      unread.push({ file: shown, reason: error.message.split('\n')[0] });
      continue;
    }
    read += 1;
    for (const { text, line } of colours) {
      const key = keyOf(text);
      if (key === null) continue;
      const group = known.has(key) ? copies : outside;
      if (!group.has(key)) {
        const token = known.has(key) ? { token: [...known.get(key)].join(', ') } : {};
        group.set(key, { value: text, ...token, places: [], count: 0 });
      }
      const entry = group.get(key);
      entry.count += 1;
      if (entry.places.length < PLACES) entry.places.push(`${shown}:${line}`);
    }
  }
  return {
    outside: [...outside.values()].sort(byCountThenValue),
    copies: [...copies.values()].sort(byCountThenValue),
    unread,
    files: read,
  };
}
