// Does a className name its element a card? `card` and `product-card` do; a Tailwind utility that
// takes a theme value called card (`bg-card`), `card-header`, a named group (`group/card`) and a
// class with an arbitrary value (`bg-(--card)`) do not.
import { words } from './words.js';
import { splitVariants } from './tailwind-classes.js';

// The starts of the Tailwind utilities that take a theme value. Each covers its longer forms:
// `border` also covers `border-t-card`, and `ring` covers `ring-offset-card`. The positions (`top`,
// `end`) are left out: `top-card` is more likely a component's class.
const UTILITY_PREFIXES = [
  // colour, shadow, shape and type
  'accent', 'bg', 'border', 'caret', 'decoration', 'divide', 'drop-shadow', 'fill', 'font', 'from', 'inset', 'leading',
  'outline', 'placeholder', 'ring', 'rounded', 'shadow', 'stroke', 'text', 'text-shadow', 'to', 'tracking', 'via',
  // spacing
  'gap', 'm', 'mb', 'me', 'ml', 'mr', 'ms', 'mt', 'mx', 'my', 'p', 'pb', 'pe', 'pl', 'pr', 'ps', 'pt', 'px', 'py',
  'scroll', 'space', 'indent', 'translate',
  // size
  'aspect', 'basis', 'columns', 'grid-cols', 'grid-rows', 'h', 'max-h', 'max-w', 'min-h', 'min-w', 'size', 'w', 'z',
  // effects
  'animate', 'backdrop', 'blur', 'delay', 'duration', 'ease', 'opacity', 'perspective',
];

function namesCard(cls) {
  let name = splitVariants(cls).at(-1);
  if (name.includes('[') || name.includes('(')) return false;
  if (name.startsWith('!')) name = name.slice(1);
  name = name.split('/')[0];
  if (name.endsWith('!')) name = name.slice(0, -1);
  if (name.startsWith('-')) name = name.slice(1);
  if (words(name).at(-1) !== 'card') return false;
  return !UTILITY_PREFIXES.some((prefix) => name.startsWith(`${prefix}-`));
}

export const hasCardClass = (className) => className.split(/\s+/).some(namesCard);
