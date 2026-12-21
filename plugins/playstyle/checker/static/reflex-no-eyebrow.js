// reflex/no-eyebrow: no short label above a heading that only names what follows (web and native).
// In the JSX tree: a text element of four words or fewer, directly before a heading (h1-h6,
// role="heading", accessibilityRole="header", or a Heading/Title component), that looks like a
// label: it is called eyebrow, kicker or overline (name, className or style key), or its style
// sets uppercase or letter spacing, or its text is all capitals.
import { resolveStyle, stylePx } from './lib/style.js';
import { isHeading, ownText, strAttr } from './lib/jsx.js';
import { hasWord } from './lib/words.js';
import { loc } from './lib/ast.js';

export const id = 'reflex/no-eyebrow';
export const classes = 'unread';

const LABEL_NAMES = ['eyebrow', 'kicker', 'overline', 'overtitle', 'tagline', 'pretitle'];
const TEXT_HOSTS = new Set(['span', 'p', 'div', 'small', 'label']);
const TEXT_COMPONENTS = new Set(['Text', 'Eyebrow', 'Kicker', 'Overline']);

const isHeadingLike = (el) => isHeading(el) || /^(H[1-6]|Heading|Title|PageTitle|SectionTitle)$/.test(el.name);

function looksLikeLabel(model, el, text) {
  if (hasWord(el.name, ...LABEL_NAMES)) return true;
  if (hasWord(strAttr(el, 'className') ?? '', ...LABEL_NAMES)) return true;
  const items = el.styleItems.style ?? [];
  if (items.some((i) => i.type === 'ref' && hasWord(i.key, ...LABEL_NAMES))) return true;
  const style = resolveStyle(model, el);
  const upper = style.props.get('text-transform');
  if (upper && upper.literal === 'uppercase') return true;
  if ((stylePx(style, 'letter-spacing') ?? 0) > 0) return true;
  return text === text.toUpperCase() && text !== text.toLowerCase();
}

export function check({ model, report }) {
  for (const parent of model.elements) {
    const kids = parent.children;
    for (let i = 1; i < kids.length; i += 1) {
      const heading = kids[i];
      const label = kids[i - 1];
      if (heading.type !== 'element' || label.type !== 'element') continue;
      if (!isHeadingLike(heading.element) || isHeadingLike(label.element)) continue;
      const el = label.element;
      if (!TEXT_HOSTS.has(el.name) && !TEXT_COMPONENTS.has(el.name)) continue;
      if (el.children.some((c) => c.type === 'element')) continue;
      const text = ownText(el);
      const count = text.split(' ').filter((w) => w !== '').length;
      if (count === 0 || count > 4) continue;
      if (looksLikeLabel(model, el, text)) {
        report(loc(el.node.openingElement), `"${text}" is a short label above a heading: drop it or fold it into the heading.`);
      }
    }
  }
}
