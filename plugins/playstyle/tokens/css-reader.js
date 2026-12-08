// Reads CSS custom properties with postcss and returns declarations, not tokens.
// Themes: `:root` (and `html`, `body`) is the default theme `light`; `[data-theme="x"]`,
// `.dark` / `.light` and a `prefers-color-scheme: dark` block give the theme their name.
// A custom property under any other selector is component-scoped and goes to `skipped`.
import postcss from 'postcss';

const ROOTY = /^(:root|html|body|\*)$/i;
const ATTR_THEME = /\[data-(?:theme|mode|color-scheme|bs-theme)\s*[~|^$*]?=\s*["']?([\w-]+)["']?\s*\]/i;
const CLASS_THEME = /(?:^|[\s>])(?:html|body|:root)?\.(dark|light)(?![\w-])/i;

// The theme id a selector stands for, or null when it is not a theme or root selector.
export function themeOfSelector(selector, scheme) {
  const s = selector.replace(/:not\([^)]*\)/gi, '').trim();
  const attr = ATTR_THEME.exec(s);
  if (attr) return attr[1].toLowerCase();
  const cls = CLASS_THEME.exec(s);
  if (cls) return cls[1].toLowerCase();
  if (ROOTY.test(s)) return scheme ?? 'light';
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

export function readCss(text, file) {
  const root = postcss.parse(text, { from: file });
  const declarations = [];
  const skipped = [];

  function handleRule(rule, scheme) {
    const props = rule.nodes.filter((n) => n.type === 'decl' && n.prop.startsWith('--'));
    if (props.length === 0) return;
    const themes = [...new Set(rule.selectors.map((s) => themeOfSelector(s, scheme)).filter(Boolean))];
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
      for (const theme of themes) {
        declarations.push({ name, theme, value: decl.value, usage, location, source: 'css' });
      }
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
  return { declarations, skipped };
}
