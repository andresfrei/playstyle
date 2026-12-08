// Shadow layers of a block: CSS box-shadow, text-shadow and filter: drop-shadow(), and the React
// Native shadow* properties. A layer is { x, y, blur, color, kind, decl } with lengths in pixels.
import { parseValue, splitCommas } from './value.js';
import { toPx, parseNumber } from './units.js';
import { objectEntries } from './ast.js';
import { parseColor } from './color.js';

function layerFromNodes(nodes, numberIsPx) {
  const lengths = [];
  let color = null;
  let inset = false;
  let unknown = false;
  for (const n of nodes) {
    if (n.type === 'word') {
      const px = toPx(n.value, numberIsPx);
      if (px !== null) lengths.push(px);
      else if (parseNumber(n.value)) unknown = true; // a length in em or similar: not resolvable
      else if (n.value.toLowerCase() === 'inset') inset = true;
      else color = n.value;
    } else if (n.type === 'func') {
      color = n.name === 'var' ? null : `${n.name}(${nodesText(n.args)})`;
    }
  }
  if (unknown || lengths.length < 2) return null;
  return { x: lengths[0], y: lengths[1], blur: lengths[2] ?? 0, color, inset };
}

function nodesText(args) {
  return args
    .map((n) => {
      if (n.type === 'word') return n.value;
      if (n.type === 'comma') return ',';
      if (n.type === 'div') return '/';
      if (n.type === 'func') return `${n.name}(${nodesText(n.args)})`;
      return n.value;
    })
    .join(' ');
}

export function shadowLayers(block) {
  const out = [];
  const numberIsPx = block.kind !== 'css';
  for (const d of block.decls) {
    if ((d.prop === 'box-shadow' || d.prop === 'text-shadow') && d.text !== null) {
      for (const group of splitCommas(parseValue(d.text))) {
        const layer = layerFromNodes(group, numberIsPx);
        if (layer) out.push({ ...layer, kind: d.prop, decl: d });
      }
    } else if (d.prop === 'filter' || d.prop === 'drop-shadow') {
      for (const n of d.text !== null ? parseValue(d.text) : []) {
        if (n.type === 'func' && n.name === 'drop-shadow') {
          const layer = layerFromNodes(n.args, numberIsPx);
          if (layer) out.push({ ...layer, kind: 'drop-shadow', decl: d });
        }
      }
    }
  }
  // React Native: shadowColor / shadowOffset / shadowRadius / shadowOpacity describe one layer.
  const radius = block.decls.find((d) => d.prop === 'shadow-radius');
  if (radius && radius.text !== null) {
    const color = block.decls.find((d) => d.prop === 'shadow-color');
    const offset = block.decls.find((d) => d.prop === 'shadow-offset');
    const opacity = block.decls.find((d) => d.prop === 'shadow-opacity');
    const entries = offset && offset.valueNode ? objectEntries(offset.valueNode) : new Map();
    const w = entries.get('width')?.literal.value;
    const h = entries.get('height')?.literal.value;
    const offsetKnown = !offset || (typeof w === 'number' || w === undefined) && (typeof h === 'number' || h === undefined);
    if (offsetKnown && !(opacity && opacity.text === '0')) {
      out.push({
        x: w ?? 0,
        y: h ?? 0,
        blur: Number(radius.text) || 0,
        color: color && color.text !== null ? color.text : null,
        inset: false,
        kind: 'shadow',
        decl: radius,
      });
    }
  }
  return out;
}

export const layerColor = (layer) => (layer.color ? parseColor(layer.color) : null);
