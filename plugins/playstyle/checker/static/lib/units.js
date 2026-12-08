// Lengths and durations in CSS and React Native values.
import { parseValue } from './value.js';

// em depends on the element's inherited font size, so it cannot be resolved statically and gives
// null. rem is taken as 16 px, the browser default.
const UNIT_PX = { px: 1, rem: 16, pt: 4 / 3, '': 1 };

// { n, unit } of a word such as "12px", "-0.5em", "16"; null when it is not a number.
export function parseNumber(word) {
  const text = String(word).trim();
  let end = 0;
  if (text[end] === '-' || text[end] === '+') end += 1;
  const digitsFrom = end;
  while (end < text.length && ((text[end] >= '0' && text[end] <= '9') || text[end] === '.')) end += 1;
  if (end === digitsFrom) return null;
  const n = Number(text.slice(0, end));
  if (Number.isNaN(n)) return null;
  return { n, unit: text.slice(end).toLowerCase() };
}

// Pixels of a length. A bare number is pixels only where numberIsPx (React Native, inline styles);
// in CSS a bare number is only a length when it is 0. Returns null when it cannot be said.
export function toPx(word, numberIsPx) {
  const parsed = parseNumber(word);
  if (!parsed) return null;
  if (parsed.unit === '') return numberIsPx || parsed.n === 0 ? parsed.n : null;
  const factor = UNIT_PX[parsed.unit];
  return factor === undefined ? null : parsed.n * factor;
}

// Pixel lengths of every top-level word of a value ("4px 8px" -> [4, 8]); non-lengths are null.
export function lengthWords(value, numberIsPx) {
  return parseValue(value)
    .filter((n) => n.type === 'word' || n.type === 'func')
    .map((n) => (n.type === 'word' ? toPx(n.value, numberIsPx) : null));
}

// Seconds of a duration word ("200ms", "0.3s"); null otherwise.
export function toSeconds(word) {
  const parsed = parseNumber(word);
  if (!parsed) return null;
  if (parsed.unit === 's') return parsed.n;
  if (parsed.unit === 'ms') return parsed.n / 1000;
  return null;
}
