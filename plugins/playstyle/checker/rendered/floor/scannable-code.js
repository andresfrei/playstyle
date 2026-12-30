// floor/scannable-code: a QR code has a clear margin of four modules, is dark on light, and on
// paper measures, without its margin, a tenth of the distance it is scanned from and never under
// 20 mm (rules-pieces.md of local-design). On a phone only the margin and the dark on light are
// looked at: that a code cannot be scanned there is a rule of the critic.
//
// The code is read from its pixels as painted, drawn three times as large. Its three finder
// squares (1:1:3:1:1 across any line through the centre, turned or rounded) give the module, the
// size and the frame of the code. Around that frame, the margin ends at the edge of the piece or
// at the first thing that is not of the ground, the picture's own border and the page alike.
//
// Dark on light: the finder squares and their rings differ by 3:1 at least (what WCAG asks of a
// shape to be told apart), and by 0.2 of reflectance, the lowest passing grade of Symbol Contrast
// in ISO/IEC 15415, which 3:1 alone does not give between two dark colours.
//
// Known limits, which pass in silence: what the modules encode is not read (a damaged or wrong
// code with whole finders passes); a little blur passes; only the finders are compared, so lighter
// modules elsewhere are not seen; something thin in a corner of the margin, past both sides, is
// not seen; the margin of a code tilted in 3D is not measured. A finder drawn as separate dots is
// not read, and is reported. A picture that nobody marked with data-code is left alone when the
// code in it is under half its side, or when none is read: so an unmarked code too damaged to be
// read passes.
import { installDecoder, shoot } from '../pixels.js';

export const id = 'floor/scannable-code';
export const modes = ['piece'];

const ZOOM = 3;
const MIN_RATIO = 3;
const MIN_DIFFERENCE = 0.2;
const MM = 25.4 / 96;

