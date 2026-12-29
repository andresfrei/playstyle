// Checks the values drawn in claude.ai Design artboards (*.dc.html), in plain pages (any other
// .html) and in their sheets against tokens.json.
import { existsSync, readFileSync, statSync } from 'node:fs';
import { basename, join, resolve } from 'node:path';
import { splitNew } from '../scripts/gate-compare.js';
import { readDrawing } from './read.js';
import { diskSheets, isPage, publishedSheets, readPage, readPageSheet, realOf, sheetsOfPages } from './plain.js';
import { isSheet } from './sheets.js';
import { readSystem, missingNotes } from './system.js';
import { CUT_REASON, customProperties, judge, judgePaint } from './rules.js';
import { showHoles } from './declarations.js';

const KINDS = ['color', 'font-size', 'font-family', 'spacing', 'radius', 'shadow'];

const counts = () => Object.fromEntries(KINDS.map((k) => [k, 0]));

// What one system raises on a file already read, each entry with its offset: the paint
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
      checked: (kind) => checked(kind, decl.offset),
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

// What one file raises, with the entries only. A sheet of pages is read once for each page: what
// two of them raise at one place is one entry, and a value is counted as checked once.
function raise(file, drawings, system, checked = () => {}) {
  const findings = new Map();
  const skipped = new Map();
  const compared = new Map();
  const paints = [];
  for (const drawing of drawings) {
    const here = new Map();
    const raised = inspect(file, drawing, system, (kind, offset) => {
      const key = `${offset} ${kind}`;
      here.set(key, { kind, count: (here.get(key)?.count ?? 0) + 1 });
    });
    for (const [key, value] of here) if (!(compared.get(key)?.count >= value.count)) compared.set(key, value);
    for (const { offset, entry } of raised.findings) findings.set(`${offset} ${entry.kind} ${entry.value}`, entry);
    for (const { offset, entry } of raised.skipped) skipped.set(`${offset} ${entry.property} ${entry.value} ${entry.reason}`, entry);
    // Only a page or an artboard paints, and each is read once.
    paints.push(...raised.paints);
  }
  for (const { kind, count } of compared.values()) checked(kind, count);
  return { findings: [...findings.values()], skipped: [...skipped.values()], paints };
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
    // What was cut was not all compared, then or now: it is never taken as already there.
    skipped: split(now.skipped, was?.skipped.filter((s) => s.reason !== CUT_REASON), (s) => [s.property, s.value, s.reason]),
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
function published({ file, what, drawBefore }, system, { before, twice, broken }, notes) {
  const name = basename(file);
  const cannot = (why) => {
    notes.push(`${file}: not compared with its published version, so all of it is listed: ${why}`);
    return null;
  };
  if (twice.has(name)) return cannot(`more than one file given is named ${name}`);
  try {
    if (what === 'sheet' && broken(file)) return cannot('it does not parse');
    return raise(file, drawBefore(readFileSync(join(before, name), 'utf8')), system);
  } catch (error) {
    if (error.code !== 'ENOENT') return cannot(error.message);
    // Said for a sheet of pages: what needs it is listed too, in files that do have a version.
    if (what === 'sheet') notes.push(`${file}: no published version to compare with, so it is listed, and what needs it`);
    return null;
  }
}

// Where the published versions are read from: the before folder. For an artboard, the current files
// stand for the rest; for a plain page nothing does (see publishedSheets).
function publishedFiles(before, files, find, current) {
  const names = files.map((f) => basename(f));
  const twice = new Set(names.filter((n, i) => names.indexOf(n) !== i));
  const there = (path) => join(before, basename(path));
  return {
    before,
    twice,
    find: (path) => (existsSync(there(path)) ? there(path) : find(path)),
    ...publishedSheets(before, twice, current),
  };
}

// What to check, in order: the files given, then the sheets the pages bring in. Each job reads its
// file now (draw) and as published (drawBefore), as the list of its readings; `what` names it in an
// error.
function jobsOf(files, { find, current, earlier }) {
  const pages = files.filter(isPage);
  const found = sheetsOfPages(pages, current, (page) => readFileSync(page, 'utf8'));
  // The published pages, which the published sheets are read beside. A page with no version is none.
  let was;
  const foundBefore = () => {
    const { sheets, version } = earlier();
    return (was ??= sheetsOfPages(pages.filter(version), sheets, (page) => readFileSync(version(page), 'utf8')));
  };
  const pagesOf = (sheets, file) => sheets.get(realOf(file))?.pages ?? [];

  const canvas = (file) => ({
    file,
    what: 'artboard',
    draw: (source) => [readDrawing(file, source, find)],
    drawBefore: (source) => [readDrawing(file, source, earlier().find)],
  });
  const page = (file) => ({
    file,
    what: 'page',
    draw: (source) => [readPage(file, source, current)],
    drawBefore: (source) => [readPage(file, source, earlier().sheets)],
  });
  const sheet = (file) => ({
    file,
    what: 'sheet',
    draw: () => readPageSheet(file, current, pagesOf(found, file)),
    drawBefore: () => readPageSheet(file, earlier().sheets, pagesOf(foundBefore(), file)),
  });

  const jobs = [];
  const taken = new Set();
  for (const file of files) {
    if (isPage(file)) jobs.push(page(file));
    else if (isSheet(file) && found.has(realOf(file))) {
      // A sheet of a page is checked once, however it is named, and as the pages read it.
      if (!taken.has(realOf(file))) jobs.push(sheet(file));
      taken.add(realOf(file));
    } else jobs.push(canvas(file));
  }
  for (const [real, { path }] of found) {
    if (!taken.has(real)) jobs.push(sheet(path));
  }
  return jobs;
}

function checkFile(job, { system, earlier }, result, existing) {
  const { file, draw } = job;
  const drawings = draw(readFileSync(file, 'utf8'));
  const now = raise(file, drawings, system, (kind, count) => (result.summary.checked[kind] += count));
  const was = earlier && published(job, system, earlier, result.notes);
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
  const current = diskSheets();
  let earlier = null;
  const jobs = jobsOf(files, { find, current, earlier: () => earlier });
  if (before !== undefined) earlier = publishedFiles(before, jobs.map((j) => j.file), find, current);
  const existing = [];
  for (const job of jobs) {
    try {
      checkFile(job, { system, earlier }, result, existing);
      result.summary.files += 1;
    } catch (error) {
      result.summary.errors.push(fatalError(job.file, `the ${job.what} was not checked: ${error.message}`));
    }
  }
  result.existing = groupExisting(existing);
  result.summary.existing.findings = existing.length;
  result.summary.total = result.findings.length;
  for (const f of result.findings) result.summary.byKind[f.kind] += 1;
  return result;
}
