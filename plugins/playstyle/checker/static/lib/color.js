// Colour literals: finding them in a parsed value, reading them, and contrast.
import { visit } from './value.js';

const NAMED = new Set((
  'aliceblue antiquewhite aqua aquamarine azure beige bisque black blanchedalmond blue blueviolet brown ' +
  'burlywood cadetblue chartreuse chocolate coral cornflowerblue cornsilk crimson cyan darkblue darkcyan ' +
  'darkgoldenrod darkgray darkgreen darkgrey darkkhaki darkmagenta darkolivegreen darkorange darkorchid ' +
  'darkred darksalmon darkseagreen darkslateblue darkslategray darkslategrey darkturquoise darkviolet ' +
  'deeppink deepskyblue dimgray dimgrey dodgerblue firebrick floralwhite forestgreen fuchsia gainsboro ' +
  'ghostwhite gold goldenrod gray green greenyellow grey honeydew hotpink indianred indigo ivory khaki ' +
  'lavender lavenderblush lawngreen lemonchiffon lightblue lightcoral lightcyan lightgoldenrodyellow ' +
  'lightgray lightgreen lightgrey lightpink lightsalmon lightseagreen lightskyblue lightslategray ' +
  'lightslategrey lightsteelblue lightyellow lime limegreen linen magenta maroon mediumaquamarine ' +
  'mediumblue mediumorchid mediumpurple mediumseagreen mediumslateblue mediumspringgreen mediumturquoise ' +
  'mediumvioletred midnightblue mintcream mistyrose moccasin navajowhite navy oldlace olive olivedrab ' +
  'orange orangered orchid palegoldenrod palegreen paleturquoise palevioletred papayawhip peachpuff peru ' +
  'pink plum powderblue purple rebeccapurple red rosybrown royalblue saddlebrown salmon sandybrown ' +
  'seagreen seashell sienna silver skyblue slateblue slategray slategrey snow springgreen steelblue tan ' +
  'teal thistle tomato turquoise violet wheat white whitesmoke yellow yellowgreen'
).split(' '));

const NAMED_RGB = {
  black: [0, 0, 0], white: [255, 255, 255], red: [255, 0, 0], lime: [0, 255, 0], blue: [0, 0, 255],
  yellow: [255, 255, 0], gray: [128, 128, 128], grey: [128, 128, 128], silver: [192, 192, 192],
  green: [0, 128, 0], navy: [0, 0, 128], maroon: [128, 0, 0], orange: [255, 165, 0],
  purple: [128, 0, 128], teal: [0, 128, 128],
};

const COLOR_FUNCS = new Set(['rgb', 'rgba', 'hsl', 'hsla', 'hwb', 'lab', 'lch', 'oklab', 'oklch', 'color']);

const COLOR_PROPS = new Set([
  'color', 'background', 'background-image', 'border', 'border-top', 'border-right', 'border-bottom',
  'border-left', 'border-inline', 'border-block', 'border-inline-start', 'border-inline-end',
  'outline', 'fill', 'stroke', 'box-shadow', 'text-shadow', 'text-decoration', 'filter',
  'text-emphasis', 'column-rule', 'text-stroke',
]);

// Does the property carry a colour (directly or inside a shorthand)?
export const isColorProp = (prop) => COLOR_PROPS.has(prop) || prop.endsWith('-color') || prop === 'color';

const isHexWord = (value) => {
  if (value[0] !== '#') return false;
  const digits = value.slice(1);
  if (![3, 4, 6, 8].includes(digits.length)) return false;
  for (const ch of digits.toLowerCase()) {
    if (!((ch >= '0' && ch <= '9') || (ch >= 'a' && ch <= 'f'))) return false;
  }
  return true;
};

