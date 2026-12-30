// Merges the tokens read from the code with the `tokens.json` there already is (the one of
// `design/`, or of a Design System artifact). The code decides every value; the file decides
// every `usage` note it holds; a token the code no longer defines is kept and listed in
// `removed`, because dropping it is the owner's call. Once recorded it is listed in `kept`
// (the owner said to keep it, `meta.kept`) or in `unbuilt` (decided in a design and not built
// yet, `meta.unbuilt`). `partial` lists what a token that the code does have keeps from the file:
// the value of a theme, or a property of a style, that the code does not give.
// Pure: no files, no clock beyond the default for `synced`.
import { familyOf, kebab, normalizeName } from '../tokens/merge.js';

const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

// Deep equality that ignores the order of object keys, so the output can be compared with
// what was read back from the page.
export function sameJson(a, b) {
  if (a === b) return true;
  if (Array.isArray(a)) {
    return Array.isArray(b) && a.length === b.length && a.every((v, i) => sameJson(v, b[i]));
  }
  if (isObject(a) && isObject(b)) {
    const keys = Object.keys(a);
    return keys.length === Object.keys(b).length && keys.every((k) => k in b && sameJson(a[k], b[k]));
  }
  return false;
}

const clone = (v) => (v === undefined ? v : JSON.parse(JSON.stringify(v)));
const isFamily = (v) => isObject(v) && Array.isArray(v.tokens);
const present = (s) => typeof s === 'string' && s.trim() !== '';

// A token with its keys in a fixed order: name, value, usage, then the rest by name.
function tidyToken(token) {
  const { name, value, usage, ...rest } = token;
  const out = { name, value, usage: usage ?? '' };
  for (const k of Object.keys(rest).sort()) out[k] = rest[k];
  return out;
}

// The code's value, keeping each theme value the page set for a theme the code lacks.
// A plain string is the first theme's value.
function mergeValue(before, next, firstTheme) {
  if (!isObject(before) || !firstTheme) return clone(next);
  const out = isObject(next) ? clone(next) : { [firstTheme]: next };
  let extra = false;
  for (const [theme, v] of Object.entries(before)) {
    if (!(theme in out)) {
      out[theme] = v;
      extra = true;
    }
  }
  // `{ light: X }` and `X` are one value: the file keeps the form it has.
  return extra || isObject(next) || sameJson(before, out) ? out : clone(next);
}

