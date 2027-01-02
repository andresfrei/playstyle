// The blocks of a sheet of components, the canvas's and the repository's alike: one for each
// component, under a top-level comment with its name, whose class is that name in kebab-case. Read
// from the text as written, since a browser keeps no comment.
import { loadPostcss } from '../lib/deps.js';
import { CssError, parseCss, tokens } from './clean-css.js';

const postcss = await loadPostcss();

// "Botón primario" is boton-primario.
export const kebab = (text) =>
  text.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');

// The classes a selector names, with the escapes of CSS undone.
export function classesIn(selector) {
  const found = tokens(selector);
  return found.flatMap((token, i) => (token.raw === '.' && found[i + 1]?.type === 'word' ? [found[i + 1].value] : []));
}

// The selectors of each style rule of `node`, at any depth of at-rules. The steps of an animation
// are none, and a rule nested in another counts with it.
export function selectorsOf(node, out = []) {
  if (node.type === 'rule') out.push(...postcss.list.comma(node.selector));
  else if (!/keyframes$/i.test(node.name ?? '')) {
    for (const child of node.nodes ?? []) selectorsOf(child, out);
  }
  return out;
}

// Whether a rule of `node` has a selector whose first class is `name`: `.dialog .button` is a
// rule of the dialog.
export const startsWithClass = (node, name) => selectorsOf(node).some((selector) => classesIn(selector)[0] === name);

// { root, blocks: Map of name -> { title, start, end, text } }. A top-level comment opens a block
// when the nodes up to the next one, past the comments right behind it, have a rule of the class
// of its name; any other belongs to the block it is in. A block goes up to the next one that
// opens, without the space before it. `css` has no BOM.
export function findBlocks(css) {
  const root = parseCss(css);
  const { nodes } = root;
  const openers = [];
  for (const [i, node] of nodes.entries()) {
    if (node.type !== 'comment') continue;
    const name = kebab(node.text);
    let from = i + 1;
    while (nodes[from]?.type === 'comment') from++;
    let next = from;
    while (next < nodes.length && nodes[next].type !== 'comment') next++;
    if (name && nodes.slice(from, next).some((one) => startsWithClass(one, name))) {
      openers.push({ name, title: node.text, start: node.source.start.offset });
    }
  }
  const blocks = new Map();
  for (const [i, { name, title, start }] of openers.entries()) {
    if (blocks.has(name)) throw new CssError(`two blocks are named ${name}`);
    const text = css.slice(start, openers[i + 1]?.start ?? css.length).replace(/[ \t\r\n\f]+$/, '');
    blocks.set(name, { title, start, end: start + text.length, text });
  }
  return { root, blocks };
}

// The component that owns a class: the name equal to it, or that it starts with before a hyphen;
// the longest wins.
export function ownerOf(className, names) {
  let owner = null;
  for (const name of names) {
    if ((className === name || className.startsWith(`${name}-`)) && name.length > (owner?.length ?? 0)) owner = name;
  }
  return owner;
}