// Runs in the page. `box` is the element and `clip` what was shot, both in px of the page. Gives
// null when no three finder squares are found, or { module, size, light, ratio, difference,
// margins: [{ side, modules, px }] }, sizes in px of the page.
async function read({ shot, box, clip, zoom, piece }) {
  const image = await window.__playstylePixels(shot);
  const { width, height, data } = image;
  const gray = new Uint8ClampedArray(width * height);
  for (let i = 0; i < gray.length; i++) gray[i] = 0.2126 * data[i * 4] + 0.7152 * data[i * 4 + 1] + 0.0722 * data[i * 4 + 2];

  // The element inside the shot.
  const x0 = Math.max(0, Math.round((box.x - clip.x) * zoom));
  const y0 = Math.max(0, Math.round((box.y - clip.y) * zoom));
  const x1 = Math.min(width, Math.round((box.x + box.width - clip.x) * zoom));
  const y1 = Math.min(height, Math.round((box.y + box.height - clip.y) * zoom));

  // Otsu: the level that splits the pixels of the element in two.
  const histogram = new Array(256).fill(0);
  for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) histogram[gray[y * width + x]]++;
  const total = histogram.reduce((a, b) => a + b, 0);
  const sum = histogram.reduce((a, n, v) => a + n * v, 0);
  // Where several levels split them as well, as between pure black and white, the middle one.
  let [from, to, best] = [127, 127, 0];
  for (let v = 0, n = 0, s = 0; v < 255; v++) {
    n += histogram[v];
    s += v * histogram[v];
    if (n === 0 || n === total) continue;
    const between = n * (total - n) * (s / n - (sum - s) / (total - n)) ** 2;
    if (between > best) [best, from] = [between, v];
    if (between === best) to = v;
  }
  const level = Math.round((from + to) / 2);

  // A box blur, which closes the gaps of a finder drawn with dots.
  const blurred = (radius) => {
    if (radius === 0) return gray;
    let from = gray;
    for (const [step, length, lines, jump] of [[1, width, height, width], [width, height, width, 1]]) {
      const to = new Uint8ClampedArray(from.length);
      for (let line = 0; line < lines; line++) {
        const at = (i) => from[line * jump + Math.min(length - 1, Math.max(0, i)) * step];
        let total = 0;
        for (let i = -radius; i <= radius; i++) total += at(i);
        for (let i = 0; i < length; i++) {
          to[line * jump + i * step] = total / (2 * radius + 1);
          total += at(i + radius + 1) - at(i - radius);
        }
      }
      from = to;
    }
    return from;
  };

  // The module of five runs in the shape of a finder, or 0.
  const moduleOf = (runs) => {
    const length = runs[0] + runs[1] + runs[2] + runs[3] + runs[4];
    const m = length / 7;
    if (m < 2) return 0;
    const fits = [1, 1, 3, 1, 1].every((n, i) => Math.abs(runs[i] - n * m) < (n * m) / 2);
    return fits ? m : 0;
  };

  const find = (pixels, inverted) => {
    const inside = (x, y) => x >= x0 && x < x1 && y >= y0 && y < y1;
    const set = (x, y) => inside(x, y) && pixels[y * width + x] <= level !== inverted;
    // The five runs through (x, y) along one axis: their module and the centre on that axis.
    const cross = (x, y, dx, dy) => {
      if (!set(x, y)) return null;
      const walk = (way) => {
        const runs = [0, 0, 0];
        let k = 1;
        for (let part = 0; part < 3; part++) {
          while (inside(x + way * k * dx, y + way * k * dy) && set(x + way * k * dx, y + way * k * dy) === (part !== 1)) {
            runs[part]++;
            k++;
          }
          if (runs[part] === 0 && part > 0) return null;
        }
        return runs;
      };
      const back = walk(-1);
      const forth = walk(1);
      if (!back || !forth) return null;
      const m = moduleOf([back[2], back[1], back[0] + 1 + forth[0], forth[1], forth[2]]);
      return m ? { m, centre: (dx ? x : y) + (forth[0] - back[0]) / 2 } : null;
    };

    const found = [];
    const stride = Math.max(1, Math.round(zoom / 2));
    for (let y = y0; y < y1; y += stride) {
      const runs = [];
      let start = x0;
      for (let x = x0 + 1; x <= x1; x++) {
        if (x < x1 && set(x, y) === set(start, y)) continue;
        runs.push({ start, length: x - start, dark: set(start, y) });
        start = x;
      }
      for (let i = 0; i + 4 < runs.length; i++) {
        if (!runs[i].dark || !moduleOf(runs.slice(i, i + 5).map((r) => r.length))) continue;
        const x = Math.round(runs[i + 2].start + runs[i + 2].length / 2 - 0.5);
        const down = cross(x, y, 0, 1);
        const across = down && cross(x, Math.round(down.centre), 1, 0);
        if (!across) continue;
        const spot = { x: across.centre + 0.5, y: down.centre + 0.5, m: (across.m + down.m) / 2, n: 1 };
        const same = found.find((f) => Math.hypot(f.x - spot.x, f.y - spot.y) < 2 * spot.m);
        if (same) {
          for (const key of ['x', 'y', 'm']) same[key] = (same[key] * same.n + spot[key]) / (same.n + 1);
          same.n++;
        } else found.push(spot);
      }
    }

    // Three of them as the corners of a square: two equal legs at a right angle.
    // Every row of the centre square gives a finder again, so data that looks like one in a row
    // or two is left out.
    const spots = found.filter((f) => f.n * stride >= 1.2 * f.m).sort((a, b) => b.n - a.n).slice(0, 14);
    let chosen = null;
    for (const corner of spots) {
      for (const a of spots) {
        for (const b of spots) {
          if (a === b || a === corner || b === corner) continue;
          const u = [a.x - corner.x, a.y - corner.y];
          const v = [b.x - corner.x, b.y - corner.y];
          if (u[0] * v[1] - u[1] * v[0] <= 0) continue;
          const [p, q] = [Math.hypot(...u), Math.hypot(...v)];
          if (Math.abs(p - q) > 0.1 * Math.max(p, q)) continue;
          if (Math.abs(u[0] * v[0] + u[1] * v[1]) > 0.1 * p * q) continue;
          const ms = [corner.m, a.m, b.m];
          if (Math.max(...ms) > 1.4 * Math.min(...ms)) continue;
          const turn = Math.max(Math.abs(u[0]), Math.abs(u[1])) / p;
          const m = ((ms[0] + ms[1] + ms[2]) / 3) * turn;
          const leg = (p + q) / 2;
          if (leg / m < 11) continue;
          const score = corner.n + a.n + b.n;
          if (!chosen || score > chosen.score) chosen = { corner, a, b, m, leg, u: [u[0] / p, u[1] / p], v: [v[0] / q, v[1] / q], score };
        }
      }
    }
    return chosen;
  };

  let code = null;
  let inverted = false;
  // Radii in px of the shot, tried until the finders show.
  for (const radius of [0, 2, 4, 7]) {
    const pixels = blurred(radius);
    code = find(pixels, false);
    if (!code) {
      code = find(pixels, true);
      inverted = !!code;
    }
    if (code) break;
  }
  if (!code) return null;

  const { corner, a, b, leg, u, v } = code;
  // A code has 21, 25, 29 ... modules a side, and its finder centres 7 fewer between them.
  const version = Math.max(1, Math.round((leg / code.m + 7 - 17) / 4));
  const n = 17 + 4 * version;
  const m = leg / (n - 7);
  const side = n * m;
  const origin = [corner.x - 3.5 * m * (u[0] + v[0]), corner.y - 3.5 * m * (u[1] + v[1])];

  const ps = window.__playstyle;
  const rgb = (x, y) => {
    const i = (Math.min(height - 1, Math.max(0, Math.round(y))) * width + Math.min(width - 1, Math.max(0, Math.round(x)))) * 4;
    return [data[i], data[i + 1], data[i + 2]];
  };
  const quantile = (list, at) => list.sort((p, q) => ps.luminance(p) - ps.luminance(q))[Math.floor(list.length * at)];
  // The centre square and the light ring of each finder, compared in the weakest of the three.
  let weakest = null;
  for (const spot of [corner, a, b]) {
    const at = (i, j) => rgb(spot.x + m * (i * u[0] + j * v[0]) - 0.5, spot.y + m * (i * u[1] + j * v[1]) - 0.5);
    const inner = [];
    const ring = [];
    for (let k = -1; k <= 1; k += 0.25) {
      for (let l = -1; l <= 1; l += 0.25) inner.push(at(k, l));
      ring.push(at(2 * k, -2), at(2 * k, 2), at(-2, 2 * k), at(2, 2 * k));
    }
    // A square drawn with dots has gaps in it, so its own colour is taken from its far quarter.
    const [one, two] = [quantile(inner, inverted ? 0.75 : 0.25), quantile(ring, 0.5)];
    const pair = {
      ratio: ps.contrast(one, two),
      difference: Math.abs(ps.luminance(one) - ps.luminance(two)),
      one,
      two,
    };
    if (!weakest || pair.ratio < weakest.ratio) weakest = pair;
  }

  // The margin: how far each side stays of the ground, in the frame of the code.
  const luma = ([r, g, bl]) => 0.2126 * r + 0.7152 * g + 0.0722 * bl;
  const middle = (luma(weakest.one) + luma(weakest.two)) / 2;
  const groundIsLight = !inverted;
  const clear = (x, y) => {
    const [px, py] = [clip.x + x / zoom, clip.y + y / zoom];
    if (px < 0 || py < 0 || px >= piece.width || py >= piece.height) return false;
    return (gray[Math.floor(y) * width + Math.floor(x)] > middle) === groundIsLight;
  };
  const margins = [
    [u, v, -1],
    [u, v, 1],
    [v, u, -1],
    [v, u, 1],
  ].map(([along, across, way]) => {
    const out = [across[0] * way, across[1] * way];
    const start = way === 1 ? [origin[0] + across[0] * side, origin[1] + across[1] * side] : origin;
    const reach = 4.5 * m;
    let o = Math.max(2, 0.3 * m);
    for (; o < reach; o++) {
      let drawn = 0;
      for (let t = 0; t <= side && drawn < 2; t++) {
        const x = start[0] + along[0] * t + out[0] * o;
        const y = start[1] + along[1] * t + out[1] * o;
        if (!clear(x, y)) drawn++;
      }
      if (drawn >= 2) break;
    }
    const name = Math.abs(out[0]) > Math.abs(out[1]) ? (out[0] < 0 ? 'left' : 'right') : out[1] < 0 ? 'above' : 'below';
    return { side: name, modules: o / m, px: o / zoom };
  });

  return {
    module: m / zoom,
    size: side / zoom,
    light: inverted,
    ratio: weakest.ratio,
    difference: weakest.difference,
    margins,
  };
}

