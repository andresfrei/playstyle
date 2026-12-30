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
//
// Edge of a graphic piece. On a piece, the letters of a text that cross 0..width or
// 0..height by more than 1 px as seen are cut, and a text wholly outside is seen by nobody;
// overflow hidden on the body or on a wrapper changes neither. The ink is what counts, measured
// with a canvas, word by word: not the line box, the font box or a space at the end. A box inside
// the piece that cuts the text first is left to "Clipped". Decoration (`aria-hidden`) passes when
// every word of it is said by the rest of the piece, case and accents apart.
// Known limits: skewed or unevenly scaled text is measured roughly; the overhang of italics to the
// sides, text-shadow and clip-path are not seen; letters along a path or turned one by one are
// measured as if straight; a word the rest of the piece writes letter by letter does not count.
export const id = 'floor/text-overflow';

const MAX_PROBES = 400;

export async function check(page, ctx) {
  return page.evaluate(({ maxProbes, piece }) => {
    const ps = window.__playstyle;
    const found = [];
    const reported = new Set();
    const report = (el, message) => {
      if (reported.has(el)) return;
      reported.add(el);
      found.push({ selector: ps.selectorOf(el), message });
    };
    // How far past an edge of the piece still counts as on it: 1 px as seen.
    const tolerance = piece ? 1 / piece.scale : 0;
    // Another rule may have scrolled a box that hides its overflow, and nobody scrolls a piece.
    if (piece) {
      for (const e of document.querySelectorAll('*')) {
        if (e.scrollTop || e.scrollLeft) e.scrollTo({ left: 0, top: 0, behavior: 'instant' });
      }
    }
    const nodes = ps.textNodes(document.body);
    const range = document.createRange();
    const canvas = document.createElement('canvas').getContext('2d');

    // How far the text of an element is turned, in radians.
    const angleOf = (el) => {
      const cs = getComputedStyle(el);
      let angle = 0;
      if (/^(vertical|sideways-rl)/.test(cs.writingMode)) angle += Math.PI / 2;
      if (cs.writingMode === 'sideways-lr') angle -= Math.PI / 2;
      let e = el;
      for (; e && !(e instanceof SVGGraphicsElement); e = ps.parentOf(e)) {
        const s = getComputedStyle(e);
        if (s.display === 'inline' || s.display === 'contents') continue;
        if (s.transform !== 'none') {
          const m = new DOMMatrix(s.transform);
          angle += Math.atan2(m.b, m.a);
        }
        if (s.rotate !== 'none') angle += (parseFloat(s.rotate.split(' ').at(-1)) * Math.PI) / 180;
      }
      const m = e?.getScreenCTM();
      return m ? angle + Math.atan2(m.b, m.a) : angle;
    };

    // The box of the letters of one word, from the box the browser gives for it.
    const inkOf = (el, word, r, angle) => {
      const cs = getComputedStyle(el);
      canvas.font = `${cs.fontStyle} ${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
      if (cs.textTransform === 'uppercase') word = word.toUpperCase();
      else if (cs.textTransform === 'lowercase') word = word.toLowerCase();
      else if (cs.textTransform === 'capitalize') word = word.replace(/\p{L}/u, (c) => c.toUpperCase());
      const m = canvas.measureText(word);
      const font = m.fontBoundingBoxAscent + m.fontBoundingBoxDescent;
      const cos = Math.cos(angle);
      const sin = Math.sin(angle);
      // w and h are the box before it was turned; k, drawn px for each px of the font.
      let w = r.width;
      let h = r.height;
      let k = h / font;
      if (Math.abs(sin) >= 0.01) {
        k = ps.drawnScale(el);
        h = font * k;
        w =
          Math.abs(cos) > Math.abs(sin)
            ? (r.width - h * Math.abs(sin)) / Math.abs(cos)
            : (r.height - h * Math.abs(cos)) / Math.abs(sin);
      }
      const spacing = parseFloat(cs.letterSpacing) || 0;
      const x0 = -w / 2 + Math.max(0, -m.actualBoundingBoxLeft) * k;
      const x1 = w / 2 - (Math.max(0, m.width - m.actualBoundingBoxRight) + spacing) * k;
      const baseline = -h / 2 + m.fontBoundingBoxAscent * k;
      const y0 = baseline - m.actualBoundingBoxAscent * k;
      const y1 = baseline + m.actualBoundingBoxDescent * k;
      if (!(x1 > x0 && y1 > y0)) return null;
      const corners = [[x0, y0], [x1, y0], [x0, y1], [x1, y1]];
      const xs = corners.map(([x, y]) => r.left + r.width / 2 + x * cos - y * sin);
      const ys = corners.map(([x, y]) => r.top + r.height / 2 + x * sin + y * cos);
      return { left: Math.min(...xs), right: Math.max(...xs), top: Math.min(...ys), bottom: Math.max(...ys) };
    };

    // What the boxes inside the piece leave of the ink. A side of a box at the edge of the
    // piece or past it cuts nothing that the piece does not cut.
    const insideBoxes = (el, ink) => {
      const box = { ...ink };
      for (let p = el; p && p !== document.body && p !== document.documentElement; p = ps.parentOf(p)) {
        const cs = getComputedStyle(p);
        const clipsX = cs.overflowX !== 'visible';
        const clipsY = cs.overflowY !== 'visible';
        if ((!clipsX && !clipsY) || cs.display === 'contents' || cs.display === 'inline') continue;
        const b = p.getBoundingClientRect();
        const ellipsis = cs.textOverflow.includes('ellipsis') || cs.webkitLineClamp !== 'none';
        if (clipsX && (ellipsis || b.left > tolerance)) box.left = Math.max(box.left, b.left);
        if (clipsX && (ellipsis || b.right < piece.width - tolerance)) box.right = Math.min(box.right, b.right);
        if (clipsY && (ellipsis || b.top > tolerance)) box.top = Math.max(box.top, b.top);
        if (clipsY && (ellipsis || b.bottom < piece.height - tolerance)) box.bottom = Math.min(box.bottom, b.bottom);
      }
      return box;
    };

    const wordsOf = (text) =>
      text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];

    const checkEdges = () => {
      const said = new Set(ps.spokenText().flatMap(({ node }) => wordsOf(node.nodeValue)));
      for (const { node, el } of nodes) {
        if (reported.has(el) || ps.opacityOf(el) === 0) continue;
        const angle = angleOf(el);
        const past = new Set();
        let words = 0;
        let outside = 0;
        for (const found of node.nodeValue.matchAll(/\S+/g)) {
          range.setStart(node, found.index);
          range.setEnd(node, found.index + found[0].length);
          for (const r of range.getClientRects()) {
            if (r.width <= 0 || r.height <= 0) continue;
            const ink = inkOf(el, found[0], r, angle);
            if (!ink) continue;
            const box = insideBoxes(el, ink);
            if (box.right <= box.left || box.bottom <= box.top) continue; // hidden by a box inside
            words++;
            if (box.right <= 0 || box.left >= piece.width || box.bottom <= 0 || box.top >= piece.height) outside++;
            if (box.left < -tolerance) past.add('left');
            if (box.right > piece.width + tolerance) past.add('right');
            if (box.top < -tolerance) past.add('top');
            if (box.bottom > piece.height + tolerance) past.add('bottom');
          }
        }
        if (past.size === 0) continue;
        const sides = ['left', 'right', 'top', 'bottom'].filter((side) => past.has(side)).join(' and ');
        const gone = outside === words;
        const decoration = el.closest('[aria-hidden="true"], [hidden], [inert]');
        if (!decoration) {
          report(
            el,
            gone
              ? `Text is outside the piece, past the ${sides} edge: nobody sees it`
              : `Text is cut off by the ${sides} edge of the piece`,
          );
          continue;
        }
        // Said word by word, or as the whole decoration reads when its letters are apart.
        const unsaid = wordsOf(node.nodeValue).filter((word) => !said.has(word));
        const whole = wordsOf(decoration.textContent);
        if (unsaid.length === 0 || whole.every((word) => said.has(word))) continue;
        report(
          el,
          `Decoration ${gone ? 'outside the piece' : `cut by the ${sides} edge of the piece`} says "${unsaid.join(' ')}", which the piece says nowhere else: say it in the piece, or draw it whole`,
        );
      }
    };
    if (piece) checkEdges();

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
        // On a piece, a side of the box at the edge of the piece is judged by the ink, above.
        const left = clipsX && t.left < b.left - 2 && (!piece || b.left > tolerance);
        const right = clipsX && t.right > b.right + 2 && (!piece || b.right < piece.width - tolerance);
        // The box of the text is the font's (about 1.2 times its size); the box of the
        // line is the line-height. When the line is tighter than the font, the text box
        // sticks out of a container that fits the lines exactly, and nothing is cut.
        const size = parseFloat(getComputedStyle(el).fontSize);
        const lineHeight = parseFloat(getComputedStyle(el).lineHeight);
        const slack = Math.max(2, ((size * 1.2 - (Number.isNaN(lineHeight) ? size * 1.2 : lineHeight)) / 2) + 1);
        const top = clipsY && t.top < b.top - slack && (!piece || b.top > tolerance);
        const bottom = clipsY && t.bottom > b.bottom + slack && (!piece || b.bottom < piece.height - tolerance);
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
  }, { maxProbes: MAX_PROBES, piece: ctx?.piece ?? null });
}
