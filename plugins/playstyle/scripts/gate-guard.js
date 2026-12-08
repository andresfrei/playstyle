// The redesign guard (playstyle-29, -30), called by gate-stop.js. It compares what a redesign
// dropped: four kinds of item read from the code (JSX) of the "before" copies kept by
// gate-before.js and of the files now.
//
//   links     `a` with href, and Link/NavLink-like components with `to` or `href`; key = the target
//             (the string, or the source text of the expression)
//   fields    input, select, textarea, TextInput, Switch, Picker; key = element plus name, else id,
//             else aria-label/accessibilityLabel, else placeholder
//   handlers  JSX attributes on[A-Z]...; key = the event prop plus the handler's identifier or member
//             expression; for an inline function, the event prop plus the names of the functions it
//             calls (editing its body without changing what it calls is not a drop)
//   headings  h1-h6, role="heading", accessibilityRole="header"; key = their static text
//
// The sets are compared per kind over the union of all the files changed in the turn, so an item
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

// What a handler attribute stands for.
function handlerKey(attr, source) {
  if (attr.kind === 'string') return attr.value;
  if (attr.valueNode === null) return null;
  const node = unwrap(attr.valueNode);
  const path = memberPath(node);
  if (path !== null) return path;
  if (node.type === 'ArrowFunctionExpression' || node.type === 'FunctionExpression') {
    const calls = new Set();
    walk(node.body, (n) => {
      if (n.type === 'CallExpression' || n.type === 'OptionalCallExpression') calls.add(memberPath(n.callee) ?? '?');
    });
    return calls.size === 0 ? '(inline)' : [...calls].sort().map((c) => `${c}()`).join(', ');
  }
  return source.slice(attr.valueNode.start, attr.valueNode.end).trim();
}

// The items of a source: [{ kind, key, line, message }]. Throws when it does not parse.
export function extractItems(file, source) {
  const model = buildScriptModel(file, source);
  const items = [];
  const add = (kind, key, line, message) => items.push({ kind, key, line, message });
  for (const el of model.elements) {
    const isLink = (el.name === 'a' && el.attrs.has('href')) || (!el.isHost && isLinkName(el.name) && (el.attrs.has('to') || el.attrs.has('href')));
    if (isLink) {
      const target = attrText(el, source, 'href', 'to');
      if (target !== null) add('link', target, el.line, `the link "${target}" is gone`);
    }
    if (FIELDS.has(el.name)) {
      const label = attrText(el, source, 'name', 'id', 'aria-label', 'accessibilityLabel', 'placeholder');
      add('field', `${el.name} ${label ?? ''}`, el.line, label === null ? `the field ${el.name} is gone` : `the field ${el.name} "${label}" is gone`);
    }
    for (const [name, attr] of el.attrs) {
      if (!/^on[A-Z]/.test(name)) continue;
      const handler = handlerKey(attr, source);
      if (handler !== null) add('handler', `${name}=${handler}`, attr.node.loc.start.line, `the handler ${name}=${handler} is gone`);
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

// `before`: path -> content or null (no file before). `changed`: the absolute paths changed in the
// turn. Returns { findings: [{ file (absolute), line, rule, tier, message }], failedFiles: Set,
// problems: [] }. Never throws.
export function runGuard({ before, changed, display = (p) => p }) {
  const findings = [];
  const failedFiles = new Set();
  const problems = [];
  try {
    const guarded = changed.filter((p) => JSX_EXTENSIONS.has(extname(p).toLowerCase()) && existsSync(p));
    const copies = guarded.filter((p) => Object.hasOwn(before, p));
    if (copies.length === 0) return { findings, failedFiles, problems };

    const now = new Set();
    let broken = false;
    for (const p of guarded) {
      try {
        for (const item of extractItems(p, readFileSync(p, 'utf8'))) now.add(slot(item));
      } catch (error) {
        broken = true;
        failedFiles.add(p);
        problems.push(`${display(p)}: ${oneLine(error)}`);
      }
    }
    const old = new Map();
    for (const p of copies) {
      try {
        old.set(p, before[p] === null ? [] : extractItems(p, before[p]));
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
    for (const [p, items] of old) {
      const seen = new Set();
      for (const item of items) {
        const id = slot(item);
        if (now.has(id) || seen.has(id)) continue;
        seen.add(id);
        findings.push({ file: p, line: item.line, rule: RULE, tier: 'reflex', message: item.message });
      }
    }
  } catch (error) {
    problems.push(`redesign guard failed: ${oneLine(error)}`);
    for (const p of changed) failedFiles.add(p);
    return { findings: [], failedFiles, problems };
  }
  return { findings, failedFiles, problems };
}
