// floor/text-overflow: no text clipped by its container or covered by another element.
// Clipped: a text node's box sticks out of an ancestor that clips its overflow
// (hidden or clip) by more than 2 px. Deliberate truncation (text-overflow: ellipsis or
// a line clamp) and collapsed or empty boxes (accordions at height 0) are exempt.
// Covered: the point at the centre of the text hits an element that is not part of it
// and that paints something opaque (a background, an image, or text of its own).
// At most 400 text nodes are probed for cover, to keep the check fast.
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

    const isTruncation = (cs) =>
      cs.textOverflow === 'ellipsis' ||
      cs.webkitLineClamp !== 'none' ||
      cs.textOverflow.includes('ellipsis');

    for (const { node, el } of nodes) {
      range.selectNodeContents(node);
      const t = range.getBoundingClientRect();
      if (t.width === 0 || t.height === 0) continue;
      for (let p = el; p && p !== document.documentElement; p = p.parentElement) {
        const cs = getComputedStyle(p);
        const clipsX = cs.overflowX === 'hidden' || cs.overflowX === 'clip';
        const clipsY = cs.overflowY === 'hidden' || cs.overflowY === 'clip';
        if (!clipsX && !clipsY) continue;
        if (p === document.body) continue; // the page edge is the no-sideways-scroll rule
        if (isTruncation(cs)) continue;
        const b = p.getBoundingClientRect();
        if (b.width < 2 || b.height < 2) continue;
        const left = clipsX && t.left < b.left - 2;
        const right = clipsX && t.right > b.right + 2;
        const top = clipsY && t.top < b.top - 2;
        const bottom = clipsY && t.bottom > b.bottom + 2;
        if (left || right || top || bottom) {
          const sides = [left && 'left', right && 'right', top && 'top', bottom && 'bottom'].filter(Boolean);
          report(el, `Text is cut off on the ${sides.join(' and ')} by ${ps.selectorOf(p)}`);
          break;
        }
      }
    }

    const opaque = (hit, text) => {
      for (let e = hit; e && !e.contains(text) && e !== document.body; e = e.parentElement) {
        const cs = getComputedStyle(e);
        if (/^(img|video|canvas|svg|iframe)$/.test(e.localName)) return true;
        if (cs.backgroundImage !== 'none') return true;
        if (ps.parseColor(cs.backgroundColor)[3] >= 0.9 && Number(cs.opacity) > 0.5) return true;
        if ([...e.childNodes].some((n) => n.nodeType === 3 && /\S/.test(n.nodeValue))) return true;
      }
      return false;
    };
    let probes = 0;
    for (const { node, el } of nodes) {
      if (probes >= maxProbes) break;
      if (reported.has(el)) continue;
      if (getComputedStyle(el).pointerEvents === 'none') continue;
      range.selectNodeContents(node);
      let t = range.getBoundingClientRect();
      if (t.width === 0 || t.height === 0) continue;
      if (t.bottom < 0 || t.top > innerHeight) {
        el.scrollIntoView({ block: 'center', inline: 'nearest' });
        t = range.getBoundingClientRect();
      }
      const x = t.left + Math.min(t.width, 40) / 2;
      const y = t.top + Math.min(t.height, 40) / 2;
      if (x < 0 || y < 0 || x > innerWidth || y > innerHeight) continue;
      probes++;
      const hit = document.elementFromPoint(x, y);
      if (!hit || el.contains(hit) || hit.contains(el)) continue;
      if (opaque(hit, el)) report(el, `Text is covered by ${ps.selectorOf(hit)}`);
    }
    window.scrollTo(0, 0);
    return found;
  }, MAX_PROBES);
}
