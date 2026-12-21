// floor/focus-visible (web only): a visible focus ring, shown at once.
// Static half: (1) a rule that turns the outline off with no focus indicator: a box-shadow,
// border or outline set in a :focus or :focus-visible rule for the same selector (a border or
// box-shadow in the rule that removes the outline is always on, so it is no focus ring); (2) a
// focus rule that changes the ring (outline, outline-color, outline-width, outline-style,
// box-shadow, border, border-color; not outline-offset) when that same property is transitioned
// with a duration, which fades the ring in. CSS nesting is resolved first, so `&:focus-visible`
// inside `.btn` counts as `.btn:focus-visible`, and a selector list is read one selector at a time.
// Inline style objects cannot express :focus, so an inline outline: none is reported, except on
// an element that cannot take keyboard focus by itself.
// Not reported, because the rule cannot show a gap: outline removal on a selector or element that
// cannot take keyboard focus by itself (main, section, headings, body and similar tags, or
// [tabindex="-1"] / tabIndex={-1}, which only script focuses); outline: none inside
// :not(:focus-visible); and inline styles whose element is unknown (a style object in a variable).
// The rendered half (does a ring show on Tab) is the rendered checker's.
// In an app that uses Tailwind it also reads the classes, for (1) only: a class that removes the
// outline (outline-none, outline-hidden, outline-0, outline-[0], [outline:none], under any variant
// but a negated focus) on an element that takes focus by itself, with no ring, outline, border or
// shadow class under a focus variant there. A ring shown by an element above (focus-within, has-),
// by a peer or group variant, or by a class of the project's own named for focus excuses it too, as
// does a skip link that is sr-only until focused.
// An element with a part of its className or class that is not read (a variable, a member, a call of
// no class helper, a `+`, a class built from pieces) is not judged: the ring may be in that part.
// Components and `cva` calls outside JSX are not judged. A ring faded in by a class is not read.
import { parseValue, splitCommas } from './lib/value.js';
import { toSeconds } from './lib/units.js';
import { tailwindOf } from './lib/tailwind.js';
import { BORDER_PROPS, OUTLINE_PROPS, outlineOff, outlineRemovals, shadowOn, tabIndexOf } from './lib/tailwind-focus.js';

export const id = 'floor/focus-visible';
export const classes = 'read';

const EASING = new Set(['ease', 'ease-in', 'ease-out', 'ease-in-out', 'linear', 'step-start', 'step-end']);
const NOT_FOCUSABLE_TAGS = new Set([
  'main', 'section', 'article', 'header', 'footer', 'aside', 'nav', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'p',
  'ul', 'ol', 'li', 'body', 'html', 'form', 'img', 'svg', 'table', 'span',
]);
// Does this one selector style a focused element (and not the :not(:focus-visible) "off" state)?
const isFocusSelector = (selector) => selector.includes(':focus') && !selector.includes(':not(:focus');

// The selector list of each block, split: one entry per selector, with its block and subject.
const entriesOf = (blocks) =>
  blocks.flatMap((block) => block.selectors.map(({ text, subject }) => ({ block, selector: text, subject })));

const hasIndicator = (entry) =>
  isFocusSelector(entry.selector) &&
  entry.block.decls.some((d) => {
    if (d.prop === 'box-shadow') return shadowOn(d);
    if (OUTLINE_PROPS.has(d.prop)) return d.text !== null && !outlineOff(d);
    return BORDER_PROPS.has(d.prop) || d.prop === 'border-bottom';
  });

const base = (selector) =>
  selector.split(':focus-visible').join('').split(':focus-within').join('').split(':focus').join('').split(' ').filter((p) => p !== '').join(' ');

// A selector no keyboard user reaches by Tab on its own.
function notFocusableSelector({ subject }) {
  if (subject.attrs.some((a) => a.split("'").join('').split('"').join('').split(' ').join('') === '[tabindex=-1]')) return true;
  return subject.tag !== null && NOT_FOCUSABLE_TAGS.has(subject.tag) && subject.classes.length === 0 && subject.ids.length === 0;
}

// An element in JSX that no keyboard user reaches by Tab on its own.
function notFocusableElement(el) {
  if (el.isHost && NOT_FOCUSABLE_TAGS.has(el.name)) return true;
  return tabIndexOf(el) === -1;
}

