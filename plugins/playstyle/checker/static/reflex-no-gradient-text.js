// reflex/no-gradient-text: no gradient-filled text (web and native).
// Web (CSS and inline styles): a style with background-clip: text (or -webkit-text-fill-color:
// transparent) and a gradient in background or background-image. Native: a MaskedView with a
// gradient element (LinearGradient and the like) inside it. Tailwind's bg-clip-text is not read.
import { parseValue, visit } from './lib/value.js';
import { descendants } from './lib/jsx.js';
import { loc } from './lib/ast.js';

export const id = 'reflex/no-gradient-text';
export const classes = 'unread';

const hasGradient = (block) =>
  block.decls.some((d) => {
    if (!['background', 'background-image'].includes(d.prop) || d.text === null) return false;
    let found = false;
    visit(parseValue(d.text), (n) => {
      if (n.type === 'func' && n.name.endsWith('gradient')) found = true;
    });
    return found;
  });

export function check({ model, report }) {
  for (const block of model.blocks) {
    const clip = block.decls.find(
      (d) =>
        (d.prop === 'background-clip' && d.text === 'text') ||
        (d.prop === 'text-fill-color' && d.text === 'transparent'),
    );
    if (clip && hasGradient(block)) report(clip, 'Gradient-filled text: use one solid text colour.');
  }
  for (const el of model.elements) {
    if (el.name !== 'MaskedView' && !el.name.endsWith('.MaskedView')) continue;
    if ([...descendants(el)].some((d) => d.name.includes('Gradient'))) {
      report(loc(el.node.openingElement), 'MaskedView over a gradient makes gradient-filled text: use one solid text colour.');
    }
  }
}
