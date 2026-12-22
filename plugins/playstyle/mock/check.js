// Checks the values drawn in claude.ai Design artboards (*.dc.html) against tokens.json.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { readArtboard } from './read.js';
import { readSystem, missingNotes } from './system.js';
import { customProperties, judge, judgePaint } from './rules.js';
import { showHoles } from './declarations.js';

const KINDS = ['color', 'font-size', 'font-family', 'spacing', 'radius', 'shadow'];

const counts = () => Object.fromEntries(KINDS.map((k) => [k, 0]));

// What one system raises on an artboard already read, each entry with its offset: the paint
// attributes one by one, a finding or a skip once for its declaration.
export function inspect(file, { decls, paints, unread, position }, system, checked = () => {}) {
  const vars = customProperties(decls);
  const findings = new Map();
  const skipped = new Map();
  const skip = (offset, property, value, reason) => {
    const { line } = position(offset);
    const entry = { file, line, property, value, reason };
    skipped.set(`${offset} ${property} ${value} ${reason}`, { offset, entry });
  };

  for (const u of unread) skip(u.offset, u.property, u.value, u.reason);
  for (const decl of decls) {
    const report = {
      checked,
      skip: (property, value, reason) => skip(decl.offset, property, value, reason),
      // Two themes of one variable can break the same way: said once.
      finding: (kind, property, value, nearest, message) => {
        const at = position(decl.offset);
        const entry = { file, ...at, kind, property, value, nearest, message };
        findings.set(`${decl.offset} ${kind} ${value}`, { offset: decl.offset, entry });
      },
    };
    judge(decl, { system, vars, report });
  }

  const painted = [];
  for (const paint of paints) {
    const reason = judgePaint(paint, { system, vars });
    if (reason) painted.push({ ...paint, reason, line: position(paint.offset).line });
  }
  return { findings: [...findings.values()], skipped: [...skipped.values()], paints: painted };
}

// A map drawn in SVG repeats a few colours hundreds of times: one entry for each value.
export function groupPaints(paints) {
  const groups = new Map();
  for (const paint of paints) {
    const key = `${paint.shown.trim().toLowerCase()} ${paint.reason}`;
    const group = groups.get(key) ?? { ...paint, count: 0 };
    group.count += 1;
    groups.set(key, group);
  }
  return [...groups.values()];
}

function checkFile(file, source, system, given, result) {
  const artboard = readArtboard(file, source, given);
  const raised = inspect(file, artboard, system, (kind) => (result.summary.checked[kind] += 1));
  const grouped = groupPaints(raised.paints).map((g) => ({
    file,
    line: g.line,
    property: g.prop,
    value: showHoles(g.value),
    reason: g.count > 1 ? `${g.reason} (${g.count} times)` : g.reason,
  }));

  const byPlace = (a, b) => a.line - b.line || (a.column ?? 0) - (b.column ?? 0);
  result.findings.push(...raised.findings.map((f) => f.entry).sort(byPlace));
  result.notChecked.push(...[...raised.skipped.map((s) => s.entry), ...grouped].sort(byPlace));
}

const emptyResult = () => ({
  findings: [],
  notChecked: [],
  notes: [],
  summary: { files: 0, checked: counts(), total: 0, byKind: counts(), errors: [] },
});

const fatalError = (file, message) => ({ file, fatal: true, message, line: null, column: null });

export function checkArtboards({ tokens, files }) {
  const result = emptyResult();
  let system;
  try {
    system = readSystem(JSON.parse(readFileSync(tokens, 'utf8')));
  } catch (error) {
    result.summary.errors.push(fatalError(tokens, `the tokens cannot be read: ${error.message}`));
    return result;
  }
  for (const message of system.errors) result.summary.errors.push({ ...fatalError(tokens, message), fatal: false });
  result.notes = missingNotes(system);

  const given = new Set(files.map((f) => resolve(f)));
  for (const file of files) {
    try {
      checkFile(file, readFileSync(file, 'utf8'), system, given, result);
      result.summary.files += 1;
    } catch (error) {
      result.summary.errors.push(fatalError(file, `the artboard was not checked: ${error.message}`));
    }
  }
  result.summary.total = result.findings.length;
  for (const f of result.findings) result.summary.byKind[f.kind] += 1;
  return result;
}
