// floor/contrast: text 4.5:1 (large text 3:1); icons, field edges and focus rings 3:1.
//
// What is behind each thing is read from what the browser paints at its centre
// (document.elementsFromPoint). When an image, video, canvas, gradient or blend mode is
// behind it, or something else paints in front of it, the background is unknown and the
// thing is skipped. The page's canvas colour is white, or dark under color-scheme: dark.
//
// - Text: every visible text node, with the opacity of its ancestors applied. Disabled
//   controls are exempt. On a graphic piece, large text is decided with its seen size, and
//   the text of an SVG takes its fill, over the solid shapes behind it (dom.js). Text with no
//   one colour or an unknown background is skipped, and so are ornaments (dom.js) and the
//   text of a logo (`data-logo`), which WCAG exempts. The text of ::before and ::after is not seen.
// - Icons: only an <svg> with no text that is the only content of a button or link
//   (an icon next to a label is decoration). Skipped when the icon uses more than one
//   colour, because then the glyph may sit on a shape of its own.
// - Field edges: an input, select or textarea that has a border of its own. Passes when
//   the border, or the fill, reaches 3:1 against what is around the field. Skipped when
//   the field has a box-shadow or an outline, which may draw the edge instead.
// - Focus rings: for each element Tab reaches, an outline or a solid box-shadow ring
//   that is new on focus must reach 3:1 against what is around it. Skipped when the
//   border also changes on focus, and for the browser's own ring (outline-style auto).
import { tabThrough } from '../tab.js';

export const id = 'floor/contrast';

