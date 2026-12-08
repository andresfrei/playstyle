// floor/visible-at-rest: no content left at opacity 0 or off-screen waiting for an animation.
// The runner lets finite animations finish before the rules run, so what is still
// hidden is waiting for something else (a scroll trigger, a script that never fired).
// Fails on content (text, image, video, svg) that is rendered but at opacity 0, or
// that sits outside the page because of a transform while still in the normal flow.
// Exempt: display none, visibility hidden, [hidden], aria-hidden, inert, tooltips,
// menus, dialogs and popovers, and positioned panels such as off-canvas drawers.
export const id = 'floor/visible-at-rest';

export async function check(page) {
  return page.evaluate(() => {
    const ps = window.__playstyle;
    const root = document.documentElement;
    const found = [];
    const hasContent = (el) =>
      el.matches('img, video, canvas, svg') ||
      !!el.querySelector('img, video, canvas, svg') ||
      el.textContent.trim() !== '';
    const exempt = (el) =>
      ps.isInert(el) ||
      !!el.closest('[role="tooltip"], [role="menu"], [role="dialog"], [popover], dialog, [role="listbox"]');
    const flagged = [];
    for (const el of document.body.querySelectorAll('*')) {
      if (!el.checkVisibility({ checkVisibilityCSS: true }) || exempt(el)) continue;
      if (flagged.some((f) => f.contains(el))) continue;
      const cs = getComputedStyle(el);
      if (/^(script|style|link|meta|option|input)$/.test(el.localName)) continue;
      if (cs.pointerEvents === 'none' && cs.position !== 'static') continue; // decoration
      const r = el.getBoundingClientRect();
      if (Number(cs.opacity) < 0.05 && hasContent(el)) {
        flagged.push(el);
        found.push({
          selector: ps.selectorOf(el),
          message: 'Content is at opacity 0 at rest; it never shows if its animation does not run',
        });
        continue;
      }
      if (cs.position === 'static' || cs.position === 'relative') {
        if (cs.transform === 'none' || !hasContent(el) || ps.isSrOnly(el)) continue;
        const gone =
          r.right <= 0 || r.bottom <= 0 || r.left >= Math.max(root.scrollWidth, innerWidth);
        if (gone && r.width > 0 && r.height > 0) {
          flagged.push(el);
          found.push({
            selector: ps.selectorOf(el),
            message: 'Content is moved off the page by a transform at rest',
          });
        }
      }
    }
    return found;
  });
}
