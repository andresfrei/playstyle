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
// the piece that cuts the text first is left to "Clipped". An ornament (dom.js) passes; other
// decoration (`aria-hidden`) is reported with the words the piece says nowhere else.
//
// On a piece, "Clipped" judges by the ink too, follows the boxes that do clip (a box that is not
// positioned lets its absolute children out) and looks at every one of them, on every side.
// "Covered" is judged word by word, a <text> of an SVG being its block: what a probe finds over a
// word is reported only when pixels show it, shot with the letters black and then white (see
// `judge`). So an empty drawing, a frame or a grain hides nothing, and letters of the colour of
// their ground are left to floor/contrast.
// Known limits: skewed or unevenly scaled text is measured roughly; the overhang of italics to the
// sides, text-shadow and clip-path are not seen; letters along a path or turned one by one are
// measured as if straight, and text along a path is not looked at for covers; a cover over the top
// or bottom of the letters only, or over less than a third of a word, passes; so do letters over
// letters, blended text, and a cover that no probe (21 to a word) or `paintsAt` meets; the text of
// ::before and ::after is not seen.
export const id = 'floor/text-overflow';

const MAX_PROBES = 400;

// Writes one colour on the letters of the candidates of a shot, keeping what was there.
function paint({ indexes, colour }) {
  const ps = window.__playstyle;
  const elements = new Set(indexes.flatMap((i) => [ps.covered[i].el, ...ps.covered[i].el.querySelectorAll('*')]));
  ps.painted ??= [...elements].map((e) => {
    const cs = getComputedStyle(e);
    return {
      e,
      style: e.getAttribute('style'),
      clipped: cs.backgroundClip === 'text',
      stroked: e instanceof SVGElement && cs.stroke !== 'none',
    };
  });
  for (const { e, clipped, stroked } of ps.painted) {
    const set = (name, value) => e.style.setProperty(name, value, 'important');
    if (clipped) set('background-image', 'none');
    set('transition', 'none');
    set('text-shadow', 'none');
    set('text-decoration-color', 'transparent');
    set('-webkit-text-fill-color', colour);
    set('-webkit-text-stroke-color', colour);
    if (e instanceof SVGElement) set('fill', colour);
    if (stroked) set('stroke', colour);
  }
}

function unpaint() {
  const ps = window.__playstyle;
  for (const { e, style } of ps.painted ?? []) {
    // Writing it first: Chromium can leave style="" when it removes one set from a script.
    e.setAttribute('style', style ?? '');
    if (style === null) e.removeAttribute('style');
  }
  ps.painted = null;
}

// Where the shot with black letters and the one with white ones differ, a letter is seen. A word is
// covered when nothing changes in its ink box, or in one stretch of it, along the reading, of a
// third of its width and wider than the space between two letters. A grain, a frame line or a
// see-through picture leaves a difference all along.
async function judge({ black, white, indexes, clip }) {
  const pixels = async (base64) => {
    const bytes = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
    const bitmap = await createImageBitmap(new Blob([bytes], { type: 'image/png' }));
    const context = new OffscreenCanvas(bitmap.width, bitmap.height).getContext('2d', { willReadFrequently: true });
    context.drawImage(bitmap, 0, 0);
    return context.getImageData(0, 0, bitmap.width, bitmap.height);
  };
  const [a, b] = await Promise.all([pixels(black), pixels(white)]);
  // More than the noise of the edges: 8 levels of 255.
  const changes = (x, y) => {
    const p = (y * a.width + x) * 4;
    return [0, 1, 2].some((c) => Math.abs(a.data[p + c] - b.data[p + c]) > 8);
  };
  return indexes.flatMap((index) => {
    const { box, downwards, gap } = window.__playstyle.covered[index];
    const [x0, x1] = [box.left - clip.x, box.right - clip.x];
    const [y0, y1] = [box.top - clip.y, box.bottom - clip.y];
    const [from, to] = downwards ? [y0, y1] : [x0, x1];
    const [start, end] = downwards ? [x0, x1] : [y0, y1];
    let run = 0;
    let longest = 0;
    for (let i = from; i < to; i++) {
      let seen = false;
      for (let j = start; j < end && !seen; j++) seen = downwards ? changes(j, i) : changes(i, j);
      run = seen ? 0 : run + 1;
      longest = Math.max(longest, run);
    }
    const whole = longest === to - from;
    return whole || longest >= Math.max((to - from) / 3, gap) ? [{ index, whole }] : [];
  });
}

