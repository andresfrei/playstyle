// finish/heading-rhythm: a heading sits closer to its content than to what precedes it.
// For each heading that has an element before it and an element after it, stacked
// vertically in the same flow, the space below the heading must be smaller than the
// space above it (margins included, since the boxes are measured). Headings that are
// the first or last in their parent, or that sit side by side with a neighbour, are skipped.
export const id = 'finish/heading-rhythm';

export async function check(page) {
  return page.evaluate(() => {
    const ps = window.__playstyle;
    const visible = (el) => el && ps.isRendered(el) && !ps.isSrOnly(el);
    const found = [];
    for (const h of document.querySelectorAll('h1, h2, h3, h4, h5, h6')) {
      if (!visible(h) || ps.isInert(h)) continue;
      let prev = h.previousElementSibling;
      while (prev && !visible(prev)) prev = prev.previousElementSibling;
      let next = h.nextElementSibling;
      while (next && !visible(next)) next = next.nextElementSibling;
      if (!prev || !next) continue;
      const hr = h.getBoundingClientRect();
      const pr = prev.getBoundingClientRect();
      const nr = next.getBoundingClientRect();
      if (pr.bottom > hr.top + 1 || nr.top < hr.bottom - 1) continue; // side by side
      const above = hr.top - pr.bottom;
      const below = nr.top - hr.bottom;
      if (below > above - 0.5) {
        found.push({
          selector: ps.selectorOf(h),
          message: `The heading is ${Math.round(below)} px from its content and ${Math.round(above)} px from what precedes it; it should be closer to its content`,
        });
      }
    }
    return found;
  });
}
