// floor/no-sideways-scroll: no horizontal page scroll at any width.
// Fails when the page is wider than the viewport and the viewport can scroll
// sideways. When overflow-x is hidden on the page, it fails only if content that
// matters (text, images, controls) sticks out past the right edge, because that
// content is cut off. Decorative boxes that stick out are ignored in that case.
//
// Never counted, so that deliberate hiding is not flagged:
// - a position:fixed element that lies wholly outside the viewport (an off-canvas drawer);
//   a fixed element cannot make the page scroll;
// - when the page clips sideways, elements that are hidden, inert or aria-hidden.
//   When the page really scrolls, those still count: they make it scroll.
export const id = 'floor/no-sideways-scroll';

export async function check(page) {
  return page.evaluate(() => {
    const ps = window.__playstyle;
    const root = document.documentElement;
    const width = root.clientWidth;
    const wide = root.scrollWidth > width + 1;
    const viewportX =
      getComputedStyle(root).overflowX !== 'visible'
        ? getComputedStyle(root).overflowX
        : getComputedStyle(document.body).overflowX;
    const clips = viewportX === 'hidden' || viewportX === 'clip';
    if (!wide && !clips) return [];

    const clippedByAncestor = (el) => {
      for (let p = el.parentElement; p && p !== document.body && p !== root; p = p.parentElement) {
        const cs = getComputedStyle(p);
        if (cs.overflowX !== 'visible') return true;
        if (cs.position === 'fixed') return false;
      }
      return false;
    };
    const matters = (el) =>
      /^(img|video|canvas|svg|button|a|input|select|textarea)$/.test(el.localName) ||
      [...el.childNodes].some((n) => n.nodeType === 3 && /\S/.test(n.nodeValue));
    const fixedOutside = (el, r) => {
      for (let e = el; e && e !== document.body; e = e.parentElement) {
        if (getComputedStyle(e).position === 'fixed') {
          const box = e.getBoundingClientRect();
          return box.left >= width - 1 || box.right <= 1;
        }
      }
      return false;
    };

    const offenders = [];
    for (const el of document.body.querySelectorAll('*')) {
      if (!ps.isRendered(el) || ps.isSrOnly(el)) continue;
      if (clips && ps.isInert(el)) continue;
      const r = el.getBoundingClientRect();
      if (r.width === 0 || r.height === 0 || r.right <= width + 1) continue;
      if (clippedByAncestor(el) || fixedOutside(el, r)) continue;
      if (clips && !matters(el)) continue;
      offenders.push(el);
    }
    // Keep the outermost offenders; their children stick out because of them.
    const top = offenders.filter((el) => !offenders.some((o) => o !== el && o.contains(el)));
    if (top.length === 0) {
      return wide && !clips
        ? [{ selector: 'html', message: `The page is ${root.scrollWidth} px wide in a ${width} px viewport and scrolls sideways` }]
        : [];
    }
    return top.slice(0, 10).map((el) => ({
      selector: ps.selectorOf(el),
      message: `Sticks out past the right edge (right edge at ${Math.round(el.getBoundingClientRect().right)} px, viewport ${width} px)`,
    }));
  });
}
