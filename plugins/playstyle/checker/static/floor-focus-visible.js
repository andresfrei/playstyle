// floor/focus-visible (web only): a visible focus ring, shown at once.
// Static half: (1) a rule that turns the outline off with no focus indicator: a box-shadow,
// border or outline set in a :focus or :focus-visible rule for the same selector (a border or
// box-shadow in the rule that removes the outline is always on, so it is no focus ring); (2) a
// focus rule that changes outline or box-shadow when that same property is transitioned with a
// duration, which fades the ring in. CSS nesting is resolved first, so `&:focus-visible` inside
// `.btn` counts as `.btn:focus-visible`.
// Inline style objects cannot express :focus, so an inline outline: none is always reported.
// Not reported, because the rule cannot show a gap: outline removal on a selector that cannot take
// keyboard focus by itself (main, section, headings, body and similar tags, or [tabindex="-1"],
// which only script focuses), and outline: none inside :not(:focus-visible).
// The rendered half (does a ring show on Tab) is the rendered checker's. Tailwind classes are not read.
import { parseValue, splitCommas } from './lib/value.js';
import { toSeconds } from './lib/units.js';

export const id = 'floor/focus-visible';

const EASING = new Set(['ease', 'ease-in', 'ease-out', 'ease-in-out', 'linear', 'step-start', 'step-end']);
const NOT_FOCUSABLE_TAGS = new Set([
  'main', 'section', 'article', 'header', 'footer', 'aside', 'nav', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'p',
  'ul', 'ol', 'li', 'body', 'html', 'form', 'img', 'svg', 'table', 'span',
]);

function outlineOff(d) {
  if (d.text === null) return false;
  const words = parseValue(d.text).filter((n) => n.type === 'word').map((n) => n.value.toLowerCase());
  if (d.prop === 'outline') return words.includes('none') || words[0] === '0' || words[0] === '0px';
  if (d.prop === 'outline-style') return words[0] === 'none';
  if (d.prop === 'outline-width') return words[0] === '0' || words[0] === '0px';
  return false;
}

// Does the selector style a focused element (and not the :not(:focus-visible) "off" state)?
const isFocusRule = (block) => block.selector.includes(':focus') && !block.selector.includes(':not(:focus');

const hasIndicator = (block) =>
  isFocusRule(block) &&
  block.decls.some((d) => {
    if (d.prop === 'box-shadow') return d.text === null || d.text.trim().toLowerCase() !== 'none';
    if (d.prop === 'outline' || d.prop === 'outline-style') return d.text !== null && !outlineOff(d);
    return d.prop === 'border' || d.prop === 'border-color' || d.prop === 'border-bottom';
  });

const base = (selector) =>
  selector.split(':focus-visible').join('').split(':focus-within').join('').split(':focus').join('').split(' ').filter((p) => p !== '').join(' ');

// A selector no keyboard user reaches by Tab on its own.
function notFocusable(block) {
  return block.selectors.every(({ subject }) => {
    if (subject.attrs.some((a) => a.replace(/['"\s]/g, '') === '[tabindex=-1]')) return true;
    return subject.tag !== null && NOT_FOCUSABLE_TAGS.has(subject.tag) && subject.classes.length === 0 && subject.ids.length === 0;
  });
}

// The properties a rule transitions with a positive duration: Set of names, 'all' included.
function transitioned(block) {
  const out = new Set();
  for (const d of block.decls) {
    if (d.text === null) continue;
    if (d.prop === 'transition') {
      for (const group of splitCommas(parseValue(d.text))) {
        const words = group.filter((n) => n.type === 'word').map((n) => n.value.toLowerCase());
        const property = words.find((w) => toSeconds(w) === null && !EASING.has(w) && Number.isNaN(Number(w))) ?? 'all';
        if (words.some((w) => (toSeconds(w) ?? 0) > 0)) out.add(property);
      }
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

// The ring properties a focus rule sets: 'outline' and/or 'box-shadow'.
function ringChanges(block) {
  const out = new Set();
  for (const d of block.decls) {
    if (d.prop.startsWith('outline') && !outlineOff(d)) out.add('outline');
    if (d.prop === 'box-shadow' && (d.text === null || d.text.trim().toLowerCase() !== 'none')) out.add('box-shadow');
  }
  return out;
}

const coversRing = (names, ring) => names.has('all') || (ring === 'outline' ? [...names].some((n) => n.startsWith('outline')) : names.has(ring));

export function check({ model, report }) {
  const cssBlocks = model.blocks.filter((b) => b.kind === 'css');
  const focusBlocks = cssBlocks.filter(isFocusRule);
  const hasFocusRuleFor = (selector) => focusBlocks.some((f) => base(f.selector) === base(selector) && hasIndicator(f));

  for (const block of model.blocks) {
    for (const d of block.decls) {
      if (!outlineOff(d)) continue;
      if (block.kind !== 'css') {
        report(d, 'Inline outline removal: an inline style cannot show a focus ring.');
      } else if (
        !block.selector.includes(':not(:focus') &&
        !notFocusable(block) &&
        !hasIndicator(block) &&
        !hasFocusRuleFor(block.selector)
      ) {
        report(d, `Outline removed on ${block.selector} with no focus indicator in a :focus or :focus-visible rule.`);
      }
    }
  }

  // A fading ring: the focus rule changes outline or box-shadow, and that property is transitioned
  // with a duration, in the focus rule itself or in the same selector's base rule.
  for (const focus of focusBlocks) {
    const changes = ringChanges(focus);
    if (changes.size === 0) continue;
    const sources = [focus, ...cssBlocks.filter((b) => !isFocusRule(b) && base(b.selector) === base(focus.selector))];
    for (const source of sources) {
      const names = transitioned(source);
      for (const ring of changes) {
        if (!coversRing(names, ring)) continue;
        const at = source.decls.find((d) => d.prop === 'transition' || d.prop === 'transition-property') ?? source;
        report(at, `${focus.selector} changes ${ring} on focus and ${source === focus ? 'transitions it' : `${source.selector} transitions it`}: the ring must show at once, not fade in.`);
      }
    }
  }
}
