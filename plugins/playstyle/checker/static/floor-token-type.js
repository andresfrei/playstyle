// floor/token-type: no literal font family or font size outside the tokens (web and native).
// A value that uses var() is a token; `inherit` and the other CSS-wide keywords are not literals.
import { parseValue, hasFunc } from './lib/value.js';

export const id = 'floor/token-type';
export const definitionsAllowed = true;

const KEYWORDS = new Set(['inherit', 'initial', 'unset', 'revert', 'revert-layer']);
const TYPE_PROPS = new Set(['font-family', 'font-size', 'font']);

export function check({ model, report }) {
  for (const block of model.blocks) {
    for (const d of block.decls) {
      if (d.custom || !TYPE_PROPS.has(d.prop)) continue;
      for (const value of d.values) {
        const nodes = parseValue(value);
        if (hasFunc(nodes, 'var')) continue;
        if (nodes.length === 1 && nodes[0].type === 'word' && KEYWORDS.has(nodes[0].value.toLowerCase())) continue;
        const what = d.prop === 'font' ? 'font shorthand (family and size)' : d.prop === 'font-family' ? 'font family' : 'font size';
        report(d, `Literal ${what} ${value}: use a type token.`);
        break;
      }
    }
  }
}
