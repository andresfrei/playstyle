// reflex/no-pattern-ground: no grid of lines or dots behind the page or its first section.
//
// Looks at html, body, the boxes that wrap the opening, the opening (`ps.opening`), their
// ::before and ::after, and the large layers: absolute or fixed boxes, and pseudo-elements,
// beside those or inside the opening, that cover 60% of the width and half of the height of
// the opening or of the window. Reports the first box that draws one of these:
// - lines in two directions, from linear or repeating-linear gradients: each line 4 px thick
//   at most, hard-edged, repeating every 120 px at most, with at least three times its width
//   of another colour between two of them;
// - dots, from a radial gradient whose tile is 120 px at most: a hard-edged disc of 4 px of
//   radius at most;
// - the same as an inline svg <pattern>, or as an SVG data URL used as a tile, holding only
//   dots, or straight strokes in both directions.
//
// Left alone on purpose: lines in one direction only (a hatch or ruled paper is not a grid),
// wide stripes, smooth gradients, glows, noise, patterns inside small boxes and pictures,
// image files and canvas (they cannot be read).
//
// Left alone too, on a screen: no h1, and a page whose opening cannot be told.
// Known limits: a grid drawn with conic gradients, with one element for each line, or with a
// curved path is not seen; nor is one whose tile is sized in percent.
//
// A graphic piece has no sections: all of it is looked at, so any box of 60% by half of the piece
// is its ground, positioned or not. The px above are taken at the seen size.
export const id = 'reflex/no-pattern-ground';

