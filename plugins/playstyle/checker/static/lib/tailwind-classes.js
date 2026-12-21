// Reads the Tailwind classes of a script: the words of `className` and `class`, also inside a
// condition, a template or a call to cn, clsx, cva, twMerge or twJoin, and those of `cva` calls
// anywhere. A template gives its static words and the literals inside its `${}`. A class built from
// pieces at run time is not read: a word, static or literal, that touches the other side of a join
// with no space between. The classes of an element with such a part in its class, or any other
// expression that could hold a class and is not read (a name, a member, a call of no helper, `+`, a
// computed key, a spread), carry `unread: true`. Nothing of the project is executed.
import { walk, unwrap, keyName } from './ast.js';

const ATTRIBUTES = ['className', 'class'];
const CALLS = new Set(['cn', 'clsx', 'cva', 'twMerge', 'twJoin']);
const FUNCTIONS = new Set(['ArrowFunctionExpression', 'FunctionExpression', 'FunctionDeclaration', 'ObjectMethod', 'ClassMethod']);
// Expressions that never give a class. `undefined` is one too.
const NO_CLASS = new Set(['NullLiteral', 'BooleanLiteral', 'NumericLiteral', 'UnaryExpression', 'JSXEmptyExpression']);

// The class cut at each ':' outside brackets and parentheses: the variants, then the utility.
export function splitVariants(text) {
  const parts = [];
  let open = 0;
  let start = 0;
  for (let i = 0; i < text.length; i += 1) {
    if (text[i] === '[' || text[i] === '(') open += 1;
    else if (text[i] === ']' || text[i] === ')') open -= 1;
    else if (text[i] === ':' && open === 0) {
      parts.push(text.slice(start, i));
      start = i + 1;
    }
  }
  parts.push(text.slice(start));
  return parts;
}

// Where the last '/' outside brackets and parentheses is, or -1.
function modifierAt(name) {
  let open = 0;
  let at = -1;
  for (let i = 0; i < name.length; i += 1) {
    if (name[i] === '[' || name[i] === '(') open += 1;
    else if (name[i] === ']' || name[i] === ')') open -= 1;
    else if (name[i] === '/' && open === 0) at = i;
  }
  return at;
}

// Where the bracket that closes at the end of the text opens, or -1. Only its own kind is counted,
// so `content-['(']` is read.
function openingOf(name) {
  const close = name.at(-1);
  if (close !== ']' && close !== ')') return -1;
  const open = close === ']' ? '[' : '(';
  let depth = 0;
  for (let i = name.length - 1; i >= 0; i -= 1) {
    if (name[i] === close) depth += 1;
    else if (name[i] === open) {
      depth -= 1;
      if (depth === 0) return i;
    }
  }
  return -1;
}

// An underscore stands for a space, but not as `\_`, inside url(...) or in the name of a var().
function spaces(value) {
  let out = '';
  let i = 0;
  while (i < value.length) {
    const rest = value.slice(i);
    const verbatim = rest.match(/^(?:url\([^)]*\)?|var\([ _]*--[^,)]*)/);
    if (verbatim) {
      out += verbatim[0];
      i += verbatim[0].length;
    } else if (rest.startsWith('\\_')) {
      out += '_';
      i += 2;
    } else {
      out += value[i] === '_' ? ' ' : value[i];
      i += 1;
    }
  }
  return out;
}

// The inside of `[...]` or `(...)`: an optional type hint and the value.
function arbitraryValue(inner, parenthesis) {
  const hinted = inner.match(/^([a-z][a-z-]*):(?!\/\/)/);
  let value = hinted ? inner.slice(hinted[0].length) : inner;
  if (value.startsWith('--') || (parenthesis && value !== '')) value = `var(${value})`;
  return { value: spaces(value), hint: hinted ? hinted[1] : null };
}

// One class in its parts. The modifier is whatever follows the last '/' outside brackets: the
// opacity of `bg-red-500/50` and the line height of `text-[13px]/[20px]`, but also the '2' of
// `w-1/2`, whose base is then `w-1`: only a table of utilities can tell a fraction from a modifier.
export function parseClass(text) {
  const variants = splitVariants(text);
  let name = variants.pop();
  let important = false;
  let negative = false;
  if (name.startsWith('!')) {
    important = true;
    name = name.slice(1);
  }
  if (name.endsWith('!')) {
    important = true;
    name = name.slice(0, -1);
  }
  if (name.startsWith('-')) {
    negative = true;
    name = name.slice(1);
  }
  let modifier = null;
  const slash = modifierAt(name);
  if (slash !== -1) {
    modifier = name.slice(slash + 1);
    name = name.slice(0, slash);
  }

  let base = name;
  let property = null;
  let arbitrary = null;
  const open = openingOf(name);
  if (open === 0 && name[0] === '[') {
    const declaration = name.slice(1, -1).match(/^(-{0,2}[A-Za-z_][\w-]*):(.*)$/s);
    if (declaration) {
      base = '';
      property = declaration[1];
      arbitrary = { value: spaces(declaration[2]), hint: null };
    }
  } else if (open > 1 && name[open - 1] === '-') {
    base = name.slice(0, open - 1);
    arbitrary = arbitraryValue(name.slice(open + 1, -1), name[open] === '(');
  }
  return { text, variants, important, negative, base, modifier, property, arbitrary };
}

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: '\u00a0' };
const ESCAPES = { n: '\n', t: '\t', r: '\r', f: '\f', v: '\v', b: '\b', 0: '\0' };

