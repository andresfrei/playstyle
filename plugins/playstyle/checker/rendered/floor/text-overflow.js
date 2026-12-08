// floor/text-overflow: no text clipped by its container or covered by another element.
//
// The checker backs a blocking hook, so each case below flags only what can be decided
// reliably; anything unsure is left alone.
//
// Clipped. A text node's box sticks out of the container that clips it by more than
// 2 px, while part of the text is still showing (text wholly outside is a slider or a
// hidden panel, not a cut). Two kinds are flagged:
//  - sideways: a single line of text, clipped by its own block (the nearest block around
//    the text). A card or slider that clips from further up is not looked at.
//  - downwards or upwards: text clipped by a box that has no max-height, no mask and no
//    "show more" control beside it. A max-height box is a clamp that opens. The line
//    boxes count, not the font's box: a tight line-height is allowed its overhang.
// Never flagged: text-overflow ellipsis and line clamps, collapsed boxes (under 2 px),
// carousels and scrollers (a role or aria-roledescription of carousel or slide, a
// listbox, a menu or a tablist, scroll-snap).
//
// Covered. Each line box of the text is probed at its centre with elementsFromPoint. A
// hit in front of the text counts only when it is not inside the text's own block, is
// not inside a fixed or sticky element (a bar the page scrolls under), a dialog or a
// popover, and paints something there: an image, a background that covers, or text of
// its own at that point. A transparent overlay, such as a stretched link, does not count.
// At most 400 line boxes are probed.
export const id = 'floor/text-overflow';

const MAX_PROBES = 400;

