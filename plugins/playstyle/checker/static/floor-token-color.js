// floor/token-color: no literal colour outside the token definitions (web and native).
// Reads colour-bearing properties of CSS rules, StyleSheet entries and inline style objects, and
// colour attributes on JSX elements (color, fill, stroke, *Color). A custom property that defines
// a colour is a definition when it sits in a token file, a :root-style rule, a theme rule (.dark,
// [data-theme=...]) or a prefers-color-scheme block.
// In an app that uses Tailwind it also reads the classes: a colour of Tailwind's palette, black and
// white included, that the theme does not define (none while a theme file is missing), a colour
// written by hand in a colour utility (bg-[#fff]), and an arbitrary property ([color:#fff]) under
// the test of a CSS declaration outside a definition block.
import { parseValue } from './lib/value.js';
import { findColorLiterals, isColorProp } from './lib/color.js';
import { isDefinitionBlock } from './lib/tokens.js';
import { loc } from './lib/ast.js';
import { tailwindOf } from './lib/tailwind.js';

export const id = 'floor/token-color';
export const classes = 'read';
export const definitionsAllowed = true;

const isColorAttr = (name) => {
  const lower = name.toLowerCase();
  return lower === 'color' || lower === 'fill' || lower === 'stroke' || lower.endsWith('color');
};

// The utilities of Tailwind 4.3.5 (and of v3) that take a colour. The colours of mask-* are left
// out: a mask only uses their opacity.
const UTILITIES = [
  'bg', 'text', 'border', 'border-x', 'border-y', 'border-t', 'border-r', 'border-b', 'border-l',
  'border-s', 'border-e', 'border-bs', 'border-be', 'divide', 'outline', 'ring', 'ring-offset',
  'inset-ring', 'shadow', 'inset-shadow', 'drop-shadow', 'text-shadow', 'from', 'via', 'to', 'fill',
  'stroke', 'accent', 'caret', 'decoration', 'placeholder', 'scrollbar-thumb', 'scrollbar-track',
];
const COLOR_UTILITIES = new Set(UTILITIES);
// The families and shades of Tailwind 4.3.5's theme.css.
const FAMILIES = (
  'red orange amber yellow lime green emerald teal cyan sky blue indigo violet purple fuchsia pink ' +
  'rose slate gray zinc neutral stone mauve olive mist taupe'
).split(' ');
const SHADES = '50 100 200 300 400 500 600 700 800 900 950'.split(' ');
const PALETTE = new Set(['black', 'white', ...FAMILIES.flatMap((family) => SHADES.map((shade) => `${family}-${shade}`))]);

// The palette colour a class such as `border-t-red-500` names, or null.
function paletteColor(base) {
  for (let at = base.indexOf('-'); at !== -1; at = base.indexOf('-', at + 1)) {
    const name = base.slice(at + 1);
    if (PALETTE.has(name) && COLOR_UTILITIES.has(base.slice(0, at))) return name;
  }
  return null;
}

function checkClasses({ classes, theme }, report) {
  for (const cls of classes) {
    const { base, property, arbitrary } = cls;
    if (arbitrary) {
      const takesColor = property === null ? COLOR_UTILITIES.has(base) : property.startsWith('--') || isColorProp(property);
      if (!takesColor) continue;
      for (const found of findColorLiterals(parseValue(arbitrary.value))) {
        report(cls, `Literal colour ${found.text} in class ${cls.text}: use a colour token.`);
      }
      continue;
    }
    const name = paletteColor(base);
    if (name === null || theme.missing.length > 0 || theme.colors.defines(name)) continue;
    report(cls, `Palette colour in class ${cls.text}: use a colour token.`);
  }
}

export function check({ model, project, report }) {
  const tailwind = tailwindOf(model, project);
  if (tailwind) checkClasses(tailwind, report);
  for (const block of model.blocks) {
    for (const d of block.decls) {
      if (d.custom && block.kind === 'css' && isDefinitionBlock(block)) continue;
      if (!d.custom && !isColorProp(d.prop)) continue;
      for (const value of d.values) {
        for (const found of findColorLiterals(parseValue(value))) {
          report(d, `Literal colour ${found.text} in ${d.rawProp}: use a colour token.`);
        }
      }
    }
  }
  for (const el of model.elements) {
    for (const [name, attr] of el.attrs) {
      if (attr.kind !== 'string' || !isColorAttr(name)) continue;
      for (const found of findColorLiterals(parseValue(attr.value))) {
        report(loc(attr.node), `Literal colour ${found.text} in ${name}: use a colour token.`);
      }
    }
  }
}
