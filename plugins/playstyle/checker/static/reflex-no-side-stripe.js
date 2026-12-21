// reflex/no-side-stripe: no thick coloured stripe on one side of a card (web and native).
// A style whose border is 3 px or thicker on exactly one side and at most 1 px on the others,
// on a box that reads as a card: it has a border radius, a background, a shadow or an elevation.
// Side widths come from border, border-width, border-<side>, border-<side>-width and the
// logical (inline-start/end) and React Native (start/end) forms, read in source order.
import { parseValue } from './lib/value.js';
import { toPx } from './lib/units.js';

export const id = 'reflex/no-side-stripe';
export const classes = 'unread';

const THICK = 3;
const ALIAS = {
  'inline-start': 'left', 'inline-end': 'right', 'block-start': 'top', 'block-end': 'bottom', start: 'left', end: 'right',
};

function firstLength(value, numberIsPx) {
  for (const n of parseValue(value)) {
    if (n.type !== 'word') continue;
    const px = toPx(n.value, numberIsPx);
    if (px !== null) return px;
    if (n.value.toLowerCase() === 'thin') return 1;
    if (n.value.toLowerCase() === 'medium') return 3;
    if (n.value.toLowerCase() === 'thick') return 5;
  }
  return null;
}

function sideWidths(block) {
  const w = { top: 0, right: 0, bottom: 0, left: 0 };
  const numberIsPx = block.kind !== 'css';
  for (const d of block.decls) {
    if (d.text === null) continue;
    const prop = d.prop;
    if (prop === 'border' || prop === 'border-width') {
      const lengths = parseValue(d.text).filter((n) => n.type === 'word').map((n) => toPx(n.value, numberIsPx)).filter((v) => v !== null);
      if (lengths.length === 0) {
        if (prop === 'border' && d.text.trim() === 'none') Object.assign(w, { top: 0, right: 0, bottom: 0, left: 0 });
        continue;
      }
      const [t, r = t, b = t, l = r] = prop === 'border' ? [lengths[0]] : lengths;
      Object.assign(w, { top: t, right: r, bottom: b, left: l });
      continue;
    }
    if (!prop.startsWith('border-')) continue;
    const rest = prop.slice('border-'.length);
    const isWidth = rest.endsWith('-width');
    const sideName = isWidth ? rest.slice(0, -'-width'.length) : rest;
    const side = ALIAS[sideName] ?? sideName;
    if (!(side in w)) continue;
    if (isWidth) {
      const px = toPx(d.text, numberIsPx);
      if (px !== null) w[side] = px;
    } else if (!rest.endsWith('-color') && !rest.endsWith('-style') && !rest.endsWith('-radius')) {
      const px = firstLength(d.text, numberIsPx);
      if (px !== null) w[side] = px;
      else if (d.text.trim() === 'none') w[side] = 0;
    }
  }
  return w;
}

function cardLike(block) {
  return block.decls.some((d) => {
    if (d.text === '0' || d.text === 'none' || d.text === 'transparent') return false;
    return (
      d.prop === 'background-color' || d.prop === 'background' || d.prop === 'box-shadow' || d.prop === 'elevation' ||
      d.prop === 'shadow-opacity' || (d.prop.endsWith('-radius') && d.prop.startsWith('border-'))
    );
  });
}

export function check({ model, report }) {
  for (const block of model.blocks) {
    if (block.inKeyframes) continue;
    const w = sideWidths(block);
    const sides = Object.keys(w);
    const thick = sides.filter((s) => w[s] >= THICK);
    if (thick.length !== 1) continue;
    if (!sides.every((s) => s === thick[0] || w[s] <= 1)) continue;
    if (!cardLike(block)) continue;
    const at = block.decls.find((d) => d.prop.startsWith('border-') && d.text !== null && !d.prop.endsWith('-radius')) ?? block;
    report(at, `${w[thick[0]]} px ${thick[0]} border on a card: a coloured side stripe is a template tell; use a full border or none.`);
  }
}
