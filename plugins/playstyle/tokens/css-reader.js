// Reads CSS custom properties with postcss and returns declarations, not tokens.
// Themes: a theme selector is the WHOLE selector: `.dark`, `[data-theme="dark"]`,
// `:root.dark`, or `:root` inside a `prefers-color-scheme` block. `:root` (and `html`,
// `body`) on its own is the default theme: light, unless an explicit light block exists
// (see `settleDefaults`). Any other selector, such as `.dark .card`, is component-scoped,
// and its custom properties go to `skipped`.
// Within one file the later declaration of a name in a theme wins, as in CSS.
import { loadPostcss } from '../lib/deps.js';

// Loaded once, when this module is first imported; a missing postcss throws from the import.
const postcss = await loadPostcss();

const BASE = '(?:html|body|:root)?';
const ATTR_THEME = new RegExp(`^${BASE}\\[data-(?:theme|mode|color-scheme|bs-theme)\\s*[~|^$*]?=\\s*["']?([\\w-]+)["']?\\s*\\]$`, 'i');
const CLASS_THEME = new RegExp(`^${BASE}\\.(dark|light)$`, 'i');
const ROOTY = /^(:root|html|body|\*)$/i;

// What a selector stands for, or null when it is not a theme or root selector:
// { id, explicit }. A bare `:root` is { id: 'default', explicit: false } outside a
// prefers-color-scheme block.
export function themeOfSelector(selector, scheme) {
  const s = selector.replace(/:not\([^)]*\)/gi, '').trim();
  const attr = ATTR_THEME.exec(s);
  if (attr) return { id: attr[1].toLowerCase(), explicit: true };
  const cls = CLASS_THEME.exec(s);
  if (cls) return { id: cls[1].toLowerCase(), explicit: true };
  if (ROOTY.test(s)) return scheme ? { id: scheme, explicit: true } : { id: 'default', explicit: false };
  return null;
}

const clean = (text) => text.replace(/\s+/g, ' ').trim();

// The comment on the same line as the declaration, else the one on the line above it.
function usageOf(decl) {
  const nodes = decl.parent.nodes;
  const at = nodes.indexOf(decl);
  const next = nodes[at + 1];
  if (next?.type === 'comment' && next.source.start.line === decl.source.end.line) return clean(next.text);
  const prev = nodes[at - 1];
  if (prev?.type === 'comment' && prev.source.end.line === decl.source.start.line - 1) {
    const before = nodes[at - 2];
    const trailing = before?.type === 'decl' && before.source.end.line === prev.source.start.line;
    if (!trailing) return clean(prev.text);
  }
  return '';
}

// `:root` is the default theme. It is light, unless the sheet has an explicit light block:
// then a name that block also sets means `:root` is the other theme, which is dark when
// no dark block exists. With a dark block as well, that cannot be told, and the value is
// listed in `skipped`. A name the light block does not set stays light.
function settleDefaults(items, skipped) {
  const light = new Set(items.filter((i) => i.theme === 'light').map((i) => i.name));
  const hasDark = items.some((i) => i.theme === 'dark');
  const settled = [];
  for (const item of items) {
    if (item.theme !== 'default') {
      settled.push(item);
    } else if (!light.has(item.name)) {
      settled.push({ ...item, theme: 'light' });
    } else if (!hasDark) {
      settled.push({ ...item, theme: 'dark' });
    } else {
      skipped.push({
        name: item.name,
        value: item.value,
        reason:
          'the `:root` value overlaps an explicit light block next to a dark block, so which theme `:root` is cannot be told',
        location: item.location,
      });
    }
  }
  return settled;
}

export function readCss(text, file) {
  const root = postcss.parse(text, { from: file });
  const items = [];
  const skipped = [];

  function handleRule(rule, scheme) {
    const props = rule.nodes.filter((n) => n.type === 'decl' && n.prop.startsWith('--'));
    if (props.length === 0) return;
    let themes = [...new Set(rule.selectors.map((s) => themeOfSelector(s, scheme)?.id).filter(Boolean))];
    // A rule that lists `:root` next to one explicit theme selector says what `:root` is:
    // that theme. (`:root, [data-theme="light"] { ... }` is light, not a default to relabel.)
    const explicit = themes.filter((id) => id !== 'default');
    if (themes.includes('default') && explicit.length === 1) themes = explicit;
    for (const decl of props) {
      const location = `${file}:${decl.source.start.line}`;
      const name = decl.prop.slice(2).replace(/\\/g, '');
      if (themes.length === 0) {
        skipped.push({
          name,
          value: decl.value,
          reason: `custom property under the component selector \`${rule.selector}\`, not a theme`,
          location,
        });
        continue;
      }
      const usage = usageOf(decl);
      for (const theme of themes) items.push({ name, theme, value: decl.value, usage, location, source: 'css' });
    }
  }

  function visit(container, scheme) {
    for (const node of container.nodes ?? []) {
      if (node.type === 'rule') {
        handleRule(node, scheme);
      } else if (node.type === 'atrule') {
        if (node.name === 'media') {
          const m = /prefers-color-scheme\s*:\s*(dark|light)/i.exec(node.params);
          visit(node, m ? m[1].toLowerCase() : scheme);
        } else if (node.name === 'theme') {
          // Tailwind 4 `@theme { --color-x: ... }` holds the default theme.
          handleRule({ nodes: node.nodes ?? [], selectors: [':root'], selector: '@theme' }, scheme);
        } else if (['layer', 'supports', 'container'].includes(node.name)) {
          visit(node, scheme);
        }
      }
    }
  }

  visit(root, null);

  // The later declaration of a name in a theme wins; it keeps the place of the first.
  const declarations = [];
  const at = new Map();
  for (const item of settleDefaults(items, skipped)) {
    const key = `${item.theme}\u0000${item.name}`;
    if (!at.has(key)) {
      at.set(key, declarations.length);
      declarations.push(item);
      continue;
    }
    const earlier = declarations[at.get(key)];
    skipped.push({
      name: earlier.name,
      value: earlier.value,
      reason: `overridden by a later declaration of the same name in theme \`${item.theme}\` (${item.location})`,
      location: earlier.location,
    });
    declarations[at.get(key)] = { ...item, usage: item.usage || earlier.usage };
  }
  return { declarations, skipped };
}
