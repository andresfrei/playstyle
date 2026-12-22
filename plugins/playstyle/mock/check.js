// Checks the values drawn in claude.ai Design artboards (*.dc.html) against tokens.json.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { readArtboard } from './read.js';
import { readSystem, missingNotes } from './system.js';
import { customProperties, judge, judgePaint } from './rules.js';
import { showHoles } from './declarations.js';

const KINDS = ['color', 'font-size', 'font-family', 'spacing', 'radius', 'shadow'];

const counts = () => Object.fromEntries(KINDS.map((k) => [k, 0]));

function checkFile(file, source, system, given, result) {
  const { decls, paints, unread, position } = readArtboard(file, source, given);
  const vars = customProperties(decls);
  const findings = new Map();
  const skipped = new Map();
  const skip = (offset, property, value, reason) => {
    const { line } = position(offset);
    const entry = { file, line, property, value, reason };
    skipped.set(`${offset} ${property} ${value} ${reason}`, entry);
  };

  for (const u of unread) skip(u.offset, u.property, u.value, u.reason);
  for (const decl of decls) {
    const report = {
      checked: (kind) => (result.summary.checked[kind] += 1),
      skip: (property, value, reason) => skip(decl.offset, property, value, reason),
      // Two themes of one variable can break the same way: said once.
      finding: (kind, property, value, nearest, message) => {
        const at = position(decl.offset);
        findings.set(`${decl.offset} ${kind} ${value}`, { file, ...at, kind, property, value, nearest, message });
      },
    };
    judge(decl, { system, vars, report });
  }

  // A map drawn in SVG repeats a few colours hundreds of times: one entry for each value.
  const groups = new Map();
  for (const paint of paints) {
    const reason = judgePaint(paint, { system, vars });
    if (!reason) continue;
    const key = `${paint.shown.trim().toLowerCase()} ${reason}`;
    const group = groups.get(key) ?? { ...paint, reason, count: 0 };
    group.count += 1;
    groups.set(key, group);
  }
  for (const g of groups.values()) {
    skip(g.offset, g.prop, showHoles(g.value), g.count > 1 ? `${g.reason} (${g.count} times)` : g.reason);
  }

  const byPlace = (a, b) => a.line - b.line || (a.column ?? 0) - (b.column ?? 0);
  result.findings.push(...[...findings.values()].sort(byPlace));
  result.notChecked.push(...[...skipped.values()].sort(byPlace));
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
