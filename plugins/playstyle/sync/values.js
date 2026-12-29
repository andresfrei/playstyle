// Writes the values of a `tokens.json`, already updated from the code, in the token tables of
// `design.md`: only value cells change. What it is not sure of it lists and does not write,
// because a wrong write is worse than a listed one. Pure: no files.
import { familyOf, kebab, normalizeName } from '../tokens/merge.js';
import { ALIAS, find, isPlain, same, valuesIn } from './values-compare.js';
import { readCell, splitLines, tokenTables } from './values-md.js';

const TYPE_COLUMNS = {
  size: ['fontSize', 'length'],
  'line height': ['lineHeight', 'lineHeight'],
  weight: ['fontWeight', 'weight'],
  'letter spacing': ['letterSpacing', 'length'],
};
// Sections whose tables tokens.json has no place for.
const NOT_READ = /^(layers|motion)\b/i;
const PENDING = /not built yet/i;

const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const list = (v) => (Array.isArray(v) ? v : []);

// The themes and every token of a tokens.json as { kind, name, token, group }.
function modelOf(tokens) {
  if (!isObject(tokens) || !(tokens.color || tokens.type || tokens.spacing || tokens.radius)) {
    throw new Error('not a tokens.json of a Design System (no color, type, spacing or radius)');
  }
  const themes = list(tokens.color?.themes).filter((t) => typeof t?.id === 'string');
  if (themes.length === 0) themes.push({ id: 'light', name: 'Light' });
  const entries = [];
  const add = (kind, token, group) => {
    if (typeof token?.name === 'string') entries.push({ kind, name: token.name, token, group });
  };
  for (const t of list(tokens.color?.tokens)) add('color', t);
  for (const g of list(tokens.type?.groups)) for (const s of list(g?.styles)) add('type', s, g);
  for (const kind of ['spacing', 'radius', 'shadow']) for (const t of list(tokens[kind]?.tokens)) add(kind, t);
  return { themes, entries, families: tokens.type?.families ?? {} };
}

// A plain value counts for every theme. A themed one that lacks a theme is not known there:
// the reader leaves out what it cannot read, so it is not the first theme's.
const themed = (value, theme) => (isObject(value) ? value[theme] : value);

// The literal an alias chain ends in, or null when it does not end in one.
function literalOf(model, value, theme) {
  const seen = new Set();
  let text = value;
  for (;;) {
    if (typeof text !== 'string') return null;
    const alias = ALIAS.exec(text.trim());
    if (!alias) return text.trim();
    if (seen.has(alias[1])) return null;
    seen.add(alias[1]);
    const target = model.entries.find((e) => e.kind === 'color' && e.name === alias[1]);
    text = themed(target?.token.value, theme);
  }
}

const textOf = (value, unit) => (typeof value === 'number' ? `${value}${unit}` : typeof value === 'string' ? value.trim() : null);

// What one theme (or the token) says: { kind, text, literal }, or null with no value.
function valueIn(model, entry, column, theme) {
  if (column.prop) {
    const kind = column.kind;
    const text = textOf(entry.token[column.prop], kind === 'length' ? 'px' : '');
    return text === null ? null : { kind, text, literal: text };
  }
  const value = themed(entry.token.value, theme);
  if (entry.kind === 'color') {
    const text = textOf(value, '');
    return text === null ? null : { kind: 'color', text, literal: literalOf(model, text, theme) };
  }
  const text = textOf(value, 'px');
  return text === null ? null : { kind: entry.kind === 'shadow' ? 'shadow' : 'length', text, literal: text };
}

// The value an entry has for a column. A Value column has no theme, so a token that differs
// between themes gives { many }, and one not known in some theme { partial: the first's }.
function expected(model, entry, column) {
  if (column.prop || column.theme) return valueIn(model, entry, column, column.theme);
  const all = model.themes.map((t) => valueIn(model, entry, column, t.id));
  if (all.every((v) => v === null)) return null;
  const [first] = all;
  const known = all.filter(Boolean);
  if (known.some((v) => v.text !== known[0].text || v.literal !== known[0].literal)) return { many: entry.token.value };
  return known.length === all.length ? first : { partial: first };
}

