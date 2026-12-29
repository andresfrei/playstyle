// When two written values are the same value, when a text is plainly one value, and where a
// text still holds one. A value has a `kind`: color, length, lineHeight, weight or shadow.
import { parseColor } from '../checker/static/lib/color.js';
import { parseNumber, toPx } from '../checker/static/lib/units.js';
import { colorKind } from '../tokens/merge.js';

export const ALIAS = /^\{([^{}]+)\}$/;
const NUMBER = /^-?(?:\d+\.?\d*|\.\d+)(?:px|rem|em|%|pt)?$/i;
const WEIGHTS = { normal: 400, bold: 700 };
const COLOR_IN_TEXT = /(?<![\w-])(?:#[0-9a-f]+|(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch|color)\([^()]*\))(?![\w-])/gi;
const NUMBER_IN_TEXT = /(?<![\w.#-])-?(?:\d*\.)?\d+(?:px|rem|em|pt|%)?(?![\w%]|\.\d)/gi;

export const spaces = (text) => text.replace(/\s+/g, ' ').replace(/ ?([(),/]) ?/g, '$1').trim();

export function sameColor(a, b) {
  // parseColor reads past extra words, so it only gets a text that is one colour.
  const x = colorKind(a) && parseColor(a);
  const y = colorKind(b) && parseColor(b);
  if (x && y) {
    return ['r', 'g', 'b'].every((k) => Math.round(x[k]) === Math.round(y[k])) && Math.abs(x.a - y.a) < 0.002;
  }
  return spaces(a).toLowerCase() === spaces(b).toLowerCase();
}

// A bare number is pixels in a length and a ratio in a line height.
function sameNumber(a, b, bareIsPx) {
  const x = parseNumber(a);
  const y = parseNumber(b);
  if (!x || !y) return false;
  if (x.unit === y.unit) return x.n === y.n;
  if (!bareIsPx && (x.unit === '' || y.unit === '')) return false;
  const px = toPx(a, true);
  const other = toPx(b, true);
  return px !== null && other !== null && Math.abs(px - other) < 1e-6;
}

export function same(kind, a, b) {
  if (kind === 'color') return sameColor(a, b);
  if (spaces(a) === spaces(b)) return true;
  if (kind === 'shadow') return false;
  if (kind === 'weight') return (WEIGHTS[a.toLowerCase()] ?? Number(a)) === (WEIGHTS[b.toLowerCase()] ?? Number(b));
  return NUMBER.test(a) && NUMBER.test(b) && sameNumber(a, b, kind === 'length');
}

function isShadow(text) {
  if (text.toLowerCase() === 'none') return true;
  const layers = text.replace(COLOR_IN_TEXT, ' ').split(',');
  return layers.every((layer) => {
    const words = layer.split(/\s+/).filter(Boolean);
    const lengths = words.filter((w) => NUMBER.test(w)).length;
    return lengths >= 2 && words.every((w) => NUMBER.test(w) || w.toLowerCase() === 'inset' || colorKind(w) === 'named');
  });
}

// Is the whole text one value of this kind, so that replacing it loses nothing?
export function isPlain(kind, text) {
  if (kind === 'color') return colorKind(text) !== null || ALIAS.test(text);
  if (kind === 'shadow') return isShadow(text);
  if (kind === 'weight') return /^\d{1,4}(?: \d{1,4})?$/.test(text) || text.toLowerCase() in WEIGHTS;
  return NUMBER.test(text);
}

const escape = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// Every value of a kind that a text with other words holds, as written there.
export function valuesIn(kind, text) {
  if (kind === 'color') {
    const aliases = text.match(/\{[^{}]+\}/g) ?? [];
    const rest = text.replace(/\{[^{}]+\}/g, ' ');
    const named = (rest.match(/(?<![\w#-])[a-z]+(?![\w(-])/gi) ?? []).filter((w) => colorKind(w) === 'named');
    return [...aliases, ...(rest.match(COLOR_IN_TEXT) ?? []), ...named];
  }
  // The hyphen of a range such as 8px-10px is not a sign, and any unit counts.
  const ranged = text.replace(/(?<=\d|%|px|rem|em|pt)-(?=\.?\d)/gi, ' - ');
  const numbers = ranged.match(/(?<![\w.#-])-?(?:\d*\.)?\d+(?:[a-z]+|%)?(?![\w%]|\.\d)/gi) ?? [];
  return kind === 'weight' ? [...numbers, ...(text.match(/\b(?:normal|bold)\b/gi) ?? [])] : numbers;
}

// The first place where a text holds a value whole, as it is written there; null without one.
export function find(kind, value, text) {
  if (kind === 'color') {
    // A colour named in words is also the same colour written in hex or as a function.
    if (colorKind(value) === 'named') {
      const word = new RegExp(`(?<![\\w#-])${escape(value)}(?![\\w-])`, 'i').exec(text);
      if (word) return word[0];
    }
    const found = [...text.matchAll(COLOR_IN_TEXT)].find((m) => sameColor(m[0], value));
    if (found) return found[0];
  } else if (kind !== 'shadow' && kind !== 'family' && NUMBER.test(value)) {
    return [...text.matchAll(NUMBER_IN_TEXT)].find((m) => same(kind, m[0], value))?.[0] ?? null;
  }
  const loose = spaces(value).split(/([(),/ ])/).filter((p) => p !== '')
    .map((p) => (p === ' ' ? '\\s+' : /^[(),/]$/.test(p) ? `\\s*${escape(p)}\\s*` : escape(p)))
    .join('');
  return new RegExp(`(?<![\\w.#-])${loose}(?![\\w-])`, kind === 'color' || kind === 'family' ? 'i' : '').exec(text)?.[0] ?? null;
}
