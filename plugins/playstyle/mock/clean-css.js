// The CSS of a saved artboard: every address in it is one `ref` allows, whatever the way it was
// written, and nothing else is kept that could ask for a file. The values are read with the
// escapes of CSS undone, so `u\72l(` is seen as `url(`.
import { loadPostcss } from '../lib/deps.js';

const postcss = await loadPostcss();

const NAME = /[-_a-zA-Z0-9\u0080-\uffff]/;
const SPACE = /[ \t\n\r\f]/;

// The character an escape at `i` (a backslash) stands for, and where it ends; null if it is none.
function escape(text, i) {
  if (text[i] !== '\\' || i + 1 >= text.length || /[\n\r\f]/.test(text[i + 1])) return null;
  const hex = /^[0-9a-fA-F]{1,6}/.exec(text.slice(i + 1, i + 7))?.[0];
  if (!hex) return { char: text[i + 1], end: i + 2 };
  let end = i + 1 + hex.length;
  if (SPACE.test(text[end] ?? '')) end += text.startsWith('\r\n', end) ? 2 : 1;
  const code = parseInt(hex, 16);
  const valid = code > 0 && code <= 0x10ffff && (code < 0xd800 || code > 0xdfff);
  return { char: valid ? String.fromCodePoint(code) : '\ufffd', end };
}

function readString(text, i) {
  const quote = text[i];
  let value = '';
  let at = i + 1;
  while (at < text.length) {
    if (text[at] === quote) return { value, end: at + 1 };
    if (/[\n\r\f]/.test(text[at])) return { value, end: at, bad: true };
    if (text[at] === '\\') {
      const found = escape(text, at);
      if (found) {
        value += found.char;
        at = found.end;
      } else {
        at += text.startsWith('\r\n', at + 1) ? 3 : 2;
      }
    } else value += text[at++];
  }
  return { value, end: at, bad: true };
}

