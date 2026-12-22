// Comparing colours: as RGBA when the library can read them, else by their text.
import { parseColor } from '../checker/static/lib/color.js';

export const normalizeText = (text) => text.toLowerCase().replace(/\s+/g, ' ').replace(/\s?([(),/])\s?/g, '$1').trim();

export function readColor(text) {
  const rgba = parseColor(text);
  return { text, norm: normalizeText(text), rgba: rgba && Object.values(rgba).every(Number.isFinite) ? rgba : null };
}

// Half a step of alpha apart is the same byte: #ffffff1f is rgba(255,255,255,.12).
export function sameColor(a, b) {
  if (!a.rgba || !b.rgba) return a.norm === b.norm;
  return ['r', 'g', 'b'].every((k) => Math.round(a.rgba[k]) === Math.round(b.rgba[k])) && Math.abs(a.rgba.a - b.rgba.a) < 0.0045;
}

export function distance(a, b) {
  if (!a.rgba || !b.rgba) return Infinity;
  return Math.hypot(a.rgba.r - b.rgba.r, a.rgba.g - b.rgba.g, a.rgba.b - b.rgba.b, (a.rgba.a - b.rgba.a) * 255);
}
