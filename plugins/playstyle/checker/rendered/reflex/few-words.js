// reflex/few-words: a piece says at most the words of its format.
//
// A word is a run without white space that holds a letter or a digit. One split in several text
// nodes or inline elements is one; what two blocks, two SVG <text> or a <br> part is never joined.
//
// Known limits: words in a picture or in CSS-generated content are not counted; words that only a
// margin or a tspan sets apart, with no white space, count as one.
import { installSeenText } from '../seen-text.js';

export const id = 'reflex/few-words';

export async function check(page, ctx) {
  const { words: most } = ctx.piece;
  await page.evaluate(installSeenText);
  const count = await page.evaluate(() => {
    const ps = window.__playstyle;
    const seen = new Set(ps.seenText().map(({ node }) => node));
    const blockOf = (el) => {
      if (el instanceof SVGElement) return el.closest('text') ?? el;
      let e = el;
      while (e.parentElement && /^(inline|contents|ruby)/.test(getComputedStyle(e).display)) e = e.parentElement;
      return e;
    };
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT);
    let said = '';
    let block = null;
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      if (node.nodeType === 1) {
        if (node.localName === 'br') said += ' ';
      } else if (seen.has(node)) {
        const own = blockOf(node.parentElement);
        said += (own === block ? '' : ' ') + node.nodeValue;
        block = own;
      } else said += ' ';
    }
    return said.split(/\s+/).filter((word) => /[\p{L}\p{N}]/u.test(word)).length;
  });
  if (count <= most) return [];
  return [{ selector: 'body', message: `The piece says ${count} words, and at most ${most}` }];
}
