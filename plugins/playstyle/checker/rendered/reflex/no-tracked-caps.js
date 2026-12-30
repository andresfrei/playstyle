// reflex/no-tracked-caps on a graphic piece: no tracked capitals at 15 px or under, as seen.
// Screens are left to the static checker, which does not read design/.
// Capitals are `text-transform: uppercase`, or letters written so (two or more with a case), with a
// positive letter-spacing; the text of an SVG counts.
// Known limits: `font-variant: small-caps` and capitals drawn by the typeface itself are not seen;
// an acronym alone in an element of a spaced sentence counts as a label; the text of ::before and
// ::after is not seen. Ornaments (dom.js) are left out.
import { seenSize } from '../../../pieces/formats.js';

export const id = 'reflex/no-tracked-caps';

const MAX_SIZE = 15;

export function appliesAt({ piece }) {
  return !!piece;
}

export async function check(page, { piece }) {
  const tracked = await page.evaluate(() => {
    const ps = window.__playstyle;
    const own = new Map();
    for (const { node, el } of ps.textNodes(document.body)) {
      if (!ps.isOrnament(el)) own.set(el, `${own.get(el) ?? ''} ${node.nodeValue}`);
    }
    const found = [];
    for (const [el, text] of own) {
      const cs = getComputedStyle(el);
      if (!(parseFloat(cs.letterSpacing) > 0)) continue;
      const cased = [...text].filter((c) => c.toUpperCase() !== c.toLowerCase());
      if (cased.length === 0) continue;
      const written = cased.length >= 2 && cased.every((c) => c === c.toUpperCase());
      if (cs.textTransform !== 'uppercase' && !written) continue;
      found.push({ selector: ps.selectorOf(el), drawn: ps.drawnTextSize(el) });
    }
    return found;
  });
  return tracked
    .map(({ selector, drawn }) => ({ selector, drawn, seen: seenSize(drawn, piece.scale) }))
    .filter(({ seen }) => seen <= MAX_SIZE)
    .map(({ selector, drawn, seen }) => ({
      selector,
      message: `Tracked capitals drawn at ${Math.round(drawn * 10) / 10}px and seen at ${seen}px: use sentence case, or drop the letter spacing`,
    }));
}
