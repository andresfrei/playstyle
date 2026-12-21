// reflex/heading-order (web only): heading levels step one at a time.
// In JSX, per top-level component in the file: a heading (h1-h6, or role="heading" with
// aria-level) more than one level below the heading before it is reported. The first heading of a
// component may be any level, since the page around it is not in the file. Headings in different
// arms of a condition do not follow each other. React Native has no heading levels.
import { headingLevel } from './lib/jsx.js';
import { exclusive } from './lib/script-model.js';
import { loc } from './lib/ast.js';

export const id = 'reflex/heading-order';
export const classes = 'none';

export function check({ model, report }) {
  const seen = [];
  for (const el of model.elements) {
    const level = headingLevel(el);
    if (level === null) continue;
    const before = [...seen].reverse().find((p) => p.el.scope === el.scope && !exclusive(p.el, el));
    if (before && level > before.level + 1) {
      report(loc(el.node.openingElement), `h${level} follows h${before.level}: heading levels step one at a time.`);
    }
    seen.push({ el, level });
  }
}