// The properties a rule transitions with a positive duration: Set of names, 'all' included.
function transitioned(block) {
  const out = new Set();
  for (const d of block.decls) {
    if (d.text === null || d.prop !== 'transition') continue;
    for (const group of splitCommas(parseValue(d.text))) {
      const words = group.filter((n) => n.type === 'word').map((n) => n.value.toLowerCase());
      const property = words.find((w) => toSeconds(w) === null && !EASING.has(w) && Number.isNaN(Number(w))) ?? 'all';
      if (words.some((w) => (toSeconds(w) ?? 0) > 0)) out.add(property);
    }
  }
  // transition-property with a transition-duration in the same rule
  const prop = block.decls.find((d) => d.prop === 'transition-property' && d.text !== null);
  const dur = block.decls.find((d) => d.prop === 'transition-duration' && d.text !== null);
  if (prop && dur && parseValue(dur.text).some((n) => n.type === 'word' && (toSeconds(n.value) ?? 0) > 0)) {
    for (const n of parseValue(prop.text)) if (n.type === 'word') out.add(n.value.toLowerCase());
  }
  return out;
}

// The ring a focus rule sets: 'outline', 'box-shadow' and/or 'border'. outline-offset moves the
// ring but is not one.
function ringChanges(block) {
  const out = new Set();
  for (const d of block.decls) {
    if (OUTLINE_PROPS.has(d.prop) && !outlineOff(d)) out.add('outline');
    if (d.prop === 'box-shadow' && shadowOn(d)) out.add('box-shadow');
    if (BORDER_PROPS.has(d.prop)) out.add('border');
  }
  return out;
}

const RING_NAMES = {
  outline: OUTLINE_PROPS,
  'box-shadow': new Set(['box-shadow']),
  border: BORDER_PROPS,
};

// Is the ring property itself in the transitioned set? outline-offset does not count.
const coversRing = (names, ring) => names.has('all') || [...names].some((n) => RING_NAMES[ring].has(n));

export function check({ model, project, report }) {
  for (const cls of outlineRemovals(tailwindOf(model, project)?.classes ?? [])) {
    report(cls, `Outline removed by class ${cls.text} with no focus indicator in a focus or focus-visible class.`);
  }
  const cssBlocks = model.blocks.filter((b) => b.kind === 'css');
  const entries = entriesOf(cssBlocks);
  const focusEntries = entries.filter((e) => isFocusSelector(e.selector));
  const hasFocusRuleFor = (selector) => focusEntries.some((f) => base(f.selector) === base(selector) && hasIndicator(f));

  for (const block of model.blocks) {
    for (const d of block.decls) {
      if (!outlineOff(d)) continue;
      if (block.kind !== 'css') {
        // Only an inline style on a known element: a style object in a variable has no element to judge.
        if (block.element && !notFocusableElement(block.element)) {
          report(d, 'Inline outline removal: an inline style cannot show a focus ring.');
        }
        continue;
      }
      for (const entry of entriesOf([block])) {
        if (entry.selector.includes(':not(:focus') || notFocusableSelector(entry)) continue;
        if (hasIndicator(entry) || hasFocusRuleFor(entry.selector)) continue;
        report(d, `Outline removed on ${entry.selector} with no focus indicator in a :focus or :focus-visible rule.`);
      }
    }
  }

  // A fading ring: a focus selector changes the ring, and that property is transitioned with a
  // duration, in its own rule or in the base rule of the same selector.
  for (const focus of focusEntries) {
    const changes = ringChanges(focus.block);
    if (changes.size === 0) continue;
    const sources = [focus, ...entries.filter((e) => !isFocusSelector(e.selector) && base(e.selector) === base(focus.selector))];
    for (const source of sources) {
      const names = transitioned(source.block);
      for (const ring of changes) {
        if (!coversRing(names, ring)) continue;
        const at = source.block.decls.find((d) => d.prop === 'transition' || d.prop === 'transition-property') ?? source.block;
        report(at, `${focus.selector} changes ${ring} on focus and ${source === focus ? 'transitions it' : `${source.selector} transitions it`}: the ring must show at once, not fade in.`);
      }
    }
  }
}