// The rest of an unquoted url( ... ), from just after the parenthesis.
function readUrl(text, i) {
  let value = '';
  let at = i;
  while (SPACE.test(text[at] ?? '')) at++;
  while (at < text.length) {
    if (text[at] === ')') return { value, end: at + 1 };
    if (SPACE.test(text[at])) {
      while (SPACE.test(text[at] ?? '')) at++;
      return text[at] === ')' ? { value, end: at + 1 } : { value, end: at, bad: true };
    }
    if (/["'(]/.test(text[at])) return { value, end: at, bad: true };
    if (text[at] === '\\') {
      const found = escape(text, at);
      if (!found) return { value, end: at, bad: true };
      value += found.char;
      at = found.end;
    } else value += text[at++];
  }
  return { value, end: at, bad: true };
}

export function tokens(text) {
  const out = [];
  let i = 0;
  const push = (type, end, rest = {}) => {
    out.push({ type, raw: text.slice(i, end), ...rest });
    i = end;
  };
  while (i < text.length) {
    const char = text[i];
    if (text.startsWith('/*', i)) {
      const end = text.indexOf('*/', i + 2);
      push('comment', end === -1 ? text.length : end + 2, { bad: end === -1 });
    } else if (SPACE.test(char)) {
      let end = i + 1;
      while (SPACE.test(text[end] ?? '')) end++;
      push('space', end);
    } else if (char === '"' || char === "'") {
      const { end, value, bad } = readString(text, i);
      push('string', end, { value, bad });
    } else if (NAME.test(char) || escape(text, i)) {
      let name = '';
      let end = i;
      for (;;) {
        const found = escape(text, end);
        if (found) {
          name += found.char;
          end = found.end;
        } else if (NAME.test(text[end] ?? '')) name += text[end++];
        else break;
      }
      if (text[end] !== '(') push('word', end, { value: name });
      else if (name.toLowerCase() === 'url' && !/^[ \t\n\r\f]*["']/.test(text.slice(end + 1))) {
        const url = readUrl(text, end + 1);
        push('url', url.end, { value: url.value, bad: url.bad });
      } else push('function', end + 1, { value: name.toLowerCase() });
    } else push('char', i + 1);
  }
  return out;
}

export const quote = (value) =>
  `"${value.replace(/["\\]/g, '\\$&').replace(/[\n\r\f<]/g, (c) => `\\${c.charCodeAt(0).toString(16)} `)}"`;

// The functions in which a bare string is an address.
const TAKES_STRINGS = /^(-webkit-)?(image-set|image|cross-fade)$/;

// What may be written below one of them, besides url(). Any other function could hand it a
// string that is not seen as an address here (`if()`, `var()`), so it is refused.
const IN_IMAGES = /^(type|(-webkit-)?(image-set|image|cross-fade)|(-webkit-)?(repeating-)?(linear|radial|conic)-gradient|-webkit-gradient|from|to|color-stop|calc|min|max|clamp|rgba?|hsla?|hwb|lab|lch|oklab|oklch|color|color-mix|light-dark)$/;

const OPENER = { ')': '(', ']': '[', '}': '{' };

// Whether a browser closes every bracket where the text does, and ends it nowhere before its end.
// postcss reads `({)` as closed, and a browser goes on to look for the `}`, past this rule and
// the ones after it. A backslash that is no escape would take whatever is written next.
function closed(found) {
  const open = [];
  for (const { type, raw } of found) {
    if (type === 'function') open.push('(');
    else if (type !== 'char') continue;
    else if (raw === '(' || raw === '[' || raw === '{') open.push(raw);
    else if (OPENER[raw]) {
      if (open.pop() !== OPENER[raw]) return false;
    } else if (raw === '\\' || (raw === ';' && open.length === 0)) return false;
  }
  return open.length === 0;
}

// The value with each address as `ref(address)` gives it, or null when one is not allowed.
export function cleanValue(value, ref) {
  const found = tokens(value);
  if (!closed(found)) return null;
  const stack = [];
  let out = '';
  for (let i = 0; i < found.length; i++) {
    const token = found[i];
    const inImages = stack.some((name) => TAKES_STRINGS.test(name));
    if (token.bad) return null;
    if (token.type === 'comment') {
      out += ' ';
    } else if (token.type === 'url') {
      const to = ref(token.value);
      if (to === null) return null;
      out += `url(${quote(to)})`;
    } else if (token.type === 'function' && token.value === 'url') {
      let at = i + 1;
      while (found[at]?.type === 'space') at++;
      const string = found[at++];
      while (found[at]?.type === 'space') at++;
      if (string?.type !== 'string' || string.bad || found[at]?.raw !== ')') return null;
      const to = ref(string.value);
      if (to === null) return null;
      out += `url(${quote(to)})`;
      i = at;
    } else if (token.type === 'function') {
      // What `src()` takes cannot be read here.
      if (token.value === 'src' || (inImages && !IN_IMAGES.test(token.value))) return null;
      stack.push(token.value);
      out += token.raw;
    } else if (token.type === 'string' && inImages) {
      if (stack.at(-1) === 'type') out += token.raw;
      else {
        if (!TAKES_STRINGS.test(stack.at(-1))) return null;
        const to = ref(token.value);
        if (to === null) return null;
        out += `url(${quote(to)})`;
      }
    } else {
      if (token.raw === '(') stack.push('(');
      else if (token.raw === ')') stack.pop();
      out += token.raw;
    }
  }
  return out;
}

const AT_RULES = /^(media|supports|font-face|(-webkit-)?keyframes|layer|container|property|page|counter-style|scope|starting-style)$/;

// What only the canvas's runtime draws with: a selector that names one and matches nothing goes.
const MARKS = /\.sc-(placeholder(-error)?|interp|missing|unresolved|logic-error|has-error|streaming-html|streaming-js|dc-streaming)|(?<![-\w])x-dc(?![-\w])|data-dc-/;

const matchesNothing = (selector, { classes, elements, attributes }) =>
  MARKS.test(selector) &&
  ([...selector.matchAll(/\.(-?[_a-zA-Z][-\w]*)/g)].some(([, name]) => !classes.has(name)) ||
    [...selector.matchAll(/\[\s*(data-[-\w]+)/g)].some(([, name]) => !attributes.has(name)) ||
    (/(?<![-\w.#])x-dc(?![-\w])/.test(selector) && !elements.has('x-dc')));

const family = (node) => {
  const decl = node.nodes?.find((child) => child.type === 'decl' && child.prop.toLowerCase() === 'font-family');
  if (!decl) return '';
  const found = tokens(decl.value).filter((t) => t.type !== 'comment');
  const string = found.find((t) => t.type === 'string');
  return (string ? string.value : found.map((t) => (t.type === 'word' ? t.value : t.type === 'space' ? ' ' : t.raw)).join('')).trim();
};

export class CssError extends Error {}

// What is printed as postcss read it: a selector, a name, the condition of an at-rule. postcss
// lets a string run over a line break, where a browser ends it and reads the rest as rules, so a
// text that a browser could cut otherwise is refused. A comment is written empty, and not as a
// space, which in a selector would mean a descendant; two in a row are one, since `//` is read as
// the start of an address.
export function plain(text) {
  let out = '';
  let last;
  const found = tokens(text);
  const cannot = () => new CssError('a selector or the head of a rule cannot be read as a browser reads it, or holds an address');
  if (!closed(found)) throw cannot();
  for (const token of found) {
    const address = token.type === 'url' || (token.type === 'function' && token.value === 'url');
    if (token.bad || address || (token.type === 'char' && /^[{};\\]$/.test(token.raw))) throw cannot();
    if (token.type !== 'comment') out += token.raw;
    else if (last !== 'comment') out += '/**/';
    last = token.type;
  }
  return out.trim();
}

// What is left of the `src` of a face: the files that are kept, and every local() name.
function fontSources(value, face, range, ref) {
  if (cleanValue(value, (url) => url) === null) {
    throw new CssError('the src of a font cannot be read as a browser reads it');
  }
  const kept = [];
  let withheld = false;
  let file = false;
  // Cut at its top-level commas.
  for (const source of postcss.list.comma(value)) {
    let asked = false;
    const clean = cleanValue(source, (url) => {
      asked = true;
      const to = ref(url, 'font', face, range);
      if (to === false) withheld = true;
      return to === false ? null : to;
    });
    if (clean === null) continue;
    if (asked) file = true;
    kept.push(clean.trim());
  }
  // Left with local() alone, a face whose file is withheld would fail to load on a machine
  // without that font, where the page as it was drew.
  if (withheld && !file) return null;
  return kept.length > 0 ? kept.join(', ') : null;
}

const isFace = (node, prop) => node.type === 'decl' && node.prop.toLowerCase() === prop;

// The names of the runtime's kind that `css` moves something with, added to `facts.animations`.
export function animationsIn(css, facts) {
  parseCss(css).walkDecls(/^((-webkit-)?animation(-name)?|--.*)$/i, (decl) => {
    const { selectors } = decl.parent;
    if (selectors?.every((selector) => matchesNothing(selector, facts))) return;
    for (const [name] of decl.value.matchAll(/sc-[-\w]+/g)) facts.animations.add(name);
  });
}

// `ref(address, kind, family)` gives what to write for an address, or null when it is not to be
// kept. `drop(kind)` counts what goes.
function print(node, indent, context) {
  const { ref, facts, drop, keyframes } = context;
  if (node.type === 'comment') return '';
  if (node.type === 'decl') {
    const prop = node.prop.toLowerCase();
    const kind = prop.includes('mask') ? 'mask' : 'css';
    const value = cleanValue(node.value, (url) => ref(url, kind));
    if (value === null || prop === 'behavior' || prop === '-moz-binding') {
      drop('css');
      return '';
    }
    return `${indent}${plain(node.prop)}: ${value.trim()}${node.important ? ' !important' : ''};\n`;
  }
  const inner = (from, face) =>
    (from.nodes ?? []).map((child) => print(child, `${indent}  `, { ...context, ...face })).join('');
  if (node.type === 'rule') {
    let selectors = postcss.list.comma(plain(node.selector));
    if (!keyframes) {
      selectors = selectors.filter((selector) => !matchesNothing(selector, facts));
      if (selectors.length === 0) return '';
    }
    const body = inner(node);
    // Emptied by what was taken out of it.
    if (body === '' && node.nodes.some((child) => child.type !== 'comment')) return '';
    return `${indent}${selectors.join(', ')} {\n${body}${indent}}\n`;
  }
  const name = node.name.toLowerCase();
  if (!AT_RULES.test(name)) {
    drop('css');
    return '';
  }
  const params = plain(node.params);
  // The runtime's own animations, for its placeholders; one of that name that is used stays.
  if (name.endsWith('keyframes') && params.startsWith('sc-') && !facts.animations?.has(params)) return '';
  const head = `${indent}@${node.name}${params ? ` ${params}` : ''}`;
  if (!node.nodes) return `${head};\n`;
  if (name === 'font-face') {
    const face = family(node);
    const range = node.nodes.some((child) => isFace(child, 'unicode-range'));
    let body = '';
    for (const child of node.nodes) {
      if (isFace(child, 'src')) {
        const value = fontSources(child.value, face, range, ref);
        if (value === null) return '';
        body += `${indent}  src: ${value};\n`;
      } else body += print(child, `${indent}  `, context);
    }
    return `${head} {\n${body}${indent}}\n`;
  }
  const body = inner(node, name.endsWith('keyframes') ? { keyframes: true } : {});
  // Emptied by what was taken out of it.
  if (body === '' && node.nodes.some((child) => child.type !== 'comment')) return '';
  return `${head} {\n${body}${indent}}\n`;
}

export function parseCss(css) {
  try {
    return postcss.parse(css, { map: false });
  } catch (error) {
    throw new CssError(`a style sheet cannot be parsed: ${error.reason ?? error.message}`);
  }
}

// A `<` that opens what looks like a tag is written as an escape, which a string, a name and a
// selector read back as it was: `</style>` would end the <style> it is written in.
const noTags = (css) => css.replace(/<(?=[/!?a-zA-Z])/g, '\\3c ');

// One sheet, printed, inside the at-rules of the @import that brought it, outermost first.
export function cleanSheet(css, context, wraps = []) {
  const wrapped = wraps.reduceRight((inner, wrap) => `@${plain(wrap)} {\n${inner}\n}`, css);
  return noTags(
    parseCss(wrapped)
      .nodes.map((node) => print(node, '', context))
      .join(''),
  );
}

// A `style` attribute: the declarations it holds, or null when it holds anything else.
export function cleanStyle(text, context) {
  const rules = parseCss(`a{${text}}`).nodes;
  const [rule] = rules;
  if (rules.length !== 1 || rule.type !== 'rule' || rule.nodes.some((n) => n.type !== 'decl')) return null;
  return noTags(
    rule.nodes
      .map((node) => print(node, '', context).trim())
      .filter(Boolean)
      .join(' '),
  );
}
