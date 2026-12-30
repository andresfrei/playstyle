// The rule of each kind of value. judge() takes one declaration and reports, through `report`,
// every value in it that is outside the tokens (finding) or that cannot be read (skip).
import { parseValue, splitCommas } from '../checker/static/lib/value.js';
import { findColorLiterals, isColorProp } from '../checker/static/lib/color.js';
import { parseNumber, toPx } from '../checker/static/lib/units.js';
import { readColor, sameColor, distance, normalizeText } from './colors.js';
import { readLayer, sameLayer, layerDistance } from './shadow.js';
import { nodeText, nodesText } from './nodes.js';
import { showHoles } from './declarations.js';
import { kindOf } from './props.js';

const HOLE_REASON = 'the value comes from the script ({{ … }})';
const WIDE = new Set(['inherit', 'initial', 'unset', 'revert', 'revert-layer', 'none', 'auto', 'normal']);
const MATH = new Set(['calc', 'min', 'max', 'clamp']);
const SIZE_KEYWORD = /^(?:(?:x{1,3}-)?(?:small|large)|medium|smaller|larger)$/i;
const SYSTEM_FONT = /^(?:caption|icon|menu|message-box|small-caption|status-bar)$/i;
const RELATIVE_UNIT = /^(?:em|ex|ch|lh|rlh|cap|ic|[sld]?v(?:w|h|i|b|min|max)|cq(?:w|h|i|b|min|max))$/;
const FULL_RADIUS = 99;
const MAX_ALTERNATIVES = 16;
export const CUT_REASON = 'too many combinations of its variables to compare them all';

const unresolvedReason = (name, where) => `var(--${name}) is not defined in the ${where}`;

// The custom properties of an artboard: name -> the distinct values it is given.
export function customProperties(decls) {
  const map = new Map();
  for (const d of decls) {
    if (!d.prop.startsWith('--')) continue;
    const values = map.get(d.prop) ?? new Set();
    map.set(d.prop, values.add(d.value));
  }
  return map;
}

// A custom property whose value is one colour is checked where it is defined.
const isColorValue = (nodes) => nodes.length === 1 && findColorLiterals(nodes).length === 1;

// Every reading of a value once var() is replaced: a property defined twice (two themes) gives
// two. What comes from a variable already checked as a colour is marked `seen`. No more than
// MAX_ALTERNATIVES are kept: `cut.done` says that some were left out.
function expand(nodes, vars, system, cut, trail = new Set()) {
  let readings = [[]];
  for (const node of nodes) {
    let options = [[node]];
    if (node.type === 'func' && node.name === 'var') {
      const name = String(node.args[0]?.value ?? '').slice(2).toLowerCase();
      const comma = node.args.findIndex((n) => n.type === 'comma');
      const defined = vars.get(`--${name}`);
      if (trail.has(name)) options = [[{ type: 'unresolved', name, cycle: true }]];
      else if (defined) {
        options = [...defined].flatMap((value) => {
          const inner = parseValue(value);
          const seen = isColorValue(inner);
          return expand(inner, vars, system, cut, new Set(trail).add(name)).map((list) => (seen ? list.map((n) => ({ ...n, seen })) : list));
        });
      } else if (system.names.has(name)) options = [[{ type: 'unresolved', name, token: true }]];
      else if (comma !== -1) options = expand(node.args.slice(comma + 1), vars, system, cut, trail);
      else options = [[{ type: 'unresolved', name }]];
    } else if (node.type === 'func') {
      options = expand(node.args, vars, system, cut, trail).map((args) => [{ ...node, args }]);
    }
    const all = readings.flatMap((head) => options.map((tail) => [...head, ...tail]));
    if (all.length > MAX_ALTERNATIVES) cut.done = true;
    readings = all.slice(0, MAX_ALTERNATIVES);
  }
  return readings;
}

const nearestBy = (entries, score) => {
  let best = null;
  for (const entry of entries) if (!best || score(entry) < score(best)) best = entry;
  return best && score(best) < Infinity ? { name: best.name, value: best.value ?? best.text } : null;
};

const named = (nearest) => (nearest ? `; nearest: ${nearest.name} (${nearest.value})` : '');

// The kinds that come from the scales of an app, which a graphic piece does not have.
export const APP_SCALES = new Set(['font-size', 'spacing', 'radius']);

