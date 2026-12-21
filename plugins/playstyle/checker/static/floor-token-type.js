// floor/token-type: no literal font family or font size outside the tokens (web and native).
// A value that uses var() is a token; `inherit` and the other CSS-wide keywords are not literals.
// In an app that uses Tailwind it also reads the classes: a size in `text-[...]` (a length, a
// percentage, calc, clamp, min or max, or a size type hint; any other value is a colour), a family
// in `font-[...]` (unless it is a number or hinted as a weight), and the arbitrary properties
// [font-size:...], [font-family:...] and [font:...]. Named sizes and families (text-sm, font-sans)
// pass, and the line height of `text-[13px]/[20px]` or `text-sm/[20px]` is not read.
import { parseValue, hasFunc } from './lib/value.js';
import { tailwindOf } from './lib/tailwind.js';
import { isArbitraryTextSize } from './lib/tailwind-text.js';

export const id = 'floor/token-type';
export const classes = 'read';
export const definitionsAllowed = true;

const KEYWORDS = new Set(['inherit', 'initial', 'unset', 'revert', 'revert-layer']);
const TYPE_PROPS = new Set(['font-family', 'font-size', 'font']);

const nameOf = (prop) => (prop === 'font' ? 'font shorthand (family and size)' : prop === 'font-family' ? 'font family' : 'font size');

// A value written by hand: it uses no var() and is not a CSS-wide keyword.
function isLiteral(value) {
  const nodes = parseValue(value);
  if (hasFunc(nodes, 'var')) return false;
  return !(nodes.length === 1 && nodes[0].type === 'word' && KEYWORDS.has(nodes[0].value.toLowerCase()));
}

const WEIGHT_HINTS = new Set(['weight', 'number']);
const NUMBER = /^[+-]?(\d*\.)?\d+$/;

// The property a class sets by hand, when it is one of type, or null.
function typeProperty(cls) {
  const { base, property, arbitrary } = cls;
  if (!arbitrary) return null;
  if (property !== null) return TYPE_PROPS.has(property) ? property : null;
  if (isArbitraryTextSize(cls)) return 'font-size';
  return base === 'font' && !WEIGHT_HINTS.has(arbitrary.hint) && !NUMBER.test(arbitrary.value) ? 'font-family' : null;
}

export function check({ model, project, report }) {
  for (const cls of tailwindOf(model, project)?.classes ?? []) {
    const prop = typeProperty(cls);
    if (prop && isLiteral(cls.arbitrary.value)) report(cls, `Literal ${nameOf(prop)} in class ${cls.text}: use a type token.`);
  }
  for (const block of model.blocks) {
    for (const d of block.decls) {
      if (d.custom || !TYPE_PROPS.has(d.prop)) continue;
      for (const value of d.values) {
        if (!isLiteral(value)) continue;
        report(d, `Literal ${nameOf(d.prop)} ${value}: use a type token.`);
        break;
      }
    }
  }
}