export async function check(page, ctx) {
  return page.evaluate(({ piece, scale }) => {
    const ps = window.__playstyle;
    const opening = piece ? document.body : ps.opening();
    if (!opening) return [];
    const TILE = 120 / scale;
    const THIN = 4 / scale;
    // Where a hard edge of a dot may end, past its radius.
    const EDGE = 1 / scale;

    // Splits at the commas, or the spaces, that are outside brackets and quotes.
    const split = (text, at) => {
      const parts = [];
      let depth = 0;
      let quote = '';
      let part = '';
      for (const ch of text) {
        if (quote) {
          if (ch === quote) quote = '';
        } else if (ch === '"' || ch === "'") quote = ch;
        else if (ch === '(') depth++;
        else if (ch === ')') depth--;
        else if (depth === 0 && at.test(ch)) {
          if (part.trim()) parts.push(part.trim());
          part = '';
          continue;
        }
        part += ch;
      }
      if (part.trim()) parts.push(part.trim());
      return parts;
    };

    const px = (value, total) => {
      let m = /^(-?[\d.]+)px$/.exec(value);
      if (m) return Number(m[1]);
      if (value === '0') return 0;
      m = /^(-?[\d.]+)%$/.exec(value);
      if (m) return total ? (Number(m[1]) / 100) * total : NaN;
      m = /^calc\((-?[\d.]+)% ([+-]) ([\d.]+)px\)$/.exec(value);
      if (m && total) return (Number(m[1]) / 100) * total + (m[2] === '-' ? -1 : 1) * Number(m[3]);
      return NaN;
    };

    // The colour stops as [{ color, at }], with `at` in px. Null when one cannot be read.
    const stopsOf = (parts, total) => {
      const stops = [];
      for (const part of parts) {
        const tokens = split(part, /\s/);
        const positions = [];
        while (tokens.length > 1 && /^(-?[\d.]+(px|%)?|calc\(.*\))$/.test(tokens.at(-1))) {
          positions.unshift(px(tokens.pop(), total));
        }
        const value = tokens.join(' ');
        if (!CSS.supports('color', value)) return null;
        const color = ps.parseColor(value);
        const key = color[3] < 0.01 ? 'clear' : color.join();
        for (const at of positions.length ? positions : [null]) stops.push({ key, at });
      }
      if (stops.length < 2) return null;
      stops[0].at ??= 0;
      stops.at(-1).at ??= total || null;
      let last = 0;
      for (const s of stops) {
        if (s.at === null || Number.isNaN(s.at)) return null;
        last = s.at = Math.max(s.at, last);
      }
      return stops;
    };

    // A thin band of one colour with hard edges, in a period mostly of other colours.
    const thinLine = (stops, period, from) => {
      if (!(period > 0 && period <= TILE)) return false;
      // The colour in each half pixel of one period.
      const runs = [];
      const colorAt = (x) => {
        if (x <= stops[0].at) return stops[0].key;
        for (let i = 1; i < stops.length; i++) {
          const [a, b] = [stops[i - 1], stops[i]];
          if (x < b.at) return a.key === b.key ? a.key : 'blend';
        }
        return stops.at(-1).key;
      };
      for (let x = 0.25; x < period; x += 0.5) {
        const key = colorAt(from + x);
        const run = runs.at(-1);
        if (run?.key === key) run.length += 0.5;
        else runs.push({ key, length: 0.5 });
      }
      // The pattern goes round: the last run joins the first.
      if (runs.length > 1 && runs[0].key === runs.at(-1).key) runs[0].length += runs.pop().length;
      return runs.some(
        (run, i) =>
          run.key !== 'blend' &&
          run.key !== 'clear' &&
          run.length <= THIN &&
          period >= 4 * run.length &&
          runs.length > 1 &&
          [runs.at(i - 1), runs[(i + 1) % runs.length]].every((n) => n.key !== 'blend'),
      );
    };

    const angleOf = (head) => {
      let m = /^(-?[\d.]+)(deg|turn|rad|grad)$/.exec(head);
      if (m) return Number(m[1]) * { deg: 1, turn: 360, rad: 180 / Math.PI, grad: 0.9 }[m[2]];
      m = /^to (.+)$/.exec(head);
      if (!m) return 180;
      return { top: 0, right: 90, bottom: 180, left: 270 }[m[1]] ?? 45;
    };

    // What an svg holds, as { dots, angles }. Null when it holds anything else.
    const strokesOf = (root) => {
      const angles = [];
      let dots = false;
      for (const el of root.querySelectorAll('*')) {
        const name = el.localName;
        if (['g', 'defs', 'title', 'desc'].includes(name)) continue;
        const unfilled = () => (el.closest('[fill]')?.getAttribute('fill') ?? '') === 'none';
        if (name === 'circle' && Number(el.getAttribute('r')) <= THIN) dots = true;
        else if (name === 'line') {
          const [x1, y1, x2, y2] = ['x1', 'y1', 'x2', 'y2'].map((a) => Number(el.getAttribute(a)));
          if (y1 === y2) angles.push(0);
          else if (x1 === x2) angles.push(90);
          else return null;
        } else if (name === 'path' && unfilled()) {
          const d = el.getAttribute('d') ?? '';
          if (!/^[MmHhVvZz\d\s.,-]+$/.test(d)) return null;
          if (/h/i.test(d)) angles.push(0);
          if (/v/i.test(d)) angles.push(90);
        } else if (name === 'rect' && unfilled()) angles.push(0, 90);
        else return null;
      }
      return { dots, angles };
    };

    const crossing = (angles) =>
      angles.some((a) => angles.some((b) => Math.abs(((a - b + 270) % 180) - 90) >= 30));

    // The pattern a background draws, as words, or null.
    const patternOf = (cs) => {
      if (cs.backgroundImage === 'none') return null;
      const sizes = split(cs.backgroundSize, /,/);
      const repeats = split(cs.backgroundRepeat, /,/);
      const angles = [];
      let tile = 0;
      for (const [i, layer] of split(cs.backgroundImage, /,/).entries()) {
        const [w = 'auto', h = 'auto'] = sizes[i % sizes.length].split(' ');
        const [width, height] = [px(w), px(h)];
        const repeat = repeats[i % repeats.length];
        if (repeat === 'no-repeat') continue;
        const gradient = /^(repeating-)?(linear|radial)-gradient\((.*)\)$/s.exec(layer);
        if (!gradient) {
          const data = /^url\("data:image\/svg\+xml(;[^,]*)?,(.*)"\)$/s.exec(layer);
          if (!data) continue;
          let source;
          try {
            const raw = data[2].replace(/\\(.)/g, '$1');
            source = data[1]?.includes('base64') ? atob(raw) : decodeURIComponent(raw);
          } catch {
            continue;
          }
          const svg = new DOMParser().parseFromString(source, 'image/svg+xml').documentElement;
          if (svg.localName !== 'svg') continue;
          const own = (side, given) => given || Number.parseFloat(svg.getAttribute(side));
          const [tw, th] = [own('width', width), own('height', height)];
          if (!(tw <= TILE && th <= TILE)) continue;
          const holds = strokesOf(svg);
          if (holds?.dots) return { kind: 'dots', tile: Math.max(tw, th) };
          if (holds) angles.push(...holds.angles);
          if (holds?.angles.length) tile = Math.max(tw, th);
          continue;
        }
        const [, repeating, shape, body] = gradient;
        const parts = split(body, /,/);
        const head = /^(to |-?[\d.]+(deg|turn|rad|grad)$|circle|ellipse|at |closest|farthest|-?[\d.]+(px|%) )/.test(parts[0]) &&
          !CSS.supports('color', split(parts[0], /\s/)[0])
          ? parts.shift()
          : '';
        if (shape === 'radial') {
          if (repeating || !(width <= TILE && (Number.isNaN(height) || height <= TILE))) continue;
          const stops = stopsOf(parts, Math.hypot(width, height || width) / 2);
          if (!stops || stops[0].key === 'clear') continue;
          // The disc is the first colour; it ends within a pixel.
          const end = stops.findIndex((s) => s.key !== stops[0].key);
          if (end < 1) continue;
          const radius = stops[end - 1].at;
          if (radius > 0 && radius <= THIN && stops[end].at - radius <= EDGE && stops[end].key === 'clear' &&
              stops.slice(end).every((s) => s.key === 'clear') && Math.min(width, height || width) >= 4 * radius) {
            return { kind: 'dots', tile: width };
          }
          continue;
        }
        const angle = angleOf(head);
        const across = angle % 180 === 90 ? width : angle % 180 === 0 ? height : Math.max(width, height);
        const stops = stopsOf(parts, across || 0);
        if (!stops) continue;
        const period = repeating ? stops.at(-1).at - stops[0].at : across;
        if (!repeating && !(across <= TILE)) continue;
        // A repeating gradient starts its period at its first stop; a tile starts at 0.
        if (!thinLine(stops, period, repeating ? stops[0].at : 0)) continue;
        angles.push(angle);
        tile = Math.max(tile, period);
      }
      return crossing(angles) ? { kind: 'lines', tile } : null;
    };

    // Inline svg <pattern>s that paint a shape of the svg.
    const inlinePattern = (svg) => {
      for (const shape of svg.querySelectorAll('[fill^="url("]')) {
        const ref = /url\(["']?#([^"')]+)/.exec(shape.getAttribute('fill'))?.[1];
        const pattern = ref && svg.ownerDocument.getElementById(ref);
        if (pattern?.localName !== 'pattern') continue;
        const [w, h] = ['width', 'height'].map((a) => Number(pattern.getAttribute(a)));
        if (!(w > 1 && h > 1 && w <= TILE && h <= TILE)) continue;
        const holds = strokesOf(pattern);
        if (holds?.dots) return { kind: 'dots', tile: Math.max(w, h) };
        if (holds && crossing(holds.angles)) return { kind: 'lines', tile: Math.max(w, h) };
      }
      return null;
    };

    // The body of a piece can be of no height when everything in it is placed by hand.
    const frame = piece ? { width: innerWidth, height: innerHeight } : opening.getBoundingClientRect();
    const large = (width, height) =>
      width >= 0.6 * Math.min(frame.width, innerWidth) && height >= 0.5 * Math.min(frame.height, innerHeight);
    const seen = (el) => ps.isRendered(el) && ps.opacityOf(el) > 0.05 && !el.closest('figure, [role="img"]');
    const positioned = (cs) => cs.position === 'absolute' || cs.position === 'fixed';

    // The wrappers and the opening, then what may be a large layer.
    const wrappers = [];
    for (let e = opening; e; e = e.parentElement) wrappers.unshift(e);
    for (let e = piece ? null : ps.mainHeading().parentElement; e && e !== opening; e = e.parentElement) {
      const r = e.getBoundingClientRect();
      if (large(r.width, r.height)) wrappers.push(e);
    }
    const inside = new Set(opening.querySelectorAll('*'));
    for (const e of wrappers) {
      for (const child of e.children) if (!wrappers.includes(child) && !child.contains(opening)) inside.add(child);
    }

    const report = (el, pseudo, found) => [
      {
        selector: ps.selectorOf(el) + pseudo,
        message: `A grid of ${found.kind} (${Math.round(found.tile)} px tile) lies behind the ${piece ? 'piece' : 'first section'}; leave a plain ground or one soft gradient`,
      },
    ];

    for (const el of [...wrappers, ...inside]) {
      const wrapper = wrappers.includes(el);
      if (el !== document.documentElement && el !== document.body && !seen(el)) continue;
      for (const pseudo of ['', '::before', '::after']) {
        const cs = getComputedStyle(el, pseudo || null);
        if (pseudo) {
          if (cs.content === 'none' || cs.content === 'normal' || cs.display === 'none') continue;
          if (Number(cs.opacity) <= 0.05 || cs.visibility === 'hidden') continue;
          // A pseudo-element of a wrapper is judged by its own size too, when it is a layer.
          const sized = positioned(cs) ? large(parseFloat(cs.width), parseFloat(cs.height)) : false;
          const flows = (wrapper || piece) && !positioned(cs) && large(parseFloat(cs.width), parseFloat(cs.height));
          if (!sized && !flows) continue;
        } else if (!wrapper) {
          const r = el.getBoundingClientRect();
          if (!(piece || positioned(cs)) || !large(r.width, r.height)) continue;
        }
        const found = patternOf(cs);
        if (found) return report(el, pseudo, found);
        if (pseudo || wrapper) continue;
        // An svg layer, or the svg drawings of a layer.
        for (const svg of el.matches('svg') ? [el] : el.querySelectorAll('svg')) {
          const r = svg.getBoundingClientRect();
          if (!large(r.width, r.height) || !seen(svg)) continue;
          const drawn = inlinePattern(svg);
          if (drawn) return report(svg, '', drawn);
        }
      }
    }
    return [];
  }, { piece: !!ctx.piece, scale: ctx.piece?.scale ?? 1 });
}
