// What floor/focus-visible knows about focus, in CSS declarations and in Tailwind classes.
import { parseValue } from './value.js';
import { ancestors, getAttr, hasAttr } from './jsx.js';
import { literalValue } from './ast.js';

export const OUTLINE_PROPS = new Set(['outline', 'outline-color', 'outline-width', 'outline-style']);
export const BORDER_PROPS = new Set(['border', 'border-color']);

const wordsOf = (text) => parseValue(text).filter((n) => n.type === 'word').map((n) => n.value.toLowerCase());

export function outlineOff(d) {
  if (d.text === null) return false;
  const words = wordsOf(d.text);
  if (d.prop === 'outline') return words.includes('none') || words[0] === '0' || words[0] === '0px';
  if (d.prop === 'outline-style') return words[0] === 'none';
  if (d.prop === 'outline-width') return words[0] === '0' || words[0] === '0px';
  return false;
}

export const shadowOn = (d) => d.text === null || d.text.trim().toLowerCase() !== 'none';

// The value of a tabIndex: a number when written, undefined when computed, null when absent.
export function tabIndexOf(el) {
  const tab = getAttr(el, 'tabIndex', 'tabindex');
  if (!tab) return null;
  const value = tab.kind === 'string' ? tab.value : tab.valueNode ? literalValue(tab.valueNode).value : null;
  return value === null || Number.isNaN(Number(value)) ? undefined : Number(value);
}

const CONTROLS = new Set(['button', 'input', 'select', 'textarea', 'summary', 'iframe']);

// Is the element known to take keyboard focus by itself? A component is not: it may have a ring of
// its own or take no focus.
function takesFocus(el) {
  const tag = el.name.startsWith('motion.') ? el.name.slice('motion.'.length) : el.isHost ? el.name : null;
  if (tag === null) return false;
  const tab = tabIndexOf(el);
  if (tab === -1) return false;
  const off = getAttr(el, 'disabled');
  if (off && off.value === true) return false;
  if (tag === 'input' && getAttr(el, 'type')?.value === 'hidden') return false;
  if (CONTROLS.has(tag) || (tag === 'a' && hasAttr(el, 'href'))) return true;
  const editable = getAttr(el, 'contentEditable', 'contenteditable');
  return tab !== null || (editable !== null && editable.value !== false && editable.value !== 'false');
}

const negated = (variant) => /(^|-)not-.*focus|:not\([^)]*focus/.test(variant);

// A variant that styles something else than the element (a child, a pseudo element), or the element
// while it takes no focus.
const ELSEWHERE = new Set([
  '*', '**', 'placeholder', 'before', 'after', 'file', 'marker', 'selection', 'first-letter', 'first-line', 'backdrop', 'disabled',
]);
const elsewhere = (variant) => ELSEWHERE.has(variant) || /^\[&(::|[_>+~])/.test(variant);

// Does the class turn the outline off?
function removes({ variants, base, property, arbitrary }) {
  if (variants.some((v) => negated(v) || elsewhere(v))) return false;
  if (property !== null) return OUTLINE_PROPS.has(property) && outlineOff({ prop: property, text: arbitrary.value });
  if (arbitrary) return base === 'outline' && outlineOff({ prop: 'outline', text: arbitrary.value });
  return base === 'outline-none' || base === 'outline-hidden' || base === 'outline-0';
}

const RINGS = /^(inset-)?(ring|outline|border|shadow)(-|$)/;
// Utilities of those families that draw nothing by themselves.
const DRAWS_NOTHING = /^(outline-offset|ring-offset|border-spacing)(-|$)|^ring-inset$|^border-(collapse|separate)$|-(none|hidden|transparent|0)$/;
const NOTHING_VALUE = /^(none|transparent|0(px|r?em)?)$/i;

// Does the class draw something that can be seen as a ring?
function shows({ base, property, arbitrary }) {
  if (property !== null) {
    const d = { prop: property, text: arbitrary.value };
    if (property === 'box-shadow') return shadowOn(d);
    if (!OUTLINE_PROPS.has(property) && !BORDER_PROPS.has(property) && property !== 'border-bottom') return false;
    return !outlineOff(d) && !wordsOf(d.text).some((w) => w === 'none' || w === 'transparent');
  }
  if (!RINGS.test(base) || DRAWS_NOTHING.test(base)) return false;
  return !arbitrary || !NOTHING_VALUE.test(arbitrary.value.trim());
}

// A class of the project's own, such as `focus-ring`: it names focus and is no Tailwind utility.
const UTILITY = /^(inset-)?(bg|text|border|ring|outline|shadow|fill|stroke|from|via|to|accent|caret|decoration|divide|animate|transition)-/;
const ownFocusClass = ({ base, property }) => property === null && base.includes('focus') && !UTILITY.test(base);

// An indicator under a variant that passes the test.
const indicatorUnder = (cls, test) => shows(cls) && cls.variants.some(test) && !cls.variants.some(negated);

const ofItself = (v) => v.includes('focus') && !v.startsWith('group-') && !v.startsWith('peer-');
const ofWhatIsInside = (v) => v.includes('focus-within') || (v.startsWith('has-') && v.includes('focus')) || /:has\(.*:focus/.test(v);

// A skip link: hidden until it takes focus, so showing up is its indicator.
const appears = (own) =>
  own.some((c) => c.variants.length === 0 && c.base === 'sr-only') &&
  own.some((c) => c.base === 'not-sr-only' && c.variants.some(ofItself) && !c.variants.some(negated));

// `peer` or `group` on the element, with an indicator elsewhere in the file that waits for its focus.
function markedRing(own, all) {
  return own
    .filter((c) => c.variants.length === 0 && (c.base === 'peer' || c.base === 'group'))
    .some((mark) =>
      all.some((cls) =>
        indicatorUnder(cls, (v) => {
          const [, kind, name = null] = v.match(/^(peer|group)-focus[a-z-]*(?:\/(.+))?$/) ?? [];
          return kind === mark.base && name === mark.modifier;
        }),
      ),
    );
}

// The classes that remove the outline of a focusable element whose ring shows nowhere. An element
// with a part of its class that was not read is not judged: the ring may be in that part.
export function outlineRemovals(classes) {
  const byElement = new Map();
  for (const cls of classes) {
    if (!cls.element) continue;
    if (!byElement.has(cls.element)) byElement.set(cls.element, []);
    byElement.get(cls.element).push(cls);
  }
  const of = (el) => byElement.get(el) ?? [];
  const out = [];
  for (const [element, own] of byElement) {
    const removing = own.filter(removes);
    if (removing.length === 0 || own.some((c) => c.unread) || !takesFocus(element)) continue;
    if (own.some((c) => ownFocusClass(c) || indicatorUnder(c, ofItself) || indicatorUnder(c, ofWhatIsInside))) continue;
    if ([...ancestors(element)].some((up) => of(up).some((c) => indicatorUnder(c, ofWhatIsInside)))) continue;
    if (appears(own) || markedRing(own, classes)) continue;
    out.push(...removing);
  }
  return out;
}
