// finish/tabular-numbers: numeric columns and figures use tabular numerals (web and native).
// A style is for figures when its name says so (price, amount, total, balance, count, stat,
// metric, kpi, number, numeric, timer, clock, figure; a CSS class, a StyleSheet key), or when it
// is used on a JSX element whose own static text is only digits and number punctuation ("12:30",
// "$1.200", "45%"), or on a table cell with such text. It then needs font-variant-numeric:
// tabular-nums, font-feature-settings "tnum", or fontVariant: ['tabular-nums'].
import { parseValue, visit } from './lib/value.js';
import { resolveStyle } from './lib/style.js';
import { ownText } from './lib/jsx.js';
import { hasWord } from './lib/words.js';
import { walk, loc } from './lib/ast.js';

export const id = 'finish/tabular-numbers';
export const classes = 'unread';

const FIGURE_WORDS = ['price', 'amount', 'total', 'balance', 'count', 'counter', 'stat', 'stats', 'metric', 'kpi', 'number', 'numeric', 'timer', 'clock', 'figure', 'figures'];
const PUNCT = new Set(['.', ',', ':', '%', '$', '€', '£', '-', '+', '/', ' ', ' ']);

function hasTabular(block) {
  return block.decls.some((d) => {
    if (d.prop === 'font-variant-numeric') return d.literal !== null && d.literal.includes('tabular-nums');
    if (d.prop === 'font-variant') {
      if (d.valueNode) {
        let found = false;
        walk(d.valueNode, (n) => {
          if (n.type === 'StringLiteral' && n.value === 'tabular-nums') found = true;
        });
        return found;
      }
      return d.literal !== null && d.literal.includes('tabular-nums');
    }
    if (d.prop === 'font-feature-settings' && d.literal !== null) {
      let found = false;
      visit(parseValue(d.literal), (n) => {
        if (n.type === 'string' && n.value === 'tnum') found = true;
      });
      return found;
    }
    return false;
  });
}

const isFigure = (text) => {
  const digits = [...text].filter((c) => c >= '0' && c <= '9').length;
  return digits >= 2 && [...text].every((c) => (c >= '0' && c <= '9') || PUNCT.has(c));
};

export function check({ model, report }) {
  for (const block of model.blocks) {
    if (block.inKeyframes || !hasWord(block.name, ...FIGURE_WORDS)) continue;
    if (!hasTabular(block)) report(block.decls[0] ?? block, `${block.name} is for figures but does not set tabular numerals.`);
  }
  for (const el of model.elements) {
    const text = ownText(el);
    if (text === '' || !isFigure(text)) continue;
    if (el.attrs.has('className') || el.attrs.has('class')) continue; // styled in a CSS file
    const style = resolveStyle(model, el);
    if (!style.incomplete && !style.blocks.some(hasTabular)) {
      report(loc(el.node.openingElement), `"${text}" is a figure without tabular numerals.`);
    }
  }
}
