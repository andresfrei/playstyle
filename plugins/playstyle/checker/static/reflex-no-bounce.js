// reflex/no-bounce: no bounce or elastic easing on state changes (web and native).
// CSS and inline styles: a cubic-bezier() timing function whose y values leave 0..1 (it
// overshoots), and animation or keyframes names such as bounce, elastic, wobble, rubber.
// Script: Easing.bounce, Easing.elastic and Easing.back, and the framer-motion easings
// backIn, backOut, backInOut, anticipate and bounce* given as ease or easing.
import { parseValue, visit } from './lib/value.js';
import { walk, loc, memberPath, keyName } from './lib/ast.js';
import { hasWord } from './lib/words.js';

export const id = 'reflex/no-bounce';
export const classes = 'unread';

const TIMING_PROPS = new Set(['transition', 'transition-timing-function', 'animation', 'animation-timing-function']);
const BOUNCY_NAMES = ['bounce', 'elastic', 'wobble', 'rubber', 'jelly'];
const EASINGS = new Set(['Easing.bounce', 'Easing.elastic', 'Easing.back']);
const MOTION_EASES = new Set(['backIn', 'backOut', 'backInOut', 'anticipate', 'bounceIn', 'bounceOut', 'bounceInOut']);

function overshoots(value) {
  let found = false;
  visit(parseValue(value), (n) => {
    if (n.type !== 'func' || n.name !== 'cubic-bezier') return;
    const nums = n.args.filter((a) => a.type === 'word').map((a) => Number(a.value));
    if (nums.length === 4 && (nums[1] < 0 || nums[1] > 1 || nums[3] < 0 || nums[3] > 1)) found = true;
  });
  return found;
}

export function check({ model, report }) {
  for (const [name, kf] of model.keyframes) {
    if (hasWord(name, ...BOUNCY_NAMES)) report(kf, `@keyframes ${name}: bounce and elastic motion on state changes reads as a template.`);
  }
  for (const block of model.blocks) {
    for (const d of block.decls) {
      if (d.text === null) continue;
      if (TIMING_PROPS.has(d.prop) && overshoots(d.text)) {
        report(d, `${d.rawProp} uses an overshooting cubic-bezier: use a plain ease.`);
      }
      if ((d.prop === 'animation' || d.prop === 'animation-name') && hasWord(d.text, ...BOUNCY_NAMES)) {
        report(d, `${d.rawProp}: ${d.text} is a bounce or elastic animation.`);
      }
    }
  }
  if (model.kind !== 'script') return;
  walk(model.ast.program, (node) => {
    if (node.type === 'MemberExpression') {
      const path = memberPath(node);
      if (path && EASINGS.has(path)) report(loc(node), `${path} overshoots: use a plain ease.`);
    }
    if (node.type === 'ObjectProperty') {
      const key = keyName(node);
      if ((key === 'ease' || key === 'easing') && node.value.type === 'StringLiteral' && MOTION_EASES.has(node.value.value)) {
        report(loc(node), `${key}: "${node.value.value}" overshoots: use a plain ease.`);
      }
    }
    return undefined;
  });
}
