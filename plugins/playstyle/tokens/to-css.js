// Writes the Design System `tokens.json` as CSS custom properties. The names are the ones
// `readTokens` reads back. A value that cannot be written is listed in `skipped` as
// { name, value, reason }, never dropped silently. No date: the same JSON gives the same bytes.
import { normalizeName } from './merge.js';

const HEADER = '/* Generated from tokens.json by playstyle. Do not edit by hand. */';
const THEME_ID = /^[A-Za-z0-9_-]+$/;
const ALIAS = /^\{([^{}]+)\}$/;
const SCHEMES = new Set(['light', 'dark']);
const CLOSERS = { '(': ')', '[': ']' };
const STYLE_PROPS = [
  { key: 'fontSize', prefix: 'font-size', unit: 'px' },
  { key: 'lineHeight', prefix: 'line-height', unit: '' },
  { key: 'fontWeight', prefix: 'font-weight', unit: '' },
  { key: 'letterSpacing', prefix: 'letter-spacing', unit: 'px' },
];

// Quotes and brackets must close inside the value: an open one swallows what follows it.
function isBalanced(text) {
  const open = [];
  let quote = null;
  for (let i = 0; i < text.length; i += 1) {
    const c = text[i];
    if (c === '\\') {
      if (i === text.length - 1) return false;
      i += 1;
    } else if (quote) {
      if (c === quote) quote = null;
    } else if (c === '"' || c === "'") {
      quote = c;
    } else if (c in CLOSERS) {
      open.push(CLOSERS[c]);
    } else if (c === ')' || c === ']') {
      if (open.pop() !== c) return false;
    }
  }
  return quote === null && open.length === 0;
}

