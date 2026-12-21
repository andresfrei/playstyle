// reflex/no-emoji-icons: no emoji standing in for an icon; one icon library (web and native).
// A JSX text or string literal that is only emoji, or starts with one, and a CSS content
// declaration that does. And a file that imports icons from more than one icon library or set
// (@expo/vector-icons and react-native-vector-icons count one set per imported name). Icons used
// across files are not compared. An import of the project's own code (a relative path, or one that
// starts with @/, ~/, # or src/) is not an icon library.
import { parseValue } from './lib/value.js';

export const id = 'reflex/no-emoji-icons';
export const classes = 'none';

const PICTO = /\p{Extended_Pictographic}/u;
const PRESENTED = /\p{Emoji_Presentation}/u;

// Is this code point an emoji drawn as a picture (not a text symbol such as a copyright sign)?
function isEmoji(char, next) {
  return PRESENTED.test(char) || (PICTO.test(char) && next === '️');
}

export function startsWithEmoji(text) {
  const chars = [...text.trim()];
  return chars.length > 0 && isEmoji(chars[0], chars[1]);
}

// Decodes CSS escapes such as \1F525 so a content: "\1F525" value can be read.
function cssUnescape(text) {
  let out = '';
  for (let i = 0; i < text.length; i += 1) {
    if (text[i] !== '\\') {
      out += text[i];
      continue;
    }
    let hex = '';
    while (hex.length < 6 && i + 1 < text.length && /[0-9a-fA-F]/.test(text[i + 1])) {
      i += 1;
      hex += text[i];
    }
    if (hex !== '') {
      out += String.fromCodePoint(parseInt(hex, 16));
      if (text[i + 1] === ' ') i += 1;
    } else if (i + 1 < text.length) {
      i += 1;
      out += text[i];
    }
  }
  return out;
}

const SET_LIBS = ['@expo/vector-icons', 'react-native-vector-icons'];
const OWN_PREFIXES = ['./', '../', '@/', '~/', '#', 'src/'];

const isOwnCode = (source) => source === '.' || source === '..' || OWN_PREFIXES.some((p) => source.startsWith(p));

export function check({ model, report }) {
  for (const t of model.texts) {
    if (startsWithEmoji(t.value)) report(t, `"${t.value.trim().slice(0, 20)}" starts with an emoji: use an icon from the icon library.`);
  }
  for (const block of model.blocks) {
    for (const d of block.decls) {
      if (d.prop !== 'content' || d.literal === null) continue;
      for (const n of parseValue(d.literal)) {
        if (n.type === 'string' && startsWithEmoji(cssUnescape(n.value))) report(d, 'content holds an emoji: use an icon from the icon library.');
      }
    }
  }
  const families = new Map();
  for (const imp of model.imports) {
    if (isOwnCode(imp.source)) continue;
    const s = imp.source.toLowerCase();
    const iconLib = s.includes('icon') || s.includes('lucide') || s.includes('phosphor') || s.includes('tabler');
    if (!iconLib) continue;
    const setLib = SET_LIBS.find((l) => imp.source === l || imp.source.startsWith(`${l}/`));
    const keys = setLib
      ? imp.source === setLib
        ? [...imp.locals.values()].filter((v) => v !== 'default' && v !== '*').map((v) => `${setLib}:${v}`)
        : [imp.source]
      : [imp.source];
    for (const key of keys) if (!families.has(key)) families.set(key, imp);
  }
  if (families.size > 1) {
    const [, ...rest] = [...families.entries()];
    for (const [key, imp] of rest) report(imp, `${key} is a second icon library or set in this file: keep one.`);
  }
}
