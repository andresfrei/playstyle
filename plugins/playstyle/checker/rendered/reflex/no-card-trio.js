// reflex/no-card-trio: no row of three or more equal tiles, each with an icon over a heading
// and a text.
//
// Tiles are siblings whose tops and widths are equal within 4 px. A wrapper with one card inside
// counts as the card. Each tile has, from top to bottom:
// - an icon: a rendered svg or img of up to 96 px a side, an icon-font glyph, a box drawn by a
//   mask image, or a text that is only emojis;
// - a heading: h2 to h6, or a text of up to 80 characters bolder or larger than the one below;
// - a running text of four words or more.
// One finding for each row, on its container.
//
// Left alone on purpose: tiles with a picture or a video over 96 px (also one drawn in HTML: a
// large box with a background or a border that holds an image and only short texts), with no icon, with a figure
// in place of the icon, with the icon beside the heading, with a heading or a running text above
// the icon, a round photo (a person, not an icon), and tiles stacked on a phone.
//
// Known limits: a small square photo counts as an icon. An icon drawn by a background image is
// not seen. A heading only told apart by its colour or typeface is not seen. A tile whose text
// is under four words is not seen.
//
// The sizes above are sizes a person sees: on a graphic piece they are taken at its seen size.
export const id = 'reflex/no-card-trio';