// Colour literals in a parsed value: [{ text, kind }] with kind hex | function | named.
// A colour function whose arguments use var() or env() is built from tokens and is not a literal.
// Named colours are only looked for when names is true (colour-bearing properties).
export function findColorLiterals(nodes, { names = true } = {}) {
  const found = [];
  const walkNodes = (list) => {
    for (const node of list) {
      if (node.type === 'word') {
        const lower = node.value.toLowerCase();
        if (isHexWord(node.value)) found.push({ text: node.value, kind: 'hex' });
        else if (names && NAMED.has(lower)) found.push({ text: node.value, kind: 'named' });
      } else if (node.type === 'func') {
        if (COLOR_FUNCS.has(node.name)) {
          let usesToken = false;
          visit(node.args, (n) => {
            if (n.type === 'func' && (n.name === 'var' || n.name === 'env')) usesToken = true;
          });
          if (!usesToken) found.push({ text: `${node.name}(...)`, kind: 'function' });
        } else if (node.name !== 'var' && node.name !== 'env' && node.name !== 'url') {
          walkNodes(node.args);
        }
      }
    }
  };
  walkNodes(nodes);
  return found;
}

const clamp = (n, lo, hi) => Math.min(hi, Math.max(lo, n));

function hslToRgb(h, s, l) {
  const k = (n) => (n + h / 30) % 12;
  const a = s * Math.min(l, 1 - l);
  const f = (n) => l - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)));
  return [f(0) * 255, f(8) * 255, f(4) * 255];
}

const numberOf = (node) => {
  if (!node || node.type !== 'word') return null;
  const text = node.value;
  const percent = text.endsWith('%');
  const bare = percent ? text.slice(0, -1) : text.endsWith('deg') ? text.slice(0, -3) : text;
  const n = Number(bare);
  return Number.isNaN(n) ? null : { n, percent };
};

// { r, g, b, a } (0-255, alpha 0-1) of a hex, rgb(), hsl() or basic named colour; null otherwise.
export function parseColor(text) {
  const nodes = [];
  const parsed = String(text).trim();
  if (parsed[0] === '#') {
    if (!isHexWord(parsed)) return null;
    let hex = parsed.slice(1);
    if (hex.length <= 4) hex = [...hex].map((c) => c + c).join('');
    const read = (i) => parseInt(hex.slice(i, i + 2), 16);
    return { r: read(0), g: read(2), b: read(4), a: hex.length === 8 ? read(6) / 255 : 1 };
  }
  const lower = parsed.toLowerCase();
  if (NAMED_RGB[lower]) {
    const [r, g, b] = NAMED_RGB[lower];
    return { r, g, b, a: 1 };
  }
  if (lower === 'transparent') return { r: 0, g: 0, b: 0, a: 0 };
  const open = lower.indexOf('(');
  if (open === -1 || !lower.endsWith(')')) return null;
  const name = lower.slice(0, open);
  if (!['rgb', 'rgba', 'hsl', 'hsla'].includes(name)) return null;
  const inner = lower.slice(open + 1, -1).split('/').join(' / ').split(',').join(' ');
  for (const part of inner.split(' ')) if (part !== '') nodes.push(part);
  const slash = nodes.indexOf('/');
  const channels = (slash === -1 ? nodes.slice(0, 3) : nodes.slice(0, slash)).map((w) => numberOf({ type: 'word', value: w }));
  const alphaWord = slash === -1 ? nodes[3] : nodes[slash + 1];
  if (channels.length !== 3 || channels.some((c) => c === null)) return null;
  let a = 1;
  if (alphaWord !== undefined) {
    const alpha = numberOf({ type: 'word', value: alphaWord });
    if (!alpha) return null;
    a = alpha.percent ? alpha.n / 100 : alpha.n;
  }
  if (name.startsWith('rgb')) {
    const [r, g, b] = channels.map((c) => clamp(c.percent ? (c.n / 100) * 255 : c.n, 0, 255));
    return { r, g, b, a };
  }
  const [h, s, l] = channels;
  const [r, g, b] = hslToRgb(((h.n % 360) + 360) % 360, clamp(s.n, 0, 100) / 100, clamp(l.n, 0, 100) / 100);
  return { r, g, b, a };
}

const channel = (v) => {
  const s = v / 255;
  return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
};

export const luminance = ({ r, g, b }) => 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);

export function contrastRatio(a, b) {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

// Is the colour clearly chromatic (not a grey)? Used to tell a glow from a plain shadow.
export function isChromatic(color) {
  const max = Math.max(color.r, color.g, color.b);
  const min = Math.min(color.r, color.g, color.b);
  return max - min > 40;
}
