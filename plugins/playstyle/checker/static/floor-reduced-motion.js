// floor/reduced-motion: every animation has a reduced-motion fallback (web and native).
// CSS and inline styles: an `animation` or `animation-name` needs a @media (prefers-reduced-motion:
// reduce) rule that has declarations somewhere in the same file, or must itself sit inside a
// (prefers-reduced-motion: no-preference) block. `@media not (prefers-reduced-motion: reduce)` is
// the opposite of a fallback and does not count as one.
// Script: Animated.timing/spring/decay/loop (React Native core) and framer-motion's motion.*
// elements need a marker in the same file: useReducedMotion, ReduceMotion,
// AccessibilityInfo.isReduceMotionEnabled, MotionConfig reducedMotion, or the string
// prefers-reduced-motion.
// Not flagged, because the file cannot show a gap:
//   - Reanimated's with* animations (withTiming, withSpring, ...): since Reanimated 3.5 they
//     default to ReduceMotion.System, so they honour the setting unless the code opts out.
//   - Anything covered by a project-wide fallback in another scanned file, each covering only its
//     own kind of animation: a global @media (prefers-reduced-motion: reduce) rule with a
//     universal (*) selector covers CSS and inline-style `animation`; <MotionConfig
//     reducedMotion="user"> covers framer-motion's motion.* elements; React Native's Animated
//     needs AccessibilityInfo.isReduceMotionEnabled or useReducedMotion used somewhere in the
//     project. The static checker sees only the files it was given, so a fallback in a file
//     outside them is not seen.
// Plain transitions are not counted as animations here.
import { walk, loc, calleePath } from './lib/ast.js';
import { getAttr } from './lib/jsx.js';

export const id = 'floor/reduced-motion';
export const classes = 'unread';

const ANIMATION_CALLS = new Set(['Animated.timing', 'Animated.spring', 'Animated.decay', 'Animated.loop']);
const MARKERS = new Set(['useReducedMotion', 'ReduceMotion', 'isReduceMotionEnabled', 'reduceMotionChanged', 'MotionConfig', 'useReduceMotion']);

// 'reduce', 'no-preference' or null for a media query that mentions prefers-reduced-motion.
// A leading `not` swaps the two.
export function motionMode(atRule) {
  const at = atRule.indexOf('prefers-reduced-motion');
  if (at === -1) return null;
  const negated = atRule.slice(0, at).split(' ').includes('not');
  const colon = atRule.indexOf(':', at);
  let mode = 'reduce'; // a bare (prefers-reduced-motion) means reduce
  if (colon !== -1) {
    const rest = atRule.slice(colon + 1).trim();
    if (rest.startsWith('no-preference')) mode = 'no-preference';
    else if (!rest.startsWith('reduce')) return null;
  }
  if (!negated) return mode;
  return mode === 'reduce' ? 'no-preference' : 'reduce';
}

const isAnimation = (d) =>
  (d.prop === 'animation' || d.prop === 'animation-name') &&
  d.text !== null &&
  !['none', 'initial', 'unset'].includes(d.text.trim().toLowerCase());

const universal = (block) => block.selectors.some(({ subject }) => subject.tag === '*' && subject.classes.length === 0 && subject.ids.length === 0 && subject.attrs.length === 0);

const reduceFallbackBlocks = (model) =>
  model.blocks.filter((b) => b.decls.length > 0 && b.atRules.some((a) => motionMode(a) === 'reduce'));

const RN_MARKERS = new Set(['isReduceMotionEnabled', 'useReducedMotion', 'useReduceMotion']);

const hasIdentifier = (model, names) => {
  let found = false;
  walk(model.ast.program, (node) => {
    if (node.type === 'Identifier' && names.has(node.name)) found = true;
  });
  return found;
};

// Called once with every scanned model: which kinds of animation does some file cover project-wide?
export function prepare(models, project) {
  const scripts = models.filter((m) => m.kind === 'script');
  project.motionFallback = {
    css: models.some((m) => m.kind === 'css' && reduceFallbackBlocks(m).some(universal)),
    framer: scripts.some((m) => m.elements.some((el) => /MotionConfig$/.test(el.name) && getAttr(el, 'reducedMotion')?.value === 'user')),
    native: scripts.some((m) => hasIdentifier(m, RN_MARKERS)),
  };
}

export function check({ model, project, report }) {
  const covered = project.motionFallback;
  const marker = scriptMarker(model);
  const animated = covered.css ? [] : model.blocks.flatMap((b) => b.decls.filter(isAnimation).map((d) => ({ d, block: b })));
  if (animated.length > 0) {
    const fallback = reduceFallbackBlocks(model).length > 0;
    for (const { d, block } of animated) {
      if (block.atRules.some((a) => motionMode(a) !== null)) continue;
      if (!fallback && !marker) report(d, 'Animation with no prefers-reduced-motion fallback in this file.');
    }
  }
  if (model.kind !== 'script') return;
  const sites = [];
  walk(model.ast.program, (node) => {
    if (node.type === 'CallExpression' && ANIMATION_CALLS.has(calleePath(node)) && !covered.native) sites.push([loc(node), calleePath(node)]);
  });
  if (!covered.framer) {
    for (const el of model.elements) if (el.name.startsWith('motion.')) sites.push([loc(el.node.openingElement), el.name]);
  }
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
