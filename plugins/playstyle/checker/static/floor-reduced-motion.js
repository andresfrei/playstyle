// floor/reduced-motion: every animation has a reduced-motion fallback (web and native).
// CSS and inline styles: an `animation` or `animation-name` needs a @media (prefers-reduced-motion:
// reduce) rule that has declarations somewhere in the same file, or must itself sit inside a
// (prefers-reduced-motion: no-preference) block. A fallback in another file is not seen.
// Script: Animated.timing/spring/decay/loop, Reanimated with* helpers and framer-motion's
// motion.* elements need a marker in the same file: useReducedMotion, ReduceMotion,
// AccessibilityInfo.isReduceMotionEnabled, MotionConfig reducedMotion, or the string
// prefers-reduced-motion. Plain transitions are not counted as animations here.
import { walk, loc, calleePath } from './lib/ast.js';

export const id = 'floor/reduced-motion';

const ANIMATION_CALLS = new Set([
  'Animated.timing', 'Animated.spring', 'Animated.decay', 'Animated.loop',
  'withTiming', 'withSpring', 'withDecay', 'withRepeat', 'withSequence', 'withDelay',
]);
const MARKERS = new Set(['useReducedMotion', 'ReduceMotion', 'isReduceMotionEnabled', 'reduceMotionChanged', 'MotionConfig', 'useReduceMotion']);

// 'reduce', 'no-preference' or null for a media query that mentions prefers-reduced-motion.
function motionMode(atRule) {
  const at = atRule.indexOf('prefers-reduced-motion');
  if (at === -1) return null;
  const colon = atRule.indexOf(':', at);
  if (colon === -1) return 'reduce';
  const rest = atRule.slice(colon + 1).trim();
  if (rest.startsWith('no-preference')) return 'no-preference';
  return rest.startsWith('reduce') ? 'reduce' : null;
}

const isAnimation = (d) =>
  (d.prop === 'animation' || d.prop === 'animation-name') &&
  d.text !== null &&
  !['none', 'initial', 'unset'].includes(d.text.trim().toLowerCase());

export function check({ model, report }) {
  const marker = scriptMarker(model);
  const decls = model.blocks.flatMap((b) => b.decls.map((d) => ({ d, block: b })));
  const animated = decls.filter(({ d }) => isAnimation(d));
  if (animated.length > 0) {
    const fallback = model.blocks.some((b) => b.decls.length > 0 && b.atRules.some((a) => motionMode(a) === 'reduce'));
    for (const { d, block } of animated) {
      if (block.atRules.some((a) => motionMode(a) !== null)) continue;
      if (!fallback && !marker) {
        report(d, 'Animation with no prefers-reduced-motion fallback in this file.');
      }
    }
  }
  if (model.kind !== 'script') return;
  const sites = [];
  walk(model.ast.program, (node) => {
    if (node.type === 'CallExpression' && ANIMATION_CALLS.has(calleePath(node))) sites.push([loc(node), calleePath(node)]);
  });
  for (const el of model.elements) if (el.name.startsWith('motion.')) sites.push([loc(el.node.openingElement), el.name]);
  if (sites.length > 0 && !marker) {
    for (const [at, name] of sites) report(at, `${name} animates with no reduced-motion check in this file.`);
  }
}

function scriptMarker(model) {
  if (model.kind !== 'script') return false;
  if (model.texts.some((t) => t.value.includes('prefers-reduced-motion') || t.value === 'reduceMotionChanged')) return true;
  let found = false;
  walk(model.ast.program, (node) => {
    if ((node.type === 'Identifier' || node.type === 'JSXIdentifier') && MARKERS.has(node.name)) found = true;
  });
  return found;
}
