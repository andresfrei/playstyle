// floor/min-text-size: running text at least 13 px, functional text at least 11 px.
// Static can only tell some of this. It reports (1) any literal font size under 11 px, which is
// below the floor for every kind of text; (2) a size from 11 up to 13 px on running text it can
// recognise: a CSS rule for p, li, blockquote, dd, article or body, or a JSX element whose own
// static text is a sentence (six words or more, not counting numbers and separators). Other 11 to
// 13 px text is functional or unknown and is left to the rendered check. rem counts as 16 px; em is
// not resolved (it depends on the parent), so a size in em is not reported.
// In an app that uses Tailwind it reads the size classes too: text-[13px], [font-size:...] and the
// named sizes (text-xs), taken from the theme when it sets them and from Tailwind's defaults
// otherwise; a default is unknown while a theme file is missing or the theme's text sizes cannot be
// read. On native a rem is 14 px, NativeWind's default, or the `inlineRem` of the app's Metro
// configuration; a size written in px is not scaled. Under 11 px every class is reported, whatever
// its variants, except under `print`. From 11 up to 13 px only the class on an element whose own
// text is a sentence is, when it has no condition and its variants style that text; of several such
// classes with the same variants the last one counts.
import { parseNumber, toPx } from './lib/units.js';
import { resolveStyle, stylePx } from './lib/style.js';
import { ownText } from './lib/jsx.js';
import { loc } from './lib/ast.js';
import { tailwindOf } from './lib/tailwind.js';
import { isArbitraryTextSize } from './lib/tailwind-text.js';

export const id = 'floor/min-text-size';
export const classes = 'read';

const FUNCTIONAL_MIN = 11;
const RUNNING_MIN = 13;
const PROSE_TAGS = new Set(['p', 'li', 'blockquote', 'dd', 'article', 'body']);
const KEYWORD_PX = { 'xx-small': 9, 'x-small': 10, small: 13, medium: 16, large: 18 };

// Tailwind's default named sizes, in rem.
const NAMED_REM = {
  xs: 0.75, sm: 0.875, base: 1, lg: 1.125, xl: 1.25, '2xl': 1.5, '3xl': 1.875, '4xl': 2.25, '5xl': 3,
  '6xl': 3.75, '7xl': 4.5, '8xl': 6, '9xl': 8,
};
// Variants that style something else than the element's own text, or another medium.
const OTHER_TARGETS = new Set([
  'placeholder', 'before', 'after', 'file', 'marker', 'selection', 'first-letter', 'first-line', 'backdrop', '*', '**', 'print',
]);

// Pixels of a written size, or null when it cannot be said. `rem` is null when it is unknown.
function writtenPx(value, numberIsPx, rem = 16) {
  const word = value.trim().toLowerCase();
  if (KEYWORD_PX[word] !== undefined) return KEYWORD_PX[word];
  const parsed = parseNumber(word);
  if (parsed?.unit !== 'rem') return toPx(word, numberIsPx);
  return rem === null ? null : parsed.n * rem;
}

const sizeOf = (decl) => (decl.literal === null ? null : writtenPx(decl.literal, decl.block.kind !== 'css'));

// { px } of a class that sets a text size, px null when it cannot be said; null for other classes.
function classSize({ base, property, arbitrary }, theme, rem) {
  if (property === 'font-size' || isArbitraryTextSize({ base, arbitrary })) return { px: writtenPx(arbitrary.value, false, rem) };
  if (arbitrary || property !== null || !base.startsWith('text-')) return null;
  const name = base.slice('text-'.length);
  if (theme.text.has(name)) return { px: theme.textPx(name, rem) };
  if (!Object.hasOwn(NAMED_REM, name)) return null;
  const known = theme.missing.length === 0 && theme.textComplete && rem !== null;
  return { px: known ? NAMED_REM[name] * rem : null };
}

const stylesOwnText = (variant) => !OTHER_TARGETS.has(variant) && !(variant.startsWith('[') && !variant.startsWith('[@'));

const isSentence = (el) => ownText(el).split(/\s+/).filter((word) => /\p{L}/u.test(word)).length >= 6;

const round = (px) => Math.round(px * 100) / 100;

function checkClasses({ classes, theme }, native, report) {
  const rem = native ? theme.nativeRem : 16;
  const running = new Map(); // element -> Map(variants -> the class that counts)
  for (const cls of classes) {
    const size = classSize(cls, theme, rem);
    if (size === null) continue;
    const { px } = size;
    if (px !== null && px > 0 && px < FUNCTIONAL_MIN && !cls.variants.includes('print')) {
      report(cls, `Font size in class ${cls.text} is ${round(px)} px: nothing goes below ${FUNCTIONAL_MIN} px.`);
    }
    if (cls.maybe || !cls.element || !cls.variants.every(stylesOwnText)) continue;
    if (!running.has(cls.element)) running.set(cls.element, new Map());
    const byVariants = running.get(cls.element);
    const key = [...cls.variants].sort().join(':');
    if (!byVariants.get(key)?.cls.important || cls.important) byVariants.set(key, { cls, px });
  }
  for (const [element, byVariants] of running) {
    if (!isSentence(element)) continue;
    for (const { cls, px } of byVariants.values()) {
      if (px !== null && px >= FUNCTIONAL_MIN && px < RUNNING_MIN) {
        report(cls, `Running text at ${round(px)} px in class ${cls.text}: it needs ${RUNNING_MIN} px.`);
      }
    }
  }
}

export function check({ model, project, report }) {
  const tailwind = tailwindOf(model, project);
  if (tailwind) checkClasses(tailwind, model.platform === 'native', report);
  for (const block of model.blocks) {
    const prose = block.selectors.some((s) => s.subject.tag !== null && PROSE_TAGS.has(s.subject.tag) && s.subject.classes.length === 0);
    for (const d of block.decls) {
      if (d.prop !== 'font-size') continue;
      const px = sizeOf(d);
      if (px === null || px <= 0) continue;
      if (px < FUNCTIONAL_MIN) report(d, `Font size ${d.literal} is ${px} px: nothing goes below ${FUNCTIONAL_MIN} px.`);
      else if (px < RUNNING_MIN && prose) report(d, `Running text at ${px} px: it needs ${RUNNING_MIN} px.`);
    }
  }
  for (const el of model.elements) {
    if (!isSentence(el)) continue;
    const px = stylePx(resolveStyle(model, el), 'font-size');
    if (px !== null && px >= FUNCTIONAL_MIN && px < RUNNING_MIN) {
      report(loc(el.node.openingElement), `Running text at ${px} px: it needs ${RUNNING_MIN} px.`);
    }
  }
}
