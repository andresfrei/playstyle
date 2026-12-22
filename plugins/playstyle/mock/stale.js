// Which artboards still use a value of the installed tokens.json that the current one changed or
// removed: what the check raises against the current system and not against the installed one.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { parseValue, splitCommas } from '../checker/static/lib/value.js';
import { findColorLiterals } from '../checker/static/lib/color.js';
import { toPx } from '../checker/static/lib/units.js';
import { inspect, groupPaints } from './check.js';
import { readDrawing } from './read.js';
import { readSystem } from './system.js';
import { kindOf } from './props.js';
import { readColor, sameColor } from './colors.js';
import { readLayer, sameLayer } from './shadow.js';
import { nodeText } from './nodes.js';
import { showHoles } from './declarations.js';

const sameLength = (a, b) => Math.abs(a.px - b.px) < 0.01;

const KINDS = {
  color: { list: 'colors', what: 'colours', same: sameColor },
  'font-size': { list: 'sizes', what: 'font sizes', same: sameLength },
  'font-family': { list: 'familyTokens', what: 'font families', same: (a, b) => a.family === b.family },
  spacing: { list: 'spacing', what: 'spacing scale', same: sameLength },
  radius: { list: 'radius', what: 'radius scale', same: sameLength },
  shadow: {
    list: 'shadows',
    what: 'shadows',
    same: (a, b) => a.layers.length === b.layers.length && a.layers.every((l, i) => sameLayer(l, b.layers[i])),
  },
};

const themeOf = (token) => (token.themed ? { theme: token.theme } : {});

// Two type groups may repeat a name: the second one is its own token.
function byKey(tokens) {
  const map = new Map();
  for (const token of tokens) {
    let key = `${token.name}\n${token.theme ?? ''}`;
    while (map.has(key)) key += "'";
    // A colour keeps its value as `text`.
    map.set(key, { ...token, value: token.value ?? token.text });
  }
  return map;
}

export function compareSystems(installed, current) {
  const tokens = { changed: [], removed: [], added: [], reused: [] };
  const notes = [];
  // Per kind, the old tokens whose value is gone, and the names that are gone.
  const stale = {};
  const gone = [];
  for (const [kind, { list, what, same }] of Object.entries(KINDS)) {
    stale[kind] = [];
    const before = byKey(installed[list]);
    const after = byKey(current[list]);
    if (before.size === 0 || after.size === 0) {
      if (before.size > 0) notes.push(`no ${what} in the current tokens: ${kind} is not compared`);
      else if (after.size > 0) notes.push(`no ${what} in the installed tokens: ${kind} is not compared`);
      else notes.push(`no ${what} in the tokens: ${kind} is not checked`);
      continue;
    }
    const outdated = (token, now) => {
      const holders = [...after.values()].filter((t) => same(token, t)).map((t) => t.name);
      const about = { kind, name: token.name, ...themeOf(token) };
      if (holders.length > 0) tokens.reused.push({ ...about, value: token.value, by: [...new Set(holders)] });
      else stale[kind].push({ ...token, now });
      if (kind === 'shadow' && token.layers.some((l) => l.blur === 0)) {
        notes.push(`shadow \`${token.name}\` has a line with no blur, compared only by its colour: an artboard with its old size is not listed`);
      }
    };
    for (const [key, token] of before) {
      const next = after.get(key);
      const about = { kind, name: token.name, ...themeOf(next?.themed ? next : token) };
      if (!next) {
        tokens.removed.push({ ...about, value: token.value });
        if (![...after.values()].some((t) => t.name === token.name)) gone.push({ kind, name: token.name });
        outdated(token, null);
      } else if (!same(token, next)) {
        tokens.changed.push({ ...about, from: token.value, to: next.value });
        outdated(token, next.value);
      }
    }
    for (const [key, token] of after) {
      if (!before.has(key)) tokens.added.push({ kind, name: token.name, ...themeOf(token), value: token.value });
    }
  }
  return { tokens, stale, gone, notes: [...new Set(notes)] };
}

function colorsOf(nodes) {
  return nodes.flatMap((node) => {
    const literal = findColorLiterals([node])[0];
    if (literal && (node.type === 'word' || literal.kind === 'function')) return [readColor(nodeText(node))];
    return node.type === 'func' ? colorsOf(node.args) : [];
  });
}

const wordsOf = (nodes) => nodes.flatMap((n) => (n.type === 'func' ? wordsOf(n.args) : n.type === 'word' ? [n.value] : []));

