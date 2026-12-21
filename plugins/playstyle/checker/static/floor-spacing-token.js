// floor/spacing-token: no raw spacing value where a spacing token exists (web and native).
// A spacing token "exists" for a raw value when the token files define a spacing scale
// (custom properties named --space-*, --spacing-*, --gap-*, or TS objects called space, spacing,
// gap) and the raw margin, padding or gap length equals one of its values. Raw values that match
// no token are reported by reflex/off-scale instead. With no spacing scale in the token files, this
// rule reports nothing in declarations and the run says so in its notes.
// In an app that uses Tailwind it also reads the values written by hand in spacing classes
// (p-[13px], [gap:13px]), and compares them with that scale and with the spacing the theme sets, so
// a theme with spacing is enough there. A rem in a class is not compared on native.
import { classLengths, rawLengths, SPACING_PROPS } from './lib/scale.js';
import { tailwindOf } from './lib/tailwind.js';

export const id = 'floor/spacing-token';
export const classes = 'read';
export const definitionsAllowed = true;

function checkClasses({ classes, theme }, scale, platform, report) {
  for (const cls of classes) {
    const found = classLengths(cls, platform);
    if (found?.category !== 'spacing') continue;
    for (const { px, text } of found.lengths) {
      if (scale.has(px) || theme.spacing.values.has(px)) report(cls, `Raw ${text} in class ${cls.text} matches a spacing token: use the token.`);
    }
  }
}

export function check({ model, project, report, platform }) {
  const scale = project.scales.spacing;
  const tailwind = tailwindOf(model, project);
  if (tailwind) checkClasses(tailwind, scale, platform, report);
  if (scale.size === 0) return;
  for (const block of model.blocks) {
    for (const d of block.decls) {
      if (d.custom || !SPACING_PROPS.has(d.prop)) continue;
      for (const { px, text } of rawLengths(d)) {
        if (scale.has(px)) report(d, `Raw ${d.rawProp} ${text} matches a spacing token: use the token.`);
      }
    }
  }
}