export function judge(decl, { system, vars, where, piece, report }) {
  const { prop } = decl;
  const property = decl.label ?? prop;
  const raw = decl.value.replace(/!\s*important\s*$/i, '').trim();
  const skip = (value, reason) => report.skip(property, showHoles(value), reason);
  const finding = (kind, value, nearest, message) =>
    report.finding(kind, property, showHoles(value), nearest, message ?? `${property} ${showHoles(value)} is not a ${kind} token${named(nearest)}`);

  const has = {
    color: system.colors.length > 0,
    'font-size': system.sizes.length > 0,
    'font-family': system.families.size > 0,
    spacing: system.spacing.length > 0,
    radius: system.radius.length > 0,
    shadow: system.shadows.length > 0,
  };

  // On a piece such a kind is not compared, and that it was left out is said.
  const leftOut = (kind) => {
    if (!piece || !APP_SCALES.has(kind)) return false;
    if (has[kind]) report.left(kind);
    return true;
  };

  // A var() that stays unresolved passes when it names a token.
  const unresolved = (node) => {
    if (node.cycle) skip(raw, `var(--${node.name}) is part of a reference cycle`);
    else if (!node.token) skip(raw, unresolvedReason(node.name, where));
  };

  // ---- colour

  const color = (text) => {
    if (!has.color) return;
    report.checked('color');
    const read = readColor(text);
    if (system.colors.some((t) => sameColor(read, t))) return;
    const nearest = nearestBy(system.colors, (t) => distance(read, t));
    if (read.rgba) finding('color', text, nearest);
    else if (/^[a-z]+$/i.test(text)) {
      finding('color', text, null, `${property} ${text} is a named colour: write the value of a colour token`);
    } else skip(text, 'this colour notation cannot be compared, and no token is written the same way');
  };

  const colorsIn = (nodes, names) => {
    for (const node of nodes) {
      if (node.seen) continue;
      if (node.type === 'unresolved') unresolved(node);
      else if (node.type === 'word' && node.value.includes('§')) skip(raw, HOLE_REASON);
      else if (node.type === 'word' && node.value.toLowerCase() === 'transparent') continue;
      else if (node.type === 'func' && node.name === 'url') continue;
      else if (node.type === 'func') {
        const literal = findColorLiterals([node])[0];
        if (node.name === 'color-mix') {
          skip(nodeText(node), 'color-mix() makes a colour that is not compared');
          colorsIn(node.args, names);
        } else if (literal?.kind === 'function') {
          const text = nodeText(node);
          const channels = node.args.some((n) => n.type === 'unresolved' || String(n.value).includes('§'));
          if (channels) skip(text, 'the colour is built from a value that cannot be read');
          else color(text);
        } else colorsIn(node.args, names);
      } else if (findColorLiterals([node], { names }).length > 0) color(node.value);
    }
  };

  // ---- lengths

  // Why a length cannot be read, or null.
  const unreadable = (node) => {
    if (node.type !== 'word') return `${nodeText(node)} is not a length that can be read`;
    if (node.value.includes('§')) return HOLE_REASON;
    const parsed = parseNumber(node.value);
    if (parsed && RELATIVE_UNIT.test(parsed.unit)) return `${parsed.unit} depends on the element or the screen`;
    return `${node.value} is not a length that can be read`;
  };

  const passes = (word) => {
    const lower = word.toLowerCase();
    const parsed = parseNumber(lower);
    return WIDE.has(lower) || (parsed !== null && (parsed.unit === '%' || parsed.unit === 'fr' || parsed.n === 0));
  };

  const inScale = (kind, px) => (kind === 'font-size' ? system.sizes : system[kind]).some((t) => Math.abs(t.px - px) < 0.01);

  // A calc() and its like is fine when every length inside is a token or passes.
  const mathPasses = (node, kind) =>
    node.args.every((a) => {
      if (a.type === 'comma' || a.type === 'div') return true;
      if (a.type === 'unresolved') return a.token === true;
      if (a.type === 'func') return (MATH.has(a.name) || a.name === '') && mathPasses(a, kind);
      if (/^[-+*]$/.test(a.value) || passes(a.value)) return true;
      const parsed = parseNumber(a.value);
      if (parsed?.unit === '') return true;
      const px = toPx(a.value, false);
      return px !== null && inScale(kind, Math.abs(px));
    });

  const length = (node, kind) => {
    if (node.type === 'comma' || node.type === 'div') return;
    if (node.type === 'unresolved') {
      unresolved(node);
      return;
    }
    if (node.type === 'word' && passes(node.value)) return;
    if (node.type === 'func') {
      report.checked(kind);
      if (!MATH.has(node.name) || !mathPasses(node, kind)) skip(nodeText(node), `${node.name}() is an expression that is not all tokens`);
      return;
    }
    const px = node.type === 'word' ? toPx(node.value, false) : null;
    if (px === null) {
      skip(node.type === 'word' && node.value.includes('§') ? raw : nodeText(node), unreadable(node));
      return;
    }
    report.checked(kind);
    const size = kind === 'spacing' && prop.startsWith('margin') ? Math.abs(px) : px;
    if ((kind === 'radius' && size >= FULL_RADIUS) || inScale(kind, size)) return;
    const scale = kind === 'font-size' ? system.sizes : system[kind];
    const nearest = nearestBy(scale, (t) => Math.abs(t.px - size));
    finding(kind, node.value, nearest);
  };

  // ---- type

  const fontSize = (node) => {
    if (leftOut('font-size') || !has['font-size']) return;
    if (node.type === 'word' && SIZE_KEYWORD.test(node.value)) skip(node.value, 'a size keyword is not compared');
    else length(node, 'font-size');
  };

  const family = (nodes) => {
    if (!has['font-family']) return;
    const first = splitCommas(nodes)[0];
    if (first.length === 0) return;
    if (first.length === 1 && WIDE.has(String(first[0].value).toLowerCase())) return;
    const unknown = first.find((n) => n.type === 'unresolved');
    if (unknown) {
      unresolved(unknown);
      return;
    }
    const name = first.map((n) => (n.type === 'func' ? nodeText(n) : n.value)).join(' ');
    if (name.includes('§')) {
      skip(raw, HOLE_REASON);
      return;
    }
    report.checked('font-family');
    if (system.families.has(name.toLowerCase())) return;
    const families = [...system.families].join(', ');
    finding('font-family', name, null, `${property} ${name} is not a family of the tokens (${families})`);
  };

  const font = (nodes) => {
    if (nodes.length === 1 && WIDE.has(String(nodes[0].value).toLowerCase())) return;
    if (nodes.length === 1 && SYSTEM_FONT.test(nodes[0].value ?? '')) {
      skip(raw, 'a system font keyword is not compared');
      return;
    }
    const at = nodes.findIndex((n, i) => {
      if (n.type === 'func') return MATH.has(n.name);
      if (n.type !== 'word') return false;
      const parsed = parseNumber(n.value);
      return (parsed !== null && parsed.unit !== '') || SIZE_KEYWORD.test(n.value) || (i > 0 && nodes[i + 1]?.type === 'div');
    });
    if (at === -1) {
      skip(raw, 'the size and family of this font shorthand cannot be told apart');
      nodes.filter((n) => n.type === 'unresolved').forEach(unresolved);
      return;
    }
    fontSize(nodes[at]);
    family(nodes.slice(nodes[at + 1]?.type === 'div' ? at + 3 : at + 1));
  };

  // ---- shadow

  // The colour of a layer with no blur, a drawn line or a focus ring.
  const drawnLine = (layer) => {
    if (layer.color && !['transparent', 'currentcolor'].includes(layer.color.norm) && !layer.seenColor) color(layer.color.text);
  };

  const judgeLayers = (groups) => {
    const layers = groups.map((nodes) => {
      if (nodes.length === 1 && nodes[0].type === 'unresolved' && nodes[0].token) return { pass: true };
      // A colour named by a token the artboard does not define leaves only the lengths.
      const token = nodes.find((n) => n.type === 'unresolved' && n.token);
      const layer = readLayer(nodes.filter((n) => n !== token));
      const text = nodesText(nodes);
      if (token && !layer.unread) {
        return layer.blur === 0 ? { pass: true } : { text, unread: `${unresolvedReason(token.name, where)}, so the shadow is not compared` };
      }
      return { ...layer, text, seenColor: nodes.some((n) => n.seen) };
    });
    const whole = system.shadows.some(
      (t) => t.layers.length === layers.length && layers.every((l, i) => !l.unread && !l.pass && sameLayer(l, t.layers[i])),
    );
    if (whole) {
      report.checked('shadow');
      return;
    }
    const singles = system.shadows.filter((t) => t.layers.length === 1);
    for (const layer of layers) {
      if (layer.pass) continue;
      if (layer.unread) {
        skip(layer.text, layer.unread);
        continue;
      }
      const token = singles.some((t) => sameLayer(layer, t.layers[0]));
      if (layer.blur === 0 && !token) drawnLine(layer);
      else if (has.shadow) {
        report.checked('shadow');
        const nearest = nearestBy(singles, (t) => layerDistance(layer, t.layers[0]));
        if (!token) finding('shadow', layer.text, nearest);
      }
    }
  };

  // ---- one reading of the value

  const reading = (nodes) => {
    const kind = kindOf(prop);
    if (kind === 'shadow') {
      if (nodes.length === 1 && WIDE.has(String(nodes[0].value).toLowerCase())) return;
      judgeLayers(splitCommas(nodes));
      return;
    }
    if (kind === 'drop-shadow') {
      for (const node of nodes) {
        if (node.type === 'unresolved') unresolved(node);
        else if (node.type === 'func' && node.name === 'drop-shadow') judgeLayers([node.args]);
        else if (node.type === 'word' && node.value.includes('§')) skip(raw, HOLE_REASON);
      }
      return;
    }
    if (kind === 'spacing' || kind === 'radius') {
      if (!leftOut(kind) && has[kind]) for (const node of nodes) length(node, kind);
    } else if (kind === 'font-size') {
      for (const node of nodes) fontSize(node);
    } else if (kind === 'font-family') family(nodes);
    else if (kind === 'font') font(nodes);

    if (prop.startsWith('--')) {
      if (isColorValue(nodes)) colorsIn(nodes, true);
    } else if (!/^mask/.test(prop) && has.color) {
      // The mask's colours are alpha only; nothing of them is drawn.
      // Only a colour property says here what it cannot read: a kind has said it already, and
      // the value of any other property is not checked.
      const own = kind === null && isColorProp(prop);
      colorsIn(own ? nodes : nodes.filter((n) => n.type !== 'unresolved' && !String(n.value).includes('§')), isColorProp(prop));
    }
  };

  const parsed = parseValue(raw);
  if (prop.startsWith('--')) reading(parsed);
  else {
    const cut = {};
    for (const nodes of expand(parsed, vars, system, cut)) reading(nodes);
    if (cut.done && !(piece && APP_SCALES.has(kindOf(prop)))) skip(raw, CUT_REASON);
  }
}