function columnOf(model, header) {
  const name = header.toLowerCase().replace(/\s+/g, ' ');
  const prop = TYPE_COLUMNS[name.replace(/^line-?height$/, 'line height').replace(/^letter-?spacing$/, 'letter spacing')];
  if (prop) return { header, kinds: ['type'], prop: prop[0], kind: prop[1] };
  if (name === 'family') return { header, kinds: ['type'], family: true };
  const theme = model.themes.find((t) => t.id.toLowerCase() === name || String(t.name ?? '').toLowerCase() === name);
  if (theme) return { header, kinds: ['color'], theme: theme.id };
  const single = model.themes.length === 1;
  if (name === 'value') return { header, kinds: ['spacing', 'radius', 'shadow', 'color'] };
  if (single && (name === 'colour' || name === 'color' || (name === 'light' && model.themes[0].id !== 'dark'))) {
    return { header, kinds: ['color'], theme: model.themes[0].id };
  }
  // A theme the JSON no longer has: its cells are listed, never written.
  // The same for a Colour column once there are several themes.
  if (['light', 'dark', 'colour', 'color'].includes(name)) return { header, kinds: ['color'], orphan: true };
  return null;
}

// The entries a Token cell names among some kinds, with how well: 0 as written, 1 through
// normalizeName, 2 a type style named as the code names one of its properties.
function matching(model, cell, kinds) {
  const pool = model.entries.filter((e) => kinds.includes(e.kind));
  const exact = pool.filter((e) => e.name === cell);
  if (exact.length) return { rank: 0, entries: exact };
  const name = normalizeName(cell);
  if (name === null) return { rank: 9, entries: [] };
  const close = pool.filter((e) => normalizeName(e.name) === name);
  if (close.length) return { rank: 1, entries: close };
  const spec = familyOf(kebab(name));
  if (spec?.family !== 'type' || spec.prop === 'family') return { rank: 9, entries: [] };
  const key = spec.key || 'base';
  return { rank: 2, entries: pool.filter((e) => e.kind === 'type' && (e.name === key || kebab(e.name) === key)) };
}

const familyKeyOf = (model, cell) =>
  Object.keys(model.families).find((key) => cell === key || cell === `font-${key}` || cell === `font-family-${key}`);

