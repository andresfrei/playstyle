// finish/straggler: no heading ending in a one-word last line.
// Applies at phone and desktop widths (up to 600 px and from 1200 px), not at tablet, and on
// every graphic piece, whose one width is its own.
// Splits each heading of three or more words into its words, groups the words by the
// line they sit on, and fails when the last of two or more lines holds a single word.
export const id = 'finish/straggler';

export function appliesAt({ width, piece }) {
  return !!piece || width <= 600 || width >= 1200;
}

export async function check(page, ctx) {
  return page.evaluate((scale) => {
    const ps = window.__playstyle;
    // How far apart the tops of the words of one line may be, as seen.
    const SAME_LINE = 4 / scale;
    const found = [];
    for (const h of document.querySelectorAll('h1, h2, h3, h4, h5, h6')) {
      if (!ps.isRendered(h) || ps.isSrOnly(h) || ps.isInert(h)) continue;
      const tops = [];
      for (const { node } of ps.textNodes(h)) {
        const re = /\S+/g;
        let m;
        while ((m = re.exec(node.nodeValue))) {
          const range = document.createRange();
          range.setStart(node, m.index);
          range.setEnd(node, m.index + m[0].length);
          const rects = range.getClientRects();
          if (rects.length === 0) continue;
          tops.push(Math.round(rects[0].top));
        }
      }
      if (tops.length < 3) continue;
      // Words on one line share a top, within a few px for mixed font sizes.
      const lines = [];
      for (const top of tops) {
        const last = lines[lines.length - 1];
        if (last && Math.abs(last.top - top) <= SAME_LINE) last.words++;
        else lines.push({ top, words: 1 });
      }
      if (lines.length >= 2 && lines[lines.length - 1].words === 1) {
        found.push({
          selector: ps.selectorOf(h),
          message: `The heading wraps onto ${lines.length} lines and ends with one word alone`,
        });
      }
    }
    return found;
  }, ctx.piece?.scale ?? 1);
}