// SVG paint and text attributes. They are never findings: an icon should use a token, an
// illustration need not. Returns why the value is worth a look, or null.
export function judgePaint(paint, { system, vars, where }) {
  const value = paint.value.trim();
  if (value.includes('§')) return HOLE_REASON;
  if (value === '' || /^(?:none|currentcolor|transparent|inherit|context-fill|context-stroke)$|^url\(/i.test(value)) return null;
  const outside = (reading) => {
    const node = reading[0];
    if (!node) return null;
    if (node.type === 'unresolved') return node.token ? null : unresolvedReason(node.name, where);
    if (paint.prop === 'font-size') {
      const px = toPx(nodeText(node), true);
      if (system.sizes.length === 0 || (px !== null && system.sizes.some((t) => t.px === px))) return null;
      return 'SVG text size outside the tokens';
    }
    if (paint.prop === 'font-family') {
      const name = normalizeText(splitCommas(reading)[0].map((n) => n.value).join(' '));
      return system.families.size === 0 || system.families.has(name) ? null : 'SVG text family outside the tokens';
    }
    const text = node.type === 'func' ? nodeText(node) : node.value;
    if (system.colors.length === 0 || system.colors.some((t) => sameColor(readColor(text), t))) return null;
    return 'SVG paint outside the tokens: an icon should use a token, an illustration need not';
  };
  const cut = {};
  for (const reading of expand(parseValue(value), vars, system, cut)) {
    const reason = outside(reading);
    if (reason) return reason;
  }
  return cut.done ? CUT_REASON : null;
}
