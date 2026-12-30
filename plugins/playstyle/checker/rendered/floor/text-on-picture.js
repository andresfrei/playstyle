// floor/text-on-picture: text over a photo, a drawing or a gradient reaches 4.5:1, or 3:1 when it
// is large at its seen size, against what is painted behind it (rules-pieces.md of local-design).
//
// It takes the text for which `ps.backgroundBehind` gives no colour at some point of its lines;
// floor/contrast judges the rest. The piece is shot twice, with those letters black and white.
// Where the two differ there is a letter. Both say how much of each pixel the letters take, under
// whatever fades or veils them, so the colour they are painted with is read and not computed.
// Texts whose boxes meet are shot apart, so each letter is known to be of one text, and the letters
// of another are part of what is behind it.
//
// The letters are compared with what is painted close around them (2 to 3 px from their edge).
// That is what the eye has at the edge of a letter, and it settles:
// - a halo (a text-shadow, drop-shadow or filter) and an outline (a stroke of another colour)
//   count, since they are around the letter;
// - a shadow moved to one side counts only on that side;
// - a scrim counts, since it is there in both shots;
// - a stroke or a glow of nearly the colour of the letters is part of them: the stroke is painted
//   with them, and the glow (under 3:1 with them) is left out, so what is beyond it is judged.
// Outlined letters, with no fill, are judged by their stroke.
// A line is judged in pieces about three times as wide as tall, and the worst counts, so one word
// over a bright spot is not hidden by the rest.
//
// Left alone, and so passing in silence (known limits):
// - ornaments (decoration marked `aria-hidden` that says nothing new), and a logo marked
//   `data-logo` (WCAG asks neither);
// - letters with no single colour (gradient fill, background-clip: text) and emoji;
// - letters under mix-blend-mode, whose colour is not the one declared;
// - the text of ::before and ::after;
// - a shadow moved so far that it lies under the letters and not around them;
// - a glow of the letters' colour made by an SVG filter that paints its own colour is judged as a
//   halo, and may be reported.
import { seenSize } from '../../../pieces/formats.js';
import { installDecoder, shoot } from '../pixels.js';

export const id = 'floor/text-on-picture';
export const modes = ['piece'];

// The share of the pixels around the letters that has to reach the ratio, set with real photos
// and drawings: text a person reads had 0.74 or more in its worst piece, and text lost in them 0.69
// or less.
export const SHARE = 0.7;
// How far around a letter its ground is read, in px.
const REACH = 3;

