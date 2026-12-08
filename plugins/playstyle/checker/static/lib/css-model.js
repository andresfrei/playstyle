// Reads a CSS file with postcss into the common model of blocks and declarations.
import { loadPostcss } from '../../../lib/deps.js';
import { parseValue, hasFunc } from './value.js';

// Loaded once, when this module is first imported; a missing postcss throws from the import.
const postcss = await loadPostcss();

const VENDOR = ['-webkit-', '-moz-', '-ms-', '-o-'];

export function unprefix(prop) {
  for (const prefix of VENDOR) if (prop.startsWith(prefix)) return prop.slice(prefix.length);
  return prop;
}

// Splits at top-level commas (outside parentheses and brackets).
function splitTop(text) {
  const parts = [];
  let depth = 0;
  let start = 0;
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (ch === '(' || ch === '[') depth += 1;
    else if (ch === ')' || ch === ']') depth -= 1;
    else if (ch === ',' && depth === 0) {
      parts.push(text.slice(start, i));
      start = i + 1;
    }
  }
  parts.push(text.slice(start));
  return parts.map((p) => p.trim()).filter((p) => p !== '');
}

const isNameChar = (ch) =>
  (ch >= 'a' && ch <= 'z') || (ch >= 'A' && ch <= 'Z') || (ch >= '0' && ch <= '9') || ch === '-' || ch === '_';

// The last compound of a complex selector, split into tag, classes, ids, attributes and pseudos.
export function lastCompound(complex) {
  let start = 0;
  let depth = 0;
  for (let i = 0; i < complex.length; i += 1) {
    const ch = complex[i];
    if (ch === '(' || ch === '[') depth += 1;
    else if (ch === ')' || ch === ']') depth -= 1;
    else if (depth === 0 && (ch === ' ' || ch === '>' || ch === '+' || ch === '~')) start = i + 1;
  }
  const text = complex.slice(start);
  const out = { text, tag: null, classes: [], ids: [], attrs: [], pseudos: [] };
  let i = 0;
  const readName = () => {
    const from = i;
    while (i < text.length && isNameChar(text[i])) i += 1;
    return text.slice(from, i);
  };
  const readGroup = (open, close) => {
    const from = i;
    let d = 0;
    while (i < text.length) {
      if (text[i] === open) d += 1;
      if (text[i] === close) {
        d -= 1;
        if (d === 0) {
          i += 1;
          break;
        }
      }
      i += 1;
    }
    return text.slice(from, i);
  };
  while (i < text.length) {
    const ch = text[i];
    if (ch === '.') {
      i += 1;
      out.classes.push(readName());
    } else if (ch === '#') {
      i += 1;
      out.ids.push(readName());
    } else if (ch === '[') {
      out.attrs.push(readGroup('[', ']'));
    } else if (ch === ':') {
      i += 1;
      if (text[i] === ':') i += 1;
      const name = readName();
      let args = '';
      if (text[i] === '(') args = readGroup('(', ')');
      out.pseudos.push(name + args);
    } else if (isNameChar(ch) || ch === '*') {
      const from = i;
      i += 1;
      while (i < text.length && isNameChar(text[i])) i += 1;
      out.tag = text.slice(from, i).toLowerCase();
    } else {
      i += 1;
    }
  }
  return out;
}

export const parseSelectors = (selector) => splitTop(selector).map((s) => ({ text: s, subject: lastCompound(s) }));

// A readable name for a block: the last class of its first selector, else the tag.
function blockName(selectors) {
  const first = selectors[0]?.subject;
  if (!first) return '';
  return first.classes[first.classes.length - 1] ?? first.tag ?? first.text;
}

function atRulesOf(node) {
  const names = [];
  for (let p = node.parent; p && p.type !== 'root'; p = p.parent) {
    if (p.type === 'atrule') names.unshift(`${p.name} ${p.params}`.trim().toLowerCase());
  }
  return names;
}

// The full selector list of a rule, with CSS nesting resolved: `&` is replaced by the parent's
// selector, and a nested selector without `&` is a descendant of it.
function resolveSelectors(rule) {
  const own = splitTop(rule.selector);
  let parent = rule.parent;
  while (parent && parent.type !== 'root' && parent.type !== 'rule') parent = parent.parent;
  if (!parent || parent.type !== 'rule') return own;
  const outer = resolveSelectors(parent);
  const out = [];
  for (const o of own) {
    for (const p of outer) out.push(o.includes('&') ? o.split('&').join(p) : `${p} ${o}`);
  }
  return out;
}

export function buildCssModel(file, source) {
  const root = postcss.parse(source, { from: file });
  const blocks = [];
  const keyframes = new Map(); // name -> { line, column, blocks }

  root.walkAtRules((at) => {
    if (at.name.endsWith('keyframes')) {
      keyframes.set(at.params.trim(), { line: at.source.start.line, column: at.source.start.column });
    }
  });

  // One block for a container of declarations: a rule, or an at-rule nested in a rule
  // (.a { @media (...) { color: red } } is a block with .a's selector and the @media as context).
  const addBlock = (container, ruleForSelector, atRules, atNode) => {
    const decls = [];
    for (const child of container.nodes ?? []) {
      if (child.type !== 'decl') continue;
      const rawProp = child.prop;
      const lower = rawProp.toLowerCase();
      const parsed = parseValue(child.value);
      const usesVar = hasFunc(parsed, 'var');
      decls.push({
        prop: lower.startsWith('--') ? lower : unprefix(lower),
        rawProp,
        custom: lower.startsWith('--'),
        value: child.value,
        values: [child.value],
        dynamic: false,
        usesToken: usesVar,
        literal: usesVar ? null : child.value,
        text: child.value,
        important: child.important === true,
        line: child.source.start.line,
        column: child.source.start.column,
        valueNode: null,
      });
    }
    if (decls.length === 0 && container.type !== 'rule') return;
    const fullSelector = resolveSelectors(ruleForSelector).join(', ');
    const selectors = parseSelectors(fullSelector);
    const block = {
      kind: 'css',
      name: blockName(selectors),
      selector: fullSelector,
      selectors,
      atRules,
      inKeyframes: atRules.some((x) => x.includes('keyframes')),
      decls,
      dynamic: false,
      line: atNode.source.start.line,
      column: atNode.source.start.column,
      element: null,
    };
    for (const d of decls) d.block = block;
    blocks.push(block);
  };

  root.walkRules((rule) => addBlock(rule, rule, atRulesOf(rule), rule));

  // Declarations directly inside an at-rule that sits inside a rule.
  root.walkAtRules((at) => {
    if (at.name.endsWith('keyframes') || !at.nodes) return;
    let parent = at.parent;
    while (parent && parent.type === 'atrule') parent = parent.parent;
    if (!parent || parent.type !== 'rule') return;
    addBlock(at, parent, [...atRulesOf(at), `${at.name} ${at.params}`.trim().toLowerCase()], at);
  });
  blocks.sort((x, y) => x.line - y.line || x.column - y.column);

  return {
    file,
    kind: 'css',
    platform: 'web',
    source,
    blocks,
    elements: [],
    texts: [],
    imports: [],
    keyframes,
    ast: null,
    sheets: new Map(),
    varBlocks: new Map(),
  };
}