export async function check(page, ctx) {
  return page.evaluate((scale) => {
    const ps = window.__playstyle;
    const ICON = 96 / scale;
    const SMALLEST_ICON = 8 / scale;
    const SMALLEST_TILE = 40 / scale;
    const SAME = 4 / scale;
    // How far a text may reach over the icon and still be above or below it.
    const SLACK = 2 / scale;

    const shown = (el) => ps.isRendered(el) && !ps.isSrOnly(el);
    const box = (el) => el.getBoundingClientRect();

    const emojiOnly = (text) =>
      /\p{Extended_Pictographic}/u.test(text) &&
      [...text.replace(/[\s\u200d\ufe0f\u{1f3fb}-\u{1f3ff}]/gu, '')].every(
        (c) => /\p{Extended_Pictographic}/u.test(c) && c.codePointAt(0) >= 0x2300,
      );
    const glyph = (el) => {
      const content = getComputedStyle(el, '::before').content;
      return /^"[\ue000-\uf8ff\u{f0000}-\u{10fffd}]"$/u.test(content);
    };
    const ICON_FONT = /material (icons|symbols)|font ?awesome|icomoon|[a-z]+icons\b/i;

    const words = (text) => text.split(/\s+/).filter((w) => /[\p{L}\p{N}]/u.test(w)).length;

    // The icons of a tile and whether it holds a picture.
    const look = (tile) => {
      const icons = [];
      const fonts = new Set();
      let picture = false;
      for (const el of tile.querySelectorAll('*')) {
        if (el.parentElement?.closest('svg') || !shown(el)) continue;
        const r = box(el);
        const media = el.matches('svg, img, video, canvas, iframe');
        if (media && (r.width > ICON + 1 || r.height > ICON + 1)) picture = true;
        if (r.width > ICON + 1 || r.height > ICON + 1 || r.width < SMALLEST_ICON || r.height < SMALLEST_ICON) continue;
        if (el.matches('svg')) icons.push(r);
        else if (el.matches('img')) {
          const round = parseFloat(getComputedStyle(el).borderTopLeftRadius);
          const radius = getComputedStyle(el).borderTopLeftRadius.endsWith('%')
            ? (round / 100) * r.width
            : round;
          const drawing = /\.svg(\?|#|$)|^data:image\/svg/i.test(el.currentSrc || el.src);
          if (drawing || radius < r.width * 0.45) icons.push(r);
        } else if (glyph(el) || (!el.textContent.trim() && getComputedStyle(el).maskImage !== 'none')) {
          icons.push(r);
        }
      }
      // A picture drawn in HTML: a large box of its own with an image and only short texts.
      for (const el of tile.querySelectorAll('div, figure, span')) {
        const r = box(el);
        if (r.width <= ICON + 1 || r.height <= ICON + 1 || !el.querySelector('svg, img')) continue;
        const cs = getComputedStyle(el);
        const drawn =
          ps.parseColor(cs.backgroundColor)[3] > 0 ||
          cs.backgroundImage !== 'none' ||
          cs.boxShadow !== 'none' ||
          parseFloat(cs.borderTopWidth) > 0;
        if (!drawn || el.querySelector('h2, h3, h4, h5, h6')) continue;
        if (ps.textNodes(el).every(({ node }) => words(node.nodeValue) < 4)) picture = true;
      }
      // The text of the tile, block by block.
      const blocks = new Map();
      for (const { node, el } of ps.textNodes(tile)) {
        if (el.closest('svg')) continue;
        let block = el;
        while (block !== tile && getComputedStyle(block).display === 'inline') block = block.parentElement;
        const range = document.createRange();
        range.selectNodeContents(node);
        const r = range.getBoundingClientRect();
        if (r.width === 0) continue;
        const text = node.nodeValue.trim();
        if (emojiOnly(text) || ICON_FONT.test(getComputedStyle(el).fontFamily)) {
          if (r.height <= ICON * 1.5 && r.width <= ICON * 1.5) {
            icons.push(r);
            fonts.add(node);
          }
          continue;
        }
        const seen = blocks.get(block);
        if (seen) {
          seen.text += ' ' + text;
          seen.top = Math.min(seen.top, r.top);
          seen.bottom = Math.max(seen.bottom, r.bottom);
          continue;
        }
        const cs = getComputedStyle(el);
        blocks.set(block, {
          text,
          top: r.top,
          bottom: r.bottom,
          size: parseFloat(cs.fontSize),
          weight: Number(cs.fontWeight),
          heading: !!el.closest('h2, h3, h4, h5, h6'),
        });
      }
      return { icons, picture, texts: [...blocks.values()].sort((a, b) => a.top - b.top) };
    };

    const isTile = (el) => {
      const { icons, picture, texts } = look(el);
      if (picture || icons.length === 0) return false;
      return icons.some((icon) => {
        const below = texts.filter((t) => t.top >= icon.bottom - SLACK);
        const above = texts.filter((t) => t.top < icon.bottom - SLACK);
        // Nothing but a short label over the icon, and no text beside it.
        if (above.some((t) => t.heading || words(t.text) >= 4 || t.bottom > icon.top + SLACK)) return false;
        return below.some((head, i) => {
          if (i > 0) return false;
          const next = below[1];
          if (!next || words(next.text) < 4) return false;
          return (
            head.heading ||
            (head.text.length <= 80 && (head.weight > next.weight || head.size > next.size + 0.5))
          );
        });
      });
    };

    const found = [];
    for (const parent of [document.body, ...document.body.querySelectorAll('*')]) {
      if (parent.children.length < 3 || parent.closest('svg, table, select')) continue;
      // Layout sizes, so that a reveal that moves each tile does not break the row.
      const sized = [...parent.children].filter((c) => c.offsetWidth >= SMALLEST_TILE && c.offsetHeight >= SMALLEST_TILE);
      if (sized.length < 3) continue;
      const rows = [];
      for (const el of sized) {
        const top = el.offsetTop;
        const row = rows.find((r) => Math.abs(r.top - top) <= SAME);
        if (row) row.items.push(el);
        else rows.push({ top, items: [el] });
      }
      for (const row of rows) {
        if (row.items.length < 3) continue;
        const tiles = row.items.filter((el) => shown(el) && isTile(el));
        const equal = tiles
          .map((a) => tiles.filter((b) => Math.abs(a.offsetWidth - b.offsetWidth) <= SAME))
          .sort((a, b) => b.length - a.length)[0];
        if (!equal || equal.length < 3) continue;
        found.push({
          selector: ps.selectorOf(parent),
          message: `A row of ${equal.length} equal tiles, each with an icon over a heading and a text: give the content a shape of its own`,
        });
      }
    }
    return found;
  }, ctx.piece?.scale ?? 1);
}