const unquote = (text) => text.trim().replace(/^["']|["']$/g, '').trim();
const itemsOf = (stack) => String(stack).split(',').map((item) => unquote(item).toLowerCase());
const firstFamily = (stack) => unquote(String(stack).split(',')[0]);

// Whether a Family cell names a family: the whole cell is its key, or an item of the cell's
// comma list is its first family. A part of a longer name is another family.
function namesFamily(model, key, text) {
  const whole = unquote(text).toLowerCase();
  if (whole === key.toLowerCase() || whole === `font-${key.toLowerCase()}`) return true;
  const stack = model.families[key];
  return stack !== undefined && itemsOf(text).includes(itemsOf(stack)[0]);
}

// The families a style may use: its own or its group's, and with neither, any.
function familyOfStyle(model, entry, text) {
  const key = entry.token.family ?? entry.group?.family;
  const keys = key === undefined ? Object.keys(model.families) : [key];
  const found = keys.some((k) => namesFamily(model, k, text));
  if (key !== undefined) return { found, value: model.families[key] ?? key };
  return { found, value: keys.length ? Object.values(model.families) : null };
}

// Does the cell already say the value, alone or among other words? Among words, every value
// of that kind must be the wanted one: a second value may be the one the reader of the cell takes.
function states(model, column, text, want) {
  const right = (value) => {
    if (want.kind === 'color' && ALIAS.test(value)) {
      if (value === want.text) return true;
      const literal = literalOf(model, value, column.theme ?? model.themes[0].id);
      return literal !== null && want.literal !== null && same('color', literal, want.literal);
    }
    return same(want.kind, value, want.text) || (want.literal !== null && same(want.kind, value, want.literal));
  };
  if (right(text)) return true;
  if (isPlain(want.kind, text) || want.literal === null) return false;
  if (want.kind === 'shadow') {
    const found = find('shadow', want.literal, text);
    if (found === null) return false;
    const rest = text.replace(found, ' ');
    return valuesIn('color', rest).length === 0 && valuesIn('length', rest).length === 0;
  }
  const values = valuesIn(want.kind, text);
  return values.length > 0 && values.every(right);
}

// What to do with a value cell that does not state the value: { to } or null to list it.
function replacement(model, column, text, want) {
  if (!isPlain(want.kind, text)) return null;
  const alias = ALIAS.exec(text);
  // An alias to a colour that is not there, or a value that cannot be resolved, is not sure.
  if (alias && literalOf(model, text, column.theme ?? model.themes[0].id) === null) return null;
  if (want.literal === null) return null;
  const to = alias ? want.text : want.literal;
  // A value that could break the table or the cell is never written.
  if (to === '' || to === '-' || /[\n\r`]|<!--/.test(to)) return null;
  return { to };
}

const isEmpty = (text) => text === '' || text === '-';

// A row that names a family itself: its cells are compared with the stack, never written.
function judgeFamilyRow(model, column, cell, key) {
  const stack = model.families[key];
  if (isEmpty(cell.text)) return { type: 'empty', value: stack };
  const items = itemsOf(cell.text);
  const all = itemsOf(stack);
  const right =
    items.join() === all.join() ||
    (items.length === 1 && items[0] === all[0]) ||
    (column.family && namesFamily(model, key, cell.text));
  return right ? { type: 'same' } : { type: 'unread', value: stack };
}

// The verdict of one value cell, with the entries its row names for the column. A filled cell
// with nothing in the JSON to compare it with is listed, never passed over.
function judge(model, column, cell, entries, familyKey) {
  if (familyKey !== undefined) return judgeFamilyRow(model, column, cell, familyKey);
  const missing = isEmpty(cell.text) ? null : { type: 'unread', value: null };
  if (entries.length === 0) return missing;
  if (column.orphan) {
    const [entry] = entries;
    const want = expected(model, entry, { kind: 'color' });
    if (isEmpty(cell.text) || (want?.literal && same('color', cell.text, want.literal))) return null;
    return { type: 'unread', value: null };
  }
  if (column.family) {
    const all = entries.map((e) => familyOfStyle(model, e, cell.text));
    if (isEmpty(cell.text)) return all[0].value === null ? null : { type: 'empty', value: all[0].value };
    return all.every((f) => f.found) ? { type: 'same' } : { type: 'unread', value: all[0].value };
  }
  const wants = entries.map((e) => expected(model, e, column));
  // Not known in this theme: the cell is right only when it says the first theme's value.
  const saysFirst = (want) => want !== null && !isEmpty(cell.text) && states(model, column, cell.text, want);
  if (wants.every((w) => w === null)) {
    const firsts = column.prop ? [null] : entries.map((e) => valueIn(model, e, column, model.themes[0].id));
    return firsts.every(saysFirst) ? { type: 'same' } : missing;
  }
  const [want] = wants;
  // Two tokens with the same name: only sure when both say the same.
  if (wants.some((w) => !w || !want || w.text !== want.text || w.literal !== want.literal || w.many !== want.many)) {
    return { type: 'unread', value: wants.map((w) => w?.text ?? w?.many ?? null) };
  }
  if (want.partial !== undefined) return saysFirst(want.partial) ? { type: 'same' } : missing;
  if (want.many !== undefined) {
    if (isEmpty(cell.text)) return { type: 'empty', value: want.many };
    return { type: 'unread', value: want.many };
  }
  if (isEmpty(cell.text)) return { type: 'empty', value: want.text };
  if (states(model, column, cell.text, want)) return { type: 'same' };
  const write = replacement(model, column, cell.text, want);
  return write ? { type: 'write', want, to: write.to } : { type: 'unread', value: want.text };
}

// Judges the rows of one table. Rows that claim the same token are settled together.
function readTable(model, lines, table, report, documented) {
  const columns = table.headers.map((h, i) => (i === 0 ? null : columnOf(model, h)));
  const found = [];
  for (const { index, cells } of table.rows) {
    const body = lines[index].body;
    const token = readCell(body, cells[0]).text;
    const name = token.replace(/^--/, '');
    if (isEmpty(name)) continue;
    const at = { line: index + 1, section: table.section, token };
    if (NOT_READ.test(table.section)) {
      report.notRead.push(at);
      continue;
    }
    const matches = columns.map((column) => column && matching(model, name, column.kinds));
    const named = matches.flatMap((match) => match?.entries ?? []);
    let familyKey;
    if (named.length === 0) {
      // Named by no column: known when some kind of token, or a family, has the name.
      named.push(...matching(model, name, ['color', 'type', 'spacing', 'radius', 'shadow']).entries);
      if (named.length === 0) familyKey = familyKeyOf(model, name);
      if (named.length === 0 && familyKey === undefined) {
        const filled = columns.flatMap((column, i) => {
          const { text } = readCell(body, cells[i]);
          return column && !isEmpty(text) ? [{ ...at, column: column.header, design: text, code: null }] : [];
        });
        // Decided and with nothing in the code yet: it is pending, not a name that is wrong.
        if (PENDING.test(body) && filled.length) report.pending.push(...filled);
        else report.unknown.push(at);
        continue;
      }
    }
    columns.forEach((column, i) => {
      if (!column) return;
      found.push({ at, index, column, i, match: matches[i], familyKey, cell: readCell(body, cells[i]), pending: PENDING.test(body) });
    });
    for (const entry of named) documented.add(entry);
  }

  const claims = new Map();
  for (const item of found) {
    for (const entry of item.match.entries) {
      const key = `${item.i}:${model.entries.indexOf(entry)}`;
      claims.set(key, [...(claims.get(key) ?? []), item]);
    }
  }
  for (const rows of claims.values()) {
    if (rows.length < 2) continue;
    const best = Math.min(...rows.map((r) => r.match.rank));
    const top = rows.filter((r) => r.match.rank === best);
    for (const row of rows) if (row.match.rank > best) row.doubt = true;
    if (new Set(top.map((r) => r.cell.text)).size > 1) for (const row of top) row.doubt = true;
  }
  return found;
}

// The old values that changed between two tokens.json: { entry, kind, from, to }.
function changedBetween(before, model) {
  const out = [];
  const keyOf = (e) => `${e.kind}:${e.group?.name ?? ''}:${e.name}`;
  const now = new Map(model.entries.map((e) => [keyOf(e), e]));
  for (const old of before.entries) {
    const entry = now.get(keyOf(old));
    const columns =
      old.kind === 'type'
        ? Object.values(TYPE_COLUMNS).map(([prop, kind]) => ({ prop, kind }))
        : before.themes.map((t) => ({ theme: t.id }));
    for (const column of columns) {
      const was = valueIn(before, old, column, column.theme);
      const is = entry ? valueIn(model, entry, column, column.theme) : null;
      if (!was?.literal || (is?.literal && same(was.kind, was.literal, is.literal))) continue;
      out.push({ entry: old, kind: was.kind, from: was.literal, to: is?.literal ?? null });
    }
  }
  // A family stack that now starts with another family: its old name may still be written.
  for (const [key, stack] of Object.entries(before.families)) {
    const from = firstFamily(stack);
    const to = model.families[key] === undefined ? null : firstFamily(model.families[key]);
    if (from && from.toLowerCase() !== to?.toLowerCase()) {
      out.push({ entry: { name: key, kind: 'family' }, kind: 'family', from, to });
    }
  }
  return out;
}

// Whether a line names a token, as it is or as the code names a property of a type style.
function names(entry, line) {
  const wanted = normalizeName(entry.name)?.toLowerCase();
  return (line.match(/[A-Za-z0-9_][A-Za-z0-9_.-]*/g) ?? []).some((word) => {
    const bare = word.replace(/[.-]+$/, '');
    if (normalizeName(bare)?.toLowerCase() === wanted) return true;
    if (entry.kind !== 'type') return false;
    const spec = familyOf(kebab(bare));
    return spec?.family === 'type' && spec.key === kebab(entry.name);
  });
}

// The lines that still hold an old value. `masked` are the spans known to be right, and
// `skipped` the lines the design keeps ahead of the code. A length is noisy, so it is listed
// only on a line that names its token.
function elsewhereOf(lines, olds, masked, skipped) {
  const out = [];
  const seen = new Set();
  lines.forEach(({ body }, index) => {
    if (skipped.has(index)) return;
    let text = body.replace(/^\uFEFF/, ' ');
    for (const { start, end } of masked.get(index) ?? []) text = text.slice(0, start) + ' '.repeat(end - start) + text.slice(end);
    for (const old of olds) {
      const value = find(old.kind, old.from, text);
      if (value === null) continue;
      if (!['color', 'shadow', 'family'].includes(old.kind) && !names(old.entry, body)) continue;
      const hit = { line: index + 1, text: body.replace(/^\uFEFF/, ''), value, now: old.to, token: old.entry.name };
      const key = JSON.stringify([hit.line, hit.token, hit.value.toLowerCase(), hit.now]);
      if (!seen.has(key)) out.push(hit);
      seen.add(key);
    }
  });
  return out;
}

// { text, report } of design.md with the values of `tokens`. `before` is the tokens.json the
// code replaced, to look for its values in the rest of the file.
export function planValues(markdown, tokens, before) {
  const model = modelOf(tokens);
  const previous = before === undefined ? null : modelOf(before);
  const lines = splitLines(markdown);
  const report = { updated: [], unread: [], empty: [], pending: [], unknown: [], undocumented: [], elsewhere: [], notRead: [] };
  const documented = new Set();
  const writes = new Map(); // line index -> [{ start, end, text }]
  const masked = new Map(); // line index -> spans that hold a right value
  const skipped = new Set();
  const olds = [];
  const push = (map, key, value) => map.set(key, [...(map.get(key) ?? []), value]);

  for (const table of tokenTables(lines)) {
    for (const item of readTable(model, lines, table, report, documented)) {
      const { at, index, column, match, cell, doubt, pending } = item;
      const verdict = judge(model, column, cell, match.entries, item.familyKey);
      if (!verdict) continue;
      const where = { ...at, column: column.header };
      if (verdict.type === 'same') {
        if (cell.start !== null) push(masked, index, { start: cell.start, end: cell.end });
      } else if (pending) {
        const code = verdict.to ?? verdict.value;
        report.pending.push({ ...where, design: cell.text, code });
        skipped.add(index);
      } else if (doubt && verdict.type !== 'empty') {
        report.unread.push({ ...where, text: cell.text, value: verdict.to ?? verdict.value });
      } else if (verdict.type === 'write') {
        const text = verdict.to.replace(/\|/g, '\\|');
        push(writes, index, { start: cell.start, end: cell.end, text });
        report.updated.push({ ...where, from: cell.text, to: verdict.to });
        if (!ALIAS.test(cell.text)) {
          olds.push({ entry: match.entries[0], kind: verdict.want.kind, from: cell.text, to: verdict.to });
        }
      } else if (verdict.type === 'empty') {
        report.empty.push({ ...where, value: verdict.value });
      } else {
        report.unread.push({ ...where, text: cell.text, value: verdict.value });
      }
    }
  }

  // From the last cell of a line to the first, so earlier positions stay valid.
  const written = lines.map(({ body, end }, index) => {
    let out = body;
    let shift = 0;
    const spans = [];
    const all = [...(writes.get(index) ?? [])].sort((a, b) => a.start - b.start);
    const moved = (at) => at + all.filter((w) => w.end <= at).reduce((n, w) => n + w.text.length - (w.end - w.start), 0);
    for (const span of masked.get(index) ?? []) spans.push({ start: moved(span.start), end: moved(span.end) });
    for (const w of all) {
      const start = w.start + shift;
      out = out.slice(0, start) + w.text + out.slice(w.end + shift);
      spans.push({ start, end: start + w.text.length });
      shift += w.text.length - (w.end - w.start);
    }
    masked.set(index, spans);
    return { body: out, end };
  });

  if (previous) olds.push(...changedBetween(previous, model));
  report.elsewhere = elsewhereOf(written, olds, masked, skipped);
  report.undocumented = [...new Set(model.entries.filter((e) => !documented.has(e)).map((e) => e.name))];
  return { text: written.map(({ body, end }) => body + end).join(''), report };
}
