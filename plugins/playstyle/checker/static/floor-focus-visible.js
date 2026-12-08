// floor/focus-visible (web only): a visible focus ring, shown at once.
// Static half: (1) a rule that turns the outline off without another visible focus indicator
// (a box-shadow or border in the same rule, or a :focus-visible rule for the same selector in the
// file); (2) an outline or box-shadow transition on a focus rule, which fades the ring in.
// Inline style objects cannot express :focus, so an inline outline: none is always reported.
// The rendered half (does a ring show on Tab) is the rendered checker's. Tailwind classes are not read.
import { parseValue, splitCommas } from './lib/value.js';
import { toSeconds } from './lib/units.js';

export const id = 'floor/focus-visible';

const RING_PROPS = new Set(['outline', 'outline-color', 'outline-width', 'outline-offset', 'box-shadow']);
const EASING = new Set(['ease', 'ease-in', 'ease-out', 'ease-in-out', 'linear', 'step-start', 'step-end']);

function outlineOff(d) {
  if (d.text === null) return false;
  const words = parseValue(d.text).filter((n) => n.type === 'word').map((n) => n.value.toLowerCase());
  if (d.prop === 'outline') return words.includes('none') || words[0] === '0' || words[0] === '0px';
  if (d.prop === 'outline-style') return words[0] === 'none';
  if (d.prop === 'outline-width') return words[0] === '0' || words[0] === '0px';
  return false;
}

const hasIndicator = (block) =>
  block.decls.some((d) => {
    if (d.prop === 'box-shadow') return d.text === null || d.text.trim().toLowerCase() !== 'none';
    if (d.prop === 'outline' || d.prop === 'outline-style') return !outlineOff(d) && d.text !== null;
    return d.prop === 'border' || d.prop === 'border-color' || d.prop === 'border-bottom';
  });

const base = (selector) =>
  selector.split(':focus-visible').join('').split(':focus-within').join('').split(':focus').join('').replace(/\s+/g, ' ').trim();

function ringTransitions(d) {
  if (d.text === null) return false;
  if (d.prop === 'transition-property') return parseValue(d.text).some((n) => n.type === 'word' && RING_PROPS.has(n.value.toLowerCase()));
  if (d.prop !== 'transition') return false;
  return splitCommas(parseValue(d.text)).some((group) => {
    const words = group.filter((n) => n.type === 'word').map((n) => n.value.toLowerCase());
    const property = words.find((w) => toSeconds(w) === null && !EASING.has(w));
    const timed = words.some((w) => (toSeconds(w) ?? 0) > 0);
    return timed && property !== undefined && RING_PROPS.has(property);
  });
}

export function check({ model, report }) {
  const cssBlocks = model.blocks.filter((b) => b.kind === 'css');
  const focusBlocks = cssBlocks.filter((b) => b.selector.includes(':focus'));
  const hasFocusRuleFor = (selector) =>
    focusBlocks.some((f) => base(f.selector) === base(selector) && hasIndicator(f));

  for (const block of model.blocks) {
    for (const d of block.decls) {
      if (outlineOff(d)) {
        if (block.kind !== 'css') {
          report(d, 'Inline outline removal: an inline style cannot show a focus ring.');
        } else if (
          !block.selector.includes(':not(:focus-visible)') &&
          !hasIndicator(block) &&
          !hasFocusRuleFor(block.selector)
        ) {
          report(d, `Outline removed on ${block.selector} with no other visible focus indicator.`);
        }
      }
      if (block.kind === 'css' && block.selector.includes(':focus') && ringTransitions(d)) {
        report(d, `Focus ring on ${block.selector} is transitioned: it must show at once, not fade in.`);
      }
      if (block.kind === 'css' && !block.selector.includes(':focus') && d.prop === 'transition' && ringTransitions(d)) {
        const outlineTransition = d.text !== null && d.text.toLowerCase().includes('outline');
        if (outlineTransition || focusBlocks.some((f) => base(f.selector) === base(block.selector))) {
          report(d, `${block.selector} transitions its outline or box-shadow, so its focus ring would fade in.`);
        }
      }
    }
  }
}
