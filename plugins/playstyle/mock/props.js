// Which kind of value each CSS property carries.
import { isColorProp } from '../checker/static/lib/color.js';
import { unprefix } from '../checker/static/lib/css-model.js';

const SPACING = /^(?:(?:padding|margin)(?:-(?:top|right|bottom|left|block|inline)(?:-(?:start|end))?)?|(?:grid-)?(?:row-|column-)?gap)$/;
const RADIUS = /^border(?:-(?:top|bottom|start|end)-(?:left|right|start|end))?-radius$/;

// camelCase or kebab, with or without a vendor prefix, to the plain CSS name.
export function cssName(key) {
  if (key.startsWith('--')) return key.toLowerCase();
  // WebkitBoxShadow becomes -webkit-box-shadow, and loses the prefix.
  return unprefix(key.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`).toLowerCase());
}

export function kindOf(prop) {
  if (prop === 'font-size' || prop === 'font-family' || prop === 'font') return prop;
  if (SPACING.test(prop)) return 'spacing';
  if (RADIUS.test(prop)) return 'radius';
  if (prop === 'box-shadow' || prop === 'text-shadow') return 'shadow';
  if (prop === 'filter' || prop === 'backdrop-filter') return 'drop-shadow';
  return null;
}

// Is it a property whose value this check reads?
export const isCheckedProp = (prop) => kindOf(prop) !== null || isColorProp(prop) || prop.startsWith('--');
