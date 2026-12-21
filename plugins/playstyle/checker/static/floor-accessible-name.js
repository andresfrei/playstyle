// floor/accessible-name: every control has a name, and images have alt text (web and native).
// Web: img needs alt; button, a[href], role=button/link and form fields need text, aria-label,
// aria-labelledby, title, or (fields) a label that wraps them or points at them with htmlFor.
// Native: Image needs a label or to be hidden from accessibility; Pressable, Touchable*, Button
// and TextInput need text, accessibilityLabel or aria-label. A Button is also named by title or label. An element with a props spread is
// skipped, and a child that is a custom component counts as content, because what it renders is
// not visible from this file. Icon components (from icon libraries) never count as a name.
// A form field is labelled by a <label> (or any Label / *Label component) that wraps it or whose
// htmlFor matches its id, as a string or as the same expression (htmlFor={id} with id={id}). A
// field is not reported when the pairing cannot be resolved: its id is an expression no label
// matches while some label points by expression, or a Field / Control / Group / Item component
// wraps it and may supply the label. A native Image inside a Pressable, a Touchable*, a Button or
// a component ending in Button or Btn needs no label of its own: that control is judged by itself.
// Hidden elements are skipped, and so are the descendants of one.
import { hasAttr, getAttr, strAttr, iconNames, isIconElement, ancestors } from './lib/jsx.js';
import { loc } from './lib/ast.js';
import { hasWord } from './lib/words.js';

export const id = 'floor/accessible-name';
export const classes = 'none';

const LABEL_ATTRS = ['aria-label', 'aria-labelledby', 'accessibilityLabel', 'accessibilityLabelledBy'];
const TOUCHABLES = new Set(['Pressable', 'TouchableOpacity', 'TouchableHighlight', 'TouchableWithoutFeedback', 'TouchableNativeFeedback']);
const PRIMITIVES = new Set(['View', 'Text', 'Image', 'ImageBackground', 'Pressable', 'ScrollView', 'SafeAreaView', 'Fragment']);
const FIELD_SKIP_TYPES = new Set(['hidden', 'submit', 'button', 'reset', 'image']);
const HIDDEN = ['aria-hidden', 'accessibilityElementsHidden', 'hidden'];

const isFalse = (el, name) => {
  const a = getAttr(el, name);
  return a !== null && a.kind === 'boolean' && a.value === false;
};

const hiddenByAttr = (el) =>
  HIDDEN.some((n) => hasAttr(el, n) && !isFalse(el, n) && strAttr(el, n) !== 'false') || strAttr(el, 'type') === 'hidden';

// Hidden from assistive technology: the element or an ancestor is hidden (the HTML hidden
// attribute, type="hidden", aria-hidden, accessibilityElementsHidden), or it is marked
// presentational or not accessible.
const hidden = (el) =>
  hiddenByAttr(el) ||
  [...ancestors(el)].some(hiddenByAttr) ||
  isFalse(el, 'accessible') ||
  ['no', 'no-hide-descendants'].includes(strAttr(el, 'importantForAccessibility')) ||
  strAttr(el, 'role') === 'presentation' ||
  strAttr(el, 'role') === 'none';

const isButtonLike = (el) => !el.isHost && (el.name === 'Button' || el.name.endsWith('Button') || el.name.endsWith('Btn'));

const isLabel = (el) => el.name === 'label' || el.name === 'Label' || (!el.isHost && el.name.endsWith('Label'));

// A comparable key for an id or htmlFor value: its text for a string, its source for an expression.
const attrKey = (model, attr) => {
  if (!attr) return null;
  if (attr.kind === 'string') return 's:' + attr.value;
  if (attr.kind === 'expr') return 'e:' + model.source.slice(attr.valueNode.start, attr.valueNode.end);
  return null;
};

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
  let labelsByExpression = 0;
  for (const el of model.elements) {
    if (!isLabel(el)) continue;
    const attr = getAttr(el, 'htmlFor', 'for');
    const key = attrKey(model, attr);
    if (key) labelTargets.add(key);
    if (attr && attr.kind === 'expr') labelsByExpression += 1;
  }

  for (const el of model.elements) {
    if (el.hasSpread || hidden(el)) continue;
    const at = loc(el.node.openingElement);
    const { name } = el;

    if (name === 'img') {
      if (!hasAttr(el, 'alt')) report(at, 'Image has no alt text (use alt="" if it is decorative).');
    } else if (name === 'Image' || name === 'ImageBackground') {
      // Inside a Pressable, Touchable* or button-like component the control is judged on its own
      // (below); an Image in it needs no label of its own.
      const named = [...ancestors(el)].some(
        (a) => TOUCHABLES.has(a.name) || isButtonLike(a) || (LABEL_ATTRS.some((n) => hasAttr(a, n)) && hasAttr(a, 'accessible')),
      );
      if (!hasAttr(el, 'alt', ...LABEL_ATTRS) && !named) report(at, 'Image has no accessibilityLabel or alt text (or accessible={false} if it is decorative).');
    } else if (name === 'button' || strAttr(el, 'role') === 'button' || (name === 'a' && hasAttr(el, 'href')) || strAttr(el, 'role') === 'link') {
      if (!hasContentName(el, icons)) report(at, `<${name}> has no name: add text, aria-label or aria-labelledby.`);
    } else if (name === 'input' || name === 'select' || name === 'textarea') {
      if (FIELD_SKIP_TYPES.has(strAttr(el, 'type') ?? '')) continue;
      const above = [...ancestors(el)];
      const wrapped = above.some(isLabel);
      const idAttr = getAttr(el, 'id');
      const pointedAt = labelTargets.has(attrKey(model, idAttr) ?? '');
      const undecidable =
        (idAttr && idAttr.kind === 'expr' && labelsByExpression > 0) ||
        above.some((a) => !a.isHost && hasWord(a.name, 'field', 'control', 'group', 'item'));
      if (!wrapped && !pointedAt && !undecidable && !LABEL_ATTRS.some((n) => hasAttr(el, n)) && !strAttr(el, 'title')) {
        report(at, `<${name}> has no label: wrap it in <label>, use htmlFor, or add aria-label.`);
      }
    } else if (TOUCHABLES.has(name)) {
      if (!hasContentName(el, icons)) report(at, `${name} has no name: add text inside it or an accessibilityLabel.`);
    } else if (name === 'Button') {
      if (!hasAttr(el, 'title', 'label', ...LABEL_ATTRS) && !hasContentName(el, icons)) report(at, 'Button has no title or accessibilityLabel.');
    } else if (name === 'TextInput') {
      if (!LABEL_ATTRS.some((n) => hasAttr(el, n))) report(at, 'TextInput has no accessibilityLabel (a placeholder is not a label).');
    }
  }
}