// The characters a literal's source stands for, each with the offset where it is written.
// A JSX attribute has HTML entities and no backslash escapes; a string or template the reverse.
function characters(raw, jsx) {
  const out = [];
  let i = 0;
  while (i < raw.length) {
    const found = jsx
      ? raw.slice(i, i + 12).match(/^&(?:#x([0-9a-fA-F]+)|#(\d+)|(amp|lt|gt|quot|apos|nbsp));/)
      : raw.slice(i, i + 12).match(/^\\(?:u\{([0-9a-fA-F]+)\}|u([0-9a-fA-F]{4})|x([0-9a-fA-F]{2})|(\r\n|[\s\S]))/);
    if (!found) {
      out.push({ ch: raw[i], at: i });
      i += 1;
      continue;
    }
    let ch;
    if (jsx) ch = found[3] ? ENTITIES[found[3]] : String.fromCodePoint(Math.min(parseInt(found[1] ?? found[2], found[1] ? 16 : 10), 0x10ffff));
    else if (found[4] === undefined) ch = String.fromCodePoint(parseInt(found[1] ?? found[2] ?? found[3], 16));
    else if (/^[\r\n\u2028\u2029]/.test(found[4])) ch = ''; // a line continuation
    else ch = ESCAPES[found[4]] ?? found[4];
    if (ch !== '') out.push({ ch, at: i });
    i += found[0].length;
  }
  return out;
}

const isSpace = (ch) => /^[ \t\n\r\f\v]$/.test(ch);

// Line and column of an offset in a node's source, counted from where the node starts.
function position(node, raw, at) {
  const before = raw.slice(0, at).split(/\r\n|[\n\r\u2028\u2029]/);
  const column = before.at(-1).length + (before.length === 1 ? node.loc.start.column : 0);
  return { line: node.loc.start.line + before.length - 1, column: column + 1 };
}

// The expressions a function returns, and whether only some run returns each.
function returned(fn) {
  if (fn.body.type !== 'BlockStatement') return [{ node: fn.body, maybe: false }];
  const out = [];
  walk(fn.body, (node, parent) => {
    if (FUNCTIONS.has(node.type)) return false;
    if (node.type === 'ReturnStatement' && node.argument) out.push({ node: node.argument, maybe: parent !== fn.body });
    return undefined;
  });
  return out.map((r) => ({ node: r.node, maybe: r.maybe || out.length > 1 }));
}

const isCall = (node) => node.type === 'CallExpression' && node.callee.type === 'Identifier' && CALLS.has(node.callee.name);

function propertiesOf(node) {
  const n = node && unwrap(node);
  if (!n || n.type !== 'ObjectExpression') return [];
  return n.properties.filter((p) => p.type === 'ObjectProperty');
}

export function readClasses(model) {
  if (model.kind !== 'script') return [];
  const found = [];
  const seen = new Set(); // literal nodes already read
  const unread = new Set(); // elements with a part of their class that is not read

  // The words of one literal. `open` says which of its two sides are joined to another piece, so
  // that the word on that side is only part of a class.
  function words(node, context, { jsx = false, quoted = true, open = [false, false] } = {}) {
    if (seen.has(node)) return;
    seen.add(node);
    const from = node.start + (quoted ? 1 : 0);
    const raw = model.source.slice(node.start, node.end);
    const chars = characters(model.source.slice(from, node.end - (quoted ? 1 : 0)), jsx);
    let first = -1;
    for (let i = 0; i <= chars.length; i += 1) {
      if (i < chars.length && !isSpace(chars[i].ch)) {
        if (first === -1) first = i;
        continue;
      }
      if (first === -1) continue;
      const touches = (open[0] && first === 0) || (open[1] && i === chars.length);
      if (touches) unread.add(context.element);
      else {
        const text = chars.slice(first, i).map((c) => c.ch).join('');
        const at = from - node.start + chars[first].at;
        found.push({ start: node.start + at, ...parseClass(text), ...context, ...position(node, raw, at) });
      }
      first = -1;
    }
  }

  function key(property, context, open) {
    const node = property.key;
    if (property.computed) unread.add(context.element);
    else if (node.type === 'StringLiteral') words(node, context, { open });
    else if (node.type === 'Identifier' && !seen.has(node)) {
      seen.add(node);
      if (open[0] || open[1]) return void unread.add(context.element);
      found.push({ start: node.start, ...parseClass(node.name), ...context, line: node.loc.start.line, column: node.loc.start.column + 1 });
    }
  }

  // The side of an expression is joined when the static text next to it does not end in a space,
  // or when two `${}` touch. At an end of the template it is what the template itself is.
  function template(node, context, open) {
    const text = node.quasis.map((q) => q.value.cooked ?? q.value.raw);
    const last = node.expressions.length;
    node.quasis.forEach((quasi, i) => words(quasi, context, { quoted: false, open: [i > 0 || open[0], i < last || open[1]] }));
    node.expressions.forEach((expression, i) => {
      const before = text[i];
      const after = text[i + 1];
      read(expression, context, false, [
        before === '' ? i > 0 || open[0] : !isSpace(before.at(-1)),
        after === '' ? i + 1 < last || open[1] : !isSpace(after[0]),
      ]);
    });
  }

  // `context` is { element, maybe }; `inCall` says that an object's keys are classes. `open` goes
  // to every argument, item and key of a helper or array, though only the first and the last can
  // touch the join: an empty one would put the next in its place.
  function read(node, context, inCall = false, open = [false, false]) {
    const n = node && unwrap(node);
    if (!n) return;
    const maybe = { ...context, maybe: true };
    switch (n.type) {
      case 'StringLiteral':
        words(n, context, { open });
        break;
      case 'TemplateLiteral':
        template(n, context, open);
        break;
      case 'ConditionalExpression':
        read(n.consequent, maybe, inCall, open);
        read(n.alternate, maybe, inCall, open);
        break;
      case 'LogicalExpression':
        if (n.operator !== '&&') read(n.left, maybe, inCall, open);
        read(n.right, maybe, inCall, open);
        break;
      case 'ArrayExpression':
        for (const item of n.elements) read(item, context, inCall, open);
        break;
      case 'ArrowFunctionExpression':
      case 'FunctionExpression':
        for (const r of returned(n)) read(r.node, r.maybe ? maybe : context, inCall, open);
        break;
      case 'ObjectExpression':
        if (!inCall) unread.add(context.element);
        else for (const p of parts(n, context)) key(p, maybe, open);
        break;
      case 'CallExpression':
        if (!isCall(n)) unread.add(context.element);
        else if (n.callee.name === 'cva') cva(n, context, open);
        else for (const argument of n.arguments) read(argument, context, true, open);
        break;
      default:
        if (!NO_CLASS.has(n.type) && n.name !== 'undefined') unread.add(context.element);
    }
  }

  // The properties of an object of classes, or of a part of a cva config. What is not a literal
  // object, or a spread or computed key in one, is not read.
  function parts(node, context) {
    const n = node && unwrap(node);
    if (!n) return [];
    if (n.type !== 'ObjectExpression' || n.properties.some((p) => p.type !== 'ObjectProperty' || p.computed)) unread.add(context.element);
    return propertiesOf(n);
  }

  // cva(base, { variants: { name: { option: classes } }, compoundVariants: [{ class }] })
  function cva(call, context, open) {
    const [base, config] = call.arguments;
    const maybe = { ...context, maybe: true };
    read(base, context, false, open);
    const settings = parts(config, context);
    const setting = (name) => settings.find((p) => keyName(p) === name)?.value;
    for (const variant of parts(setting('variants'), context)) {
      for (const option of parts(variant.value, context)) read(option.value, maybe, false, open);
    }
    const compound = setting('compoundVariants');
    const list = compound && unwrap(compound);
    if (list && list.type !== 'ArrayExpression') unread.add(context.element);
    for (const entry of list?.elements ?? []) {
      for (const p of parts(entry, context)) if (ATTRIBUTES.includes(keyName(p))) read(p.value, maybe, false, open);
    }
  }

  for (const element of model.elements) {
    for (const name of ATTRIBUTES) {
      const value = element.attrs.get(name)?.node.value;
      const context = { element, maybe: false };
      if (value?.type === 'StringLiteral') words(value, context, { jsx: true });
      else if (value?.type === 'JSXExpressionContainer') read(value.expression, context);
    }
  }
  walk(model.ast.program, (node) => {
    if (isCall(node) && node.callee.name === 'cva') cva(node, { element: null, maybe: false });
  });

  return found
    .sort((a, b) => a.start - b.start)
    .map(({ start, ...cls }) => (cls.element && unread.has(cls.element) ? { ...cls, unread: true } : cls));
}
