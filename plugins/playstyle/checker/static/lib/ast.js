// Small helpers over the Babel AST (@babel/parser, classic Babel node shapes).

const SKIP_KEYS = new Set([
  'loc', 'start', 'end', 'extra', 'range', 'leadingComments', 'trailingComments', 'innerComments',
]);

const isNode = (v) => v !== null && typeof v === 'object' && typeof v.type === 'string';

// Depth-first walk. enter(node, parent, key) may return false to skip the children.
export function walk(node, enter, exit = null, parent = null, key = null) {
  if (!isNode(node)) return;
  if (enter(node, parent, key) !== false) {
    for (const k of Object.keys(node)) {
      if (SKIP_KEYS.has(k)) continue;
      const value = node[k];
      if (Array.isArray(value)) {
        for (const item of value) walk(item, enter, exit, node, k);
      } else if (isNode(value)) {
        walk(value, enter, exit, node, k);
      }
    }
  }
  if (exit) exit(node, parent, key);
}

export const loc = (node) => ({ line: node.loc.start.line, column: node.loc.start.column + 1 });

// 'a.b.c' for Identifier / MemberExpression chains; null for anything else.
export function memberPath(node) {
  if (!node) return null;
  if (node.type === 'Identifier') return node.name;
  if (node.type === 'ThisExpression') return 'this';
  if (node.type === 'MemberExpression' || node.type === 'OptionalMemberExpression') {
    const object = memberPath(node.object);
    if (object === null) return null;
    if (!node.computed && node.property.type === 'Identifier') return `${object}.${node.property.name}`;
    if (node.computed && node.property.type === 'StringLiteral') return `${object}.${node.property.value}`;
    return null;
  }
  return null;
}

export const calleePath = (call) => memberPath(call.callee);

// Strips wrappers that do not change the value: (x), x as T, x satisfies T, x!
export function unwrap(node) {
  let n = node;
  while (
    n &&
    (n.type === 'ParenthesizedExpression' ||
      n.type === 'TSAsExpression' ||
      n.type === 'TSSatisfiesExpression' ||
      n.type === 'TSNonNullExpression' ||
      n.type === 'TSTypeAssertion')
  ) {
    n = n.expression;
  }
  return n;
}

// Literal leaves of an expression: { values: string[], dynamic: boolean, ref: string | null }.
// Numbers become their decimal string. Conditionals and logical expressions contribute every branch.
export function leaves(node) {
  const out = { values: [], dynamic: false, ref: null };
  collectLeaves(node, out, true);
  return out;
}

function collectLeaves(node, out, top) {
  const n = unwrap(node);
  if (!n) return;
  switch (n.type) {
    case 'StringLiteral':
      out.values.push(n.value);
      return;
    case 'NumericLiteral':
      out.values.push(String(n.value));
      return;
    case 'UnaryExpression':
      if (n.operator === '-' && n.argument.type === 'NumericLiteral') {
        out.values.push(String(-n.argument.value));
        return;
      }
      break;
    case 'TemplateLiteral':
      if (n.expressions.length === 0) {
        out.values.push(n.quasis.map((q) => q.value.cooked ?? q.value.raw).join(''));
        return;
      }
      break;
    case 'ConditionalExpression':
      collectLeaves(n.consequent, out, false);
      collectLeaves(n.alternate, out, false);
      return;
    case 'LogicalExpression':
      if (n.operator !== '&&') collectLeaves(n.left, out, false);
      collectLeaves(n.right, out, false);
      return;
    case 'Identifier':
    case 'MemberExpression':
      if (top) out.ref = memberPath(n);
      break;
    default:
  }
  out.dynamic = true;
}

// Static text of an expression, or null when it is not a plain string or template.
export function staticString(node) {
  const n = unwrap(node);
  if (!n) return null;
  if (n.type === 'StringLiteral') return n.value;
  if (n.type === 'TemplateLiteral' && n.expressions.length === 0) {
    return n.quasis.map((q) => q.value.cooked ?? q.value.raw).join('');
  }
  return null;
}

// { kind: 'string' | 'number' | 'boolean' | null, value } of a literal expression.
export function literalValue(node) {
  const n = unwrap(node);
  if (!n) return { kind: null, value: null };
  const text = staticString(n);
  if (text !== null) return { kind: 'string', value: text };
  if (n.type === 'NumericLiteral') return { kind: 'number', value: n.value };
  if (n.type === 'UnaryExpression' && n.operator === '-' && n.argument.type === 'NumericLiteral') {
    return { kind: 'number', value: -n.argument.value };
  }
  if (n.type === 'BooleanLiteral') return { kind: 'boolean', value: n.value };
  return { kind: null, value: null };
}

export function keyName(property) {
  if (property.computed) return null;
  if (property.key.type === 'Identifier') return property.key.name;
  if (property.key.type === 'StringLiteral') return property.key.value;
  if (property.key.type === 'NumericLiteral') return String(property.key.value);
  return null;
}

// Map of key -> { node, literal } for the plain properties of an ObjectExpression.
export function objectEntries(node) {
  const n = unwrap(node);
  const out = new Map();
  if (!n || n.type !== 'ObjectExpression') return out;
  for (const p of n.properties) {
    if (p.type !== 'ObjectProperty') continue;
    const key = keyName(p);
    if (key !== null) out.set(key, { node: p.value, literal: literalValue(p.value) });
  }
  return out;
}

// fontSize -> font-size; WebkitBackgroundClip -> background-clip (vendor prefix dropped).
export function kebab(name) {
  let out = '';
  for (const ch of name) {
    if (ch >= 'A' && ch <= 'Z') out += `-${ch.toLowerCase()}`;
    else out += ch;
  }
  out = out.split('_').join('-');
  for (const prefix of ['-webkit-', '-moz-', '-ms-', '-o-']) {
    if (out.startsWith(prefix)) return out.slice(prefix.length);
  }
  return out;
}
