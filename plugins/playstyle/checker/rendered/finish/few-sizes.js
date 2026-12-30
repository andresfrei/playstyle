// finish/few-sizes: at most four sizes of text in a piece.
//
// The size is the drawn one, of the text that holds a letter or a digit. Sizes within 0.5 px or
// 1% of the largest of their group are one: a viewBox or a zoom leaves such differences.
//
// Known limit: two sizes meant to differ by that little count as one.
import { installSeenText } from '../seen-text.js';

export const id = 'finish/few-sizes';

const MOST = 4;

export async function check(page, ctx) {
  const { seen } = ctx.piece;
  await page.evaluate(installSeenText);
  const texts = await page.evaluate(() => {
    const ps = window.__playstyle;
    return ps
      .seenText()
      .filter(({ node }) => /[\p{L}\p{N}]/u.test(node.nodeValue))
      .map(({ node, el }) => ({ size: ps.drawnTextSize(el), text: node.nodeValue.trim().replace(/\s+/g, ' ') }));
  });
  const groups = [];
  for (const item of texts.sort((a, b) => b.size - a.size)) {
    const last = groups.at(-1);
    if (!last || last.size - item.size > Math.max(0.5, last.size / 100)) groups.push(item);
  }
  if (groups.length <= MOST) return [];
  const [per, unit] = seen.on === 'paper' ? [0.75, 'pt'] : [1, 'px'];
  const say = (px) => `${Math.round(px * per * 10) / 10} ${unit}`;
  const sample = (text) => (text.length > 24 ? `${text.slice(0, 24).trimEnd()}...` : text);
  const list = groups.map((g) => `${say(g.size)} ("${sample(g.text)}")`).join(', ');
  return [
    {
      selector: 'body',
      message: `${groups.length} sizes of text, and at most ${MOST}: ${list}`,
    },
  ];
}
