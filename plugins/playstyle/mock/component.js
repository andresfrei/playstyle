// A component drawn on a canvas: its block of the canvas's shared sheet, cleaned, and its place in
// the repository's components.css. See scripts/save-artboard.js for the contract.
import { classesIn, findBlocks, kebab, ownerOf, selectorsOf, startsWithClass } from './blocks.js';
import { cleanBlock, Refusal } from './clean.js';
import { CssError, parseCss } from './clean-css.js';

const read = (css, which) => {
  try {
    return findBlocks(css);
  } catch (error) {
    throw error instanceof CssError ? new Refusal(`${which}: ${error.message}`) : error;
  }
};

// The canvas's shared sheets, which stand for those of the design folder.
export const SHEETS = ['tokens.css', 'components.css'];

// Whether `href` is the canvas's shared sheet `file`.
export const sharedSheet = (origin) => (href, file) => {
  if (!href) return false;
  const { origin: from, pathname } = new URL(href);
  return from === origin && pathname === `/project/${file}`;
};

export const readCanvas = (css) => read(css.replace(/^\ufeff/, ''), "the canvas's components.css").blocks;

// The repository's sheet, from its bytes, or null when there is none.
export function readRepository(bytes) {
  const all = bytes?.toString('utf8') ?? '';
  if (bytes && !Buffer.from(all).equals(bytes)) throw new Refusal('components.css is not UTF-8, and cannot be written back as it is');
  const bom = all.startsWith('\ufeff') ? '\ufeff' : '';
  const text = all.slice(bom.length);
  return { bytes, bom, text, ...read(text, 'components.css') };
}

// The name as the comment of a block writes it: letters, digits, spaces and hyphens, so that it
// can neither end the comment nor be read as an address.
function titleOf(text, name) {
  const safe = text.normalize('NFC').replace(/[^\p{L}\p{M}\p{N} -]+/gu, ' ').replace(/\s+/g, ' ').trim();
  return kebab(safe) === name ? safe : name;
}

// The block as it is to be written: { text, body, removed }. `resolve` and `base` are as in
// cleanBlock.
export function writeBlock(block, name, { resolve, base }) {
  const { css, removed } = cleanBlock(block.text, { resolve, base });
  const body = css.trimEnd();
  return { text: `/* ${titleOf(block.title, name)} */\n${body}`, body, removed };
}

// Refuses a block with a rule of its own for something else: none of the classes of its selector
// is `name`'s, by the longest of `names`. `why` says what is to be done.
export function refuseForeign(css, name, names, why) {
  const foreign = selectorsOf(parseCss(css)).find(
    (selector) => !classesIn(selector).some((one) => ownerOf(one, names) === name),
  );
  if (foreign !== undefined) {
    throw new Refusal(`the rule ${JSON.stringify(foreign.slice(0, 80))} in the block of ${name} is not of it: ${why}`);
  }
}

// What a block says, however it is written, or null when the cleaner would lose part of it.
function meaning(css) {
  try {
    const { css: printed, removed } = cleanBlock(css.replace(/\r\n/g, '\n'), { resolve: (url) => url, base: null });
    return Object.keys(removed).length > 0 ? null : printed;
  } catch (error) {
    if (error instanceof Refusal) return null;
    throw error;
  }
}

export function sameBlock(one, two) {
  const said = meaning(one);
  return said !== null && said === meaning(two);
}

// The repository's sheet with `written` as the block of `name`: { css, block }, where `css` is the
// whole file and `block` is 'added', 'replaced' or 'same'. Every byte outside the block stays.
export function placeBlock(repository, name, written) {
  const { bytes, bom, text, root, blocks } = repository;
  const found = blocks.get(name);
  if (!found && startsWithClass(root, name)) {
    throw new Refusal(
      `components.css already uses the class .${name} outside a block of that name: put those rules under a comment with its name`,
    );
  }
  if (found && sameBlock(found.text, written)) return { css: bytes, block: 'same' };
  if (found) {
    refuseForeign(found.text, name, [...blocks.keys()], 'replacing the block of components.css would delete it, so move it above the first block there, or under a comment with the name of its class');
  }
  const nl = text.includes('\r\n') ? '\r\n' : '\n';
  const own = written.replace(/\r?\n/g, nl);
  let merged;
  if (found) merged = text.slice(0, found.start) + own + text.slice(found.end);
  else {
    const gap = text === '' || /\n[ \t]*\r?\n$/.test(text) ? '' : text.endsWith('\n') ? nl : nl + nl;
    merged = text + gap + own + nl;
  }
  // The sheet read again has to give this block, and every other one as it was.
  const after = read(merged, 'components.css with the new block').blocks;
  const kept = [...blocks].every(([other, block]) => other === name || after.get(other)?.text === block.text);
  if (!kept || after.get(name)?.text !== own) {
    throw new Refusal(`the block of ${name} cannot be written in components.css without changing what is around it`);
  }
  return { css: Buffer.from(bom + merged), block: found ? 'replaced' : 'added' };
}

const attribute = (node, name) => node.a.find(([key]) => key === name)?.[1] ?? '';

// Every element of the tree that read-tree.js gives.
function elements(node, out = []) {
  if (node.k !== 'el') return out;
  out.push(node);
  for (const child of node.c) elements(child, out);
  return out;
}

const classesOf = (node) => attribute(node, 'class').split(/\s+/).filter(Boolean);

// The components an element is of: `name` by any class it owns, and another only by a class its
// block on the canvas really names, so that a class of the sheet's layout such as `.dialog-row`
// asks for no dialog.
function ownersOf(name, canvas) {
  const names = [...canvas.keys()];
  const named = new Map(
    [...canvas].map(([one, block]) => [one, new Set(selectorsOf(parseCss(block.text)).flatMap(classesIn))]),
  );
  return (node) =>
    classesOf(node).flatMap((one) => {
      const owner = ownerOf(one, names);
      return owner === name || (owner && named.get(owner).has(one)) ? [owner] : [];
    });
}

// Whether an element of the artboard has a class of this component.
export const draws = (root, name, canvas) => {
  const owners = ownersOf(name, canvas);
  return elements(root).some((node) => owners(node).includes(name));
};

// The other components of the canvas that the artboard draws, by the classes of its elements.
export function componentsInside(root, name, canvas) {
  const found = new Set(elements(root).flatMap(ownersOf(name, canvas)));
  found.delete(name);
  return [...found].sort();
}

// The looks of the artboard that are this component's and are not in its block. `own` are the
// artboard's own sheets.
export function looksOutside(root, name, canvas, own) {
  const names = [...canvas.keys()];
  const mine = (one) => ownerOf(one, names) === name;
  const warnings = [];
  const owners = ownersOf(name, canvas);
  // An element of the component and what it holds, up to an element of another one.
  const styled = (node, inside) => {
    if (node.k !== 'el') return false;
    const of = owners(node);
    const here = of.includes(name) || (inside && of.length === 0);
    return (here && Boolean(attribute(node, 'style'))) || node.c.some((child) => styled(child, here));
  };
  if (styled(root, false)) {
    warnings.push(`an element of ${name} has a style of its own: that look stays in the sheet and not in the component`);
  }
  let selected = false;
  for (const { css } of own) {
    parseCss(css).walkRules((rule) => {
      if (classesIn(rule.selector).some(mine)) selected = true;
    });
  }
  if (selected) {
    warnings.push(`a style of the artboard's own selects a class of ${name}: that look stays in the sheet and not in the component`);
  }
  return warnings;
}
