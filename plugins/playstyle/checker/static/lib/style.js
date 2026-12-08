// Which style does a JSX element end up with? Merges the objects and StyleSheet entries named by
// its style prop, in order (later wins). Parts under a condition go to `maybe`, not to `props`.
import { toPx } from './units.js';

export function resolveStyle(model, element, attr = 'style') {
  const items = element.styleItems?.[attr] ?? [];
  const props = new Map(); // prop -> decl (definitely applied)
  const maybe = new Map(); // prop -> decl[] (applied under a condition)
  const blocks = [];
  let incomplete = false;
  for (const item of items) {
    let block = null;
    if (item.type === 'block') block = item.block;
    else if (item.type === 'ref') block = model.sheets.get(item.obj)?.get(item.key) ?? null;
    else if (item.type === 'var') block = model.varBlocks.get(item.name) ?? null;
    if (!block) {
      incomplete = true;
      continue;
    }
    if (block.dynamic) incomplete = true;
    blocks.push(block);
    for (const decl of block.decls) {
      if (item.maybe) {
        if (!maybe.has(decl.prop)) maybe.set(decl.prop, []);
        maybe.get(decl.prop).push(decl);
      } else {
        props.set(decl.prop, decl);
      }
    }
  }
  return { props, maybe, blocks, incomplete };
}

// The single literal value of a declaration, or null.
export const literalOf = (decl) => (decl ? decl.literal : null);

// Pixels of a declaration that holds one literal length, or null. Numbers are pixels outside CSS.
export function declPx(decl) {
  if (!decl || decl.literal === null) return null;
  return toPx(decl.literal, decl.block.kind !== 'css');
}

// Pixels of a property of a resolved style, or null.
export const stylePx = (style, prop) => declPx(style.props.get(prop));

// Value of a property of a resolved style, or null.
export const styleValue = (style, prop) => literalOf(style.props.get(prop));

// Every declaration of a property in a block (a CSS block can repeat one).
export const declsOf = (block, prop) => block.decls.filter((d) => d.prop === prop);

export const firstDecl = (block, ...props) => block.decls.find((d) => props.includes(d.prop)) ?? null;

export const lastDecl = (block, prop) => {
  const all = declsOf(block, prop);
  return all.length > 0 ? all[all.length - 1] : null;
};

// Every declaration of every block, custom properties included.
export function* allDecls(model) {
  for (const block of model.blocks) for (const decl of block.decls) yield decl;
}