export async function check(page) {
  return page.evaluate((maxProbes) => {
    const ps = window.__playstyle;
    const found = [];
    const reported = new Set();
    const report = (el, message) => {
      if (reported.has(el)) return;
      reported.add(el);
      found.push({ selector: ps.selectorOf(el), message });
    };
    const nodes = ps.textNodes(document.body);
    const range = document.createRange();

    const blockOf = (el) => {
      for (let e = el; e && e !== document.body; e = e.parentElement) {
        if (getComputedStyle(e).display !== 'inline') return e;
      }
      return document.body;
    };
    const SLIDER =
      '[aria-roledescription*="carousel" i], [aria-roledescription*="slide" i], [role="listbox"], [role="menu"], [role="tablist"]';
    const MORE = /\b(show|read|see|view|load)\s+(more|all|full)|\bmore\b|\bexpand\b|ver\s+m[aá]s|leer\s+m[aá]s|mostrar\s+m[aá]s|\bm[aá]s\b/i;
    const hasMoreControl = (box) => {
      for (const scope of [box, box.parentElement]) {
        if (!scope) continue;
        for (const c of scope.querySelectorAll('button, a, [role="button"], summary')) {
          if (MORE.test(c.textContent) || MORE.test(c.getAttribute('aria-label') || '')) return true;
        }
      }
      return false;
    };

    for (const { node, el } of nodes) {
      range.selectNodeContents(node);
      const rects = [...range.getClientRects()].filter((r) => r.width > 0 && r.height > 0);
      if (rects.length === 0) continue;
      const t = range.getBoundingClientRect();
      const block = blockOf(el);
      for (let p = el; p && p !== document.documentElement; p = p.parentElement) {
        const cs = getComputedStyle(p);
        const clipsX = cs.overflowX === 'hidden' || cs.overflowX === 'clip';
        const clipsY = cs.overflowY === 'hidden' || cs.overflowY === 'clip';
        if (!clipsX && !clipsY) continue;
        if (p === document.body) continue; // the page edge is the no-sideways-scroll rule
        if (cs.textOverflow.includes('ellipsis') || cs.webkitLineClamp !== 'none') continue;
        if (p.closest(SLIDER) || cs.scrollSnapType !== 'none') continue;
        const b = p.getBoundingClientRect();
        if (b.width < 2 || b.height < 2) continue;
        const showing = t.right > b.left && t.left < b.right && t.bottom > b.top && t.top < b.bottom;
        if (!showing) continue;
        const left = clipsX && t.left < b.left - 2;
        const right = clipsX && t.right > b.right + 2;
        // The box of the text is the font's (about 1.2 times its size); the box of the
        // line is the line-height. When the line is tighter than the font, the text box
        // sticks out of a container that fits the lines exactly, and nothing is cut.
        const size = parseFloat(getComputedStyle(el).fontSize);
        const lineHeight = parseFloat(getComputedStyle(el).lineHeight);
        const slack = Math.max(2, ((size * 1.2 - (Number.isNaN(lineHeight) ? size * 1.2 : lineHeight)) / 2) + 1);
        const top = clipsY && t.top < b.top - slack;
        const bottom = clipsY && t.bottom > b.bottom + slack;
        const sideways = (left || right) && rects.length === 1 && p === block;
        const vertical =
          (top || bottom) &&
          cs.maxHeight === 'none' &&
          cs.maskImage === 'none' &&
          cs.webkitMaskImage === 'none' &&
          !hasMoreControl(p);
        if (sideways || vertical) {
          const sides = [sideways && left && 'left', sideways && right && 'right', vertical && top && 'top', vertical && bottom && 'bottom'].filter(Boolean);
          report(el, `Text is cut off on the ${sides.join(' and ')} by ${ps.selectorOf(p)}`);
          break;
        }
      }
    }

    const inShell = (e) => {
      for (let n = e; n && n !== document.body; n = n.parentElement) {
        const position = getComputedStyle(n).position;
        if (position === 'fixed' || position === 'sticky') return true;
        if (n.matches('dialog, [role="dialog"], [role="alertdialog"], [aria-modal="true"], [popover]')) return true;
      }
      return false;
    };
    // Does `front` paint something at (x, y)? Its own box must hold the point, so that a
    // pseudo-element overlay (a stretched link) is not mistaken for its owner's paint.
    const paintsAt = (front, x, y) => {
      const cs = getComputedStyle(front);
      if (Number(cs.opacity) < 0.5) return false;
      const box = front.getBoundingClientRect();
      const inside = x >= box.left - 0.5 && x <= box.right + 0.5 && y >= box.top - 0.5 && y <= box.bottom + 0.5;
      if (!inside) return false;
      if (/^(img|video|canvas|svg|iframe)$/.test(front.localName)) return true;
      if (cs.backgroundImage !== 'none') return true;
      if (ps.parseColor(cs.backgroundColor)[3] >= 0.9) return true;
      for (const child of front.childNodes) {
        if (child.nodeType !== 3 || !/\S/.test(child.nodeValue)) continue;
        const r = document.createRange();
        r.selectNodeContents(child);
        if ([...r.getClientRects()].some((q) => x >= q.left && x <= q.right && y >= q.top && y <= q.bottom)) return true;
      }
      return false;
    };

    let probes = 0;
    for (const { node, el } of nodes) {
      if (probes >= maxProbes) break;
      if (reported.has(el)) continue;
      if (getComputedStyle(el).pointerEvents === 'none') continue;
      range.selectNodeContents(node);
      let rects = [...range.getClientRects()].filter((r) => r.width > 0 && r.height > 0);
      if (rects.length === 0) continue;
      if (rects.every((r) => r.bottom < 0 || r.top > innerHeight)) {
        el.scrollIntoView({ block: 'center', inline: 'nearest' });
        rects = [...range.getClientRects()].filter((r) => r.width > 0 && r.height > 0);
      }
      const block = blockOf(el);
      for (const r of rects) {
        const x = r.left + r.width / 2;
        const y = r.top + r.height / 2;
        if (x < 0 || y < 0 || x > innerWidth || y > innerHeight) continue;
        probes++;
        const stack = document.elementsFromPoint(x, y);
        const at = stack.indexOf(el);
        if (at === -1) continue; // not reachable at this point: cannot tell
        const covering = stack
          .slice(0, at)
          .find((f) => !el.contains(f) && !block.contains(f) && !inShell(f) && paintsAt(f, x, y));
        if (covering) {
          report(el, `Text is covered by ${ps.selectorOf(covering)}`);
          break;
        }
      }
    }
    window.scrollTo(0, 0);
    return found;
  }, MAX_PROBES);
}
