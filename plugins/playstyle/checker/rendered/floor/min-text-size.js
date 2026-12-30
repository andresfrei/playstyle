// floor/min-text-size: running text at least 13 px, functional text at least 11 px.
// Functional text is the text of controls and labels: inside a button, label, th,
// summary, legend, caption, figcaption, small, nav, an option, or an element with a
// button, tab, menuitem or navigation role; and any text block of fewer than 60
// characters. Everything else is running text. The size is the computed font size.
// Text inside an <svg> (chart labels) is not checked: its size is scaled by the viewBox.
//
// On a graphic piece the size is the one at which the text is seen (pieces/formats.js), from the
// size as drawn, transforms and viewBox included; the text of an SVG counts, each <text> a block.
// The characters of a block are those shown, the white space of the source collapsed. Ornaments
// (dom.js) are left out. Known limit: the text of ::before and ::after is not seen.
import { RUNNING_TEXT_MIN, SHORT_TEXT_MIN, seenSize } from '../../../pieces/formats.js';

export const id = 'floor/min-text-size';

export async function check(page, ctx) {
  const piece = ctx?.piece;
  const texts = await page.evaluate(
    ({ drawnSizes, runningMin, shortMin }) => {
      const ps = window.__playstyle;
      const FUNCTIONAL =
        'button, label, th, summary, legend, caption, figcaption, small, nav, option, ' +
        '[role="button"], [role="tab"], [role="menuitem"], [role="navigation"]';
      const blockOf = (el) => {
        if (drawnSizes && el instanceof SVGElement) return el.closest('text') ?? el;
        for (let e = el; e && e !== document.body; e = e.parentElement) {
          if (getComputedStyle(e).display !== 'inline') return e;
        }
        return document.body;
      };
      const range = document.createRange();
      const lengthOf = (block) => {
        const text = drawnSizes ? ps.textNodes(block).map(({ node }) => node.nodeValue).join('') : block.textContent;
        return (drawnSizes ? text.replace(/\s+/g, ' ') : text).trim().length;
      };
      const found = [];
      const seen = new Set();
      for (const { node, el } of ps.textNodes(document.body)) {
        if (seen.has(el)) continue;
        if (!drawnSizes && el.closest('svg')) continue;
        if (drawnSizes) {
          if (ps.isOrnament(el)) continue;
          // Text that is not painted, as in the <defs> of an SVG, has no box.
          range.selectNodeContents(node);
          if (![...range.getClientRects()].some((r) => r.width > 0 && r.height > 0)) continue;
        }
        seen.add(el);
        const own = parseFloat(getComputedStyle(el).fontSize);
        const size = drawnSizes ? ps.drawnTextSize(el) : own;
        if (!drawnSizes && size >= runningMin) continue;
        const functional = !!el.closest(FUNCTIONAL) || lengthOf(blockOf(el)) < 60;
        const min = functional ? shortMin : runningMin;
        if (drawnSizes || size < min) found.push({ selector: ps.selectorOf(el), size, own, min, functional });
      }
      return found;
    },
    { drawnSizes: !!piece, runningMin: RUNNING_TEXT_MIN, shortMin: SHORT_TEXT_MIN },
  );
  const kind = (functional) => (functional ? 'Functional' : 'Running');
  if (!piece) {
    return texts.map(({ selector, size, min, functional }) => ({
      selector,
      message: `${kind(functional)} text is ${size}px, below ${min}px`,
    }));
  }
  const tenth = (n) => Math.round(n * 10) / 10;
  const written = (px) => (piece.seen.on === 'paper' ? `${tenth(px)}px (${tenth(px * 0.75)}pt)` : `${tenth(px)}px`);
  return texts
    .filter(({ size, min }) => seenSize(size, piece.scale) < min)
    .map(({ selector, size, own, min, functional }) => {
      const needed = Math.ceil((min / piece.scale) * 10 - 1e-6) / 10;
      // Points are rounded up, so that what the author writes passes.
      const points = piece.seen.on === 'paper' ? ` (${Math.ceil(needed * 7.5 - 1e-6) / 10}pt)` : '';
      const scaled = Math.abs(own - size) > 0.05 ? `; its own font-size is ${tenth(own)}px, scaled` : '';
      return {
        selector,
        message: `${kind(functional)} text is drawn at ${written(size)} and seen at ${seenSize(size, piece.scale)}px, below ${min}px: draw it at ${needed}px${points} or more${scaled}`,
      };
    });
}
