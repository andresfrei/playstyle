// floor/tap-target: touch targets at least 44 px, hit area included.
// Applies at the phone width only: the smallest width of the run (390 by default).
// Links inside a line
// of text are exempt. A checkbox or radio counts with its label. A target whose box is
// smaller than 44 px still passes when probing the points 22 px from its centre
// reaches it (padding, or a ::before or ::after that grows the hit area).
export const id = 'floor/tap-target';

export function appliesAt({ width, widths }) {
  return width === Math.min(...widths);
}

export async function check(page) {
  return page.evaluate(() => {
    const MIN = 44;
    const ps = window.__playstyle;
    const SELECTOR = [
      'a[href]',
      'button',
      'input:not([type="hidden"])',
      'select',
      'textarea',
      'summary',
      '[role="button"]',
      '[role="link"]',
      '[role="tab"]',
      '[role="menuitem"]',
      '[role="checkbox"]',
      '[role="radio"]',
      '[role="switch"]',
      '[tabindex]:not([tabindex="-1"])',
    ].join(',');
    const found = [];
    for (const el of document.querySelectorAll(SELECTOR)) {
      if (!ps.isRendered(el) || ps.isSrOnly(el) || ps.isInert(el)) continue;
      if (el.matches('[disabled], [aria-disabled="true"]')) continue;
      const cs = getComputedStyle(el);
      if (cs.pointerEvents === 'none') continue;
      if (el.localName === 'a' && cs.display === 'inline') {
        const own = el.textContent.trim().length;
        const around = el.parentElement ? el.parentElement.textContent.trim().length : own;
        if (around > own) continue;
      }
      let box = el.getBoundingClientRect();
      const labels = el.labels ? [...el.labels] : [];
      for (const label of labels) {
        const r = label.getBoundingClientRect();
        if (r.width * r.height > 0) {
          box = {
            left: Math.min(box.left, r.left),
            right: Math.max(box.right, r.right),
            top: Math.min(box.top, r.top),
            bottom: Math.max(box.bottom, r.bottom),
          };
          box.width = box.right - box.left;
          box.height = box.bottom - box.top;
        }
      }
      if (box.width >= MIN - 0.5 && box.height >= MIN - 0.5) continue;
      // Probe the hit area around the centre.
      el.scrollIntoView({ block: 'center', inline: 'center' });
      const r = el.getBoundingClientRect();
      const cx = r.left + r.width / 2;
      const cy = r.top + r.height / 2;
      const owns = (hit) => hit && (el.contains(hit) || labels.some((l) => l.contains(hit)));
      const half = MIN / 2 - 0.5;
      const reaches =
        owns(document.elementFromPoint(cx - half, cy)) &&
        owns(document.elementFromPoint(cx + half, cy)) &&
        owns(document.elementFromPoint(cx, cy - half)) &&
        owns(document.elementFromPoint(cx, cy + half));
      if (reaches) continue;
      found.push({
        selector: ps.selectorOf(el),
        message: `Touch target is ${Math.round(box.width)} x ${Math.round(box.height)} px, below ${MIN} x ${MIN} px`,
      });
    }
    window.scrollTo(0, 0);
    return found;
  });
}
