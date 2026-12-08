// Which properties are spacing, radius or size, and the raw lengths a declaration sets.
import { parseValue } from './value.js';
import { toPx } from './units.js';

const SIDES = ['', '-top', '-right', '-bottom', '-left', '-inline', '-block', '-inline-start', '-inline-end', '-block-start', '-block-end', '-horizontal', '-vertical', '-start', '-end'];

export const SPACING_PROPS = new Set([
  'gap', 'row-gap', 'column-gap', 'grid-gap',
  ...SIDES.map((s) => `margin${s}`),
  ...SIDES.map((s) => `padding${s}`),
]);

export const RADIUS_PROPS = new Set([
  'border-radius', 'border-top-left-radius', 'border-top-right-radius', 'border-bottom-left-radius',
  'border-bottom-right-radius', 'border-top-start-radius', 'border-top-end-radius',
  'border-bottom-start-radius', 'border-bottom-end-radius', 'border-start-start-radius',
  'border-start-end-radius', 'border-end-start-radius', 'border-end-end-radius',
]);

export const SIZE_PROPS = new Set([
  'width', 'height', 'min-width', 'min-height', 'max-width', 'max-height', 'inline-size', 'block-size',
]);

export function categoryOf(prop) {
  if (SPACING_PROPS.has(prop)) return 'spacing';
  if (RADIUS_PROPS.has(prop)) return 'radius';
  if (SIZE_PROPS.has(prop)) return 'size';
  return null;
}

// The raw pixel lengths a declaration sets: [{ px, text }]. Zero, auto, percentages, var() and
// other non-lengths are left out.
export function rawLengths(decl) {
  const out = [];
  const numberIsPx = decl.block.kind !== 'css';
  for (const value of decl.values) {
    for (const node of parseValue(value)) {
      if (node.type !== 'word') continue;
      const px = toPx(node.value, numberIsPx);
      if (px === null || px === 0) continue;
      out.push({ px: Math.abs(px), text: node.value });
    }
  }
  return out;
}
