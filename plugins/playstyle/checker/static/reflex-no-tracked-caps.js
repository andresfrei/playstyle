// reflex/no-tracked-caps: no tracked-capital labels at 15 px or under (web and native).
// A style that sets text-transform: uppercase and a positive letter-spacing, at 15 px or under.
// A missing font size counts as 14 px in React Native (its default) and is skipped on the web,
// where the size may come from the cascade. Also: a JSX element whose own static text is all
// capitals and whose resolved style has positive letter-spacing at 15 px or under.
import { toPx, parseNumber } from './lib/units.js';
import { lastDecl, resolveStyle, stylePx } from './lib/style.js';
import { ownText } from './lib/jsx.js';
import { loc } from './lib/ast.js';

export const id = 'reflex/no-tracked-caps';
export const classes = 'unread';

const MAX_SIZE = 15;
const RN_DEFAULT = 14;

const tracked = (decl) => {
  if (!decl || decl.literal === null) return false;
  // Only the sign matters, so a spacing in em (not resolvable to pixels) still counts.
  const parsed = parseNumber(decl.literal.trim());
  if (!parsed || parsed.n <= 0) return false;
  return parsed.unit !== '' || decl.block.kind !== 'css';
};

export function check({ model, report }) {
  const native = model.platform === 'native';
  const size = (decl) => {
    if (decl) return decl.literal === null ? null : toPx(decl.literal, decl.block.kind !== 'css');
    return native ? RN_DEFAULT : null;
  };

  for (const block of model.blocks) {
    const caps = lastDecl(block, 'text-transform');
    const spacing = lastDecl(block, 'letter-spacing');
    if (!caps || caps.literal !== 'uppercase' || !tracked(spacing)) continue;
    const px = size(lastDecl(block, 'font-size'));
    if (px !== null && px <= MAX_SIZE) {
      report(spacing, `Tracked capitals at ${px} px: use sentence case, or drop the letter spacing.`);
    }
  }

  for (const el of model.elements) {
    const text = ownText(el);
    if (text === '' || text !== text.toUpperCase() || text === text.toLowerCase()) continue;
    const style = resolveStyle(model, el);
    if (style.props.get('text-transform')) continue; // already seen at block level
    if (!tracked(style.props.get('letter-spacing'))) continue;
    const px = style.props.get('font-size') ? stylePx(style, 'font-size') : native ? RN_DEFAULT : null;
    if (px !== null && px <= MAX_SIZE) {
      report(loc(el.node.openingElement), `"${text}" is tracked capitals at ${px} px: use sentence case, or drop the letter spacing.`);
    }
  }
}
