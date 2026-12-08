// Token definitions of a project: which files define them, and what they define.
import { basename, extname, sep } from 'node:path';
import { walk, unwrap, keyName, literalValue, memberPath } from './ast.js';
import { toPx } from './units.js';
import { parseValue } from './value.js';
import { parseColor } from './color.js';
import { words } from './words.js';

const TOKEN_BASENAMES = new Set([
  'tokens', 'token', 'design-tokens', 'theme', 'themes', 'colors', 'colours', 'palette', 'variables', 'brand',
]);
const TOKEN_DIRS = new Set(['tokens', 'design-tokens', 'theme', 'themes']);

// The default for files not named with --tokens: a file called tokens, theme, colors, palette,
// variables or brand (any extension), or any file inside a directory called tokens or theme.
export function defaultIsTokenFile(absPath) {
  const name = basename(absPath, extname(absPath)).toLowerCase();
  if (TOKEN_BASENAMES.has(name)) return true;
  const dirs = absPath.split(sep).slice(0, -1).map((d) => d.toLowerCase());
  return dirs.some((d) => TOKEN_DIRS.has(d));
}

// Does this CSS block define variables for the whole document or for a theme, not for one
// component? A :root, :host, html, body or * rule; a theme class or attribute (.dark, .light,
// .theme-*, html.dark, :root.dark, [data-theme=...], [data-mode], [data-color]); or anything
// inside a prefers-color-scheme media query.
export function isDefinitionBlock(block) {
  if (block.atRules.some((a) => a.includes('prefers-color-scheme'))) return true;
  return block.selectors.some(({ subject }) => {
    if (subject.pseudos.some((p) => p === 'root' || p === 'host' || p.startsWith('host('))) return true;
    if (subject.tag === 'html' || subject.tag === 'body' || subject.tag === '*') return true;
    if (subject.classes.some((c) => c === 'dark' || c === 'light' || c === 'theme' || c.startsWith('theme-'))) return true;
    return subject.attrs.some((x) => x.startsWith('[data-theme') || x.startsWith('[data-mode') || x.startsWith('[data-color'));
  });
}

const SPACING_WORDS = new Set(['space', 'spaces', 'spacing', 'spacings', 'spacer', 'gap', 'gutter']);
const RADIUS_WORDS = new Set(['radius', 'radii', 'rounded', 'corner', 'corners']);
const SIZE_WORDS = new Set(['size', 'sizes']);
const NOT_SIZE = new Set(['font', 'text', 'type', 'line', 'typography']);
// Letter, word and tracking spacing are type, not layout spacing.
const NOT_SPACING = new Set(['letter', 'word', 'tracking', 'kerning']);

function category(name) {
  const w = words(name);
  if (w.some((x) => NOT_SPACING.has(x))) return null;
  if (w.some((x) => SPACING_WORDS.has(x))) return 'spacing';
  if (w.some((x) => RADIUS_WORDS.has(x))) return 'radius';
  if (w.some((x) => SIZE_WORDS.has(x)) && !w.some((x) => NOT_SIZE.has(x))) return 'size';
  return null;
}

function flatten(node, prefix, out) {
  const n = unwrap(node);
  if (!n) return;
  if (n.type === 'CallExpression' && memberPath(n.callee) === 'Object.freeze') {
    flatten(n.arguments[0], prefix, out);
  } else if (n.type === 'ObjectExpression') {
    for (const p of n.properties) {
      if (p.type !== 'ObjectProperty') continue;
      const key = keyName(p);
      if (key !== null) flatten(p.value, prefix ? `${prefix}.${key}` : key, out);
    }
  } else if (n.type === 'ArrayExpression') {
    n.elements.forEach((e, i) => flatten(e, prefix ? `${prefix}.${i}` : String(i), out));
  } else {
    const lit = literalValue(n);
    if (lit.kind === 'string' || lit.kind === 'number') out.set(prefix, lit.value);
  }
}

export function buildProject(models, isTokenFile, extraTokenModels = []) {
  const cssVars = new Map(); // --name -> value text
  const paths = new Map(); // dotted path -> literal
  // A name defined with different values (light and dark themes, say) has no one value: a
  // contrast check would be guessing which theme, so it is left out of resolution.
  const ambiguous = new Set();
  const scales = { spacing: new Set(), radius: new Set(), size: new Set() };
  const tokenFiles = new Set();

  const addScale = (name, value, numberIsPx) => {
    const cat = category(name);
    if (!cat) return;
    const px = toPx(String(value), numberIsPx);
    if (px !== null && px > 0) scales[cat].add(px);
  };

  const all = [...models, ...extraTokenModels];
  for (const model of all) {
    const tokenFile = isTokenFile(model.file) || extraTokenModels.includes(model);
    if (tokenFile) tokenFiles.add(model.file);
    if (model.kind === 'css') {
      for (const block of model.blocks) {
        if (!tokenFile && !isDefinitionBlock(block)) continue;
        for (const d of block.decls) {
          if (!d.custom) continue;
          if (cssVars.has(d.prop) && cssVars.get(d.prop) !== d.value) ambiguous.add(d.prop);
          cssVars.set(d.prop, d.value);
          addScale(d.prop, d.value, false);
        }
      }
    } else if (tokenFile) {
      const flat = new Map();
      walk(model.ast.program, (node) => {
        if (node.type === 'VariableDeclarator' && node.id.type === 'Identifier' && node.init) {
          flatten(node.init, node.id.name, flat);
        } else if (node.type === 'ExportDefaultDeclaration') {
          flatten(node.declaration, '', flat);
        } else if (node.type === 'AssignmentExpression' && memberPath(node.left) === 'module.exports') {
          flatten(node.right, '', flat);
        }
        return undefined;
      });
      for (const [path, value] of flat) {
        if (paths.has(path) && paths.get(path) !== value) ambiguous.add(path);
        paths.set(path, value);
        addScale(path, value, true);
      }
    }
  }
  return { cssVars, paths, scales, tokenFiles, ambiguous };
}

// The colour a token reference stands for, or null. Handles var(--x) chains and dotted TS paths.
export function resolveColorToken(decl, project) {
  if (!decl || decl.dynamic === undefined) return null;
  if (decl.block.kind === 'css') {
    let text = decl.value;
    for (let depth = 0; depth < 6; depth += 1) {
      const nodes = parseValue(text);
      if (nodes.length !== 1 || nodes[0].type !== 'func' || nodes[0].name !== 'var') return null;
      const first = nodes[0].args[0];
      if (!first || first.type !== 'word') return null;
      const name = first.value.toLowerCase();
      const next = project.cssVars.get(name);
      if (next === undefined || project.ambiguous.has(name)) return null;
      const color = parseColor(next);
      if (color) return color;
      text = next;
    }
    return null;
  }
  const ref = decl.ref;
  if (!ref || !decl.dynamic) return null;
  const hits = [...project.paths.keys()].filter((k) => k === ref || k.endsWith(`.${ref}`) || ref.endsWith(`.${k}`));
  if (hits.length !== 1 || project.ambiguous.has(hits[0])) return null;
  const value = project.paths.get(hits[0]);
  return typeof value === 'string' ? parseColor(value) : null;
}
