// reflex/off-scale: no spacing, radius or size off the token scale (web and native).
// For each category the token files define a scale for (spacing, radius, size), a raw pixel value
// that is not on it is reported. Values that are on the scale are floor/spacing-token's business.
// A category with no scale in the token files is skipped, and the run says so in its notes.
// Zero, percentages, auto, var() and a pill radius (999 px and up) are never off scale. The size
// category covers width, height and their min/max forms.
// In an app that uses Tailwind it also reads the values written by hand in classes (p-[13px],
// rounded-[20px], [width:13px]). A rem in a class is not compared on native.
//   spacing: only when the token files have a scale and the theme's was read whole; off when in
//            neither. The theme alone never makes a value off: it adds names to Tailwind's scale.
//   radius:  only when the theme's scale was read whole and it and the token files' have values;
//            off when in neither.
//   size:    against the token files' scale, as in declarations.
import { classLengths, rawLengths, categoryOf } from './lib/scale.js';
import { tailwindOf } from './lib/tailwind.js';

export const id = 'reflex/off-scale';
export const classes = 'read';
export const definitionsAllowed = true;

const PILL = 999;

const listed = (scale) => [...scale].sort((a, b) => a - b).join(', ');

// What the classes of one category are compared with; empty when they cannot be judged.
function classScale(category, scales, theme) {
  if (category === 'size') return scales.size;
  const { values, complete } = theme[category];
  if (!complete || (category === 'spacing' && scales.spacing.size === 0)) return new Set();
  return new Set([...scales[category], ...values]);
}

function checkClasses({ classes, theme }, scales, platform, report) {
  for (const cls of classes) {
    const found = classLengths(cls, platform);
    if (!found) continue;
    const { category, lengths } = found;
    const scale = classScale(category, scales, theme);
    if (scale.size === 0) continue;
    for (const { px, text } of lengths) {
      if (category === 'radius' && px >= PILL) continue;
      if (!scale.has(px)) report(cls, `${text} in class ${cls.text} is off the ${category} scale (${listed(scale)}).`);
    }
  }
}

export function check({ model, project, report, platform }) {
  const tailwind = tailwindOf(model, project);
  if (tailwind) checkClasses(tailwind, project.scales, platform, report);
  for (const block of model.blocks) {
    for (const d of block.decls) {
      if (d.custom) continue;
      const category = categoryOf(d.prop);
      if (!category) continue;
      const scale = project.scales[category];
      if (scale.size === 0) continue;
      for (const { px, text } of rawLengths(d)) {
        if (category === 'radius' && px >= PILL) continue;
        if (!scale.has(px)) report(d, `${d.rawProp} ${text} is off the ${category} scale (${listed(scale)}).`);
      }
    }
  }
}
