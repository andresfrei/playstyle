// floor/visible-at-rest: no content left at opacity 0 or off-screen waiting for an animation.
// The runner lets finite animations finish before the rules run, so what is still
// hidden is waiting for something else (a scroll trigger, a script that never fired).
//
// Flags content (text, image, video, svg) that is rendered but at opacity 0, or that sits
// outside the page because of a transform while still in the normal flow.
//
// The checker backs a blocking hook, so deliberate hiding is left alone:
// - display none, visibility hidden, [hidden], aria-hidden, inert;
// - tooltips, menus, listboxes, dialogs and popovers;
// - a native select, input or textarea laid at opacity 0 over a styled box;
// - carousel slides (aria-roledescription of slide or carousel) and the stacked slides
//   of a cross-fade: a sibling of the same kind that is visible and overlaps it;
// - positioned panels such as off-canvas drawers;
// - anything that shows when the pointer is over it or one of its four nearest
//   ancestors, or when focus is inside one of them (:hover, :focus-within, group-hover).
//   This is tested for real: the page moves the mouse and the focus there and looks
//   at the opacity again, so it holds for any stylesheet.
export const id = 'floor/visible-at-rest';

const MAX_CANDIDATES = 30;
const LEVELS = 4;

export async function check(page) {
  const candidates = await page.evaluate(
    ({ maxCandidates }) => {
      const ps = window.__playstyle;
      const root = document.documentElement;
      const found = [];
      const hasContent = (el) =>
        el.matches('img, video, canvas, svg') ||
        !!el.querySelector('img, video, canvas, svg') ||
        el.textContent.trim() !== '';
      const exempt = (el) =>
        ps.isInert(el) ||
        !!el.closest(
          '[role="tooltip"], [role="menu"], [role="dialog"], [popover], dialog, [role="listbox"], [aria-roledescription*="slide" i], [aria-roledescription*="carousel" i]',
        );
      const overlap = (a, b) => {
        const w = Math.min(a.right, b.right) - Math.max(a.left, b.left);
        const h = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
        return w > 0 && h > 0 && (w * h) / (a.width * a.height) > 0.5;
      };
      const flagged = [];
      let n = 0;
      for (const el of document.body.querySelectorAll('*')) {
        if (!ps.isRendered(el) || exempt(el)) continue;
        if (flagged.some((f) => f.contains(el))) continue;
        if (/^(script|style|link|meta|option|input|select|textarea)$/.test(el.localName)) continue;
        const cs = getComputedStyle(el);
        if (cs.pointerEvents === 'none' && cs.position !== 'static') continue; // decoration
        const r = el.getBoundingClientRect();
        if (Number(cs.opacity) < 0.05 && hasContent(el)) {
          // A visible sibling of the same kind over the same place: a cross-fade slide.
          const sibling = [...(el.parentElement?.children ?? [])].some(
            (s) =>
              s !== el &&
              s.localName === el.localName &&
              Number(getComputedStyle(s).opacity) > 0.5 &&
              overlap(s.getBoundingClientRect(), r),
          );
          if (sibling) continue;
          flagged.push(el);
          el.dataset.psCandidate = String(n);
          found.push({
            index: n++,
            selector: ps.selectorOf(el),
            message: 'Content is at opacity 0 at rest; it never shows if its animation does not run',
          });
          if (found.length >= maxCandidates) break;
          continue;
        }
        if (cs.position === 'static' || cs.position === 'relative') {
          if (cs.transform === 'none' || !hasContent(el) || ps.isSrOnly(el)) continue;
          const gone =
            r.right <= 0 || r.bottom <= 0 || r.left >= Math.max(root.scrollWidth, innerWidth);
          if (gone && r.width > 0 && r.height > 0) {
            flagged.push(el);
            found.push({
              index: null,
              selector: ps.selectorOf(el),
              message: 'Content is moved off the page by a transform at rest',
            });
          }
        }
      }
      return found;
    },
    { maxCandidates: MAX_CANDIDATES },
  );

  const findings = [];
  for (const c of candidates) {
    if (c.index === null || !(await revealedByHoverOrFocus(page, c.index))) {
      findings.push({ selector: c.selector, message: c.message });
    }
  }
  await page.mouse.move(0, 0);
  await page.evaluate(() => {
    document.activeElement?.blur();
    window.scrollTo(0, 0);
  });
  return findings;
}

// Moves the pointer onto the element and its nearest ancestors, then focus into them,
// and reports whether the element ever becomes visible.
async function revealedByHoverOrFocus(page, index) {
  const probe = async () =>
    page.evaluate(async (i) => {
      const el = document.querySelector(`[data-ps-candidate="${i}"]`);
      const animations = document.getAnimations().filter((a) => Number.isFinite(a.effect?.getComputedTiming().endTime));
      await Promise.race([
        Promise.all(animations.map((a) => a.finished.catch(() => {}))),
        new Promise((done) => setTimeout(done, 1500)),
      ]);
      let opacity = 1;
      for (let e = el; e; e = e.parentElement) opacity *= Number(getComputedStyle(e).opacity);
      return opacity > 0.5;
    }, index);
  for (let level = 0; level <= LEVELS; level++) {
    const spot = await page.evaluate(
      ({ i, level }) => {
        let target = document.querySelector(`[data-ps-candidate="${i}"]`);
        for (let n = 0; n < level && target; n++) target = target.parentElement;
        if (!target || target === document.body || target === document.documentElement) return null;
        target.scrollIntoView({ block: 'center', inline: 'center' });
        const r = target.getBoundingClientRect();
        const focusable = target.querySelector('a[href], button, input, select, textarea, [tabindex]');
        return { x: r.left + r.width / 2, y: r.top + r.height / 2, focusable: !!focusable };
      },
      { i: index, level },
    );
    if (!spot) break;
    await page.mouse.move(spot.x, spot.y);
    if (await probe()) return true;
    if (spot.focusable) {
      await page.evaluate(
        ({ i, level }) => {
          let target = document.querySelector(`[data-ps-candidate="${i}"]`);
          for (let n = 0; n < level && target; n++) target = target.parentElement;
          target?.querySelector('a[href], button, input, select, textarea, [tabindex]')?.focus();
        },
        { i: index, level },
      );
      if (await probe()) return true;
      await page.evaluate(() => document.activeElement?.blur());
    }
  }
  await page.mouse.move(0, 0);
  return false;
}
