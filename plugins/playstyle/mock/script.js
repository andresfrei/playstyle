// The artboard's logic class: the literal values it hands to the template. Everything is read
// from the syntax tree; nothing is run.
import { loadParser } from '../lib/deps.js';
import { parseValue } from '../checker/static/lib/value.js';
import { findColorLiterals } from '../checker/static/lib/color.js';
import { HOLE, splitDeclarations } from './declarations.js';
import { cssName, isCheckedProp } from './props.js';

// Loaded when the module is, so that a missing parser fails the import.
const parse = await loadParser();

const isString = (n) => n.type === 'StringLiteral' || n.type === 'TemplateLiteral';
const isPlus = (n) => n.type === 'BinaryExpression' && n.operator === '+';

// Properties a plain string of declarations is recognised by. A copy text such as "Total: 5"
// must not read as CSS.
const LAYOUT = /^(?:display|width|height|position|flex|top|left|right|bottom|opacity|transform|cursor|overflow|text-align|line-height|font-weight)(?:-[a-z]+)*$/;

// A string, template or concatenation as text, with a hole for each expression, and the file
// offset of each character. `others` are the expressions left to walk.
function assemble(node, base) {
  let text = '';
  const offsets = [];
  const others = [];
  const add = (part, start) => {
    for (let i = 0; i < part.length; i += 1) offsets.push(base + start + i);
    text += part;
  };
  const hole = (expression) => {
    others.push(expression);
    add(HOLE.repeat(2), expression.start);
  };
  const walk = (n) => {
    if (n.type === 'StringLiteral') add(n.value, n.start + 1);
    else if (n.type === 'TemplateLiteral') {
      n.quasis.forEach((quasi, i) => {
        add(quasi.value.cooked ?? quasi.value.raw, quasi.start);
        if (i < n.expressions.length) hole(n.expressions[i]);
      });
    } else if (isPlus(n)) {
      walk(n.left);
      walk(n.right);
    } else hole(n);
  };
  walk(node);
  return { text, at: (i) => offsets[i] ?? base + node.start, others };
}

function isDeclarationList(text) {
  const decls = splitDeclarations(text);
  let known = false;
  for (const { prop, value } of decls) {
    if (prop === null) {
      if (!/^§+$/.test(value)) return false;
    } else {
      if (!/^-{0,2}[a-z][a-z0-9-]*$/.test(prop)) return false;
      if (isCheckedProp(prop) || LAYOUT.test(prop)) known = true;
    }
  }
  return known;
}

const isWholeColor = (text) => {
  const nodes = parseValue(text.trim());
  return nodes.length === 1 && findColorLiterals(nodes, { names: false }).length === 1;
};

// { decls: [{ prop, value, offset }], unread: [{ property, value, offset, reason }] }. `body` is the
// piece of the file with the script. Throws when the script does not parse.
export function readScript(body) {
  const ast = parse(body.text, { sourceType: 'script' });
  const base = body.at(0);
  const source = (n) => body.text.slice(n.start, n.end);
  const decls = [];
  const unread = [];

  // The value of a property that names a CSS one. Both arms of a condition are values.
  const value = (prop, node) => {
    const minus = node.type === 'UnaryExpression' && node.operator === '-' && node.argument.type === 'NumericLiteral';
    if (node.type === 'NumericLiteral' || minus) {
      const n = minus ? -node.argument.value : node.value;
      decls.push({ prop, value: `${n}px`, offset: base + node.start });
    } else if (isString(node) || isPlus(node)) {
      const built = assemble(node, base);
      decls.push({ prop, value: built.text.replace(/!\s*important\s*$/i, ''), offset: built.at(0) });
      built.others.forEach(walk);
    } else if (node.type === 'ConditionalExpression') {
      walk(node.test);
      value(prop, node.consequent);
      value(prop, node.alternate);
    } else if (node.type === 'LogicalExpression') {
      value(prop, node.left);
      value(prop, node.right);
    } else if (node.type === 'ObjectExpression' || node.type === 'ArrayExpression') walk(node);
    else if (node.type !== 'NullLiteral' && node.type !== 'BooleanLiteral' && !(node.name === 'undefined')) {
      unread.push({ property: prop, value: source(node), offset: base + node.start, reason: 'the value is computed in the script' });
      walk(node);
    }
  };

  // "#" + hex, `rgba(${rgb}, 1)`: a colour the script puts together.
  const builtColor = (built, node) => {
    if (built.others.length === 0 || !/^\s*(?:#|(?:rgb|hsl|hwb|lab|lch|oklab|oklch)a?\()/i.test(built.text)) return;
    unread.push({ property: 'color', value: source(node), offset: base + node.start, reason: 'the colour is built in the script' });
  };

  function walk(node) {
    if (Array.isArray(node)) return node.forEach(walk);
    if (!node || typeof node.type !== 'string') return undefined;
    if (node.type === 'ObjectProperty' && !node.computed) {
      const key = node.key.type === 'Identifier' ? node.key.name : node.key.value;
      const prop = typeof key === 'string' ? cssName(key) : null;
      // `{ color }` only passes a variable on: its value is read where it is written.
      if (node.shorthand) return undefined;
      if (prop && isCheckedProp(prop)) return value(prop, node.value);
      return walk(node.value);
    }
    if (isString(node) || isPlus(node)) {
      const built = assemble(node, base);
      if (isDeclarationList(built.text)) {
        for (const d of splitDeclarations(built.text)) {
          const offset = built.at(d.index);
          if (d.prop === null) unread.push({ property: null, value: '{{…}}', offset, reason: 'the declaration is computed in the script' });
          else decls.push({ prop: cssName(d.prop), value: d.value, offset });
        }
        return walk(built.others);
      }
      builtColor(built, node);
      if (isString(node)) {
        if (isWholeColor(built.text)) decls.push({ prop: 'color', value: built.text.trim(), offset: built.at(0) });
        return walk(built.others);
      }
      // A concatenation that is not CSS: its parts are read one by one.
    }
    for (const [key, child] of Object.entries(node)) {
      if (child && typeof child === 'object' && !/comments$|^loc$|^extra$/i.test(key)) walk(child);
    }
    return undefined;
  }

  walk(ast.program);
  return { decls, unread };
}
