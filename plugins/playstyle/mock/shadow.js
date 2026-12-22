// One shadow layer, read the same way from a token and from an artboard so both compare.
// Not checker/static/lib/shadow.js: that one drops the spread and whatever it cannot resolve,
// and here each of those has to be compared or said.
import { findColorLiterals } from '../checker/static/lib/color.js';
import { toPx } from '../checker/static/lib/units.js';
import { readColor, sameColor, distance } from './colors.js';
import { nodeText } from './nodes.js';

// { x, y, blur, spread, inset, color } (color null: the text colour), or { unread: reason }.
export function readLayer(nodes) {
  const lengths = [];
  let color = null;
  let inset = false;
  for (const node of nodes) {
    const text = nodeText(node);
    const px = node.type === 'word' ? toPx(node.value, false) : null;
    if (node.type === 'unresolved') return { unread: `var(--${node.name}) is not defined in the artboard` };
    if (text.includes('§')) return { unread: 'the value comes from the script ({{ … }})' };
    if (px !== null) lengths.push(px);
    else if (node.type === 'word' && node.value.toLowerCase() === 'inset') inset = true;
    else if (findColorLiterals([node]).length > 0 || /^(?:transparent|currentcolor)$/i.test(text)) color = readColor(text);
    else return { unread: `${text} cannot be read in a shadow` };
  }
  if (lengths.length < 2 || lengths.length > 4) return { unread: 'not two to four lengths' };
  const [x, y, blur = 0, spread = 0] = lengths;
  return { x, y, blur, spread, inset, color: color?.norm === 'currentcolor' ? null : color };
}

const SIZES = ['x', 'y', 'blur', 'spread'];

export const sameLayer = (a, b) =>
  SIZES.every((k) => a[k] === b[k]) &&
  a.inset === b.inset &&
  (a.color && b.color ? sameColor(a.color, b.color) : !a.color && !b.color);

export const layerDistance = (a, b) =>
  SIZES.reduce((sum, k) => sum + Math.abs(a[k] - b[k]), a.inset === b.inset ? 0 : 100) +
  (a.color && b.color ? Math.min(distance(a.color, b.color), 450) / 10 : 0);
