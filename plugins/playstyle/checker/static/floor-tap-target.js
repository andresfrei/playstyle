// floor/tap-target: touch targets at least 44 px, hit area included.
// Native only. A Pressable or Touchable* whose resolved style gives a height, width, minHeight or
// minWidth under 44, with hitSlop adding less than the difference. An element whose size comes
// from padding or content has no number to read, so it is left to the rendered check.
// Web is skipped on purpose: rules.md assigns the web half of this rule to the rendered checker,
// which measures targets at phone width, so this module exports platforms = ['native'] and the
// runner does not hand it web files.
import { resolveStyle, stylePx } from './lib/style.js';
import { objectEntries, loc } from './lib/ast.js';
import { getAttr } from './lib/jsx.js';

export const id = 'floor/tap-target';
export const classes = 'unread';
export const platforms = ['native'];

const MIN = 44;
const NATIVE = new Set(['Pressable', 'TouchableOpacity', 'TouchableHighlight', 'TouchableWithoutFeedback', 'TouchableNativeFeedback']);

// hitSlop as { top, bottom, left, right } in pixels, or null when it cannot be read.
function hitSlop(el) {
  const attr = getAttr(el, 'hitSlop');
  if (!attr) return { top: 0, bottom: 0, left: 0, right: 0 };
  if (attr.kind === 'number') return { top: attr.value, bottom: attr.value, left: attr.value, right: attr.value };
  const entries = objectEntries(attr.valueNode);
  if (entries.size === 0) return null;
  const read = (k) => {
    const e = entries.get(k);
    if (!e) return 0;
    return e.literal.kind === 'number' ? e.literal.value : null;
  };
  const slop = { top: read('top'), bottom: read('bottom'), left: read('left'), right: read('right') };
  return Object.values(slop).includes(null) ? null : slop;
}

function axis(style, props) {
  const sizes = props.map((p) => stylePx(style, p)).filter((v) => v !== null);
  return sizes.length > 0 ? Math.max(...sizes) : null;
}

export function check({ model, report }) {
  for (const el of model.elements) {
    if (!NATIVE.has(el.name)) continue;
    if (el.hasSpread) continue;
    const style = resolveStyle(model, el);
    const slop = hitSlop(el);
    if (slop === null) continue;
    const height = axis(style, ['height', 'min-height']);
    const width = axis(style, ['width', 'min-width']);
    if (height !== null && height + slop.top + slop.bottom < MIN) {
      report(loc(el.node.openingElement), `${el.name} is ${height} px tall with ${slop.top + slop.bottom} px of hitSlop: touch targets need ${MIN} px.`);
    }
    if (width !== null && width + slop.left + slop.right < MIN) {
      report(loc(el.node.openingElement), `${el.name} is ${width} px wide with ${slop.left + slop.right} px of hitSlop: touch targets need ${MIN} px.`);
    }
  }
}