// Why a string cannot be the value of a declaration, or null when it can.
function unsafe(value) {
  if (value === '') return 'the value is empty';
  if (/[;{}<]/.test(value)) return 'the value holds `;`, `{`, `}` or `<`, which can break out of its declaration';
  if (/\/\*|\*\//.test(value)) return 'the value holds a comment mark';
  if (/[\n\r\f]/.test(value)) return 'the value holds a line break';
  if (/url\(/i.test(value)) return 'the value holds url(): the file loads nothing';
  if (!isBalanced(value)) return 'the value has an unbalanced quote or parenthesis, or a trailing backslash';
  return null;
}

function collector() {
  const skipped = [];
  const sections = new Map(); // skipped entry -> the part of the JSON it was met in
  const seen = new Set();
  let current = 'color';
  const section = (name) => {
    current = name;
  };
  // The same problem met in several themes is listed once.
  const skip = (name, value, reason) => {
    const entry = { name: String(name), value: value ?? null, reason };
    const key = JSON.stringify(entry);
    if (seen.has(key)) return;
    seen.add(key);
    skipped.push(entry);
    sections.set(entry, current);
  };
  return { skipped, skip, section, sections };
}

// The text to write for a value, or null when it is listed instead. `unit` is what a number
// takes; null means a number is not a value here.
function textOf(value, unit, name, skip) {
  if (typeof value === 'number' && Number.isFinite(value) && unit !== null) return `${value}${unit}`;
  if (typeof value !== 'string') {
    skip(name, value, unit === null ? 'the value is not a string' : 'the value is not a string or a number');
    return null;
  }
  const text = value.trim();
  const reason = unsafe(text);
  if (reason) {
    skip(name, value, reason);
    return null;
  }
  return text;
}

function listOf(value, where, skip) {
  if (value === undefined) return [];
  if (Array.isArray(value)) return value;
  skip(where, value, 'is not a list');
  return [];
}

function varName(raw, value, skip) {
  const name = typeof raw === 'string' ? normalizeName(raw) : null;
  if (name === null) skip(raw ?? '', value, 'the name has no letter or digit left once normalized');
  return name;
}

// The theme ids to write, the first one first. With none, one block with no id.
function themesOf(tokens, skip) {
  const ids = [];
  for (const theme of listOf(tokens.color?.themes, 'color.themes', skip)) {
    const id = theme?.id;
    if (typeof id !== 'string' || !THEME_ID.test(id)) skip(id ?? '', id, 'the theme id is not [A-Za-z0-9_-]+');
    else if (!ids.includes(id)) ids.push(id);
  }
  if (ids.length) return ids;
  return [tokens.color?.themes?.length ? null : 'light'];
}

// The text of a token in each theme: { themed, byTheme: Map(theme -> text) }. A theme with no
// value of its own takes the first theme's.
function perTheme(token, themes, declared, skip, aliases = false) {
  const { name, value } = token;
  const themed = typeof value === 'object' && value !== null;
  const byTheme = new Map();
  if (themed) {
    for (const [theme, own] of Object.entries(value)) {
      if (!themes.includes(theme) && !declared.has(theme)) skip(name, own, `theme \`${theme}\` is not in color.themes`);
    }
  }
  for (const theme of themes) {
    const own = themed ? value[theme] ?? value[themes[0]] : value;
    if (own === undefined) {
      skip(name, value, `no value for theme \`${theme}\` nor for the first theme`);
      continue;
    }
    // An alias is not a value yet: it is checked once every colour is read.
    const text = aliases && typeof own === 'string' && ALIAS.test(own.trim()) ? own.trim() : textOf(own, null, name, skip);
    if (text !== null) byTheme.set(theme, text);
  }
  return { themed, byTheme };
}

// Why an alias cannot be written in a theme, or null when its chain ends in a value.
function brokenAlias(colors, start, theme) {
  const seen = new Set([start]);
  let alias = ALIAS.exec(colors.get(start).byTheme.get(theme) ?? '');
  while (alias) {
    const target = alias[1];
    if (seen.has(target)) return 'the alias is part of a cycle';
    const text = colors.get(target)?.byTheme.get(theme);
    if (text === undefined) return `alias to \`${target}\`, which is not a colour token that is written`;
    seen.add(target);
    alias = ALIAS.exec(text);
  }
  return null;
}

// Dropping one alias can leave another without a target, so this runs until nothing changes.
function dropBrokenAliases(colors, themes, skip) {
  for (;;) {
    const broken = [];
    for (const [name, color] of colors) {
      for (const theme of themes) {
        const reason = brokenAlias(colors, name, theme);
        if (reason) broken.push({ color, theme, reason, name });
      }
    }
    if (broken.length === 0) return;
    for (const { color, theme, reason, name } of broken) {
      skip(name, color.byTheme.get(theme), reason);
      color.byTheme.delete(theme);
    }
  }
}

// Aliases are followed by the token's own name, and written with the normalized one.
function readColors(tokens, themes, declared, skip) {
  const colors = new Map(); // token name -> { variable, themed, byTheme }
  const taken = new Set();
  for (const token of listOf(tokens.color?.tokens, 'color.tokens', skip)) {
    const variable = varName(token?.name, token?.value, skip);
    if (variable === null) continue;
    const color = perTheme(token, themes, declared, skip, true);
    if (color.byTheme.size === 0) continue;
    if (taken.has(variable)) {
      skip(token.name, token.value, `the variable --${variable} is already used; the first one is kept`);
      continue;
    }
    taken.add(variable);
    colors.set(token.name, { variable, source: token, ...color });
  }
  dropBrokenAliases(colors, themes, skip);
  return colors;
}

const FONT_FORMATS = { woff2: 'woff2', woff: 'woff', ttf: 'truetype', otf: 'opentype' };
const FONT_STYLES = new Set(['normal', 'italic', 'oblique']);
// What would end the quoted family name, or make another reader of the sheet lose its place.
const BAD_FAMILY = /["\\<;{}\u0000-\u001f\u007f\u2028\u2029]|\/\*|\*\//;
// What no path holds here: a way out of the folder, a scheme, or a sign with a meaning in a URL
// or in url(). Every other character is percent-encoded.
const BAD_PATH = /\.\.|[\\:"'()?#%\u0000-\u001f\u007f\u2028\u2029]/;

// The url of a font file inside `fonts/`, or why it is refused.
function fontUrl(file) {
  if (typeof file !== 'string' || file === '') return { reason: 'the font has no file' };
  if (BAD_PATH.test(file)) return { reason: 'the file holds `..`, a backslash, a colon, a quote, a parenthesis, `?`, `#`, `%` or a control character' };
  const parts = file.split('/');
  if (parts[0] !== 'fonts' || parts.length < 2 || parts.some((part) => part === '' || part === '.')) {
    return { reason: 'the file is not a path inside fonts/' };
  }
  const extension = /\.([a-z0-9]+)$/i.exec(file)?.[1].toLowerCase();
  if (!Object.hasOwn(FONT_FORMATS, extension ?? '')) return { reason: 'the file is not a .woff2, .woff, .ttf or .otf' };
  try {
    return { url: parts.map(encodeURIComponent).join('/'), format: FONT_FORMATS[extension] };
  } catch {
    return { reason: 'the file name cannot be written in a URL' };
  }
}

// One weight, or the two ends of a range, each from 1 to 1000.
function isWeight(weight) {
  const inRange = (n) => n >= 1 && n <= 1000;
  if (typeof weight === 'number') return inRange(weight);
  return typeof weight === 'string' && /^\d+(\.\d+)?( \d+(\.\d+)?)?$/.test(weight) && weight.split(' ').map(Number).every(inRange);
}

// A list of `U+41`, `U+0000-00FF` or `U+4??`: the browser drops in silence a range it cannot read.
function isUnicodeRange(text) {
  if (typeof text !== 'string') return false;
  return text.split(',').every((item) => {
    const found = /^U\+(?:([0-9A-F]{1,6})(?:-([0-9A-F]{1,6}))?|([0-9A-F]{0,5}\?{1,6}))$/i.exec(item.trim());
    if (!found) return false;
    const [, start, end = start, wild] = found;
    if (wild) return wild.length <= 6 && parseInt(wild.replace(/\?/g, 'F'), 16) <= 0x10ffff;
    return parseInt(start, 16) <= parseInt(end, 16) && parseInt(end, 16) <= 0x10ffff;
  });
}

// The `@font-face` of each entry of `type.fonts`, and the family of each one written.
// `fontProblem(file)` says why the file, as the JSON names it, cannot be declared, or null.
function fontFaces(tokens, skip, fontProblem) {
  const faces = new Map(); // block -> family
  for (const font of listOf(tokens.type?.fonts, 'type.fonts', skip)) {
    const family = typeof font?.family === 'string' ? font.family.trim() : '';
    const refuse = (reason) => skip(family || (font?.file ?? ''), font, reason);
    if (family === '' || BAD_FAMILY.test(family)) {
      refuse('the family is missing, or holds a quote, a backslash, `;`, `{`, `}`, `<`, a comment mark or a control character');
      continue;
    }
    const { file, weight, style, unicodeRange } = font;
    const { url, format, reason } = fontUrl(file);
    const problem =
      reason ??
      (weight !== undefined && !isWeight(weight) ? 'the weight is not a number from 1 to 1000, nor a range as "100 900"' : null) ??
      (style !== undefined && !FONT_STYLES.has(style) ? 'the style is not normal, italic or oblique' : null) ??
      (unicodeRange !== undefined && !isUnicodeRange(unicodeRange) ? 'the unicodeRange is not a list such as "U+0000-00FF, U+0131"' : null) ??
      fontProblem(file);
    if (problem) {
      refuse(problem);
      continue;
    }
    const lines = [
      `font-family: "${family}"`,
      `src: url("${url}") format("${format}")`,
      ...(weight === undefined ? [] : [`font-weight: ${weight}`]),
      ...(style === undefined ? [] : [`font-style: ${style}`]),
      ...(unicodeRange === undefined ? [] : [`unicode-range: ${unicodeRange.split(',').map((r) => r.trim()).join(', ')}`]),
      'font-display: block',
    ];
    const block = rule(['@font-face'], lines);
    if (faces.has(block)) refuse('the same font is listed twice; it is written once');
    else faces.set(block, family);
  }
  return faces;
}

// Every declaration, in file order: { variable, themed, byTheme, section, source, prop }.
// `source` is the object of the JSON it comes from (for a font family, its key).
function declarations(tokens, themes, declared, skip, section) {
  const out = [];
  const used = new Set();
  const add = (name, value, variable, themed, byTheme, from) => {
    if (byTheme.size === 0) return;
    if (used.has(variable)) {
      skip(name, value, `the variable --${variable} is already used; the first one is kept`);
      return;
    }
    used.add(variable);
    // A var() is resolved where it is declared, so it is declared again in each theme.
    const repeated = themed || [...byTheme.values()].some((text) => ALIAS.test(text) || text.includes('var('));
    out.push({ variable, themed: repeated, byTheme, ...from });
  };
  // A value with no theme: one text, in the first theme.
  const plain = (name, value, prefix, unit, from) => {
    const variable = varName(name, value, skip);
    if (variable === null) return;
    const text = textOf(value, unit, name, skip);
    if (text !== null) add(name, value, `${prefix}${variable}`, false, new Map([[themes[0], text]]), from);
  };

  section('color');
  const colors = readColors(tokens, themes, declared, skip);
  for (const [name, { variable, source, themed, byTheme }] of colors) {
    const written = new Map(
      [...byTheme].map(([theme, text]) => {
        const alias = ALIAS.exec(text);
        return [theme, alias ? `var(--${colors.get(alias[1]).variable})` : text];
      }),
    );
    add(name, null, variable, themed, written, { section: 'color', source });
  }

  section('type');
  for (const [key, stack] of Object.entries(tokens.type?.families ?? {})) {
    plain(key, stack, 'font-', null, { section: 'type', source: key, prop: 'family' });
  }
  for (const group of listOf(tokens.type?.groups, 'type.groups', skip)) {
    for (const style of listOf(group?.styles, 'type styles', skip)) {
      for (const { key, prefix, unit } of STYLE_PROPS) {
        if (style?.[key] !== undefined) {
          plain(style.name, style[key], `${prefix}-`, unit, { section: 'type', source: style, prop: key });
        }
      }
    }
  }
  for (const family of ['spacing', 'radius']) {
    section(family);
    for (const token of listOf(tokens[family]?.tokens, `${family}.tokens`, skip)) {
      plain(token?.name, token?.value, '', 'px', { section: family, source: token });
    }
  }
  section('shadow');
  for (const token of listOf(tokens.shadow?.tokens, 'shadow.tokens', skip)) {
    const variable = varName(token?.name, token?.value, skip);
    if (variable === null) continue;
    const { themed, byTheme } = perTheme(token, themes, declared, skip);
    add(token.name, token.value, variable, themed, byTheme, { section: 'shadow', source: token });
  }
  return out;
}

const rule = (selectors, lines, indent = '') =>
  [
    `${indent}${selectors.join(`,\n${indent}`)} {`,
    ...lines.map((line) => `${indent}  ${line};`),
    `${indent}}`,
  ].join('\n');

function blocks(all, themes) {
  const [first] = themes;
  // The first theme holds everything; the others hold all that changes with the theme, in
  // full, so a nested element with `data-theme` takes the whole theme.
  const linesOf = (theme) => [
    ...(SCHEMES.has(theme) ? [`color-scheme: ${theme}`] : []),
    ...all
      .filter((d) => (theme === first || d.themed) && d.byTheme.has(theme))
      .map((d) => `--${d.variable}: ${d.byTheme.get(theme)}`),
  ];
  const out = [rule(first === null ? [':root'] : [':root', `[data-theme="${first}"]`], linesOf(first))];
  const others = themes.slice(1);
  for (const theme of others) out.push(rule([`[data-theme="${theme}"]`], linesOf(theme)));
  for (const theme of others) {
    if (theme === 'dark' || (theme === 'light' && first === 'dark')) {
      const inner = rule([':root:not([data-theme])'], linesOf(theme), '  ');
      out.push(`@media (prefers-color-scheme: ${theme}) {\n${inner}\n}`);
    }
  }
  return out;
}

function convert(tokens, { fontProblem = () => null } = {}) {
  if (!tokens || typeof tokens !== 'object' || Array.isArray(tokens) || !(tokens.color || tokens.type || tokens.spacing || tokens.radius)) {
    throw new Error('not a tokens.json of a Design System (no color, type, spacing or radius)');
  }
  const { skipped, skip, section, sections } = collector();
  const themes = themesOf(tokens, skip);
  // Theme ids the file names, also the ones refused: their values are not listed again.
  const declared = new Set(Array.isArray(tokens.color?.themes) ? tokens.color.themes.map((t) => String(t?.id)) : []);
  const all = declarations(tokens, themes, declared, skip, section);
  section('type');
  const faces = fontFaces(tokens, skip, fontProblem);
  const css = `${[HEADER, ...faces.keys(), ...blocks(all, themes)].join('\n\n')}\n`;
  return { css, skipped, sections, themes, written: all, fonts: [...faces.values()] };
}

// `options.fontProblem(file)` says why a font file cannot be declared, or null. This module reads
// no disk: without it every well-named file is declared.
export function tokensToCss(tokens, options) {
  const { css, skipped } = convert(tokens, options);
  return { css, skipped };
}

// The same conversion, with what a page of the values needs: the theme ids written (null for a
// block with no id), each declaration with the JSON object it comes from, each skipped value
// with its section (color, type, spacing, radius or shadow), and the family of each font written.
export function describeTokens(tokens, options) {
  const { css, skipped, sections, themes, written, fonts } = convert(tokens, options);
  return { css, themes, written, fonts, skipped: skipped.map((entry) => ({ ...entry, section: sections.get(entry) })) };
}
