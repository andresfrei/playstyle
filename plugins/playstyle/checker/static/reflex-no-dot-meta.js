// reflex/no-dot-meta: no middle-dot meta strings, decorative status dots or pulsing dots
// (web and native).
// Text: a JSX text or string with a middle dot or bullet between two pieces of text ("3 min ·
// Cooking"), and a CSS content value that is only such a dot. Styles: a box that is a small solid
// circle (equal width and height of 12 px or less, radius at least half, a background) is a
// decorative dot; one that also names a pulse, ping or blink animation is a pulsing dot.
import { parseValue } from './lib/value.js';
import { toPx } from './lib/units.js';
import { hasWord } from './lib/words.js';
import { lastDecl } from './lib/style.js';

export const id = 'reflex/no-dot-meta';
export const classes = 'unread';

const DOTS = new Set(['·', '•', '∙', '⋅']);
const MAX_DOT = 12;

function hasDotSeparator(text) {
  const chars = [...text];
  for (let i = 1; i < chars.length - 1; i += 1) {
    if (!DOTS.has(chars[i])) continue;
    const before = chars.slice(0, i).join('').trim();
    const after = chars.slice(i + 1).join('').trim();
    if (before !== '' && after !== '') return true;
  }
  return false;
}

function unescapeCss(text) {
  let out = '';
  for (let i = 0; i < text.length; i += 1) {
    if (text[i] !== '\\') {
      out += text[i];
      continue;
    }
    let hex = '';
    while (hex.length < 6 && i + 1 < text.length && '0123456789abcdefABCDEF'.includes(text[i + 1])) {
      i += 1;
      hex += text[i];
    }
    if (hex !== '') out += String.fromCodePoint(parseInt(hex, 16));
    else if (i + 1 < text.length) {
      i += 1;
      out += text[i];
    }
  }
  return out;
}

const px = (decl, kind) => (decl && decl.literal !== null ? toPx(decl.literal.trim(), kind !== 'css') : null);

export function check({ model, report }) {
  for (const t of model.texts) {
    if (t.kind !== 'jsx' && t.kind !== 'string') continue;
    if (hasDotSeparator(t.value)) report(t, `"${t.value.trim().slice(0, 30)}" joins meta with a dot: use separate fields or a plain separator.`);
  }
  for (const block of model.blocks) {
    for (const d of block.decls) {
      if (d.prop !== 'content' || d.literal === null) continue;
      for (const n of parseValue(d.literal)) {
        if (n.type === 'string' && [...unescapeCss(n.value).trim()].length === 1 && DOTS.has(unescapeCss(n.value).trim())) {
          report(d, 'content is a decorative dot: remove it.');
        }
      }
    }
    if (block.inKeyframes) continue;
    const w = px(lastDecl(block, 'width'), block.kind);
    const h = px(lastDecl(block, 'height'), block.kind);
    if (w === null || h === null || w !== h || w <= 0 || w > MAX_DOT) continue;
    const radiusDecl = lastDecl(block, 'border-radius');
    const radiusText = radiusDecl && radiusDecl.literal !== null ? radiusDecl.literal.trim() : '';
    const radius = radiusText.endsWith('%') ? (parseFloat(radiusText) >= 50 ? w : 0) : px(radiusDecl, block.kind);
    const filled = block.decls.some((d) => (d.prop === 'background-color' || d.prop === 'background') && d.literal !== 'transparent' && d.literal !== 'none');
    if (radius === null || radius < w / 2 || !filled) continue;
    const anim = lastDecl(block, 'animation') ?? lastDecl(block, 'animation-name');
    const pulsing = anim && anim.literal !== null && hasWord(anim.literal, 'pulse', 'ping', 'blink');
    report(block.decls[0] ?? block, pulsing ? 'A pulsing dot: use text or an icon for status.' : `A ${w} px solid dot: use text or an icon for status.`);
  }
}