export async function check(page, ctx) {
  const { piece } = ctx;
  const codes = await page.evaluate(() => {
    window.scrollTo(0, 0);
    return window.__playstyle.codes().map(({ el, distance }) => {
      // The box of an inline wrapper is as tall as a line of text, so what it holds counts too.
      const rects = [el, ...el.querySelectorAll('*')].map((e) => e.getBoundingClientRect()).filter((r) => r.width > 0 && r.height > 0);
      const x = Math.min(...rects.map((r) => r.left));
      const y = Math.min(...rects.map((r) => r.top));
      const width = Math.max(...rects.map((r) => r.right)) - x;
      const height = Math.max(...rects.map((r) => r.bottom)) - y;
      let tilted = false;
      for (let e = el; e; e = window.__playstyle.parentOf(e)) {
        tilted ||= getComputedStyle(e).transform.startsWith('matrix3d');
      }
      const marked = el.hasAttribute('data-code');
      return { selector: window.__playstyle.selectorOf(el), distance, marked, tilted, box: { x, y, width, height } };
    });
  });
  if (codes.length === 0) return [];
  await installDecoder(page);
  const findings = [];
  const paper = piece.seen.on === 'paper';
  for (const { selector, distance, marked, tilted, box } of codes) {
    const report = (message) => findings.push({ selector, message });
    // What is around it: a margin of four modules is under a fifth of the smallest code.
    const around = 0.35 * Math.max(box.width, box.height) + 8;
    const x = Math.max(0, Math.floor(box.x - around));
    const y = Math.max(0, Math.floor(box.y - around));
    const clip = {
      x,
      y,
      width: Math.min(piece.width, Math.ceil(box.x + box.width + around)) - x,
      height: Math.min(piece.height, Math.ceil(box.y + box.height + around)) - y,
    };
    // Fewer for a large element, which takes long to read and whose modules are not small.
    const zoom = Math.max(1, Math.min(ZOOM, 1500 / Math.max(clip.width, clip.height)));
    const code =
      clip.width > 0 && clip.height > 0
        ? await page.evaluate(read, { shot: await shoot(page, clip, zoom), box, clip, zoom, piece })
        : null;
    // Not marked as a code: an icon or a frame may only be named after one, and a small one inside
    // a picture is part of what the picture shows.
    if (!marked && (!code || code.size < 0.5 * Math.min(box.width, box.height))) continue;
    if (paper && distance === null) {
      report('The code does not say from how far it is scanned: write data-code="0.3m" on it (the distance in metres)');
    }
    if (!code) {
      report('It could not be read as a QR code: its three finder squares are not seen. Look whether something covers it, it is blurred, cut or too faint, or it is not a code');
      continue;
    }
    if (code.light) report('The code is light on dark: draw it dark on a light ground, since many phones do not read it inverted');
    if (code.ratio < MIN_RATIO - 0.005 || code.difference < MIN_DIFFERENCE) {
      report(`The dark and the light of the code differ too little (${code.ratio.toFixed(2)}:1): a phone needs at least ${MIN_RATIO}:1, and a light that is light`);
    }
    // One px of the piece is left for the edges a browser smooths.
    const short = tilted ? [] : code.margins.filter((side) => side.px + 1.2 < 4 * code.module);
    if (short.length > 0) {
      const list = short.map((s) => `${s.side} ${s.modules.toFixed(1)}`).join(', ');
      report(`The clear margin of the code is under 4 modules (${list}): leave ${Math.ceil(4 * code.module)} px of plain ground on each side`);
    }
    const mm = code.size * MM;
    const need = Math.max(20, (distance ?? 0) * 100);
    // Half a mm is what the measure from pixels may miss by.
    if (paper && mm < need - 0.5) {
      const why = distance === null ? 'under 20 mm' : `it needs ${Math.round(need)} mm to be scanned from ${distance} m`;
      report(`The code measures ${mm.toFixed(1)} mm without its margin: ${why}`);
    }
  }
  return findings;
}
