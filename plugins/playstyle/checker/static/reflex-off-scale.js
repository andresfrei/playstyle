// reflex/off-scale: no spacing, radius or size off the token scale (web and native).
// For each category the token files define a scale for (spacing, radius, size), a raw pixel value
// that is not on it is reported. Values that are on the scale are floor/spacing-token's business.
// A category with no scale in the token files is skipped, and the run says so in its notes.
// Zero, percentages, auto, var() and a pill radius (999 px and up) are never off scale. The size
// category covers width, height and their min/max forms.
import { rawLengths, categoryOf } from './lib/scale.js';

export const id = 'reflex/off-scale';
export const definitionsAllowed = true;

const PILL = 999;

export function check({ model, project, report }) {
  for (const block of model.blocks) {
    for (const d of block.decls) {
      if (d.custom) continue;
      const category = categoryOf(d.prop);
      if (!category) continue;
      const scale = project.scales[category];
      if (scale.size === 0) continue;
      for (const { px, text } of rawLengths(d)) {
        if (category === 'radius' && px >= PILL) continue;
        if (!scale.has(px)) report(d, `${d.rawProp} ${text} is off the ${category} scale (${[...scale].sort((a, b) => a - b).join(', ')}).`);
      }
    }
  }
}
