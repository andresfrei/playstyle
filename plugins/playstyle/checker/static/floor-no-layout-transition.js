// floor/no-layout-transition: no `transition: all`; never animate width, height, top or left.
// CSS and inline styles: transition / transition-property naming all or a layout property, and
// layout properties inside @keyframes. Native and framer-motion: a with* animation helper on a
// layout key, a layout key in the style useAnimatedStyle returns whose value depends on a shared value, and layout keys in the animate, initial, exit and
// while* props of motion.* elements. Animated.Value bindings and LayoutAnimation are not followed,
// because the file does not say which style property an Animated.Value drives.
// In an app that uses Tailwind it also reads the classes, on web and native: `transition-all`, and the
// hand-written `transition-[...]`, [transition:...] and [transition-property:...], judged as the same
// declaration in CSS. The other named transitions, `transition` among them, pass.
import { parseValue, splitCommas } from './lib/value.js';
import { toSeconds } from './lib/units.js';
import { walk, loc, keyName, calleePath, objectEntries, unwrap } from './lib/ast.js';
import { tailwindOf } from './lib/tailwind.js';

export const id = 'floor/no-layout-transition';
export const classes = 'read';

// Exactly the properties rules.md names. right, bottom and the min-/max- forms are left out on
// purpose: the rule does not list them, and a blocking gate reports only what the rule says.
const LAYOUT = new Set(['width', 'height', 'top', 'left']);
const EASING = new Set(['ease', 'ease-in', 'ease-out', 'ease-in-out', 'linear', 'step-start', 'step-end']);
const WITH = new Set(['withTiming', 'withSpring', 'withDecay', 'withDelay', 'withSequence', 'withRepeat']);
const MOTION_PROPS = new Set(['animate', 'initial', 'exit', 'whileHover', 'whileTap', 'whileFocus', 'whileInView']);

function badProperty(word) {
  const w = word.toLowerCase();
  return w === 'all' || LAYOUT.has(w);
}

function transitionProblem(d) {
  if (d.text === null) return null;
  if (d.prop === 'transition-property') {
    const bad = parseValue(d.text).find((n) => n.type === 'word' && badProperty(n.value));
    return bad ? bad.value : null;
  }
  if (d.prop !== 'transition') return null;
  for (const group of splitCommas(parseValue(d.text))) {
    const words = group.filter((n) => n.type === 'word').map((n) => n.value);
    const property = words.find((w) => toSeconds(w) === null && !EASING.has(w.toLowerCase()) && Number.isNaN(Number(w)));
    const timed = words.some((w) => (toSeconds(w) ?? 0) > 0);
    if (property === undefined && timed) return 'all (no property named)';
    if (property !== undefined && badProperty(property)) return property;
  }
  return null;
}

// What a class animates that it should not, or null. `transition-[x]` sets transition-property.
function classProblem({ base, property, arbitrary }) {
  if (base === 'transition-all') return 'all';
  if (property !== null) return transitionProblem({ prop: property, text: arbitrary.value });
  return base === 'transition' && arbitrary ? transitionProblem({ prop: 'transition-property', text: arbitrary.value }) : null;
}

// The object expressions a function returns (its expression body, or its return statements,
// not counting nested functions).
function returnedObjects(fn) {
  const found = [];
  const take = (node) => {
    const n = unwrap(node);
    if (n && n.type === 'ObjectExpression') found.push(n);
  };
  if (fn.body.type !== 'BlockStatement') {
    take(fn.body);
    return found;
  }
  walk(fn.body, (node) => {
    if (node !== fn.body && /Function/.test(node.type)) return false;
    if (node.type === 'ReturnStatement' && node.argument) take(node.argument);
    return undefined;
  });
  return found;
}

function dependsOnShared(node) {
  let found = false;
  walk(node, (n) => {
    if (n.type === 'MemberExpression' && !n.computed && n.property.name === 'value') found = true;
    if (n.type === 'CallExpression' && WITH.has(calleePath(n))) found = true;
    return undefined;
  });
  return found;
}

export function check({ model, project, report }) {
  for (const cls of tailwindOf(model, project)?.classes ?? []) {
    const bad = classProblem(cls);
    if (bad) report(cls, `transition on ${bad} in class ${cls.text}: name the properties (opacity, transform) instead of animating layout.`);
  }
  for (const block of model.blocks) {
    for (const d of block.decls) {
      const bad = transitionProblem(d);
      if (bad) report(d, `transition on ${bad}: name the properties (opacity, transform) instead of animating layout.`);
      if (block.inKeyframes && LAYOUT.has(d.prop)) report(d, `@keyframes animates ${d.prop}: animate transform or opacity instead.`);
    }
  }
  if (model.kind !== 'script') return;

  const inAnimatedStyle = [];
  walk(model.ast.program, (node, parent) => {
    if (node.type === 'CallExpression' && calleePath(node) === 'useAnimatedStyle') inAnimatedStyle.push(node);
    if (node.type === 'ObjectProperty' && parent && parent.type === 'ObjectExpression') {
      const key = keyName(node);
      if (key !== null && LAYOUT.has(key) && node.value.type === 'CallExpression' && WITH.has(calleePath(node.value))) {
        report(loc(node), `${key} is animated with ${calleePath(node.value)}: animate transform or opacity instead.`);
      }
    }
    return undefined;
  });
  // Inside useAnimatedStyle only the keys of the style object the callback returns count, and a
  // layout key counts when its value depends on a shared value (.value) or a with* animation.
  // Destructuring patterns, constants and keys of other objects in the callback are ignored.
  for (const call of inAnimatedStyle) {
    const fn = call.arguments[0];
    if (!fn || (fn.type !== 'ArrowFunctionExpression' && fn.type !== 'FunctionExpression')) continue;
    for (const object of returnedObjects(fn)) {
      for (const prop of object.properties) {
        if (prop.type !== 'ObjectProperty') continue;
        const key = keyName(prop);
        const direct = prop.value.type === 'CallExpression' && WITH.has(calleePath(prop.value)); // reported above
        if (key !== null && LAYOUT.has(key) && !direct && dependsOnShared(prop.value)) {
          report(loc(prop), `useAnimatedStyle sets ${key} from a shared value: animate transform or opacity instead.`);
        }
      }
    }
  }
  for (const el of model.elements) {
    if (!el.name.startsWith('motion.')) continue;
    for (const [name, attr] of el.attrs) {
      if (!MOTION_PROPS.has(name) || attr.kind !== 'expr') continue;
      for (const key of objectEntries(attr.valueNode).keys()) {
        if (LAYOUT.has(key)) report(loc(attr.node), `${el.name} ${name} animates ${key}: animate transform or opacity instead.`);
      }
    }
  }
}
