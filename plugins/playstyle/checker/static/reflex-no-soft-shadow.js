// reflex/no-soft-shadow: no hairline border with a wide soft shadow; no big soft shadows
// (web and native). A shadow layer (box-shadow, drop-shadow, React Native shadowRadius) with a
// blur of 24 px or more, or a blur of 12 px or more on a box that also has a hairline border
// (1 px or less, or StyleSheet.hairlineWidth). A zero-offset coloured layer is a glow and is
// reported by reflex/no-glow instead. text-shadow is not counted.
import { shadowLayers, layerColor } from './lib/shadow.js';
import { isChromatic } from './lib/color.js';
import { toPx } from './lib/units.js';

export const id = 'reflex/no-soft-shadow';
export const classes = 'unread';

const BIG = 24;
const WIDE_WITH_HAIRLINE = 12;

function hairline(block) {
  return block.decls.some((d) => {
    if (d.ref && d.ref.endsWith('hairlineWidth')) return true;
    if (d.text === null) return false;
    if (d.prop === 'border-width' || d.prop === 'border' || (d.prop.startsWith('border-') && d.prop.endsWith('-width'))) {
      const first = d.text.trim().split(' ')[0];
      const px = toPx(first, block.kind !== 'css');
      return px !== null && px > 0 && px <= 1;
    }
    return false;
  });
}

export function check({ model, report }) {
  for (const block of model.blocks) {
    const thin = hairline(block);
    for (const layer of shadowLayers(block)) {
      if (layer.inset || layer.kind === 'text-shadow') continue;
      const color = layerColor(layer);
      if (layer.x === 0 && layer.y === 0 && color && isChromatic(color) && layer.blur >= 8) continue; // a glow
      if (layer.blur >= BIG) {
        report(layer.decl, `A ${layer.blur} px soft shadow: use a tighter shadow or a border.`);
      } else if (thin && layer.blur >= WIDE_WITH_HAIRLINE) {
        report(layer.decl, `A hairline border with a ${layer.blur} px soft shadow: pick one of them.`);
      }
    }
  }
}
