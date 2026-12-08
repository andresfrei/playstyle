// floor/viewport-height (web only): no 100vh for full-height layouts; use 100dvh, 100svh or 100%.
// The vh unit does not exist in React Native, so there is nothing to check there. A 100vh
// fallback followed, in the same rule, by a dvh/svh/lvh value for the same property is allowed, and so
// is one overridden for the same selector by an @supports (...dvh|svh|lvh) block anywhere in the file.
import { parseValue, visit } from './lib/value.js';
import { parseNumber } from './lib/units.js';

export const id = 'floor/viewport-height';

const HEIGHT_PROPS = new Set(['height', 'min-height', 'max-height', 'block-size', 'min-block-size', 'max-block-size']);

const has = (value, test) => {
  let found = false;
  visit(parseValue(value), (n) => {
    if (n.type !== 'word') return;
    const num = parseNumber(n.value);
    if (num && test(num)) found = true;
  });
  return found;
};

const DYNAMIC_UNITS = ['dvh', 'svh', 'lvh'];

// Is there an @supports block for dynamic viewport units that restyles this selector?
const supportsOverride = (model, block) =>
  model.blocks.some((b) => b !== block && b.selector === block.selector && b.atRules.some((a) => a.startsWith('supports') && DYNAMIC_UNITS.some((u) => a.includes(u))));

export function check({ model, report }) {
  for (const block of model.blocks) {
    block.decls.forEach((d, i) => {
      if (!HEIGHT_PROPS.has(d.prop)) return;
      for (const value of d.values) {
        if (!has(value, (num) => num.unit === 'vh' && num.n === 100)) continue;
        const fallback = block.decls.slice(i + 1).some((later) => later.prop === d.prop && later.values.some((v) => has(v, (num) => DYNAMIC_UNITS.includes(num.unit))));
        if (!fallback && !supportsOverride(model, block)) report(d, `${d.rawProp}: 100vh is taller than the visible area on phones; use 100dvh, 100svh or 100%.`);
      }
    });
  }
}