// The candidates of "Covered" on a piece, confirmed by two screenshots for each group of them.
async function confirm(page, shots) {
  const hidden = [];
  for (const indexes of shots) {
    const clip = await page.evaluate((all) => {
      const boxes = all.map((i) => window.__playstyle.covered[i].box);
      const x = Math.min(...boxes.map((r) => r.left));
      const y = Math.min(...boxes.map((r) => r.top));
      const width = Math.max(...boxes.map((r) => r.right)) - x;
      return { x, y, width, height: Math.max(...boxes.map((r) => r.bottom)) - y };
    }, indexes);
    const pictures = [];
    try {
      for (const colour of ['#000', '#fff']) {
        await page.evaluate(paint, { indexes, colour });
        pictures.push((await page.screenshot({ clip, animations: 'disabled' })).toString('base64'));
      }
    } finally {
      await page.evaluate(unpaint);
    }
    const [black, white] = pictures;
    hidden.push(...(await page.evaluate(judge, { black, white, indexes, clip })));
  }
  const words = await page.evaluate(
    (all) =>
      all.map(({ index, whole }) => {
        const { el, word, selector, by } = window.__playstyle.covered[index];
        return { key: window.__playstyle.covered.findIndex((c) => c.el === el), word, selector, by, whole };
      }),
    hidden.sort((a, b) => a.index - b.index),
  );
  // One finding for each element: its first covered word.
  return words
    .filter((w, i) => words.findIndex((other) => other.key === w.key) === i)
    .map(({ word, selector, by, whole }) => ({
      selector,
      message: `Text is covered by ${by}: ${whole ? '' : 'part of '}"${word}" cannot be seen`,
    }));
}