// The old values that one raised entry uses: [{ kind, key, value, holders }].
function uses({ kind: found, property, value, reason }, painted, { stale, gone }) {
  const name = /var\(--([^)]+)\) is not defined/.exec(reason ?? '')?.[1];
  if (name !== undefined) {
    return gone
      .filter((t) => String(t.name).toLowerCase() === name)
      .map((t) => ({ kind: t.kind, key: name, value: `var(--${name})`, holders: [{ name: t.name, now: null }] }));
  }

  const hits = (kind, match) => {
    const holders = stale[kind].filter(match);
    if (holders.length === 0) return [];
    const [{ px, family, value: text }] = holders;
    const key = px ?? family ?? (kind === 'color' ? holders[0].norm : text);
    return [{ kind, key, value: family ?? text, holders }];
  };
  const nodes = parseValue(value);
  const kind = found ?? kindOf(property);

  const colors = () => colorsOf(nodes).flatMap((c) => hits('color', (t) => sameColor(c, t)));
  const shadows = (match) => hits('shadow', (t) => t.layers.some(match));

  if (kind === 'font-family') {
    const family = splitCommas(nodes)[0].map(nodeText).join(' ').replace(/^["']|["']$/g, '').toLowerCase();
    return hits(kind, (t) => t.family === family);
  }
  if (kind === 'spacing' || kind === 'radius' || kind === 'font-size' || kind === 'font') {
    const scale = kind === 'font' ? 'font-size' : kind;
    return wordsOf(nodes).flatMap((word) => {
      let px = toPx(word, painted);
      if (px === null) return [];
      if (scale === 'spacing' && property.startsWith('margin')) px = Math.abs(px);
      return hits(scale, (t) => sameLength(t, { px }));
    });
  }
  if (kind === 'shadow' || kind === 'drop-shadow') {
    const layer = readLayer(splitCommas(nodes)[0]);
    const whole = layer.unread ? [] : shadows((l) => sameLayer(l, layer));
    return whole.length > 0 ? whole : colors();
  }
  const own = colors();
  if (own.length > 0 || !/shadow|filter/.test(property)) return own;
  // The colour of a line with no blur is raised as a colour, and may be only a shadow's.
  return colorsOf(nodes).flatMap((c) => shadows((l) => l.color && sameColor(l.color, c)));
}

function checkFile(file, source, { installed, current, comparison }, find) {
  const artboard = readDrawing(file, source, find);
  const before = inspect(file, artboard, installed);
  const after = inspect(file, artboard, current);
  const key = ({ offset, entry }) => `${offset} ${entry.property} ${entry.value} ${entry.reason ?? ''}`;
  const known = new Set([...before.findings, ...before.skipped].map(key));
  const paintKey = (p) => `${p.offset} ${p.prop}`;
  const knownPaints = new Set(before.paints.map(paintKey));

  const values = new Map();
  const count = (entry, painted) => {
    const used = uses(entry, painted, comparison);
    for (const use of used) {
      const id = `${use.kind} ${use.key}`;
      const group = values.get(id) ?? { ...use, holders: new Map(), count: 0, lines: new Set() };
      for (const t of use.holders) {
        const label = t.themed ? `${t.name} (${t.theme})` : t.name;
        group.holders.set(label, t.now);
      }
      group.count += 1;
      group.lines.add(entry.line);
      values.set(id, group);
    }
    return used.length > 0;
  };

  let notChecked = 0;
  for (const raised of after.findings) {
    // A new finding with no old token behind it is told apart, unless its kind was not compared.
    const compared = installed[KINDS[raised.entry.kind].list].length > 0;
    if (!known.has(key(raised)) && !count(raised.entry, false) && compared) notChecked += 1;
  }
  for (const raised of after.skipped) {
    if (known.has(key(raised)) || !count(raised.entry, false)) notChecked += 1;
  }
  const unread = after.paints.filter((p) => {
    const entry = { line: p.line, property: p.prop, value: showHoles(p.value), reason: p.reason };
    return knownPaints.has(paintKey(p)) || !count(entry, true);
  });
  notChecked += groupPaints(unread).length;

  return {
    values: [...values.values()].map((g) => ({
      kind: g.kind,
      value: g.value,
      tokens: [...g.holders.keys()],
      now: [...g.holders.values()],
      count: g.count,
      lines: [...g.lines].sort((a, b) => a - b),
    })),
    notChecked,
  };
}

const fatalError = (file, message) => ({ file, fatal: true, message, line: null, column: null });

export function staleArtboards({ installed, current, files }) {
  const result = {
    tokens: { changed: [], removed: [], added: [], reused: [] },
    artboards: [],
    notChecked: [],
    notes: [],
    summary: { files: 0, stale: 0, errors: [] },
  };
  const systems = {};
  for (const [which, path] of Object.entries({ installed, current })) {
    try {
      systems[which] = readSystem(JSON.parse(readFileSync(path, 'utf8')));
    } catch (error) {
      result.summary.errors.push(fatalError(path, `the tokens cannot be read: ${error.message}`));
      continue;
    }
    for (const message of systems[which].errors) result.summary.errors.push({ ...fatalError(path, message), fatal: false });
  }
  if (!systems.installed || !systems.current) return result;

  const comparison = compareSystems(systems.installed, systems.current);
  result.tokens = comparison.tokens;
  result.notes = comparison.notes;
  const given = new Set(files.map((f) => resolve(f)));
  const find = (path) => (given.has(path) ? path : null);
  for (const file of files) {
    try {
      const { values, notChecked } = checkFile(file, readFileSync(file, 'utf8'), { ...systems, comparison }, find);
      if (values.length > 0) result.artboards.push({ file, values });
      if (notChecked > 0) result.notChecked.push({ file, count: notChecked });
      result.summary.files += 1;
    } catch (error) {
      result.summary.errors.push(fatalError(file, `the artboard was not checked: ${error.message}`));
    }
  }
  result.summary.stale = result.artboards.length;
  return result;
}
