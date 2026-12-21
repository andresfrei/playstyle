// What the rules on type share about Tailwind classes.
import { parseValue } from './value.js';

const SIZE_HINTS = new Set(['length', 'percentage', 'absolute-size', 'relative-size']);
const SIZE_FUNCTIONS = new Set(['calc', 'clamp', 'min', 'max']);
const LENGTH = /^[+-]?(\d*\.)?\d+(%|px|r?em|ex|ch|cap|ic|r?lh|cm|mm|q|in|pt|pc|[sld]?v(w|h|i|b|min|max)|cq(w|h|i|b|min|max))$/i;

// Is the class a `text-[...]` that holds a size, not a colour? A type hint says it; without one the
// value does: a length, a percentage or a calc, clamp, min or max.
export function isArbitraryTextSize({ base, arbitrary }) {
  if (base !== 'text' || !arbitrary) return false;
  if (arbitrary.hint !== null) return SIZE_HINTS.has(arbitrary.hint);
  const nodes = parseValue(arbitrary.value);
  if (nodes.length !== 1) return false;
  const [node] = nodes;
  if (node.type === 'func') return SIZE_FUNCTIONS.has(node.name);
  return node.type === 'word' && (node.value === '0' || LENGTH.test(node.value));
}
