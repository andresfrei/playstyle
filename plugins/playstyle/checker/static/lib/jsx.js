// Helpers over the JSX element tree of the script model.

export const getAttr = (el, ...names) => {
  for (const n of names) if (el.attrs.has(n)) return el.attrs.get(n);
  return null;
};

export const hasAttr = (el, ...names) => names.some((n) => el.attrs.has(n));

// The attribute's string value, or null when absent or not a plain string.
export const strAttr = (el, ...names) => {
  const a = getAttr(el, ...names);
  return a && a.kind === 'string' ? a.value : null;
};

export function* descendants(el) {
  for (const c of el.children) {
    if (c.type === 'element') {
      yield c.element;
      yield* descendants(c.element);
    }
  }
}

export function* ancestors(el) {
  for (let p = el.parent; p; p = p.parent) yield p;
}

// The element's own static text (direct children only), joined with spaces.
export const ownText = (el) =>
  el.children
    .filter((c) => c.type === 'text')
    .map((c) => c.value)
    .join(' ');

export const hasExprChild = (el) => el.children.some((c) => c.type === 'expr');

// Names of components imported from icon libraries, plus any name ending in "Icon".
export function iconNames(model) {
  const names = new Set();
  for (const imp of model.imports) {
    const s = imp.source.toLowerCase();
    const iconLib =
      s.includes('icon') || s.includes('lucide') || s.includes('phosphor') || s.includes('tabler') || s.includes('vector-icons');
    if (!iconLib) continue;
    for (const [local] of imp.locals) names.add(local);
  }
  return names;
}

export const isIconElement = (el, icons) => icons.has(el.name) || el.name.endsWith('Icon') || el.name.endsWith('Icons');

// The tag a heading element stands for: 1-6 for h1..h6 and role="heading" with aria-level.
export function headingLevel(el) {
  if (el.isHost && el.name.length === 2 && el.name[0] === 'h' && el.name[1] >= '1' && el.name[1] <= '6') {
    return Number(el.name[1]);
  }
  if (strAttr(el, 'role') === 'heading') {
    const level = getAttr(el, 'aria-level');
    return level && level.kind === 'number' ? level.value : level && level.kind === 'string' ? Number(level.value) || 2 : 2;
  }
  return null;
}

export const isHeading = (el) =>
  headingLevel(el) !== null ||
  strAttr(el, 'accessibilityRole', 'role') === 'header' ||
  strAttr(el, 'role') === 'heading';
