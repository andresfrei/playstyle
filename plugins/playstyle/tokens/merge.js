// Merges declarations from the CSS and React Native readers into one Design System
// `tokens.json` object, following the shape and the code-to-token mapping of that type:
// lists, not maps; names `[A-Za-z0-9][A-Za-z0-9_.-]{0,63}` used once; colours that are
// hex or a function with no function inside, or an alias `{other}`; the first theme first.
// Everything it does not place goes to `skipped`, with a reason and a location.
import { NAMED_COLORS } from './named-colors.js';

const HEX = /^#(?:[0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/i;
const COLOR_FN = /^(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch|color)\(([^()]*)\)$/i;
const COLOR_FN_START = /^(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch|color)\(/i;
const EXPRESSION = /\b(calc|color-mix)\(/i;
const WHOLE_VAR = /^var\(\s*--([^,()\s]+)\s*(?:,\s*([^()]*?))?\s*\)$/i;
const INNER_VAR = /var\(\s*--([^,()\s]+)\s*(?:,\s*([^()]*?))?\s*\)/i;
const LENGTH = /^-?(?:\d+\.?\d*|\.\d+)(?:px|rem|em|%)?$/i;
const LINE_HEIGHT = LENGTH;
const WEIGHT = /^\d{1,4}(?:\s+\d{1,4})?$/;

const FIRST_THEME = 'light';

// A token name in the grammar of the Design System page, or null when nothing is left.
export function normalizeName(raw) {
  const name = String(raw)
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\\/g, '')
    .replace(/[/.]/g, '-')
    .replace(/[^A-Za-z0-9_-]/g, '-')
    .replace(/^[-_]+/, '')
    .slice(0, 64);
  return name === '' ? null : name;
}

export function colorKind(value) {
  if (typeof value !== 'string') return null;
  const v = value.trim();
  if (HEX.test(v)) return 'hex';
  if (COLOR_FN.test(v)) return 'func';
  if (NAMED_COLORS.has(v.toLowerCase())) return 'named';
  return null;
}

const normalizeColor = (value) => {
  const v = value.trim();
  return HEX.test(v) ? v.toLowerCase() : v.replace(/\s+/g, ' ');
};

const themeName = (id) => (id === 'light' ? 'Light' : id === 'dark' ? 'Dark' : id[0].toUpperCase() + id.slice(1));

export const kebab = (name) => name.replace(/([a-z0-9])([A-Z])/g, '$1-$2').toLowerCase();

// Family of a token that is not a colour, from its name. Order matters: `font-weight`
// must be tried before `font`.
export function familyOf(lc) {
  if (/(^|-)shadow/.test(lc)) return { family: 'shadow' };
  if (/(^|-)(radius|radii|rounded)/.test(lc)) return { family: 'radius' };
  if (/(^|-)(space|spacing|gap|pad)/.test(lc)) return { family: 'spacing' };
  const type = [
    ['lineHeight', /(^|-)(line-heights?|leadings?)(?=-|$)/],
    ['fontWeight', /(^|-)(font-weights?|weights?)(?=-|$)/],
    ['fontSize', /(^|-)(font-sizes?|text-sizes?|fontsizes?)(?=-|$)|^text(?=-)/],
    ['family', /(^|-)(font-famil(?:y|ies)|fonts?|famil(?:y|ies)|typefaces?)(?=-|$)/],
  ];
  for (const [prop, re] of type) {
    if (!re.test(lc)) continue;
    const rest = lc
      .replace(re, '-')
      .split('-')
      .filter(Boolean)
      .filter((w, i) => !(i === 0 && prop !== 'family' && ['typography', 'type', 'text'].includes(w)));
    return { family: 'type', prop, key: rest.join('-') };
  }
  return null;
}

const asLength = (value, unit) => {
  if (typeof value === 'number') return `${value}${unit ?? ''}`;
  const v = String(value).trim();
  return LENGTH.test(v) ? v : null;
};

export function mergeTokens(declarations, options = {}) {
  const skipped = [];
  const skip = (d, reason) =>
    skipped.push({ name: d.name, value: d.value ?? null, reason, location: d.location });

  // Themes: the first one is light; others follow in the order they appear.
  const themeIds = [FIRST_THEME];
  for (const d of declarations) if (!themeIds.includes(d.theme)) themeIds.push(d.theme);

  // Table of declarations by name and theme, for var() lookups. The first one wins.
  const table = new Map();
  for (const d of declarations) {
    if (!table.has(d.name)) table.set(d.name, new Map());
    const byTheme = table.get(d.name);
    if (byTheme.has(d.theme)) d.duplicate = byTheme.get(d.theme);
    else byTheme.set(d.theme, d);
  }
  const lookup = (name, theme) => table.get(name)?.get(theme) ?? table.get(name)?.get(FIRST_THEME);

  // Resolves var() in a value. Returns { literal, target, embedded } or { error }.
  function resolve(value, theme, seen) {
    if (typeof value !== 'string') return { literal: value, target: null, embedded: false };
    const s = value.trim();
    const whole = WHOLE_VAR.exec(s);
    if (whole) {
      const r = resolveVar(whole[1].replace(/\\/g, ''), whole[2], theme, seen);
      return r.error ? r : { literal: r.literal, target: r.fromFallback ? null : whole[1].replace(/\\/g, ''), embedded: false };
    }
    let text = s;
    let embedded = false;
    for (let guard = 0; guard < 50 && INNER_VAR.test(text); guard += 1) {
      const m = INNER_VAR.exec(text);
      const r = resolveVar(m[1].replace(/\\/g, ''), m[2], theme, seen);
      if (r.error) return r;
      text = text.replace(m[0], String(r.literal));
      embedded = true;
    }
    return { literal: text, target: null, embedded };
  }

  function resolveVar(name, fallback, theme, seen) {
    const d = lookup(name, theme);
    if (!d) {
      if (fallback !== undefined && fallback !== '') return { literal: fallback.trim(), fromFallback: true };
      return { error: `var(--${name}) is not defined in the files read` };
    }
    if (seen.has(name)) return { error: `var(--${name}) is part of a reference cycle` };
    const r = resolve(d.value, theme, new Set(seen).add(name));
    return r.error ? r : { literal: r.literal };
  }

  const colors = new Map(); // name -> { values: {theme: value}, usage, location }
  const others = new Map(); // name -> { family, value, usage }
  const owner = new Map(); // name -> family, for the unique-name rule
  const families = new Map(); // type.families
  const styles = new Map(); // type style key -> { name, fontSize, lineHeight, fontWeight }
  const styleAt = new Map(); // type style key -> { name, value, location } of its first value

  function claim(d, name, family) {
    if (owner.has(name) && owner.get(name) !== family) {
      skip(d, `name \`${name}\` is already used by a ${owner.get(name)} token; a name is used once`);
      return false;
    }
    return true;
  }

  function placeColor(d, name, value) {
    if (!claim(d, name, 'color')) return;
    const entry = colors.get(name) ?? { values: {}, usage: '', location: d.location };
    if (d.theme in entry.values) {
      const same = entry.values[d.theme] === value ? ' (same value)' : '';
      skip(d, `duplicate name \`${name}\` in theme \`${d.theme}\`${same}; the first one is kept`);
      return;
    }
    entry.values[d.theme] = value;
    if (!entry.usage) entry.usage = d.usage ?? '';
    colors.set(name, entry);
    owner.set(name, 'color');
  }

  function placeOther(d, name, family, value) {
    if (d.theme !== FIRST_THEME) {
      skip(d, `a ${family} value in theme \`${d.theme}\`; only colours have themes`);
      return;
    }
    if (!claim(d, name, family)) return;
    if (others.has(name)) {
      skip(d, `duplicate name \`${name}\`; the first one is kept`);
      return;
    }
    others.set(name, { family, name, value, usage: d.usage ?? '' });
    owner.set(name, family);
  }

  function placeType(d, spec, literal) {
    if (d.theme !== FIRST_THEME) {
      skip(d, `a type value in theme \`${d.theme}\`; only colours have themes`);
      return;
    }
    if (spec.prop === 'family') {
      if (typeof literal !== 'string' || literal.trim() === '') return skip(d, 'font family is not a string');
      const key = spec.key || 'font';
      if (families.has(key)) return skip(d, `duplicate font family \`${key}\`; the first one is kept`);
      let stack = literal.trim();
      if (/\s/.test(stack) && !/["',]/.test(stack)) stack = `"${stack}"`;
      families.set(key, stack);
      return undefined;
    }
    const key = spec.key || 'base';
    let value;
    if (spec.prop === 'fontWeight') {
      const v = String(literal).trim();
      if (!WEIGHT.test(v)) return skip(d, 'font weight is not a number or a range');
      value = /^\d+$/.test(v) ? Number(v) : v;
    } else {
      const unit = d.numberUnit;
      value = spec.prop === 'lineHeight' && typeof literal === 'string' && !LINE_HEIGHT.test(literal.trim())
        ? null
        : asLength(literal, unit);
      if (value === null) return skip(d, `${spec.prop} \`${literal}\` is not a length or a number`);
    }
    const style = styles.get(key) ?? { name: key };
    if (spec.prop in style) return skip(d, `duplicate ${spec.prop} for \`${key}\`; the first one is kept`);
    style[spec.prop] = value;
    styles.set(key, style);
    if (!styleAt.has(key)) styleAt.set(key, { name: d.name, value: d.value ?? null, location: d.location });
    return undefined;
  }

  for (const d of declarations) {
    const name = normalizeName(d.name);
    if (d.duplicate) {
      const same = String(d.duplicate.value).trim().toLowerCase() === String(d.value).trim().toLowerCase() ? ' (same value)' : '';
      skip(d, `duplicate name \`${d.name}\` in theme \`${d.theme}\`${same}; the first one is kept`);
      continue;
    }
    if (name === null) {
      skip(d, 'the name has no letter or digit left once normalized');
      continue;
    }
    const raw = typeof d.value === 'string' ? d.value.trim() : d.value;
    const expression = typeof raw === 'string' ? EXPRESSION.exec(raw) : null;
    if (expression) {
      skip(d, `${expression[1].toLowerCase()}() is an expression, not a value; it is not read`);
      continue;
    }
    const res = resolve(raw, d.theme, new Set([d.name]));
    if (res.error) {
      skip(d, res.error);
      continue;
    }
    const literal = res.literal;
    const after = typeof literal === 'string' ? EXPRESSION.exec(literal) : null;
    if (after) {
      skip(d, `the value resolves to ${after[1].toLowerCase()}(), an expression; it is not read`);
      continue;
    }
    const kind = colorKind(literal);
    if (kind === 'hex' || kind === 'func') {
      if (res.embedded) {
        skip(d, 'a colour function with var() inside is not read');
      } else if (res.target) {
        const target = normalizeName(res.target);
        if (target === null || target === name) skip(d, 'alias to itself');
        else placeColor(d, name, `{${target}}`);
      } else {
        placeColor(d, name, normalizeColor(literal));
      }
      continue;
    }
    if (kind === 'named') {
      skip(d, `named colour \`${literal}\` is not read; use a hex, rgb(), hsl() or oklch() value`);
      continue;
    }
    if (d.hint === 'color' || (typeof literal === 'string' && COLOR_FN_START.test(literal))) {
      skip(d, 'not a readable colour (a plain hex, rgb(), hsl() or oklch() value)');
      continue;
    }
    const spec = familyOf(kebab(name));
    if (!spec) {
      skip(d, 'no family: the value is not a colour and the name does not say space, radius, shadow or type');
      continue;
    }
    if (spec.family === 'type') {
      placeType(d, spec, literal);
    } else if (spec.family === 'shadow') {
      placeOther(d, name, 'shadow', String(literal).trim());
    } else {
      const length = asLength(literal, d.numberUnit);
      if (length === null) skip(d, `${spec.family} value \`${literal}\` is not a length or a number`);
      else placeOther(d, name, spec.family, length);
    }
  }

  // Aliases must point at a colour token that exists, and not at themselves. Dropping one
  // can leave another without a target, so this runs until nothing changes.
  for (let changed = true; changed; ) {
    changed = false;
    for (const [name, entry] of colors) {
      for (const [theme, value] of Object.entries(entry.values)) {
        const m = /^\{(.+)\}$/.exec(value);
        if (!m) continue;
        if (m[1] === name || !colors.has(m[1])) {
          skipped.push({
            name,
            value,
            reason: `alias to \`${m[1]}\`, which is not a colour token`,
            location: entry.location,
          });
          delete entry.values[theme];
          changed = true;
        }
      }
      if (Object.keys(entry.values).length === 0) colors.delete(name);
    }
  }

  const usedThemes = themeIds.filter((id) => id === FIRST_THEME || [...colors.values()].some((c) => id in c.values));
  const single = usedThemes.length === 1;
  const colorTokens = [...colors].map(([name, entry]) => ({
    name,
    value: single
      ? entry.values[FIRST_THEME] ?? Object.values(entry.values)[0]
      : Object.fromEntries(usedThemes.filter((id) => id in entry.values).map((id) => [id, entry.values[id]])),
    usage: entry.usage,
  }));

  const list = (family) =>
    [...others.values()]
      .filter((t) => t.family === family)
      .map(({ name, value, usage }) => ({ name, value, usage }));

  const groupStyles = [];
  for (const [key, style] of styles) {
    if ('fontSize' in style) {
      groupStyles.push(style);
    } else {
      const at = styleAt.get(key);
      skipped.push({
        name: at.name,
        value: at.value,
        reason: `type style \`${key}\` has no fontSize; a style needs one`,
        location: at.location,
      });
    }
  }
  const type = {
    fonts: [],
    families: Object.fromEntries(families),
    groups: groupStyles.length
      ? [
          {
            name: 'Text',
            ...(families.size === 1 ? { family: [...families.keys()][0] } : {}),
            styles: groupStyles,
          },
        ]
      : [],
  };

  const tokens = {
    version: 1,
    ...(options.name ? { name: options.name } : {}),
    color: { themes: usedThemes.map((id) => ({ id, name: themeName(id) })), tokens: colorTokens },
    type,
    spacing: { tokens: list('spacing') },
    radius: { tokens: list('radius') },
    ...(list('shadow').length ? { shadow: { tokens: list('shadow') } } : {}),
    meta: {
      source: 'code',
      paths: { tokens: options.paths ?? [] },
      synced: options.synced ?? new Date().toISOString().slice(0, 10),
    },
  };
  return { tokens, skipped };
}
