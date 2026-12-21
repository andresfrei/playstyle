// floor/contrast: text 4.5:1, large text 3:1. Static only when both colours are tokens whose
// values the token files give (var(--x) chains in CSS, dotted theme paths in TS). A pair with a
// literal colour, an unknown token or a transparent colour is left to the rendered check.
// Large text is 24 px and up, or 18.66 px and up in bold (WCAG).
import { contrastRatio } from './lib/color.js';
import { resolveColorToken } from './lib/tokens.js';
import { declPx, lastDecl } from './lib/style.js';

export const id = 'floor/contrast';
export const classes = 'unread';

const isBold = (decl) => {
  if (!decl || decl.literal === null) return false;
  const w = decl.literal.toLowerCase();
  return w === 'bold' || w === 'bolder' || Number(w) >= 700;
};

export function check({ model, project, report }) {
  for (const block of model.blocks) {
    if (block.inKeyframes) continue;
    const fg = lastDecl(block, 'color');
    const bg = lastDecl(block, 'background-color') ?? lastDecl(block, 'background');
    if (!fg || !bg) continue;
    const text = resolveColorToken(fg, project);
    const ground = resolveColorToken(bg, project);
    if (!text || !ground || text.a < 1 || ground.a < 1) continue;
    const size = declPx(lastDecl(block, 'font-size'));
    const large = size !== null && (size >= 24 || (size >= 18.66 && isBold(lastDecl(block, 'font-weight'))));
    const needed = large ? 3 : 4.5;
    const ratio = contrastRatio(text, ground);
    if (ratio < needed) {
      report(fg, `Contrast ${ratio.toFixed(2)}:1 between ${fg.rawProp} and ${bg.rawProp}; ${large ? 'large text' : 'text'} needs ${needed}:1.`);
    }
  }
}
