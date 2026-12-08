// floor/contrast: text 4.5:1, large text 3:1.
// Reads the colour of every visible text node against the colour behind it, with the
// opacity of its ancestors applied. Text over a gradient or an image is skipped
// (the colour behind it is unknown). Disabled controls are exempt.
// Not checked here: icons, field edges and focus rings (3:1).
export const id = 'floor/contrast';

export async function check(page) {
  return page.evaluate(() => {
    const ps = window.__playstyle;
    const found = [];
    const seen = new Set();
    for (const { el } of ps.textNodes(document.body)) {
      if (seen.has(el)) continue;
      seen.add(el);
      if (el.closest('[disabled], [aria-disabled="true"]')) continue;
      const cs = getComputedStyle(el);
      const fg = ps.parseColor(cs.webkitTextFillColor || cs.color);
      const alpha = fg[3] * ps.opacityOf(el);
      if (fg[3] === 0 || alpha === 0) continue;
      const bg = ps.backgroundAt(el);
      if (!bg) continue;
      const ratio = ps.contrast(ps.blend(fg, bg, alpha), bg);
      const size = parseFloat(cs.fontSize);
      const bold = Number(cs.fontWeight) >= 700;
      const large = size >= 24 || (size >= 18.66 && bold);
      const need = large ? 3 : 4.5;
      if (ratio < need - 0.005) {
        found.push({
          selector: ps.selectorOf(el),
          message: `Text contrast is ${ratio.toFixed(2)}:1, below ${need}:1 (${cs.color} on rgb(${bg.map(Math.round).join(', ')}))`,
        });
      }
    }
    return found;
  });
}
