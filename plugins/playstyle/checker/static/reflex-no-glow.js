// reflex/no-glow: no glow or blurred blobs behind content (web and native).
// A glow is a shadow layer with no offset, a coloured (not grey) shadow colour and a blur of 8 px
// or more: CSS box-shadow, text-shadow, filter: drop-shadow(), or React Native shadowColor with
// shadowRadius and no offset. A blob is filter: blur() of 40 px or more. The neon-on-dark
// colour tell needs the rendered page, and is not checked here. A colour that is a token
// (var() or a variable) cannot be read, so such a shadow is not called a glow.
import { shadowLayers, layerColor } from './lib/shadow.js';
import { isChromatic } from './lib/color.js';
import { parseValue, visit } from './lib/value.js';
import { toPx } from './lib/units.js';

export const id = 'reflex/no-glow';
export const classes = 'unread';

const MIN_BLUR = 8;
const BLOB_BLUR = 40;

export function check({ model, report }) {
  for (const block of model.blocks) {
    for (const layer of shadowLayers(block)) {
      const color = layerColor(layer);
      if (layer.inset || layer.x !== 0 || layer.y !== 0 || layer.blur < MIN_BLUR) continue;
      if (color && isChromatic(color)) {
        report(layer.decl, `Glow: a ${layer.blur} px coloured shadow with no offset. Use a plain shadow or none.`);
      }
    }
    for (const d of block.decls) {
      if (d.prop !== 'filter' || d.text === null) continue;
      visit(parseValue(d.text), (n) => {
        if (n.type !== 'func' || n.name !== 'blur') return;
        const word = n.args.find((a) => a.type === 'word');
        const px = word ? toPx(word.value, block.kind !== 'css') : null;
        if (px !== null && px >= BLOB_BLUR) report(d, `A ${px} px blur makes a glow blob: remove it.`);
      });
    }
  }
}
