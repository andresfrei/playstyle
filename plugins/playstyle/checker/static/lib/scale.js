// Which properties and Tailwind utilities are spacing, radius or size, and the raw lengths a
// declaration or a class sets.
import { parseValue } from './value.js';
import { parseNumber, toPx } from './units.js';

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

// The utilities of Tailwind 4.3.5 (and of v3) in each category. A named value (p-4, rounded-lg) is a
// step of a scale already, so only what is written by hand in one of them is read.
const BOX_SIDES = ['', 'x', 'y', 't', 'r', 'b', 'l', 's', 'e', 'bs', 'be'];
const CORNERS = ['', 't', 'r', 'b', 'l', 's', 'e', 'tl', 'tr', 'br', 'bl', 'ss', 'se', 'ee', 'es'];
const UTILITY_CATEGORIES = new Map(
  Object.entries({
    spacing: [...['p', 'm'].flatMap((u) => BOX_SIDES.map((s) => `${u}${s}`)), 'gap', 'gap-x', 'gap-y', 'space-x', 'space-y'],
    radius: CORNERS.map((c) => (c ? `rounded-${c}` : 'rounded')),
    size: ['w', 'h', 'min-w', 'min-h', 'max-w', 'max-h', 'size'],
  }).flatMap(([category, utilities]) => utilities.map((utility) => [utility, category])),
);

// The top-level lengths of some values: zero, auto, percentages, var() and other non-lengths are
// left out, and a negative counts by its absolute value.
function lengthsOf(values, numberIsPx) {
  const out = [];
  for (const value of values) {
    for (const node of parseValue(value)) {
      if (node.type !== 'word') continue;
      const px = toPx(node.value, numberIsPx);
      if (px === null || px === 0) continue;
      out.push({ px: Math.abs(px), text: node.value });
    }
  }
  return out;
}

// The raw pixel lengths a declaration sets: [{ px, text }].
export function rawLengths(decl) {
  return lengthsOf(decl.values, decl.block.kind !== 'css');
}

// { category, lengths } of a class with a value written by hand (p-[13px], [padding:13px]), or null.
// A bare number is not a length. NativeWind's rem is not the web's 16 px, so on native a rem length
// is left out.
export function classLengths({ base, property, arbitrary }, platform) {
  if (!arbitrary) return null;
  const category = property === null ? UTILITY_CATEGORIES.get(base) : categoryOf(property);
  if (!category) return null;
  const lengths = lengthsOf([arbitrary.value], false);
  return { category, lengths: platform === 'native' ? lengths.filter((l) => parseNumber(l.text).unit !== 'rem') : lengths };
}
