// reflex/title-from-afar: the title of a piece has at least the size its format asks for.
//
// The title is the first visible h1; without one, the text drawn largest. An h1 of several sizes
// is judged by the size of most of its letters and digits.
//
// Known limits: a title that is a picture (an h1 holding only one, or lettering with no h1) is not
// measured, and with no h1 the largest text passes for the title, a price or a big figure too.
import { PAPER_DISTANCE, TITLE_MIN, seenSize } from '../../../pieces/formats.js';
import { installSeenText } from '../seen-text.js';

export const id = 'reflex/title-from-afar';

export async function check(page, ctx) {
  const { seen, titleScale } = ctx.piece;
  await page.evaluate(installSeenText);
  const title = await page.evaluate(() => {
    const ps = window.__playstyle;
    const letters = (text) => text.match(/[\p{L}\p{N}]/gu)?.length ?? 0;
    const measured = (root) =>
      ps
        .seenText(root)
        .map(({ node, el }) => ({ el, size: Math.round(ps.drawnTextSize(el) * 10) / 10, count: letters(node.nodeValue) }))
        .filter((t) => t.count > 0);
    const h1 = ps.mainHeading();
    if (h1) {
      const counts = new Map();
      for (const { size, count } of measured(h1)) counts.set(size, (counts.get(size) ?? 0) + count);
      // On a tie, the larger size.
      const [most] = [...counts].sort((a, b) => b[1] - a[1] || b[0] - a[0]);
      if (most) return { selector: ps.selectorOf(h1), size: most[0] };
      if (h1.querySelector('img, svg, canvas, picture, object')) return null;
    }
    const [largest] = measured().sort((a, b) => b.size - a.size);
    return largest ? { selector: ps.selectorOf(largest.el), size: largest.size } : null;
  });
  if (!title || seenSize(title.size, titleScale) >= TITLE_MIN) return [];

  const tenth = (n) => Math.round(n * 10) / 10;
  const least = TITLE_MIN / titleScale;
  let message;
  if (seen.on === 'paper') {
    const from = tenth((title.size * PAPER_DISTANCE) / TITLE_MIN);
    message = `The title is drawn at ${tenth(title.size * 0.75)} pt, read from ${from} m: it needs ${Math.round(least * 0.75)} pt to be read from ${seen.titleDistance} m`;
  } else {
    message = `The title is seen at ${seenSize(title.size, titleScale)} px on a phone (${title.size} px drawn): it needs ${TITLE_MIN} px (${Math.ceil(least - 0.1)} px drawn)`;
  }
  return [{ selector: title.selector, message }];
}
