// floor/accessible-name: every control has a name, and images have alt text (web and native).
// Web: img needs alt; button, a[href], role=button/link and form fields need text, aria-label,
// aria-labelledby, title, or (fields) a label that wraps them or points at them with htmlFor.
// Native: Image needs a label or to be hidden from accessibility; Pressable, Touchable*, Button
// and TextInput need text, accessibilityLabel or aria-label. An element with a props spread is
// skipped, and a child that is a custom component counts as content, because what it renders is
// not visible from this file. Icon components (from icon libraries) never count as a name.
import { hasAttr, getAttr, strAttr, iconNames, isIconElement, ancestors } from './lib/jsx.js';
import { loc } from './lib/ast.js';

export const id = 'floor/accessible-name';

const LABEL_ATTRS = ['aria-label', 'aria-labelledby', 'accessibilityLabel', 'accessibilityLabelledBy'];
const TOUCHABLES = new Set(['Pressable', 'TouchableOpacity', 'TouchableHighlight', 'TouchableWithoutFeedback', 'TouchableNativeFeedback']);
const PRIMITIVES = new Set(['View', 'Text', 'Image', 'ImageBackground', 'Pressable', 'ScrollView', 'SafeAreaView', 'Fragment']);
const FIELD_SKIP_TYPES = new Set(['hidden', 'submit', 'button', 'reset', 'image']);
const HIDDEN = ['aria-hidden', 'accessibilityElementsHidden'];

const isFalse = (el, name) => {
  const a = getAttr(el, name);
  return a !== null && a.kind === 'boolean' && a.value === false;
};

const hidden = (el) =>
  HIDDEN.some((n) => hasAttr(el, n) && !isFalse(el, n)) ||
  isFalse(el, 'accessible') ||
  ['no', 'no-hide-descendants'].includes(strAttr(el, 'importantForAccessibility')) ||
  strAttr(el, 'role') === 'presentation' ||
  strAttr(el, 'role') === 'none';

// Does the element's content give it a name?
function hasContentName(el, icons) {
  if (LABEL_ATTRS.some((n) => hasAttr(el, n)) || strAttr(el, 'title')) return true;
  for (const c of el.children) {
    if (c.type === 'text' || c.type === 'expr') return true;
    const child = c.element;
    if (isIconElement(child, icons)) {
      if (LABEL_ATTRS.some((n) => hasAttr(child, n))) return true;
      continue;
    }
    if (child.name === 'img' || child.name === 'Image') {
      if (hasAttr(child, 'alt', ...LABEL_ATTRS)) return true;
      continue;
    }
    if (child.isHost || PRIMITIVES.has(child.name) || child.name.startsWith('Animated.')) {
      if (hasContentName(child, icons)) return true;
      continue;
    }
    return true; // a custom component: its content is not visible from here
  }
  return false;
}

export function check({ model, report }) {
  const icons = iconNames(model);
  const labelTargets = new Set();
  for (const el of model.elements) {
    if (el.name === 'label') {
      const f = strAttr(el, 'htmlFor', 'for');
      if (f) labelTargets.add(f);
    }
  }

  for (const el of model.elements) {
    if (el.hasSpread || hidden(el)) continue;
    const at = loc(el.node.openingElement);
    const { name } = el;

    if (name === 'img') {
      if (!hasAttr(el, 'alt')) report(at, 'Image has no alt text (use alt="" if it is decorative).');
    } else if (name === 'Image' || name === 'ImageBackground') {
      if (!hasAttr(el, 'alt', ...LABEL_ATTRS)) report(at, 'Image has no accessibilityLabel or alt text (or accessible={false} if it is decorative).');
    } else if (name === 'button' || strAttr(el, 'role') === 'button' || (name === 'a' && hasAttr(el, 'href')) || strAttr(el, 'role') === 'link') {
      if (!hasContentName(el, icons)) report(at, `<${name}> has no name: add text, aria-label or aria-labelledby.`);
    } else if (name === 'input' || name === 'select' || name === 'textarea') {
      if (FIELD_SKIP_TYPES.has(strAttr(el, 'type') ?? '')) continue;
      const wrapped = [...ancestors(el)].some((a) => a.name === 'label');
      const pointedAt = labelTargets.has(strAttr(el, 'id') ?? '\u0000');
      if (!wrapped && !pointedAt && !LABEL_ATTRS.some((n) => hasAttr(el, n)) && !strAttr(el, 'title')) {
        report(at, `<${name}> has no label: wrap it in <label>, use htmlFor, or add aria-label.`);
      }
    } else if (TOUCHABLES.has(name)) {
      if (!hasContentName(el, icons)) report(at, `${name} has no name: add text inside it or an accessibilityLabel.`);
    } else if (name === 'Button') {
      if (!hasAttr(el, 'title', ...LABEL_ATTRS) && !hasContentName(el, icons)) report(at, 'Button has no title or accessibilityLabel.');
    } else if (name === 'TextInput') {
      if (!LABEL_ATTRS.some((n) => hasAttr(el, n))) report(at, 'TextInput has no accessibilityLabel (a placeholder is not a label).');
    }
  }
}