// Finds the text to judge and the shots it needs, and keeps in the page what restores it. Gives the
// clip of each shot.
function collect({ reach }) {
  const ps = window.__playstyle;
  const state = (ps.onPicture = { style: document.createElement('style'), elements: [], groups: [], reach });
  // Where the page forbids this sheet, what each element is given below still holds.
  state.style.textContent =
    '*, *::before, *::after { pointer-events: auto !important; transition: none !important;' +
    ' animation-play-state: paused !important; }';
  document.head.append(state.style);

  const all = new Map();
  for (const { node, el } of ps.textNodes(document.body)) {
    if (!all.has(el)) all.set(el, []);
  }
  for (const { node, el } of ps.spokenText()) all.get(el)?.push(node);

  // The solid colour a paint of an element has, or null.
  const solid = (paint, opacity = 1) => {
    if (paint === 'none' || paint.includes('url(')) return null;
    const [r, g, b, a] = ps.parseColor(paint);
    return a * opacity > 0 ? [r, g, b, a * opacity] : null;
  };
  // The colour of the letters, and whether it is that of their stroke, since they have no fill.
  const inkOf = (el, cs) => {
    const fill = ps.textColor(el);
    if (fill && fill[3] > 0) return { color: fill, outline: false };
    const svg = el instanceof SVGElement;
    const empty = svg ? cs.fill === 'none' || fill?.[3] === 0 : fill?.[3] === 0;
    if (!empty || !(parseFloat(svg ? cs.strokeWidth : cs.webkitTextStrokeWidth) > 0)) return null;
    const color = svg ? solid(cs.stroke, Number(cs.strokeOpacity)) : solid(cs.webkitTextStrokeColor);
    return color && { color, outline: true };
  };

  const targets = [];
  for (const [el, nodes] of all) {
    if (nodes.length === 0 || el.closest('[data-logo], [disabled], [aria-disabled="true"]')) continue;
    const ink = inkOf(el, getComputedStyle(el));
    if (!ink || ps.opacityOf(el) === 0) continue;
    let blended = false;
    for (let e = el; e; e = ps.parentOf(e)) blended ||= getComputedStyle(e).mixBlendMode !== 'normal';
    if (blended) continue;
    const range = document.createRange();
    const lines = nodes.flatMap((node) => {
      range.selectNodeContents(node);
      return [...range.getClientRects()]
        .map((r) => ({
          left: Math.max(0, r.left),
          top: Math.max(0, r.top),
          right: Math.min(innerWidth, r.right),
          bottom: Math.min(innerHeight, r.bottom),
        }))
        .filter((r) => r.right - r.left >= 1 && r.bottom - r.top >= 1);
    });
    const unknown = lines.some((r) => {
      const height = r.bottom - r.top;
      const step = Math.max(4, height / 2);
      for (let x = r.left + 1; ; x += step) {
        const at = Math.min(x, r.right - 1);
        for (const share of [0.35, 0.65]) {
          if (!ps.backgroundBehind(el, at, r.top + height * share, true)) return true;
        }
        if (at >= r.right - 1) return false;
      }
    });
    if (unknown) targets.push({ el, lines, ...ink });
  }

  // Texts whose boxes meet go to different shots.
  const meet = (a, b) =>
    a.lines.some((p) =>
      b.lines.some(
        (q) =>
          p.left - reach < q.right + reach && q.left - reach < p.right + reach &&
          p.top - reach < q.bottom + reach && q.top - reach < p.bottom + reach,
      ),
    );
  for (const target of targets) {
    let group = state.groups.find((members) => !members.some((other) => meet(target, other)));
    if (!group) state.groups.push((group = []));
    group.push(target);
  }

  // The same list without the entries of the colour of the letters: a glow belongs to them.
  const list = (value) => value.split(/,(?![^(]*\))/).map((part) => part.trim());
  const colourIn = (part) => /[a-z-]+\([^()]*\)/.exec(part.replace(/^drop-shadow\(/, ''))?.[0];
  const near = (part, color) => {
    const own = colourIn(part);
    return !!own && ps.contrast(ps.parseColor(own), color) < 3;
  };
  const elements = new Map();
  const entryOf = (el) => {
    if (!elements.has(el)) {
      elements.set(el, { el, attribute: el.getAttribute('style'), css: el.style.cssText, own: new Map(), target: null });
    }
    return elements.get(el);
  };
  // Every element with text gets its paint written on it, so none inherits a changed one.
  for (const el of all.keys()) {
    const cs = getComputedStyle(el);
    const svg = el instanceof SVGElement;
    const entry = entryOf(el);
    const names = svg
      ? ['fill', 'stroke', 'fill-opacity', 'stroke-opacity', 'text-shadow']
      : ['-webkit-text-fill-color', '-webkit-text-stroke-color', 'text-shadow'];
    for (const name of names) entry.own.set(name, cs.getPropertyValue(name));
    entry.own.set('text-decoration-color', 'transparent');
    entry.own.set('transition', 'none');
  }
  for (const target of targets) {
    const { el, color, outline } = target;
    const cs = getComputedStyle(el);
    const svg = el instanceof SVGElement;
    const entry = entryOf(el);
    const stroke = svg ? 'stroke' : '-webkit-text-stroke-color';
    const width = parseFloat(svg ? cs.strokeWidth : cs.webkitTextStrokeWidth);
    const line = width > 0 ? solid(cs.getPropertyValue(stroke)) : null;
    entry.target = target;
    entry.fill = outline ? null : svg ? 'fill' : '-webkit-text-fill-color';
    entry.stroke = outline || (line && ps.contrast(line, color) < 3) ? stroke : null;
    if (cs.textShadow !== 'none') {
      const kept = list(cs.textShadow).filter((part) => !near(part, color));
      entry.own.set('text-shadow', kept.join(', ') || 'none');
    }
    for (let e = el; e && e !== document.body; e = ps.parentOf(e)) {
      const filter = getComputedStyle(e).filter;
      if (!filter.includes('drop-shadow(')) continue;
      const kept = filter.replace(/drop-shadow\((?:[^()]|\([^()]*\))*\)/g, (part) => (near(part, color) ? '' : part));
      if (kept !== filter) entryOf(e).own.set('filter', kept.trim() || 'none');
    }
  }
  state.elements = [...elements.values()];

  // Only the part of the piece that holds the texts of a shot is shot.
  state.clips = state.groups.map((members) => {
    const boxes = members.flatMap((t) => t.lines);
    const x = Math.max(0, Math.floor(Math.min(...boxes.map((r) => r.left))) - reach - 1);
    const y = Math.max(0, Math.floor(Math.min(...boxes.map((r) => r.top))) - reach - 1);
    return {
      x,
      y,
      width: Math.min(innerWidth, Math.ceil(Math.max(...boxes.map((r) => r.right))) + reach + 1) - x,
      height: Math.min(innerHeight, Math.ceil(Math.max(...boxes.map((r) => r.bottom))) + reach + 1) - y,
    };
  });
  return state.clips;
}

// Gives the letters of one shot their colour, and every other text its own.
function paint({ group, colour }) {
  const ps = window.__playstyle;
  const members = ps.onPicture.groups[group];
  for (const { el, own, target, fill, stroke } of ps.onPicture.elements) {
    const values = new Map(own);
    if (target && members.includes(target)) {
      if (fill) values.set(fill, colour);
      else values.set(el instanceof SVGElement ? 'fill' : '-webkit-text-fill-color', el instanceof SVGElement ? 'none' : 'transparent');
      if (stroke) values.set(stroke, colour);
      // The opacity of the paint is applied to the colour once, when it is judged.
      if (el instanceof SVGElement) {
        if (fill) values.set('fill-opacity', '1');
        if (stroke) values.set('stroke-opacity', '1');
      }
    }
    for (const [name, value] of values) el.style.setProperty(name, value, 'important');
  }
}

function restore() {
  const ps = window.__playstyle;
  if (!ps.onPicture) return;
  for (const { el, attribute, css } of ps.onPicture.elements) {
    el.setAttribute('style', attribute ?? '');
    // A strict Content-Security-Policy does not let the attribute take effect.
    if (el.style.cssText !== css) el.style.cssText = css;
    if (attribute === null) {
      // Read first: Chromium can leave style="" when it removes one not yet written back.
      el.getAttribute('style');
      el.removeAttribute('style');
    }
  }
  ps.onPicture.style.remove();
  ps.onPicture = null;
}

// Reads the two shots of a group: for each of its texts, the worst piece of its lines.
async function judge({ group, shots, share, keep }) {
  const ps = window.__playstyle;
  const { groups, clips, reach } = ps.onPicture;
  const clip = clips[group];
  const [black, white] = await Promise.all(shots.map((shot) => window.__playstylePixels(shot)));
  const { width, height } = black;
  const [k, w] = [black.data, white.data];
  const covered = (p) => (w[p * 4] - k[p * 4] + w[p * 4 + 1] - k[p * 4 + 1] + w[p * 4 + 2] - k[p * 4 + 2]) / 765;
  // What the pixel has when the letters take their own colour.
  const painted = (p, color) =>
    [0, 1, 2].map((c) => k[p * 4 + c] + (Math.max(0, w[p * 4 + c] - k[p * 4 + c]) / 255) * color[c]);

  const results = [];
  for (const { el, lines, color } of groups[group]) {
    const pieces = [];
    for (const box of lines) {
      const line = { left: box.left - clip.x, right: box.right - clip.x, top: box.top - clip.y, bottom: box.bottom - clip.y };
      const n = Math.max(1, Math.round((line.right - line.left) / (3 * (line.bottom - line.top))));
      const step = (line.right - line.left) / n;
      for (let i = 0; i < n; i++) {
        const x0 = Math.max(0, Math.floor(line.left + i * step));
        const x1 = Math.min(width, Math.ceil(line.left + (i + 1) * step));
        const y0 = Math.max(0, Math.floor(line.top));
        const y1 = Math.min(height, Math.ceil(line.bottom));
        // The letters are the pixels they take most of: half of the most they take here, which is
        // less than all under a veil or in a faded box.
        let most = 0;
        for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) most = Math.max(most, covered(y * width + x));
        if (most < 0.04) continue; // not seen

        const [left, top] = [Math.max(0, x0 - reach), Math.max(0, y0 - reach)];
        const wide = Math.min(width, x1 + reach) - left;
        const high = Math.min(height, y1 + reach) - top;
        const core = [];
        for (let y = y0; y < y1; y++) {
          for (let x = x0; x < x1; x++) if (covered(y * width + x) >= 0.5 * most) core.push([x - left, y - top]);
        }
        if (core.length < 8) continue;
        // 1: next to a letter, an edge the browser smooths. 2: its ground.
        const around = new Uint8Array(wide * high);
        for (const [by, value] of [[reach, 2], [1, 1]]) {
          const rows = new Uint8Array(wide * high);
          for (const [x, y] of core) rows.fill(1, y * wide + Math.max(0, x - by), y * wide + Math.min(wide, x + by + 1));
          for (let y = 0; y < high; y++) {
            for (let x = 0; x < wide; x++) {
              if (!rows[y * wide + x]) continue;
              for (let v = Math.max(0, y - by); v <= Math.min(high - 1, y + by); v++) around[v * wide + x] = value;
            }
          }
        }

        // The colour of the letters as painted: the middle one of the pixels they take most.
        const full = core.filter(([x, y]) => covered((y + top) * width + x + left) >= 0.9 * most);
        const stride = Math.max(1, Math.floor(full.length / 200));
        const samples = full.filter((_, at) => at % stride === 0).map(([x, y]) => painted((y + top) * width + x + left, color));
        const letters = samples.sort((a, b) => ps.luminance(a) - ps.luminance(b))[Math.floor(samples.length / 2)];

        const known = new Map();
        const ratios = [];
        for (let y = 0; y < high; y++) {
          for (let x = 0; x < wide; x++) {
            const p = (y + top) * width + x + left;
            if (around[y * wide + x] !== 2 || covered(p) >= 0.5 * most) continue;
            const behind = painted(p, color).map(Math.round);
            const key = (behind[0] << 16) | (behind[1] << 8) | behind[2];
            let ratio = known.get(key);
            if (ratio === undefined) {
              known.set(key, (ratio = ps.contrast(ps.blend(letters, behind, color[3]), behind)));
            }
            ratios.push(ratio);
          }
        }
        if (ratios.length > 0) pieces.push(Float64Array.from(ratios).sort());
      }
    }
    if (pieces.length === 0) continue;
    results.push({
      selector: ps.selectorOf(el),
      size: ps.drawnTextSize(el),
      bold: Number(getComputedStyle(el).fontWeight) >= 700,
      // The ratio that `share` of the pixels reach, in the worst piece.
      ratio: Math.min(...pieces.map((r) => r[Math.floor((1 - share) * (r.length - 1))])),
      pieces: keep ? pieces.map((r) => Array.from(r)) : undefined,
    });
  }
  return results;
}

