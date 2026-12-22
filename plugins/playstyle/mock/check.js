// Checks the values drawn in claude.ai Design artboards (*.dc.html) against tokens.json.
import { existsSync, readFileSync, statSync } from 'node:fs';
import { basename, join, resolve } from 'node:path';
import { splitNew } from '../scripts/gate-compare.js';
import { readDrawing } from './read.js';
import { readSystem, missingNotes } from './system.js';
import { customProperties, judge, judgePaint } from './rules.js';
import { showHoles } from './declarations.js';

const KINDS = ['color', 'font-size', 'font-family', 'spacing', 'radius', 'shadow'];

const counts = () => Object.fromEntries(KINDS.map((k) => [k, 0]));

// What one system raises on an artboard already read, each entry with its offset: the paint
// attributes one by one, a finding or a skip once for its declaration.
export function inspect(file, { decls, shared, paints, unread, position, where }, system, checked = () => {}) {
  const vars = customProperties([...decls, ...shared]);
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
    judge(decl, { system, vars, where, report });
  }

  const painted = [];
  for (const paint of paints) {
    const reason = judgePaint(paint, { system, vars, where });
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

// What one file raises, with the entries only.
function raise(file, source, system, find, checked) {
  const raised = inspect(file, readDrawing(file, source, find), system, checked);
  return { findings: raised.findings.map((f) => f.entry), skipped: raised.skipped.map((s) => s.entry), paints: raised.paints };
}

// Entries of one list against the published ones, equal by `key`, whatever their line. The message
// of an added finding says where the equal ones are.
function split(now, was, key) {
  const wrap = (entry) => ({ rule: JSON.stringify(key(entry)), message: entry.message ?? '', line: entry.line, entry });
  const { added, older } = splitNew(now.map(wrap), was?.map(wrap) ?? null);
  return {
    added: added.map((w) => (w.entry.message ? { ...w.entry, message: w.message } : w.entry)),
    older: older.map((w) => w.entry),
  };
}

// { added, older }, each { findings, skipped, paints }; with no `was`, everything is added.
function compare(now, was) {
  const lists = {
    findings: split(now.findings, was?.findings, (f) => [f.kind, f.property, f.value]),
    skipped: split(now.skipped, was?.skipped, (s) => [s.property, s.value, s.reason]),
    paints: split(now.paints, was?.paints, (p) => [p.prop, p.shown.trim().toLowerCase(), p.reason]),
  };
  const side = (which) => Object.fromEntries(Object.entries(lists).map(([name, list]) => [name, list[which]]));
  return { added: side('added'), older: side('older') };
}

const byPlace = (a, b) => a.line - b.line || (a.column ?? 0) - (b.column ?? 0);

function notCheckedOf(file, { skipped, paints }) {
  const grouped = groupPaints(paints).map((g) => ({
    file,
    line: g.line,
    property: g.prop,
    value: showHoles(g.value),
    reason: g.count > 1 ? `${g.reason} (${g.count} times)` : g.reason,
  }));
  return [...skipped, ...grouped].sort(byPlace);
}

// The published version of a file: null when there is none, or when it cannot be read (said).
function published(file, system, { before, find, twice }, notes) {
  const name = basename(file);
  const cannot = (why) => {
    notes.push(`${file}: not compared with its published version, so all of it is listed: ${why}`);
    return null;
  };
  if (twice.has(name)) return cannot(`more than one file given is named ${name}`);
  try {
    return raise(file, readFileSync(join(before, name), 'utf8'), system, find);
  } catch (error) {
    return error.code === 'ENOENT' ? null : cannot(error.message);
  }
}

// Where the published versions are read from: the before folder, and the given files for the rest.
function publishedFiles(before, files, find) {
  const names = files.map((f) => basename(f));
  return {
    before,
    twice: new Set(names.filter((n, i) => names.indexOf(n) !== i)),
    find: (path) => {
      const there = join(before, basename(path));
      return existsSync(there) ? there : find(path);
    },
  };
}

function checkFile(file, source, { system, find, earlier }, result, existing) {
  const now = raise(file, source, system, find, (kind) => (result.summary.checked[kind] += 1));
  const was = earlier && published(file, system, earlier, result.notes);
  const { added, older } = compare(now, was);
  result.findings.push(...added.findings.sort(byPlace));
  result.notChecked.push(...notCheckedOf(file, added));
  existing.push(...older.findings);
  result.summary.existing.notChecked += notCheckedOf(file, older).length;
}

// What was already there, by kind and value, the most used first.
function groupExisting(findings) {
  const groups = new Map();
  for (const { file, kind, value, nearest } of findings) {
    const key = JSON.stringify([kind, value]);
    const group = groups.get(key) ?? { kind, value, nearest, count: 0, files: new Set() };
    group.count += 1;
    groups.set(key, group);
    group.files.add(file);
  }
  return [...groups.values()].sort((a, b) => b.count - a.count).map((g) => ({ ...g, files: [...g.files] }));
}

const emptyResult = () => ({
  findings: [],
  notChecked: [],
  existing: [],
  notes: [],
  summary: { files: 0, checked: counts(), total: 0, byKind: counts(), existing: { findings: 0, notChecked: 0 }, errors: [] },
});

const fatalError = (file, message) => ({ file, fatal: true, message, line: null, column: null });

const isFolder = (path) => statSync(path, { throwIfNoEntry: false })?.isDirectory() === true;

export function checkArtboards({ tokens, files, before }) {
  const result = emptyResult();
  let system;
  try {
    system = readSystem(JSON.parse(readFileSync(tokens, 'utf8')));
  } catch (error) {
    result.summary.errors.push(fatalError(tokens, `the tokens cannot be read: ${error.message}`));
    return result;
  }
  if (before !== undefined && !isFolder(before)) {
    result.summary.errors.push(fatalError(before, 'the --before folder does not exist, or is not a folder'));
    return result;
  }
  for (const message of system.errors) result.summary.errors.push({ ...fatalError(tokens, message), fatal: false });
  result.notes = missingNotes(system);

  const given = new Set(files.map((f) => resolve(f)));
  const find = (path) => (given.has(path) ? path : null);
  const earlier = before === undefined ? null : publishedFiles(before, files, find);
  const existing = [];
  for (const file of files) {
    try {
      checkFile(file, readFileSync(file, 'utf8'), { system, find, earlier }, result, existing);
      result.summary.files += 1;
    } catch (error) {
      result.summary.errors.push(fatalError(file, `the artboard was not checked: ${error.message}`));
    }
  }
  result.existing = groupExisting(existing);
  result.summary.existing.findings = existing.length;
  result.summary.total = result.findings.length;
  for (const f of result.findings) result.summary.byKind[f.kind] += 1;
  return result;
}
