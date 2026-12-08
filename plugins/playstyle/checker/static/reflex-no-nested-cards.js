// reflex/no-nested-cards: no card inside a card (web and native).
// A card is a JSX element that is called Card (name or className) or whose resolved style has a
// border radius and a surface: a background, a border, a shadow or an elevation. A card with a
// card anywhere above it is reported. Styles that live in a CSS file imported by a class name
// are not resolved; only the name and inline or StyleSheet styles are.
import { resolveStyle } from './lib/style.js';
import { strAttr, ancestors } from './lib/jsx.js';
import { hasWord } from './lib/words.js';
import { loc } from './lib/ast.js';

export const id = 'reflex/no-nested-cards';

const RADIUS = ['border-radius', 'border-top-left-radius', 'border-top-right-radius', 'border-bottom-left-radius', 'border-bottom-right-radius'];
const SURFACE = ['background-color', 'background', 'border-width', 'border', 'border-color', 'box-shadow', 'elevation', 'shadow-radius', 'shadow-opacity'];

const set = (decl) => decl && decl.literal !== '0' && decl.literal !== 'none' && decl.literal !== 'transparent';

export function isCardStyle(style) {
  const radius = RADIUS.some((p) => set(style.props.get(p)));
  const surface = SURFACE.some((p) => set(style.props.get(p)));
  return radius && surface;
}

export function isCard(model, el) {
  if (hasWord(el.name, 'card') || hasWord(strAttr(el, 'className') ?? '', 'card')) return true;
  return isCardStyle(resolveStyle(model, el));
}

export function check({ model, report }) {
  const cards = new Map(model.elements.map((el) => [el, isCard(model, el)]));
  for (const el of model.elements) {
    if (!cards.get(el)) continue;
    const outer = [...ancestors(el)].find((a) => cards.get(a));
    if (outer) report(loc(el.node.openingElement), `${el.name} is a card inside ${outer.name} (line ${outer.line}): flatten one of them.`);
  }
}
