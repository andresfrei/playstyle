// The Design System's tokens.json as the scales the check compares with.
import { parseValue, splitCommas } from '../checker/static/lib/value.js';
import { toPx } from '../checker/static/lib/units.js';
import { readColor } from './colors.js';
import { readLayer } from './shadow.js';

const firstFamily = (stack) => stack.split(',')[0].trim().replace(/^["']|["']$/g, '').toLowerCase();

export function readSystem(tokens) {
  if (!tokens || typeof tokens !== 'object' || Array.isArray(tokens) || !(tokens.color || tokens.type || tokens.spacing || tokens.radius)) {
    throw new Error('not a tokens.json of a Design System (no color, type, spacing or radius)');
  }
  const errors = [];
  const names = new Set();
  const unreadable = (name, value) => errors.push(`token \`${name}\` has a value that cannot be read: ${JSON.stringify(value)}`);
  const list = (value, where) => {
    if (value === undefined) return [];
    if (Array.isArray(value)) return value;
    errors.push(`${where} is not a list`);
    return [];
  };

  // Colours, one entry per token and theme, aliases followed.
  const byName = new Map(list(tokens.color?.tokens, 'color.tokens').map((t) => [t?.name, t]));
  const themes = list(tokens.color?.themes, 'color.themes').map((t) => t.id);
  const themeValue = (token, theme) =>
    typeof token.value === 'string' ? token.value : token.value?.[theme] ?? token.value?.[themes[0]];
  const follow = (name, theme, seen = new Set()) => {
    const value = byName.has(name) ? themeValue(byName.get(name), theme) : undefined;
    const alias = typeof value === 'string' ? /^\{(.+)\}$/.exec(value) : null;
    if (!alias) return value;
    return seen.has(name) ? undefined : follow(alias[1], theme, seen.add(name));
  };
  const colors = [];
  for (const [name, token] of byName) {
    names.add(String(name).toLowerCase());
    const own = typeof token?.value === 'string' ? [themes[0] ?? 'light'] : Object.keys(token?.value ?? {});
    if (own.length === 0) unreadable(name, token?.value);
    for (const theme of own) {
      const value = follow(name, theme);
      if (typeof value === 'string') colors.push({ name, ...readColor(value) });
      else unreadable(name, token.value);
    }
  }

  const lengths = (entries, where, key = 'value') => {
    const out = [];
    for (const t of list(entries, where)) {
      names.add(String(t?.name).toLowerCase());
      const value = t?.[key];
      const px = typeof value === 'number' ? value : typeof value === 'string' ? toPx(value, true) : null;
      if (px === null) unreadable(t?.name, value);
      else out.push({ name: t.name, value: String(value), px });
    }
    return out;
  };
  const sizes = list(tokens.type?.groups, 'type.groups').flatMap((g) =>
    lengths(list(g?.styles, 'type styles').filter((s) => s?.fontSize !== undefined), 'type styles', 'fontSize'),
  );

  const families = new Set();
  for (const [name, stack] of Object.entries(tokens.type?.families ?? {})) {
    names.add(name.toLowerCase());
    if (typeof stack === 'string') families.add(firstFamily(stack));
    else unreadable(name, stack);
  }
  for (const font of list(tokens.type?.fonts, 'type.fonts')) {
    if (typeof font?.family === 'string') families.add(firstFamily(font.family));
    else unreadable('type.fonts', font);
  }

  const shadows = [];
  for (const t of list(tokens.shadow?.tokens, 'shadow.tokens')) {
    names.add(String(t?.name).toLowerCase());
    const values = typeof t?.value === 'string' ? [t.value] : Object.values(t?.value ?? {});
    if (values.length === 0) unreadable(t?.name, t?.value);
    for (const value of values) {
      const layers = splitCommas(parseValue(value)).map(readLayer);
      if (layers.some((l) => l.unread)) unreadable(t.name, value);
      else shadows.push({ name: t.name, value: String(value), layers });
    }
  }

  return {
    colors,
    sizes,
    families,
    spacing: lengths(tokens.spacing?.tokens, 'spacing.tokens'),
    radius: lengths(tokens.radius?.tokens, 'radius.tokens'),
    shadows,
    names,
    errors,
  };
}

// One note for each kind the system has no tokens for: that kind is not checked.
export function missingNotes(system) {
  const notes = [];
  const none = (empty, what, kind) => {
    if (empty) notes.push(`no ${what} in the tokens: ${kind} is not checked`);
  };
  none(system.colors.length === 0, 'colours', 'colour');
  none(system.sizes.length === 0, 'font sizes', 'font size');
  none(system.families.size === 0, 'font families', 'font family');
  none(system.spacing.length === 0, 'spacing scale', 'spacing');
  none(system.radius.length === 0, 'radius scale', 'radius');
  none(system.shadows.length === 0, 'shadows', 'shadow (its colour included)');
  return notes;
}