export async function check(page, ctx) {
  const findings = await page.evaluate((scale) => {
    const ps = window.__playstyle;
    const style = document.createElement('style');
    // Animations are left alone: switching them off and on again would restart them,
    // and the rules that run after this one would see the first keyframe.
    style.dataset.playstyle = 'contrast';
    style.textContent =
      '*, *::before, *::after { pointer-events: auto !important; transition: none !important; }';
    document.head.append(style);
    ps.rings = new Map();

    const found = [];
    const seen = new Set();
    for (const { node, el } of ps.textNodes(document.body)) {
      if (seen.has(el)) continue;
      seen.add(el);
      if (el.closest('[disabled], [aria-disabled="true"]')) continue;
      if (scale !== null && (ps.isOrnament(el) || el.closest('[data-logo]'))) continue;
      const cs = getComputedStyle(el);
      const fg = scale === null ? ps.parseColor(cs.webkitTextFillColor || cs.color) : ps.textColor(el);
      if (!fg) continue;
      const alpha = fg[3] * ps.opacityOf(el);
      if (fg[3] === 0 || alpha === 0) continue;
      const point = ps.pointOf(node, el);
      if (!point) continue;
      const bg = ps.backgroundBehind(el, point.x, point.y, true);
      if (!bg) continue;
      const ratio = ps.contrast(ps.blend(fg, bg, alpha), bg);
      // The same rounding as `seenSize` of pieces/formats.js, which the page cannot import.
      const size = scale === null ? parseFloat(cs.fontSize) : Math.round(ps.drawnTextSize(el) * scale * 10) / 10;
      const bold = Number(cs.fontWeight) >= 700;
      const need = size >= 24 || (size >= 18.66 && bold) ? 3 : 4.5;
      if (ratio < need - 0.005) {
        const color = scale !== null && el instanceof SVGElement ? cs.fill : cs.color;
        found.push({
          selector: ps.selectorOf(el),
          message: `Text contrast is ${ratio.toFixed(2)}:1, below ${need}:1 (${color} on rgb(${bg.map(Math.round).join(', ')}))`,
        });
      }
    }

    // Icons that stand alone in a control.
    for (const svg of document.querySelectorAll('svg')) {
      if (svg.closest('svg') !== svg || !ps.isRendered(svg) || ps.isSrOnly(svg)) continue;
      const control = svg.closest('button, a[href], [role="button"]');
      if (!control || control.matches('[disabled], [aria-disabled="true"]')) continue;
      if (svg.textContent.trim() !== '' || control.textContent.trim() !== '') continue;
      if (control.querySelector('img')) continue;
      const paints = [];
      let skip = false;
      for (const shape of svg.querySelectorAll('path, circle, rect, line, polyline, polygon, ellipse')) {
        const s = getComputedStyle(shape);
        const opacity = ps.opacityOf(shape);
        for (const [paint, own] of [
          [s.fill, Number(s.fillOpacity)],
          [s.stroke, Number(s.strokeOpacity)],
        ]) {
          if (paint === 'none') continue;
          if (paint.includes('url(')) skip = true;
          else if (own > 0) {
            if (paint === s.stroke && !(parseFloat(s.strokeWidth) > 0)) continue;
            const c = ps.parseColor(paint);
            paints.push({ c, alpha: c[3] * own * opacity });
          }
        }
      }
      if (skip || paints.length === 0) continue;
      const colors = new Set(paints.map((p) => p.c.join(',')));
      if (colors.size > 1) continue;
      const r = svg.getBoundingClientRect();
      let box = r;
      if (r.bottom < 0 || r.top > innerHeight) {
        svg.scrollIntoView({ block: 'center' });
        box = svg.getBoundingClientRect();
      }
      const bg = ps.backgroundBehind(svg, box.left + box.width / 2, box.top + box.height / 2, true);
      if (!bg) continue;
      const best = Math.max(...paints.map((p) => ps.contrast(ps.blend(p.c, bg, p.alpha), bg)));
      if (best < 3 - 0.005) {
        found.push({
          selector: ps.selectorOf(svg),
          message: `Icon contrast is ${best.toFixed(2)}:1, below 3:1`,
        });
      }
    }

    // Field edges.
    const FIELD =
      'input:not([type="checkbox"]):not([type="radio"]):not([type="range"]):not([type="color"]):not([type="file"]):not([type="hidden"]):not([type="submit"]):not([type="button"]):not([type="reset"]):not([type="image"]), select, textarea';
    for (const field of document.querySelectorAll(FIELD)) {
      if (!ps.isRendered(field) || ps.isSrOnly(field) || field.disabled) continue;
      const cs = getComputedStyle(field);
      if (cs.backgroundImage !== 'none') continue;
      if (cs.boxShadow !== 'none' || cs.outlineStyle !== 'none') continue;
      const box0 = field.getBoundingClientRect();
      if (box0.width === 0 || box0.height === 0) continue;
      if (box0.bottom < 0 || box0.top > innerHeight) field.scrollIntoView({ block: 'center' });
      const box = field.getBoundingClientRect();
      const around = ps.backgroundBehind(field, box.left + box.width / 2, box.top + box.height / 2, false);
      if (!around) continue;
      // A side with no style, no width or a fully transparent colour is not an edge.
      const sides = ['Top', 'Right', 'Bottom', 'Left'].filter((s) => {
        const style2 = cs[`border${s}Style`];
        return (
          style2 !== 'none' &&
          style2 !== 'hidden' &&
          parseFloat(cs[`border${s}Width`]) > 0 &&
          ps.parseColor(cs[`border${s}Color`])[3] > 0
        );
      });
      if (sides.length === 0) continue; // a wrapper may draw the edge
      const edge = Math.max(
        ...sides.map((s) => {
          const c = ps.parseColor(cs[`border${s}Color`]);
          return ps.contrast(ps.blend(c, around, c[3]), around);
        }),
      );
      const fillColor = ps.parseColor(cs.backgroundColor);
      const fill = fillColor[3] === 0 ? 1 : ps.contrast(ps.blend(fillColor, around, fillColor[3]), around);
      if (edge < 3 - 0.005 && fill < 3 - 0.005) {
        found.push({
          selector: ps.selectorOf(field),
          message: `Field edge contrast is ${edge.toFixed(2)}:1, below 3:1`,
        });
      }
    }
    window.scrollTo(0, 0);
    return found;
  }, ctx?.piece?.scale ?? null);

  // Focus rings.
  await tabThrough(page, () => {
    const ps = window.__playstyle;
    const el = ps.activeElement();
    if (!el || el === document.body || el === document.documentElement) return 'end';
    if (ps.rings.has(el)) return 'end';
    const cs = getComputedStyle(el);
    const layers = [];
    if (cs.outlineStyle !== 'none' && cs.outlineStyle !== 'auto' && parseFloat(cs.outlineWidth) > 0) {
      layers.push({ raw: `outline ${cs.outlineStyle} ${cs.outlineWidth} ${cs.outlineColor}`, color: cs.outlineColor });
    }
    // box-shadow: "<color> x y blur spread [inset], ..." with commas inside colours.
    const parts = [];
    let depth = 0;
    let start = 0;
    for (let i = 0; i < cs.boxShadow.length; i++) {
      const ch = cs.boxShadow[i];
      if (ch === '(') depth++;
      else if (ch === ')') depth--;
      else if (ch === ',' && depth === 0) {
        parts.push(cs.boxShadow.slice(start, i).trim());
        start = i + 1;
      }
    }
    parts.push(cs.boxShadow.slice(start).trim());
    for (const part of parts) {
      if (part === 'none' || /\binset\b/.test(part)) continue;
      const color = part.match(/^[a-z-]+\([^)]*\)/i)?.[0] ?? part.match(/[a-z-]+\([^)]*\)$/i)?.[0];
      const nums = (part.match(/-?[\d.]+px/g) || []).map(parseFloat);
      if (!color || nums.length < 4) continue;
      const [, , blur, spread] = nums;
      if (blur === 0 && spread >= 1) layers.push({ raw: part, color });
    }
    const box = el.getBoundingClientRect();
    const bg = ps.backgroundBehind(el, box.left + box.width / 2, box.top + box.height / 2, false);
    const border = ['Top', 'Right', 'Bottom', 'Left'].map((s) => cs[`border${s}Color`]).join(' ');
    ps.rings.set(el, { layers, bg, border });
    return 'next';
  });
  const rings = await page.evaluate(() => {
    const ps = window.__playstyle;
    document.activeElement?.blur();
    const found = [];
    for (const [el, ring] of ps.rings) {
      if (ring.layers.length === 0 || !ring.bg) continue;
      const cs = getComputedStyle(el);
      const border = ['Top', 'Right', 'Bottom', 'Left'].map((s) => cs[`border${s}Color`]).join(' ');
      if (border !== ring.border) continue; // the border changes too: the ring is not alone
      // A layer is new on focus when the unfocused element does not have it.
      const fresh = ring.layers.filter((l) =>
        l.raw.startsWith('outline') ? cs.outlineStyle === 'none' : !cs.boxShadow.includes(l.raw),
      );
      if (fresh.length === 0) continue;
      const best = Math.max(
        ...fresh.map((l) => {
          const c = ps.parseColor(l.color);
          return ps.contrast(ps.blend(c, ring.bg, c[3]), ring.bg);
        }),
      );
      if (best < 3 - 0.005) {
        found.push({
          selector: ps.selectorOf(el),
          message: `Focus ring contrast is ${best.toFixed(2)}:1, below 3:1`,
        });
      }
    }
    document.querySelector('style[data-playstyle="contrast"]')?.remove();
    window.scrollTo(0, 0);
    return found;
  });
  return [...findings, ...rings];
}