// For each text over a picture: { selector, ratio, need, seen }, and with `keep` also `pieces`, the
// sorted ratios of each piece of its lines, which is what a calibration of SHARE reads.
export async function measure(page, ctx, { keep = false } = {}) {
  await page.evaluate(() => window.scrollTo(0, 0));
  const results = [];
  try {
    const clips = await page.evaluate(collect, { reach: REACH });
    if (clips.length > 0) await installDecoder(page);
    for (const [group, clip] of clips.entries()) {
      const shots = [];
      for (const colour of ['#000', '#fff']) {
        await page.evaluate(paint, { group, colour });
        shots.push(await shoot(page, clip));
      }
      results.push(...(await page.evaluate(judge, { group, shots, share: SHARE, keep })));
    }
  } finally {
    await page.evaluate(restore);
  }
  return results.map(({ selector, size, bold, ratio, pieces }) => {
    const seen = seenSize(size, ctx.piece.scale);
    return { selector, ratio, pieces, seen, need: seen >= 24 || (seen >= 18.66 && bold) ? 3 : 4.5 };
  });
}

export async function check(page, ctx) {
  return (await measure(page, ctx))
    .filter(({ ratio, need }) => ratio < need - 0.005)
    .map(({ selector, ratio, need, seen }) => ({
      selector,
      message: `Text over a picture reaches ${ratio.toFixed(2)}:1 over ${Math.round(SHARE * 100)}% of what is around its letters, below ${need}:1 (seen at ${seen} px)`,
    }));
}
