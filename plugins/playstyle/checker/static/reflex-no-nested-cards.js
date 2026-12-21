// reflex/no-nested-cards: no card inside a card (web and native).
// A JSX element is a card when its resolved style has a border radius and a surface (a background,
// a border, a shadow or an elevation), when a class in its className names it a card (see
// lib/card-class.js), or when its name holds the word card and it is not a part of a card. It is a
// part when an element above it is a card whose name holds the word card and its own name is that
// name, up to the word card, followed by more: CardHeader in Card, Card.Header in Card.Root. A part
// is not a card unless its own style or className makes it one. A card with a card anywhere above it
// is reported. Styles that live in a CSS file imported by a class name are not resolved; only the
// name, the className and inline or StyleSheet styles are.
import { resolveStyle } from './lib/style.js';
import { strAttr } from './lib/jsx.js';
import { words } from './lib/words.js';
import { hasCardClass } from './lib/card-class.js';
import { loc } from './lib/ast.js';

export const id = 'reflex/no-nested-cards';
export const classes = 'unread';

const RADIUS = ['border-radius', 'border-top-left-radius', 'border-top-right-radius', 'border-bottom-left-radius', 'border-bottom-right-radius'];
const SURFACE = ['background-color', 'background', 'border-width', 'border', 'border-color', 'box-shadow', 'elevation', 'shadow-radius', 'shadow-opacity'];

const set = (decl) => decl && decl.literal !== '0' && decl.literal !== 'none' && decl.literal !== 'transparent';

export function isCardStyle(style) {
  const radius = RADIUS.some((p) => set(style.props.get(p)));
  const surface = SURFACE.some((p) => set(style.props.get(p)));
  return radius && surface;
}

const startsWith = (list, start) => start.every((w, i) => list[i] === w);

// True when the words of an element's name make it a part of the card with the words 'card.name'.
const isPartOf = (name, card) =>
  name.length > card.stem.length && startsWith(name, card.stem) && !(name.length === card.name.length && startsWith(name, card.name));

const cache = new WeakMap(); // model -> Map(element -> entry)

// Every element of the model with { isCard, outer: the nearest card above it or null, depth: how
// many cards are above it }. model.elements lists a parent before its children, so each entry is
// built from the parent's.
export function cardsOf(model) {
  let cards = cache.get(model);
  if (cards) return cards;
  cards = new Map();
  for (const el of model.elements) {
    const above = el.parent ? cards.get(el.parent) : null;
    const outer = above ? (above.isCard ? el.parent : above.outer) : null;
    const depth = above ? above.depth + (above.isCard ? 1 : 0) : 0;
    // The cards from here up that are named with the word card: { name, stem } as word lists.
    let named = above ? above.named : [];
    const name = words(el.name);
    const last = name.lastIndexOf('card');
    const isCard =
      isCardStyle(resolveStyle(model, el)) ||
      hasCardClass(strAttr(el, 'className') ?? '') ||
      (last !== -1 && !named.some((card) => isPartOf(name, card)));
    if (isCard && last !== -1) named = [...named, { name, stem: name.slice(0, last + 1) }];
    cards.set(el, { isCard, outer, depth, named });
  }
  cache.set(model, cards);
  return cards;
}

export function check({ model, report }) {
  for (const [el, { isCard, outer }] of cardsOf(model)) {
    if (isCard && outer) report(loc(el.node.openingElement), `${el.name} is a card inside ${outer.name}: flatten one of them.`);
  }
}