// The code's stack. A native theme names a family alone, with nowhere to write a fallback, so
// the generic one that the file has after that same name stays.
function mergeStack(before, next) {
  if (typeof before !== 'string' || typeof next !== 'string') return next;
  const names = (stack) => stack.split(',').map((name) => name.trim().replace(/^(["'])(.*)\1$/, '$2').toLowerCase());
  const [first, fallback, ...rest] = names(before);
  const code = names(next);
  const generic = /^(?:(?:ui-)?(?:serif|sans-serif|monospace|rounded)|cursive|fantasy|system-ui)$/;
  return code.length === 1 && code[0] === first && rest.length === 0 && generic.test(fallback ?? '') ? before : next;
}

function mergeList(codeFamily, currentFamily, report, firstTheme) {
  const current = currentFamily?.tokens ?? [];
  const byName = new Map(current.map((t) => [t.name, t]));
  const codeNames = new Set(codeFamily.tokens.map((t) => t.name));
  const tokens = [];
  for (const t of codeFamily.tokens) {
    const before = byName.get(t.name);
    if (!before) {
      report.added.push(t.name);
      tokens.push(tidyToken(clone(t)));
      continue;
    }
    const value = mergeValue(before.value, t.value, firstTheme);
    if (!sameJson(before.value, value)) report.updated.push({ name: t.name, from: clone(before.value), to: clone(value) });
    tokens.push(tidyToken({ ...clone(before), ...clone(t), value, usage: present(before.usage) ? before.usage : t.usage ?? '' }));
  }
  for (const t of current) {
    if (codeNames.has(t.name)) continue;
    report.removed.push(t.name);
    tokens.push(tidyToken(clone(t)));
  }
  const { tokens: _own, ...codeRest } = codeFamily;
  const { tokens: _prev, ...currentRest } = currentFamily ?? {};
  const rest = { ...currentRest, ...codeRest };
  const out = {};
  if ('themes' in rest) out.themes = rest.themes;
  out.tokens = tokens;
  for (const k of Object.keys(rest)) if (k !== 'themes') out[k] = rest[k];
  return out;
}

function mergeColor(code, current, report) {
  const merged = mergeList(code, current, report, code.themes?.[0]?.id);
  const named = new Map((current?.themes ?? []).map((t) => [t.id, t]));
  const themes = (code.themes ?? []).map((t) => ({ ...clone(t), ...(named.get(t.id)?.name ? { name: named.get(t.id).name } : {}) }));
  for (const t of current?.themes ?? []) if (!themes.some((x) => x.id === t.id)) themes.push(clone(t));
  return { ...merged, themes };
}

// The code's keys win; a key the code does not set (a line height set on the page) is kept.
function mergeStyle(codeStyle, currentStyle) {
  const out = clone(codeStyle);
  for (const [k, v] of Object.entries(currentStyle ?? {})) if (!(k in out)) out[k] = clone(v);
  return out;
}

function mergeType(code, current, report) {
  const codeType = code ?? {};
  const prev = current ?? {};
  const families = { ...clone(codeType.families ?? {}) };
  for (const [key, given] of Object.entries(codeType.families ?? {})) {
    const stack = mergeStack(prev.families?.[key], given);
    families[key] = stack;
    if (!(key in (prev.families ?? {}))) report.added.push(`type:family/${key}`);
    else if (prev.families[key] !== stack) report.updated.push({ name: `type:family/${key}`, from: prev.families[key], to: stack });
  }
  for (const [key, stack] of Object.entries(prev.families ?? {})) {
    if (key in families) continue;
    families[key] = stack;
    report.removed.push(`type:family/${key}`);
  }

  const groups = [];
  const prevGroups = prev.groups ?? [];
  const codeGroups = codeType.groups ?? [];
  for (const g of codeGroups) {
    const before = prevGroups.find((x) => x.name === g.name);
    const prevStyles = before?.styles ?? [];
    const styles = [];
    for (const s of g.styles ?? []) {
      const was = prevStyles.find((x) => x.name === s.name);
      const next = mergeStyle(s, was);
      if (!was) report.added.push(`type:${g.name}/${s.name}`);
      else if (!sameJson(was, next)) report.updated.push({ name: `type:${g.name}/${s.name}`, from: clone(was), to: clone(next) });
      styles.push(next);
    }
    for (const s of prevStyles) {
      if ((g.styles ?? []).some((x) => x.name === s.name)) continue;
      report.removed.push(`type:${g.name}/${s.name}`);
      styles.push(clone(s));
    }
    groups.push({ ...clone(before ?? {}), ...clone(g), styles });
  }
  for (const g of prevGroups) {
    if (codeGroups.some((x) => x.name === g.name)) continue;
    const styles = g.styles ?? [];
    if (styles.length === 0) report.removed.push(`type:${g.name}`);
    for (const s of styles) report.removed.push(`type:${g.name}/${s.name}`);
    groups.push(clone(g));
  }

  const fonts = (codeType.fonts ?? []).length ? clone(codeType.fonts) : clone(prev.fonts ?? []);
  const { fonts: _f, families: _fa, groups: _g, ...restPrev } = prev;
  const { fonts: _f2, families: _fa2, groups: _g2, ...restCode } = codeType;
  return { fonts, families, groups, ...clone(restPrev), ...clone(restCode) };
}

const READER_FAMILIES = new Set(['color', 'spacing', 'radius', 'shadow']);

const LEAD = ['version', 'name', 'color', 'type', 'spacing', 'radius', 'shadow'];

const STYLE_PROPS = ['fontSize', 'lineHeight', 'fontWeight', 'letterSpacing'];

// Every token by the name the lists use (`space-1`, `type:Text/base`, `type:family/sans`).
function listed(tokens) {
  const out = new Map();
  for (const kind of READER_FAMILIES) {
    if (!isFamily(tokens?.[kind])) continue;
    for (const t of tokens[kind].tokens) out.set(t.name, { kind, name: t.name, token: t });
  }
  for (const [key, stack] of Object.entries(tokens?.type?.families ?? {})) {
    out.set(`type:family/${key}`, { kind: 'family', name: key, token: stack });
  }
  for (const g of tokens?.type?.groups ?? []) {
    for (const s of g.styles ?? []) out.set(`type:${g.name}/${s.name}`, { kind: 'style', name: s.name, token: s });
  }
  return out;
}

// The words the React Native reader leaves out of a name: `colors.primary` is `primary`.
function rnName(path) {
  const words = path
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .split(/[\s_\-./]+/)
    .filter(Boolean)
    .map((w) => w.toLowerCase());
  const colors = ['color', 'colors', 'colour', 'colours', 'palette'];
  const isColor = words.some((w) => colors.includes(w));
  return words.filter((w) => !['theme', 'themes', 'brand', 'tokens', 'token'].includes(w) && !(isColor && colors.includes(w))).join('-');
}

// The listed names of the current tokens that a skipped value of the reader is about.
function namedBy(entry, current) {
  const names = [normalizeName(entry.name)];
  if (!/\.css(:\d+)?$/.test(entry.location ?? '')) names.push(normalizeName(rnName(String(entry.name))));
  const wanted = names.filter(Boolean).map((n) => n.toLowerCase());
  const all = [...current];
  const direct = all.filter(([, t]) => READER_FAMILIES.has(t.kind) && wanted.includes(normalizeName(t.name)?.toLowerCase()));
  if (direct.length) return direct.map(([key]) => key);
  for (const name of names.filter(Boolean)) {
    const spec = familyOf(kebab(name));
    if (spec?.family !== 'type') continue;
    const found =
      spec.prop === 'family'
        ? all.filter(([, t]) => t.kind === 'family' && kebab(t.name) === (spec.key || 'font'))
        : all.filter(([, t]) => t.kind === 'style' && kebab(t.name) === (spec.key || 'base'));
    if (found.length) return found.map(([key]) => key);
  }
  return [];
}

// What the file holds of a token and the code did not give: the properties of a style, or the
// themes of a colour. `now` is the token of the code.
function missingIn(now, was, firstTheme) {
  if (was.kind === 'style') return STYLE_PROPS.filter((p) => p in was.token && !(p in now.token));
  if (was.kind !== 'color' || !isObject(was.token.value)) return [];
  const themes = isObject(now.token.value) ? Object.keys(now.token.value) : [firstTheme];
  return Object.keys(was.token.value).filter((theme) => !themes.includes(theme));
}

// Whether the code read less of a token than the file holds: none of it, a theme or a property.
function lacks(codeTokens, key, was, firstTheme) {
  const now = codeTokens.get(key);
  return !now || missingIn(now, was, firstTheme).length > 0;
}

// The values that stay from the file in a token the code does have. A letter spacing is left out:
// the reader never gives one, so nothing says that the code lacks it. So is a theme that holds the
// colour the code gives for the first one: a sheet does not write again what the theme inherits.
// `unread` marks a token in `unreadable` too: the code may have the value, written in a way the
// reader does not take.
function partialOf(code, current, unread) {
  const codeTokens = listed(code);
  const firstTheme = code.color?.themes?.[0]?.id;
  const out = [];
  for (const [name, was] of listed(current)) {
    const now = codeTokens.get(name);
    if (!now) continue;
    const held = was.kind === 'style' ? was.token : was.token.value;
    const base = was.kind === 'color' ? (isObject(now.token.value) ? now.token.value[firstTheme] : now.token.value) : undefined;
    for (const missing of missingIn(now, was, firstTheme)) {
      const value = held[missing];
      if (missing === 'letterSpacing' || (typeof base === 'string' && String(value).toLowerCase() === base.toLowerCase())) continue;
      out.push({ name, lacks: missing, value, ...(unread.has(name) ? { unread: true } : {}) });
    }
  }
  return out;
}

// The skipped values that leave an old value in the file.
function unreadableOf(skipped, code, current) {
  const codeTokens = listed(code);
  const currentTokens = listed(current);
  const firstTheme = code.color?.themes?.[0]?.id;
  const out = [];
  for (const entry of skipped) {
    // A duplicate has a value that was read, and so has the earlier of two declarations.
    if (/^(duplicate |overridden by )/.test(entry.reason)) continue;
    // These leave out a value beside the one that is read, so they matter only when it is not.
    const aside = /component selector|only colours have themes/.test(entry.reason);
    for (const key of namedBy(entry, currentTokens)) {
      if (aside && !lacks(codeTokens, key, currentTokens.get(key), firstTheme)) continue;
      out.push({ name: key, value: entry.value, reason: entry.reason, location: entry.location });
    }
  }
  return out;
}

// A token of `removed` and one of `added` of the same family with the same value, when that
// value is held by exactly one of each.
function renamedOf(removed, added, current, code) {
  const before = listed(current);
  const after = listed(code);
  const fold = (v) =>
    typeof v === 'string' ? v.toLowerCase() : isObject(v) ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, fold(x)])) : v;
  const valueOf = ({ kind, token }) => {
    if (kind === 'family') return token;
    if (kind === 'style') return Object.fromEntries(STYLE_PROPS.filter((p) => p in token).map((p) => [p, token[p]]));
    return token.value;
  };
  const same = (a, b) => a.kind === b.kind && sameJson(fold(valueOf(a)), fold(valueOf(b)));
  const gone = removed.filter((n) => before.has(n));
  const come = added.filter((n) => after.has(n));
  const out = [];
  for (const from of gone) {
    const was = before.get(from);
    const matches = come.filter((n) => same(was, after.get(n)));
    if (matches.length !== 1 || gone.filter((n) => same(before.get(n), was)).length !== 1) continue;
    out.push({ from, to: matches[0], value: clone(valueOf(was)) });
  }
  return out;
}

// Takes the named tokens out, and a type group they leave empty that the code does not have.
function drop(tokens, names, code) {
  for (const kind of READER_FAMILIES) {
    if (isFamily(tokens[kind])) tokens[kind] = { ...tokens[kind], tokens: tokens[kind].tokens.filter((t) => !names.has(t.name)) };
  }
  if (!tokens.type) return;
  const families = Object.fromEntries(Object.entries(tokens.type.families ?? {}).filter(([k]) => !names.has(`type:family/${k}`)));
  const inCode = new Set((code.type?.groups ?? []).map((g) => g.name));
  const groups = [];
  for (const g of tokens.type.groups ?? []) {
    const styles = (g.styles ?? []).filter((s) => !names.has(`type:${g.name}/${s.name}`));
    if (names.has(`type:${g.name}`) || (styles.length === 0 && (g.styles ?? []).length > 0 && !inCode.has(g.name))) continue;
    groups.push({ ...g, styles });
  }
  tokens.type = { ...tokens.type, families, groups };
}

// Whether the code gave no value at all.
export function emptyRead(codeInput) {
  const code = codeOf(codeInput);
  return listed(code).size === 0;
}

function codeOf(codeInput) {
  const code = isObject(codeInput) && isObject(codeInput.tokens) && !('version' in codeInput) ? codeInput.tokens : codeInput;
  if (!isObject(code)) throw new Error('--code is not a tokens object');
  return code;
}

export function planSync(codeInput, currentInput, { synced, remove = [], keep = [], keepAll = false } = {}) {
  const code = codeOf(codeInput);
  const skipped = Array.isArray(codeInput.skipped) ? codeInput.skipped : [];
  const day = synced ?? new Date().toISOString().slice(0, 10);
  const conflicts = skipped.filter((e) => /^duplicate /.test(e.reason) && !e.reason.includes('(same value)'));
  const previousSource = currentInput?.meta?.source ?? null;

  if (!currentInput) {
    const [unknown] = [...remove, ...keep];
    if (unknown !== undefined) throw new Error(`\`${unknown}\` is not a token the code dropped`);
    const tokens = clone(code);
    tokens.meta = { ...(tokens.meta ?? {}), synced: day };
    const added = [];
    for (const v of Object.values(tokens)) if (isFamily(v)) for (const t of v.tokens) added.push(t.name);
    for (const k of Object.keys(tokens.type?.families ?? {})) added.push(`type:family/${k}`);
    for (const g of tokens.type?.groups ?? []) for (const s of g.styles ?? []) added.push(`type:${g.name}/${s.name}`);
    return {
      tokens: order(tokens), changed: true, added, updated: [], removed: [],
      kept: [], unbuilt: [], partial: [], unreadable: [], conflicts, renamed: [], previousSource,
    };
  }

  const current = currentInput;
  const report = { added: [], updated: [], removed: [] };
  const merged = {};
  for (const [k, v] of Object.entries(code)) {
    if (k === 'meta' || k === 'name' || k === 'type') continue;
    if (k === 'color') merged.color = mergeColor(v, current.color, report);
    else if (isFamily(v)) merged[k] = mergeList(v, isFamily(current[k]) ? current[k] : null, report);
    else if (!(k in current)) merged[k] = clone(v);
  }
  if ('type' in code || 'type' in current) merged.type = mergeType(code.type, current.type, report);
  for (const [k, v] of Object.entries(current)) {
    if (k === 'meta' || k in merged) continue;
    // The reader leaves out a family it found no token for, so a family it writes that
    // the code no longer has is a set of tokens the code dropped: list them.
    if (READER_FAMILIES.has(k) && isFamily(v)) for (const t of v.tokens) report.removed.push(t.name);
    merged[k] = clone(v);
  }
  if (current.name !== undefined || code.name !== undefined) merged.name = current.name ?? code.name;
  if (code.version !== undefined) merged.version = code.version;
  else if (current.version !== undefined) merged.version = current.version;

  const meta = { ...clone(current.meta ?? {}), ...clone(code.meta ?? {}) };

  const unreadable = unreadableOf(skipped, code, current);
  const unread = new Set(unreadable.map((e) => e.name));
  const recorded = (key) => (Array.isArray(current.meta?.[key]) ? current.meta[key] : []);
  const before = recorded('kept');
  const beforeUnbuilt = recorded('unbuilt').filter((n) => !before.includes(n));
  const dropped = report.removed.filter((n) => !unread.has(n));
  const kept = dropped.filter((n) => before.includes(n));
  const unbuilt = dropped.filter((n) => beforeUnbuilt.includes(n));
  report.removed = dropped.filter((n) => !before.includes(n) && !beforeUnbuilt.includes(n));
  for (const name of [...remove, ...keep]) {
    if (!dropped.includes(name)) throw new Error(`\`${name}\` is not a token the code dropped (see removed, kept and unbuilt)`);
    if (remove.includes(name) && keep.includes(name)) throw new Error(`\`${name}\` is both kept and removed`);
  }
  // What was decided and not built is often built under another name.
  const renamed = renamedOf([...report.removed, ...unbuilt], report.added, current, code);
  const inCode = listed(code);
  const record = (key, names) => {
    const list = [...new Set(names)].filter((n) => !inCode.has(n) && !remove.includes(n));
    if (list.length) meta[key] = list;
    else delete meta[key];
  };
  record('kept', [...before, ...keep]);
  const inKept = new Set([...before, ...keep]);
  record('unbuilt', [...beforeUnbuilt, ...(keepAll ? report.removed : [])].filter((n) => !inKept.has(n)));
  if (remove.length) {
    drop(merged, new Set(remove), code);
    report.removed = report.removed.filter((n) => !remove.includes(n));
  }
  const still = (names) => names.filter((n) => !remove.includes(n));
  const partial = partialOf(code, current, unread);
  const extra = { kept: still(kept), unbuilt: still(unbuilt), partial, unreadable, conflicts, renamed, previousSource };

  const strip = (t) => {
    const copy = clone(t);
    if (copy.meta) delete copy.meta.synced;
    return copy;
  };
  const candidate = order({ ...merged, meta: { ...meta, synced: day } });
  if (sameJson(strip(candidate), strip(current))) {
    return { tokens: clone(current), changed: false, ...report, ...extra };
  }
  return { tokens: candidate, changed: true, ...report, ...extra };
}

// Top-level keys in a fixed order: the known ones, then the rest in their own order, then meta.
function order(tokens) {
  const out = {};
  for (const k of LEAD) if (k in tokens) out[k] = tokens[k];
  for (const k of Object.keys(tokens)) if (!(k in out) && k !== 'meta') out[k] = tokens[k];
  if ('meta' in tokens) out.meta = tokens.meta;
  return out;
}
