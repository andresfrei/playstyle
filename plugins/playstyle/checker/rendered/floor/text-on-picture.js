// floor/text-on-picture: text over a photo, a drawing or a gradient reaches 4.5:1, or 3:1 when it
// is large at its seen size, against what is painted behind it (rules-pieces.md of local-design).
//
// It takes the text for which `ps.backgroundBehind` gives no colour at some point of its lines;
// floor/contrast judges the rest. The piece is shot three times: with those letters made
// transparent, black and white. Where black and white differ there is a letter, so what covers a
// letter, or keeps it from being seen, needs no rule of its own.
//
// The letters are compared with the pixels close around them (2 to 3 px from their edge), in the
// shot without them. That is what the eye has at the edge of a letter, and it settles:
// - a halo (text-shadow with blur) and an outline (a stroke of another colour) count, since they
//   are around the letter;
// - a shadow moved to one side counts only on that side;
// - a scrim counts, since it stays;
// - a stroke of nearly the colour of the letters is part of them, and goes away with them.
// The letters have their own colour and opacity. A line is judged in pieces about three times as
// wide as tall, and the worst counts, so one word over a bright spot is not hidden by the rest.
//
// Left alone, and so passing in silence (known limits):
// - decoration marked `aria-hidden`, and a logo marked `data-logo` (WCAG asks neither);
// - letters with no single colour (gradient fill, background-clip: text) and emoji;
// - letters under mix-blend-mode, whose colour is not the one declared;
// - the text of ::before and ::after;
// - a shadow moved so far that it lies under the letters and not around them.
import { seenSize } from '../../../pieces/formats.js';
import { installDecoder, shoot } from '../pixels.js';

export const id = 'floor/text-on-picture';
export const modes = ['piece'];

// The share of the pixels around the letters that has to reach the ratio, set with real photos
// and drawings: text a person reads had 0.74 or more in its worst piece, and text lost in them 0.69
// or less.
export const SHARE = 0.7;

// Finds the text to judge, and keeps it in the page with what restores it.
function collect(share) {
  const ps = window.__playstyle;
  const style = document.createElement('style');
  style.textContent =
    '*, *::before, *::after { pointer-events: auto !important; transition: none !important;' +
    ' animation-play-state: paused !important; text-decoration-color: transparent !important; }';
  document.head.append(style);

  const all = new Map();
  for (const { node, el } of ps.textNodes(document.body)) {
    if (!all.has(el)) all.set(el, []);
    all.get(el).push(node);
  }
  const targets = [];
  for (const [el, nodes] of all) {
    if (ps.isInert(el) || el.closest('[data-logo], [disabled], [aria-disabled="true"]')) continue;
    const color = ps.textColor(el);
    if (!color || color[3] === 0) continue;
    const opacity = ps.opacityOf(el);
    if (opacity === 0) continue;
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
    if (unknown) targets.push({ el, lines, color, opacity });
  }

  // Every element with text gets its fill written on it, so none inherits a changed one.
  const elements = [...all.keys()].map((el) => {
    const cs = getComputedStyle(el);
    const svg = el instanceof SVGElement;
    const target = targets.find((t) => t.el === el);
    const stroke = svg ? cs.stroke : cs.webkitTextStrokeColor;
    const stroked = target && (svg ? stroke !== 'none' && !stroke.includes('url(') : parseFloat(cs.webkitTextStrokeWidth) > 0);
    return {
      el,
      target: !!target,
      own: svg ? cs.fill : cs.webkitTextFillColor,
      fill: svg ? 'fill' : '-webkit-text-fill-color',
      stroke: stroked && ps.contrast(ps.parseColor(stroke), target.color) < 3 ? (svg ? 'stroke' : '-webkit-text-stroke-color') : null,
      before: el.getAttribute('style'),
    };
  });
  // Only the part of the piece that holds the text is shot.
  const boxes = targets.flatMap((t) => t.lines);
  if (boxes.length === 0) {
    style.remove();
    return null;
  }
  const x = Math.max(0, Math.floor(Math.min(...boxes.map((r) => r.left))) - 4);
  const y = Math.max(0, Math.floor(Math.min(...boxes.map((r) => r.top))) - 4);
  const clip = {
    x,
    y,
    width: Math.min(innerWidth, Math.ceil(Math.max(...boxes.map((r) => r.right))) + 4) - x,
    height: Math.min(innerHeight, Math.ceil(Math.max(...boxes.map((r) => r.bottom))) + 4) - y,
  };
  ps.onPicture = { style, targets, elements, share, clip };
  return clip;
}

