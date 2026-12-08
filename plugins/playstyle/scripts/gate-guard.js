// The redesign guard (playstyle-29, -30), called by gate-stop.js. It compares what a redesign
// dropped: four kinds of item read from the code (JSX) of the "before" copies kept by
// gate-before.js and of the files now.
//
//   links     `a` with href, and Link/NavLink-like components with `to` or `href`. A string target
//             matches by its exact value; a template literal by its static parts (the quasis joined with
//             a `${}` placeholder, so renaming the loop variable is not a drop); any other expression is
//             not matched by text: such dynamic links are compared by count over the union, and a drop
//             is reported only when there are fewer now than before
//   fields    input, select, textarea, TextInput, Switch, Picker; matched first by element plus name,
//             else id, else aria-label/accessibilityLabel, else placeholder; the before fields whose
//             key is gone are then reconciled by element: a drop is reported only for as many fields
//             of that element as the count of that element went down over the union (changing a
//             placeholder or adding a `name` is not a drop; deleting the field is)
//   handlers  JSX attributes on[A-Z]...; an item is the event prop plus the set of function names it
//             refers to: a bare identifier or member path is that name; an inline function counts the
//             names it calls; any other expression (conditional, .bind, useCallback(...)) counts the
//             identifier and member paths it calls or references. A before handler is kept when a
//             handler now with the same event prop shares at least one name with it; one with no
//             names is kept when any handler with that event prop exists now
//   headings  h1-h6, role="heading", accessibilityRole="header"; key = their static text
//
// The sets are compared per kind over the union of all the files changed in the turn and all the
// files that still have a before copy (gate-stop.js keeps every copy while any guarded file stays
// on the list), so an item
// moved into another changed file (such as a new extracted component) is not a drop. An item of a
// before copy that is in none of the files now is a finding `redesign/dropped` (tier reflex), in
// the file it was in, at its line in the before copy.
//
// A before copy or a file now that does not parse: no finding at all, the files are reported as
// failed so gate-stop.js keeps their copies, and the problem is reported (playstyle-25).
import { existsSync, readFileSync } from 'node:fs';
import { extname } from 'node:path';
import { buildScriptModel } from '../checker/static/lib/script-model.js';
import { memberPath, walk, unwrap } from '../checker/static/lib/ast.js';
import { isHeading } from '../checker/static/lib/jsx.js';
import { JSX_EXTENSIONS } from './gate-before.js';

export const RULE = 'redesign/dropped';

const FIELDS = new Set(['input', 'select', 'textarea', 'TextInput', 'Switch', 'Picker']);
const lastName = (name) => name.split('.').pop();
const isLinkName = (name) => lastName(name).endsWith('Link');

// The attribute as text: its string value, else the source text of its expression; null when absent.
function attrText(el, source, ...names) {
  for (const n of names) {
    const a = el.attrs.get(n);
    if (!a || a.valueNode === null) continue;
    if (a.kind === 'string') return a.value;
    return source.slice(a.valueNode.start, a.valueNode.end).trim();
  }
  return null;
}

// The text a heading shows, from its static text children at any depth.
function headingText(el) {
  const parts = [];
  const visit = (e) => {
    for (const c of e.children) {
      if (c.type === 'text') parts.push(c.value);
      else if (c.type === 'element') visit(c.element);
    }
  };
  visit(el);
  return parts.join(' ').replace(/\s+/g, ' ').trim();
}

const stripBind = (path) => path.replace(/\.(bind|call|apply)$/, '');

// What a handler attribute stands for: { text (for the message), names (the function names it refers to) }.
function handlerInfo(attr, source) {
  if (attr.kind === 'string') return { text: attr.value, names: new Set([attr.value]) };
  if (attr.valueNode === null) return null;
  const node = unwrap(attr.valueNode);
  const path = memberPath(node);
  if (path !== null) return { text: path, names: new Set([path]) };
  if (node.type === 'ArrowFunctionExpression' || node.type === 'FunctionExpression') {
    const names = new Set();
    walk(node.body, (n) => {
      if (n.type === 'CallExpression' || n.type === 'OptionalCallExpression') {
        const callee = memberPath(n.callee);
        if (callee !== null) names.add(stripBind(callee));
      }
    });
    return { text: names.size === 0 ? '(inline)' : [...names].sort().map((c) => `${c}()`).join(', '), names };
  }
  const names = new Set();
  walk(node, (n) => {
    if (n.type === 'Identifier') names.add(n.name);
    else if (n.type === 'MemberExpression' || n.type === 'OptionalMemberExpression') {
      const p = memberPath(n);
      if (p !== null) {
        names.add(stripBind(p));
        return false;
      }
    }
    return true;
  });
  return { text: source.slice(attr.valueNode.start, attr.valueNode.end).trim(), names };
}

// A link target: { key, exact } where exact false means it is compared by count only.
function linkTarget(el, source) {
  for (const n of ['href', 'to']) {
    const a = el.attrs.get(n);
    if (!a || a.valueNode === null) continue;
    const text = attrText(el, source, n);
    if (a.kind === 'string') return { key: `s:${a.value}`, text, exact: true };
    const node = unwrap(a.valueNode);
    if (node.type === 'TemplateLiteral') return { key: `t:${node.quasis.map((q) => q.value.cooked ?? q.value.raw).join('${}')}`, text, exact: true };
    return { key: null, text, exact: false };
  }
  return null;
}

