// floor/min-text-size: running text at least 13 px, functional text at least 11 px.
// Static can only tell some of this. It reports (1) any literal font size under 11 px, which is
// below the floor for every kind of text; (2) a size from 11 up to 13 px on running text it can
// recognise: a CSS rule for p, li, blockquote, dd, article or body, or a JSX element whose own
// static text is a sentence (six words or more). Other 11 to 13 px text is functional or
// unknown and is left to the rendered check. rem counts as 16 px; em is not resolved (it depends on
// the parent), so a size in em is not reported.
import { toPx } from './lib/units.js';
import { resolveStyle, stylePx } from './lib/style.js';
import { ownText } from './lib/jsx.js';
import { loc } from './lib/ast.js';

export const id = 'floor/min-text-size';

const FUNCTIONAL_MIN = 11;
const RUNNING_MIN = 13;
const PROSE_TAGS = new Set(['p', 'li', 'blockquote', 'dd', 'article', 'body']);
const KEYWORD_PX = { 'xx-small': 9, 'x-small': 10, small: 13, medium: 16, large: 18 };

function sizeOf(decl) {
  if (decl.literal === null) return null;
  const word = decl.literal.trim().toLowerCase();
  if (KEYWORD_PX[word] !== undefined) return KEYWORD_PX[word];
  return toPx(word, decl.block.kind !== 'css');
}

export function check({ model, report }) {
  for (const block of model.blocks) {
    const prose = block.selectors.some((s) => s.subject.tag !== null && PROSE_TAGS.has(s.subject.tag) && s.subject.classes.length === 0);
    for (const d of block.decls) {
      if (d.prop !== 'font-size') continue;
      const px = sizeOf(d);
      if (px === null || px <= 0) continue;
      if (px < FUNCTIONAL_MIN) report(d, `Font size ${d.literal} is ${px} px: nothing goes below ${FUNCTIONAL_MIN} px.`);
      else if (px < RUNNING_MIN && prose) report(d, `Running text at ${px} px: it needs ${RUNNING_MIN} px.`);
    }
  }
  for (const el of model.elements) {
    const text = ownText(el);
    if (text.split(' ').length < 6) continue;
    const px = stylePx(resolveStyle(model, el), 'font-size');
    if (px !== null && px >= FUNCTIONAL_MIN && px < RUNNING_MIN) {
      report(loc(el.node.openingElement), `Running text at ${px} px: it needs ${RUNNING_MIN} px.`);
    }
  }
}
