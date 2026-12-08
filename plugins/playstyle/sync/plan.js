// Merges the tokens read from the code with the `project/tokens.json` already published
// in the Design System artifact. The code decides every value; the page decides every
// `usage` note it has written; a token the code no longer defines is kept and listed in
// `removed`, because dropping it is the owner's call. Pure: no files, no clock beyond the
// default for `synced`.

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
  return extra || isObject(next) ? out : clone(next);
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
  for (const [key, stack] of Object.entries(codeType.families ?? {})) {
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

export function planSync(codeInput, currentInput, { synced } = {}) {
  const code = isObject(codeInput) && isObject(codeInput.tokens) && !('version' in codeInput) ? codeInput.tokens : codeInput;
  if (!isObject(code)) throw new Error('--code is not a tokens object');
  const day = synced ?? new Date().toISOString().slice(0, 10);

  if (!currentInput) {
    const tokens = clone(code);
    tokens.meta = { ...(tokens.meta ?? {}), synced: day };
    const added = [];
    for (const v of Object.values(tokens)) if (isFamily(v)) for (const t of v.tokens) added.push(t.name);
    for (const k of Object.keys(tokens.type?.families ?? {})) added.push(`type:family/${k}`);
    for (const g of tokens.type?.groups ?? []) for (const s of g.styles ?? []) added.push(`type:${g.name}/${s.name}`);
    return { tokens: order(tokens), changed: true, added, updated: [], removed: [] };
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
  const strip = (t) => {
    const copy = clone(t);
    if (copy.meta) delete copy.meta.synced;
    return copy;
  };
  const candidate = order({ ...merged, meta: { ...meta, synced: day } });
  if (sameJson(strip(candidate), strip(current))) {
    return { tokens: clone(current), changed: false, added: report.added, updated: report.updated, removed: report.removed };
  }
  return { tokens: candidate, changed: true, ...report };
}

// Top-level keys in a fixed order: the known ones, then the rest in their own order, then meta.
function order(tokens) {
  const out = {};
  for (const k of LEAD) if (k in tokens) out[k] = tokens[k];
  for (const k of Object.keys(tokens)) if (!(k in out) && k !== 'meta') out[k] = tokens[k];
  if ('meta' in tokens) out.meta = tokens.meta;
  return out;
}
