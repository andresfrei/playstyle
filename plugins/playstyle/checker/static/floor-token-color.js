// floor/token-color: no literal colour outside the token definitions (web and native).
// Reads colour-bearing properties of CSS rules, StyleSheet entries and inline style objects, and
// colour attributes on JSX elements (color, fill, stroke, *Color). A custom property that defines
// a colour is a definition when it sits in a token file, a :root-style rule, a theme rule (.dark,
// [data-theme=...]) or a prefers-color-scheme block.
import { parseValue } from './lib/value.js';
import { findColorLiterals, isColorProp } from './lib/color.js';
import { isDefinitionBlock } from './lib/tokens.js';
import { loc } from './lib/ast.js';

export const id = 'floor/token-color';
export const definitionsAllowed = true;

const isColorAttr = (name) => {
  const lower = name.toLowerCase();
  return lower === 'color' || lower === 'fill' || lower === 'stroke' || lower.endsWith('color');
};

export function check({ model, report }) {
  for (const block of model.blocks) {
    for (const d of block.decls) {
      if (d.custom && block.kind === 'css' && isDefinitionBlock(block)) continue;
      if (!d.custom && !isColorProp(d.prop)) continue;
      for (const value of d.values) {
        for (const found of findColorLiterals(parseValue(value))) {
          report(d, `Literal colour ${found.text} in ${d.rawProp}: use a colour token.`);
        }
      }
    }
  }
  for (const el of model.elements) {
    for (const [name, attr] of el.attrs) {
      if (attr.kind !== 'string' || !isColorAttr(name)) continue;
      for (const found of findColorLiterals(parseValue(attr.value))) {
        report(loc(attr.node), `Literal colour ${found.text} in ${name}: use a colour token.`);
      }
    }
  }
}