const paint = (colour) => {
  for (const item of window.__playstyle.onPicture.elements) {
    item.el.style.setProperty(item.fill, item.target ? colour : item.own, 'important');
    if (item.target && item.stroke) item.el.style.setProperty(item.stroke, colour, 'important');
  }
};

const restore = () => {
  const { style, elements } = window.__playstyle.onPicture;
  for (const { el, before } of elements) {
    // Writing it first: Chromium can leave style="" when it removes one set from a script.
    el.setAttribute('style', before ?? '');
    if (before === null) el.removeAttribute('style');
  }
  style.remove();
};

// Reads the three shots: for each text, the worst piece of its lines.
async function judge({ shots, keep }) {
  const ps = window.__playstyle;
  const { targets, share, clip } = ps.onPicture;
  const [ground, black, white] = await Promise.all(shots.map((shot) => window.__playstylePixels(shot)));
  const { width, height, data } = ground;
  const REACH = 3;
  const results = [];
  for (const { el, lines, color, opacity } of targets) {
    const alpha = color[3] * opacity;
    const covered = (i) => (white.data[i] - black.data[i] + white.data[i + 1] - black.data[i + 1] + white.data[i + 2] - black.data[i + 2]) / 765;
    const pieces = [];
    // A photo repeats its colours a lot, and a ratio takes three powers each time.
    const known = new Map();
    const ratioOn = (p) => {
      const key = (data[p * 4] << 16) | (data[p * 4 + 1] << 8) | data[p * 4 + 2];
      let ratio = known.get(key);
      if (ratio === undefined) {
        const behind = [data[p * 4], data[p * 4 + 1], data[p * 4 + 2]];
        known.set(key, (ratio = ps.contrast(ps.blend(color, behind, alpha), behind)));
      }
      return ratio;
    };
    for (const box of lines) {
      const line = { left: box.left - clip.x, right: box.right - clip.x, top: box.top - clip.y, bottom: box.bottom - clip.y };
      const n = Math.max(1, Math.round((line.right - line.left) / (3 * (line.bottom - line.top))));
      const step = (line.right - line.left) / n;
      for (let k = 0; k < n; k++) {
        const x0 = Math.max(0, Math.floor(line.left + k * step));
        const x1 = Math.min(width, Math.ceil(line.left + (k + 1) * step));
        const y0 = Math.max(0, Math.floor(line.top));
        const y1 = Math.min(height, Math.ceil(line.bottom));
        // The pixels with no letter within REACH of one that has it: spread along x, then along y.
        const [left, top] = [Math.max(0, x0 - REACH), Math.max(0, y0 - REACH)];
        const w = Math.min(width, x1 + REACH) - left;
        const h = Math.min(height, y1 + REACH) - top;
        const rows = new Uint8Array(w * h);
        const near = new Uint8Array(w * h);
        for (let y = y0; y < y1; y++) {
          for (let x = x0; x < x1; x++) {
            if (covered((y * width + x) * 4) < 0.5 * opacity) continue;
            const row = (y - top) * w;
            rows.fill(1, row + Math.max(0, x - left - REACH), row + Math.min(w, x - left + REACH + 1));
          }
        }
        for (let y = 0; y < h; y++) {
          for (let x = 0; x < w; x++) {
            if (!rows[y * w + x]) continue;
            for (let v = Math.max(0, y - REACH); v <= Math.min(h - 1, y + REACH); v++) near[v * w + x] = 1;
          }
        }
        const ratios = [];
        for (let y = 0; y < h; y++) {
          for (let x = 0; x < w; x++) {
            const p = (y + top) * width + x + left;
            if (near[y * w + x] && covered(p * 4) < 0.04 * opacity) ratios.push(ratioOn(p));
          }
        }
        if (ratios.length > 0) pieces.push(Float64Array.from(ratios).sort());
      }
    }
    if (pieces.length === 0) continue;
    const size = ps.drawnTextSize(el);
    const bold = Number(getComputedStyle(el).fontWeight) >= 700;
    results.push({
      selector: ps.selectorOf(el),
      size,
      bold,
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
  const clip = await page.evaluate(collect, SHARE);
  // Nothing to judge: the style is already gone, and nothing else was touched.
  if (!clip) return [];
  let results = [];
  try {
    await installDecoder(page);
    const shots = [];
    for (const colour of ['transparent', '#000', '#fff']) {
      await page.evaluate(paint, colour);
      shots.push(await shoot(page, clip));
    }
    results = await page.evaluate(judge, { shots, keep });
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
