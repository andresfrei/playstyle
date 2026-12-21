// floor/viewport-height (web only): no 100vh for full-height layouts; use 100dvh, 100svh or 100%.
// The vh unit does not exist in React Native, so there is nothing to check there. A 100vh
// fallback followed, in the same rule, by a dvh/svh/lvh value for the same property is allowed, and so
// is one overridden for the same selector by an @supports (...dvh|svh|lvh) block anywhere in the file.
// The reverse pattern is allowed too: a 100vh inside @supports not (...dvh) is a fallback when the
// main rule for the same selector already uses dvh, svh or lvh. An @supports not block never counts
// as an override.
// In an app that uses Tailwind it also reads the classes: h-screen, min-h-screen, max-h-screen,
// their block-size forms, and a 100vh written by hand (h-[100vh], [height:100vh]). The same
// exceptions hold between the classes of one element, whatever their order: a class of the same
// property in dvh, svh or lvh that is not conditional, with the same variants (or those plus one
// `supports` variant), and a `not-supports` 100vh whose main class is dynamic. A class from a `cva`
// call outside an attribute has no known siblings. A project's own `screen` height is not modelled.
import { parseValue, visit } from './lib/value.js';
import { parseNumber } from './lib/units.js';
import { tailwindOf } from './lib/tailwind.js';

export const id = 'floor/viewport-height';
export const classes = 'read';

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
const isFull = (num) => num.unit === 'vh' && num.n === 100;
const isDynamic = (num) => DYNAMIC_UNITS.includes(num.unit);

const supportsNot = (a) => a.startsWith('supports') && a.slice('supports'.length).trim().startsWith('not');
const mentionsDynamic = (a) => DYNAMIC_UNITS.some((u) => a.includes(u));

// Is there an @supports (not negated) block for dynamic viewport units that restyles this selector?
const supportsOverride = (model, block) =>
  model.blocks.some((b) => b !== block && b.selector === block.selector && b.atRules.some((a) => a.startsWith('supports') && !supportsNot(a) && mentionsDynamic(a)));

// A 100vh inside @supports not (...dvh) whose main rule already sets the property in dvh/svh/lvh.
const negatedFallback = (model, block, prop) =>
  block.atRules.some((a) => supportsNot(a) && mentionsDynamic(a)) &&
  model.blocks.some(
    (b) =>
      b !== block &&
      b.selector === block.selector &&
      !b.atRules.some(supportsNot) &&
      b.decls.some((d) => d.prop === prop && d.values.some((v) => has(v, isDynamic))),
  );

// The height utilities of Tailwind and the property each sets.
const UTILITIES = new Map([
  ['h', 'height'],
  ['min-h', 'min-height'],
  ['max-h', 'max-height'],
  ['block', 'block-size'],
  ['min-block', 'min-block-size'],
  ['max-block', 'max-block-size'],
]);
const PREFIXES = new Map([...UTILITIES].map(([prefix, prop]) => [prop, prefix]));

// Tailwind puts spaces around the operators of `calc(100vh-4rem)`; without them it is one word.
const spaced = (value) => value.replace(/(?<=\d[a-z%]*|\))[-+*](?=[\d.(a-z])/gi, ' $& ');

// { prop, full, dynamic } of a class that sets a height, or null.
function heightOf({ base, property, arbitrary, negative, modifier }) {
  if (negative || modifier !== null) return null;
  if (arbitrary) {
    const prop = property ?? UTILITIES.get(base);
    if (!HEIGHT_PROPS.has(prop)) return null;
    const value = spaced(arbitrary.value);
    return { prop, full: has(value, isFull), dynamic: has(value, isDynamic) };
  }
  const at = base.lastIndexOf('-');
  const prop = UTILITIES.get(base.slice(0, at));
  const keyword = base.slice(at + 1);
  return prop ? { prop, full: keyword === 'screen', dynamic: DYNAMIC_UNITS.includes(keyword) } : null;
}

// A variant that is a supports query on a dynamic unit: supports-[...], [@supports...] or, negated,
// not-supports-[...] and [@supports not ...].
const NEGATED = /^(not-supports-|\[@supports[ _]*not(?![a-z]))/;
const isSupports = (v) => /^(supports-|\[@supports)/.test(v) && !NEGATED.test(v) && mentionsDynamic(v);
const isNegatedSupports = (v) => NEGATED.test(v) && mentionsDynamic(v);

const sameVariants = (a, b) => a.length === b.length && [...a].sort().join(':') === [...b].sort().join(':');
const without = (variants, i) => variants.filter((_, at) => at !== i);

// Is the 100vh of `cls` a fallback, or overridden, by a class of `other` on the same element?
function excuses(cls, other) {
  if (other.variants.some((v, i) => isSupports(v) && sameVariants(without(other.variants, i), cls.variants))) return true;
  if (sameVariants(other.variants, cls.variants)) return true;
  return cls.variants.some((v, i) => isNegatedSupports(v) && sameVariants(without(cls.variants, i), other.variants));
}

function checkClasses(classes, report) {
  const heights = classes.map((cls) => ({ cls, height: heightOf(cls) })).filter((c) => c.height);
  for (const { cls, height } of heights) {
    if (!height.full) continue;
    const excused =
      cls.element !== null &&
      heights.some(
        (o) => o.cls.element === cls.element && !o.cls.maybe && o.height.dynamic && o.height.prop === height.prop && excuses(cls, o.cls),
      );
    const prefix = PREFIXES.get(height.prop);
    if (!excused) report(cls, `100vh in class ${cls.text} is taller than the visible area on phones; use ${prefix}-dvh, ${prefix}-svh or ${prefix}-full.`);
  }
}

export function check({ model, project, report }) {
  checkClasses(tailwindOf(model, project)?.classes ?? [], report);
  for (const block of model.blocks) {
    block.decls.forEach((d, i) => {
      if (!HEIGHT_PROPS.has(d.prop)) return;
      for (const value of d.values) {
        if (!has(value, isFull)) continue;
        const fallback = block.decls.slice(i + 1).some((later) => later.prop === d.prop && later.values.some((v) => has(v, isDynamic)));
        if (!fallback && !supportsOverride(model, block) && !negatedFallback(model, block, d.prop)) report(d, `${d.rawProp}: 100vh is taller than the visible area on phones; use 100dvh, 100svh or 100%.`);
      }
    });
  }
}