// The items of a source: [{ kind, key, line, message }]. Throws when it does not parse.
export function extractItems(file, source) {
  const model = buildScriptModel(file, source);
  const items = [];
  const add = (kind, key, line, message) => items.push({ kind, key, line, message });
  for (const el of model.elements) {
    const isLink = (el.name === 'a' && el.attrs.has('href')) || (!el.isHost && isLinkName(el.name) && (el.attrs.has('to') || el.attrs.has('href')));
    if (isLink) {
      const target = linkTarget(el, source);
      if (target !== null) {
        items.push({ kind: target.exact ? 'link' : 'dynlink', key: target.key, line: el.line, message: `the link "${target.text}" is gone` });
      }
    }
    if (FIELDS.has(el.name)) {
      const label = attrText(el, source, 'name', 'id', 'aria-label', 'accessibilityLabel', 'placeholder');
      items.push({ kind: 'field', key: `${el.name} ${label ?? ''}`, element: el.name, line: el.line, message: label === null ? `the field ${el.name} is gone` : `the field ${el.name} "${label}" is gone` });
    }
    for (const [name, attr] of el.attrs) {
      if (!/^on[A-Z]/.test(name)) continue;
      const handler = handlerInfo(attr, source);
      if (handler !== null) {
        items.push({ kind: 'handler', key: name, prop: name, names: handler.names, line: attr.node.loc.start.line, message: `the handler ${name}=${handler.text} is gone` });
      }
    }
    if (isHeading(el)) {
      const text = headingText(el);
      if (text !== '') add('heading', text, el.line, `the heading "${text}" is gone`);
    }
  }
  return items;
}

const slot = (item) => `${item.kind}\u0000${item.key}`;
const oneLine = (error) => String(error?.message ?? error).split('\n')[0];

// The items of `old` ([{ file, item }]) that are gone from `now` (items).
function findDrops(old, now) {
  const dropped = [];
  const nowSlots = new Set(now.filter((i) => i.kind !== 'handler' && i.kind !== 'dynlink').map(slot));
  const handlersNow = now.filter((i) => i.kind === 'handler');
  // Fields whose key is gone, per element, limited by how much the count of that element went down.
  const lostFields = new Map();
  const dynBefore = [];
  for (const entry of old) {
    const { item } = entry;
    if (item.kind === 'handler') {
      const same = handlersNow.filter((h) => h.prop === item.prop);
      const kept = item.names.size === 0 ? same.length > 0 : same.some((h) => [...item.names].some((n) => h.names.has(n)));
      if (!kept) dropped.push(entry);
    } else if (item.kind === 'dynlink') {
      dynBefore.push(entry);
    } else if (!nowSlots.has(slot(item))) {
      if (item.kind === 'field') lostFields.set(item.element, [...(lostFields.get(item.element) ?? []), entry]);
      else dropped.push(entry);
    }
  }
  for (const [element, entries] of lostFields) {
    const fewer =
      old.filter((e) => e.item.kind === 'field' && e.item.element === element).length -
      now.filter((i) => i.kind === 'field' && i.element === element).length;
    if (fewer > 0) dropped.push(...entries.slice(0, fewer));
  }
  const surplus = dynBefore.length - now.filter((i) => i.kind === 'dynlink').length;
  if (surplus > 0) dropped.push(...dynBefore.slice(dynBefore.length - surplus));
  return dropped;
}

// `before`: path -> content or null (no file before). `changed`: the absolute paths changed in the
// turn. Returns { findings: [{ file (absolute), line, rule, tier, message }], failedFiles: Set,
// problems: [] }. Never throws.
export function runGuard({ before, changed, display = (p) => p }) {
  const findings = [];
  const failedFiles = new Set();
  const problems = [];
  try {
    // Every file changed or still holding a copy: the guard is all-or-nothing across a session's copies.
    const guarded = [...new Set([...changed, ...Object.keys(before)])].filter((p) => JSX_EXTENSIONS.has(extname(p).toLowerCase()) && existsSync(p));
    const copies = guarded.filter((p) => Object.hasOwn(before, p));
    if (copies.length === 0) return { findings, failedFiles, problems };

    const now = [];
    let broken = false;
    for (const p of guarded) {
      try {
        now.push(...extractItems(p, readFileSync(p, 'utf8')));
      } catch (error) {
        broken = true;
        failedFiles.add(p);
        problems.push(`${display(p)}: ${oneLine(error)}`);
      }
    }
    const old = [];
    for (const p of copies) {
      try {
        for (const item of before[p] === null ? [] : extractItems(p, before[p])) old.push({ file: p, item });
      } catch (error) {
        broken = true;
        failedFiles.add(p);
        problems.push(`${display(p)}: the copy kept before the edit does not parse: ${oneLine(error)}`);
      }
    }
    if (broken) {
      // Without all the files read, a missing item may sit in the one not read: no verdict, keep the copies.
      for (const p of copies) failedFiles.add(p);
      return { findings: [], failedFiles, problems };
    }
    const seen = new Set();
    for (const { file, item } of findDrops(old, now)) {
      const id = `${file}\u0000${item.message}`;
      if (seen.has(id)) continue;
      seen.add(id);
      findings.push({ file, line: item.line, rule: RULE, tier: 'reflex', message: item.message });
    }
  } catch (error) {
    problems.push(`redesign guard failed: ${oneLine(error)}`);
    for (const p of changed) failedFiles.add(p);
    return { findings: [], failedFiles, problems };
  }
  return { findings, failedFiles, problems };
}