export async function check(page, ctx) {
  const { found, shots } = await page.evaluate(({ maxProbes, piece }) => {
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
    // Each is put back at the end.
    const scrolled = [];
    if (piece) {
      for (const e of document.querySelectorAll('*')) {
        if (!e.scrollTop && !e.scrollLeft) continue;
        scrolled.push([e, e.scrollLeft, e.scrollTop]);
        e.scrollTo({ left: 0, top: 0, behavior: 'instant' });
      }
    }
    const covered = []; // { el, selector, message, clip }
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

    // The element and the boxes around it that can clip it: its containing blocks. An absolute or
    // fixed box gets out of the boxes that do not hold it.
    const boxesAround = (el) => {
      const chain = [];
      let out = null;
      for (let p = el; p && p !== document.documentElement; p = ps.parentOf(p)) {
        const cs = getComputedStyle(p);
        const holds =
          [cs.transform, cs.translate, cs.rotate, cs.scale, cs.filter, cs.perspective].some((v) => v !== 'none') ||
          /paint|layout|strict|content/.test(cs.contain);
        if (out && !holds && !(out === 'absolute' && cs.position !== 'static')) continue;
        chain.push(p);
        out = cs.position === 'absolute' || cs.position === 'fixed' ? cs.position : null;
      }
      return chain;
    };

    // The ink of all the words of a text node. Null when it has none.
    const inkOfNode = (node, el) => {
      const angle = angleOf(el);
      let all = null;
      for (const word of node.nodeValue.matchAll(/\S+/g)) {
        range.setStart(node, word.index);
        range.setEnd(node, word.index + word[0].length);
        for (const r of range.getClientRects()) {
          const ink = r.width > 0 && r.height > 0 && inkOf(el, word[0], r, angle);
          if (!ink) continue;
          all ??= { ...ink };
          all.left = Math.min(all.left, ink.left);
          all.right = Math.max(all.right, ink.right);
          all.top = Math.min(all.top, ink.top);
          all.bottom = Math.max(all.bottom, ink.bottom);
        }
      }
      return all;
    };

    const truncates = (cs) => cs.textOverflow.includes('ellipsis') || cs.webkitLineClamp !== 'none';

    // What the boxes inside the piece leave of the ink. A side of a box at the edge of the
    // piece or past it cuts nothing that the piece does not cut.
    const insideBoxes = (el, ink) => {
      const box = { ...ink };
      for (const p of boxesAround(el)) {
        if (p === document.body) continue;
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

    const checkEdges = () => {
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
        if (past.size === 0 || ps.isOrnament(el)) continue;
        const sides = ['left', 'right', 'top', 'bottom'].filter((side) => past.has(side)).join(' and ');
        const gone = outside === words;
        if (!el.closest('[aria-hidden="true"]')) {
          report(
            el,
            gone
              ? `Text is outside the piece, past the ${sides} edge: nobody sees it`
              : `Text is cut off by the ${sides} edge of the piece`,
          );
          continue;
        }
        report(
          el,
          `Decoration ${gone ? 'outside the piece' : `cut by the ${sides} edge of the piece`} says "${ps.unsaidWords(el).join(' ')}", which the piece says nowhere else: say it in the piece, or draw it whole`,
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
      // On a piece, the letters and the boxes that do clip them.
      const t = piece ? inkOfNode(node, el) : range.getBoundingClientRect();
      if (!t) continue;
      const block = blockOf(el);
      let around = piece ? boxesAround(el) : [];
      if (!piece) for (let p = el; p && p !== document.documentElement; p = p.parentElement) around.push(p);
      for (const p of around) {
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
        const over = piece ? tolerance : 2;
        const left = clipsX && t.left < b.left - over && (!piece || b.left > tolerance);
        const right = clipsX && t.right > b.right + over && (!piece || b.right < piece.width - tolerance);
        // The box of the text is the font's (about 1.2 times its size); the box of the
        // line is the line-height. When the line is tighter than the font, the text box
        // sticks out of a container that fits the lines exactly, and nothing is cut.
        const size = parseFloat(getComputedStyle(el).fontSize);
        const lineHeight = parseFloat(getComputedStyle(el).lineHeight);
        const slack = piece
          ? tolerance
          : Math.max(2, ((size * 1.2 - (Number.isNaN(lineHeight) ? size * 1.2 : lineHeight)) / 2) + 1);
        const top = clipsY && t.top < b.top - slack && (!piece || b.top > tolerance);
        const bottom = clipsY && t.bottom > b.bottom + slack && (!piece || b.bottom < piece.height - tolerance);
        const sideways = (left || right) && (!!piece || (rects.length === 1 && p === block));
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

    // On a piece, each word is probed across its ink. A hit is only a candidate: pixels decide.
    const probeWords = () => {
      // Nothing is used on a piece, so what takes no pointer is found too.
      const hittable = document.createElement('style');
      hittable.textContent = '*, *::before, *::after { pointer-events: auto !important; }';
      document.head.append(hittable);
      let words = 0;
      for (const { node, el } of nodes) {
        if (words >= maxProbes) break;
        if (reported.has(el) || ps.opacityOf(el) === 0 || el.closest('textPath')) continue;
        // Words that are not painted for another reason: cut short by an ellipsis or a clamp,
        // or blended into their ground.
        if (boxesAround(el).some((p) => truncates(getComputedStyle(p)))) continue;
        let blended = false;
        for (let e = el; e; e = ps.parentOf(e)) blended ||= getComputedStyle(e).mixBlendMode !== 'normal';
        if (blended) continue;
        const block = el instanceof SVGElement ? (el.closest('text') ?? el) : blockOf(el);
        const angle = angleOf(el);
        const cs = getComputedStyle(el);
        // What a stretch with no ink can be inside a word: the space between two letters.
        const gap = (0.3 * parseFloat(cs.fontSize) + (parseFloat(cs.letterSpacing) || 0)) * ps.drawnScale(el);
        // Emoji keep their colours whatever the letters take, so they are left out.
        for (const word of node.nodeValue.matchAll(/(?:(?!\p{Extended_Pictographic})\S)+/gu)) {
          if (!/[\p{L}\p{N}]/u.test(word[0])) continue;
          range.setStart(node, word.index);
          range.setEnd(node, word.index + word[0].length);
          for (const r of range.getClientRects()) {
            const ink = r.width > 0 && r.height > 0 && inkOf(el, word[0], r, angle);
            if (!ink) continue;
            const inside = insideBoxes(el, ink);
            const left = Math.max(0, Math.ceil(inside.left));
            const top = Math.max(0, Math.ceil(inside.top));
            const right = Math.min(innerWidth, Math.floor(inside.right));
            const bottom = Math.min(innerHeight, Math.floor(inside.bottom));
            if (right - left < 2 || bottom - top < 2) continue;
            words++;
            let cover = null;
            for (const down of [0.5, 0.25, 0.75]) {
              for (const along of [0.05, 0.2, 0.35, 0.5, 0.65, 0.8, 0.95]) {
                const x = left + (right - left) * along;
                const y = top + (bottom - top) * down;
                const stack = document.elementsFromPoint(x, y);
                const at = stack.indexOf(el);
                cover ??= stack
                  .slice(0, Math.max(0, at))
                  .find(
                    (f) =>
                      !el.contains(f) &&
                      !block.contains(f) &&
                      (paintsAt(f, x, y) || (f instanceof SVGGeometryElement && getComputedStyle(f).fill !== 'none')),
                  );
              }
            }
            if (!cover) continue;
            covered.push({
              el,
              cover,
              word: word[0],
              box: { left, top, right, bottom },
              downwards: Math.abs(Math.sin(angle)) > Math.abs(Math.cos(angle)),
              gap,
              selector: ps.selectorOf(el),
              by: ps.selectorOf(cover),
            });
          }
        }
      }
      hittable.remove();
    };
    if (piece) probeWords();

    let probes = 0;
    for (const { node, el } of piece ? [] : nodes) {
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
    // Words that are shot together: none is over or under another of the same shot, or
    // recolouring it would pass for seeing through it.
    const shots = [];
    const over = (a, b) => a.cover === b.el || a.cover.contains(b.el) || b.el.contains(a.cover);
    covered.forEach((item, index) => {
      const shot = shots.find((all) => all.every((i) => !over(item, covered[i]) && !over(covered[i], item)));
      if (shot) shot.push(index);
      else shots.push([index]);
    });
    ps.covered = covered;
    ps.scrolled = scrolled;
    return { found, shots };
  }, { maxProbes: MAX_PROBES, piece: ctx?.piece ?? null });
  if (!ctx?.piece) return found;
  const hiddenWords = await confirm(page, shots);
  // Each box is put back once the shots are taken.
  await page.evaluate(() => {
    for (const [e, left, top] of window.__playstyle.scrolled) e.scrollTo({ left, top, behavior: 'instant' });
  });
  return [...found, ...hiddenWords];
}
