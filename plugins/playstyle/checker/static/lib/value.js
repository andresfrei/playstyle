// A small tokenizer for CSS values. Nodes:
//   { type: 'word', value }            colours, numbers with units, keywords
//   { type: 'string', value }          quoted text
//   { type: 'func', name, args }       name(...) with its inner nodes
//   { type: 'comma' } and { type: 'div' }   "," and "/"

const isSpace = (ch) => ch === ' ' || ch === '\t' || ch === '\n' || ch === '\r' || ch === '\f';

export function parseValue(text) {
  const state = { text: String(text), i: 0 };
  return parseList(state, false);
}

function parseList(state, inFunc) {
  const nodes = [];
  const { text } = state;
  while (state.i < text.length) {
    const ch = text[state.i];
    if (isSpace(ch)) {
      state.i += 1;
    } else if (ch === ')') {
      state.i += 1;
      if (inFunc) return nodes;
    } else if (ch === ',') {
      nodes.push({ type: 'comma' });
      state.i += 1;
    } else if (ch === '/') {
      nodes.push({ type: 'div' });
      state.i += 1;
    } else if (ch === '"' || ch === "'") {
      nodes.push(readString(state, ch));
    } else {
      nodes.push(readWord(state));
    }
  }
  return nodes;
}

function readString(state, quote) {
  const { text } = state;
  state.i += 1;
  let value = '';
  while (state.i < text.length && text[state.i] !== quote) {
    if (text[state.i] === '\\' && state.i + 1 < text.length) {
      value += text[state.i];
      state.i += 1;
    }
    value += text[state.i];
    state.i += 1;
  }
  state.i += 1;
  return { type: 'string', value };
}

function readWord(state) {
  const { text } = state;
  const start = state.i;
  while (state.i < text.length) {
    const ch = text[state.i];
    if (isSpace(ch) || ch === ',' || ch === '/' || ch === ')' || ch === '(' || ch === '"' || ch === "'") break;
    state.i += 1;
  }
  const word = text.slice(start, state.i);
  if (text[state.i] === '(') {
    state.i += 1;
    const name = word.toLowerCase();
    if (name === 'url') return readUrl(state);
    return { type: 'func', name, args: parseList(state, true) };
  }
  if (word === '') state.i += 1; // a stray character: move on
  return { type: 'word', value: word };
}

function readUrl(state) {
  const { text } = state;
  let depth = 1;
  const start = state.i;
  while (state.i < text.length && depth > 0) {
    if (text[state.i] === '(') depth += 1;
    if (text[state.i] === ')') depth -= 1;
    state.i += 1;
  }
  return { type: 'func', name: 'url', args: [{ type: 'string', value: text.slice(start, state.i - 1) }] };
}

// Calls fn(node) on every node, depth first.
export function visit(nodes, fn) {
  for (const node of nodes) {
    fn(node);
    if (node.type === 'func') visit(node.args, fn);
  }
}

export function hasFunc(nodes, name) {
  let found = false;
  visit(nodes, (n) => {
    if (n.type === 'func' && n.name === name) found = true;
  });
  return found;
}

// Splits a node list on commas: [[nodes], [nodes]] (a shadow list, a transition list).
export function splitCommas(nodes) {
  const groups = [[]];
  for (const n of nodes) {
    if (n.type === 'comma') groups.push([]);
    else groups[groups.length - 1].push(n);
  }
  return groups;
}
