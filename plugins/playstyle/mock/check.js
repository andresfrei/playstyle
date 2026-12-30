// Checks the values drawn in claude.ai Design artboards (*.dc.html), in plain pages (any other
// .html) and in their sheets against tokens.json.
import { existsSync, readFileSync, statSync } from 'node:fs';
import { resolve } from 'node:path';
import { splitNew } from '../scripts/gate-compare.js';
import { readDrawing } from './read.js';
import { declaresPiece, diskSheets, earlierPaths, isPage, lacks, publishedSheets, readPage, readPageSheet, realOf, sheetsOfPages } from './plain.js';
import { tokenize } from './html.js';
import { canvasSheets, importedDecls, isSheet } from './sheets.js';
import { readSystem, missingNotes } from './system.js';
import { APP_SCALES, CUT_REASON, customProperties, judge, judgePaint } from './rules.js';
import { showHoles } from './declarations.js';

const KINDS = ['color', 'font-size', 'font-family', 'spacing', 'radius', 'shadow'];

const counts = () => Object.fromEntries(KINDS.map((k) => [k, 0]));

// What one system raises on a file already read, each entry with its offset: the paint
// attributes one by one, a finding or a skip once for its declaration. `left` is told the kinds a
// piece is not compared in.
export function inspect(file, { decls, shared, paints, unread, position, where, piece }, system, checked = () => {}, left = () => {}) {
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
      left,
      skip: (property, value, reason) => skip(decl.offset, property, value, reason),
      // Two themes of one variable can break the same way: said once.
      finding: (kind, property, value, nearest, message) => {
        const at = position(decl.offset);
        const entry = { file, ...at, kind, property, value, nearest, message };
        findings.set(`${decl.offset} ${kind} ${value}`, { offset: decl.offset, entry });
      },
    };
    judge(decl, { system, vars, where, piece, report });
  }

  const painted = [];
  for (const paint of paints) {
    if (piece && APP_SCALES.has(paint.prop)) {
      if (system.sizes.length > 0) left(paint.prop);
      continue;
    }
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

// The variables a reading uses and nothing in it defines, made unreadable: in an earlier reading
// that lacks definitions, neither "not defined" nor a fallback may pass as there before.
function partial(drawing) {
  const all = [...drawing.decls, ...drawing.shared];
  const defined = customProperties(all);
  const used = [...all, ...drawing.paints].flatMap((d) => [...d.value.matchAll(/var\(\s*(--[^\s,)]+)/gi)].map((m) => m[1].toLowerCase()));
  const missing = [...new Set(used)].filter((name) => !defined.has(name));
  return { ...drawing, shared: [...drawing.shared, ...missing.map((prop) => ({ prop, value: 'var(--no-published-version)' }))] };
}

// What one reading raises, each entry under the key of its place.
function raise(file, drawing, system, checked, left) {
  const raised = inspect(file, drawing, system, checked, left);
  const at = (offset, entry) => ({ key: `${offset} ${entry.kind ?? entry.property} ${entry.value} ${entry.reason ?? ''}`, entry });
  return {
    findings: raised.findings.map(({ offset, entry }) => at(offset, entry)),
    skipped: raised.skipped.map(({ offset, entry }) => at(offset, entry)),
    paints: raised.paints.map((paint) => ({ key: `${paint.offset} ${paint.prop}`, entry: paint })),
  };
}

// Entries of one list against the published ones, equal by `rule`, whatever their line. The message
// of an added finding says where the equal ones are.
function split(now, was, rule) {
  const wrap = ({ key, entry }) => ({ rule: JSON.stringify(rule(entry)), message: entry.message ?? '', line: entry.line, key, entry });
  const { added, older } = splitNew(now.map(wrap), was?.map(wrap) ?? null);
  return {
    added: added.map((w) => ({ key: w.key, entry: w.entry.message ? { ...w.entry, message: w.message } : w.entry })),
    older,
  };
}

// What was cut or does not parse was not all compared, then or now: never taken as already there.
const uncompared = (s) => s.reason === CUT_REASON || s.property === '<style>' || s.property === '<sheet>';

const RULES = {
  findings: (f) => [f.kind, f.property, f.value],
  skipped: (s) => [s.property, s.value, s.reason],
  paints: (p) => [p.prop, p.shown.trim().toLowerCase(), p.reason],
};

// The mode too: a piece's view must not stand in for a screen's, which judges more.
const signature = (drawing) =>
  drawing && [drawing.piece === true, [...customProperties([...drawing.decls, ...drawing.shared])].map(([name, values]) => [name, [...values].sort()]).sort()];

// Each view of one file, { now, was }, against its own earlier reading (a sheet has one view for
// each page that brings it in), merged by place: an entry is added when it is added in any view,
// and older when it is older in all. With no `was`, everything is added.
function compare(file, views, system, checked, left) {
  const byList = () => Object.fromEntries(Object.keys(RULES).map((name) => [name, new Map()]));
  const added = byList();
  const older = byList();
  const counted = new Map();
  const seen = new Set();
  for (const { now, was } of views) {
    const same = JSON.stringify([signature(now), signature(was)]);
    if (seen.has(same)) continue;
    seen.add(same);
    const here = new Map();
    const current = raise(file, now, system, (kind, offset) => {
      const key = `${offset} ${kind}`;
      here.set(key, { kind, count: (here.get(key)?.count ?? 0) + 1 });
    }, left);
    for (const [key, value] of here) if (!(counted.get(key)?.count >= value.count)) counted.set(key, value);
    const earlier = was && raise(file, was, system);
    if (earlier) earlier.skipped = earlier.skipped.filter(({ entry }) => !uncompared(entry));
    for (const [name, rule] of Object.entries(RULES)) {
      const sides = split(current[name], earlier?.[name], rule);
      for (const { key, entry } of sides.added) added[name].set(key, entry);
      for (const { key, entry } of sides.older) older[name].set(key, entry);
    }
  }
  for (const { kind, count } of counted.values()) checked(kind, count);
  for (const name of Object.keys(RULES)) for (const key of added[name].keys()) older[name].delete(key);
  const entries = (lists) => Object.fromEntries(Object.entries(lists).map(([name, list]) => [name, [...list.values()]]));
  return { added: entries(added), older: entries(older) };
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

// The earlier reading of each view of a file: null when it has no published version, or when it
// cannot be read (said).
function published({ file, what }, views, { locate, broken }, notes) {
  const { there, why } = locate(file);
  const cannot = (why) => {
    notes.push(`${file}: not compared with its published version, so all of it is listed: ${why}`);
    return null;
  };
  if (why) return cannot(why);
  try {
    if (what === 'sheet' && broken(file)) return cannot('it does not parse');
    const source = readFileSync(there, 'utf8');
    return views.map((view) => view.was(source));
  } catch (error) {
    if (error.code !== 'ENOENT') return cannot(error.message);
    // Said for a sheet of pages: what needs it is listed too, in files that do have a version.
    if (what === 'sheet') notes.push(`${file}: no published version to compare with, so it is listed, and what needs it`);
    return null;
  }
}

// Where the published versions are read from: the before folder. For an artboard, and a sheet read
// as one, the current files stand for the rest, but not with --root. For a plain page nothing does
// (see publishedSheets).
function publishedFiles({ before, root, files }, find) {
  const locate = earlierPaths({ before, root, files });
  const stand = (path) => {
    const { there } = locate(path);
    if (there && existsSync(there)) return there;
    return root === undefined ? find(path) : null;
  };
  return { locate, find: stand, ...publishedSheets(locate) };
}

// What to check, in order: the files given, then the sheets the pages bring in. Each job reads its
// file into views: the reading of now, and was(source), which gives the earlier one. `what` names
// it in an error.
function jobsOf(files, { find, current, earlier }) {
  const pages = files.filter(isPage);
  const found = sheetsOfPages(pages, current, (page) => readFileSync(page, 'utf8'));
  // The published pages, which the published sheets are read beside. A page with no version is none.
  let was;
  const pieceBefore = new Map();
  const foundBefore = () => {
    const { sheets, version } = earlier();
    return (was ??= sheetsOfPages(pages.filter(version), sheets, (page) => {
      const source = readFileSync(version(page), 'utf8');
      pieceBefore.set(page, declaresPiece(tokenize(source).elements));
      return source;
    }));
  };
  const pagesOf = (sheets, file) => sheets.get(realOf(file))?.pages ?? [];
  const orPartial = (drawing, read, sheets) => (lacks(read, sheets) ? partial(drawing) : drawing);

  const canvas = (file) => ({
    file,
    what: 'artboard',
    draw: (source) => [
      {
        now: readDrawing(file, source, find),
        was: (then) => {
          const drawing = readDrawing(file, then, earlier().find);
          const sheets = canvasSheets(earlier().find);
          // The reading of a sheet does not say what it imports.
          const paths = drawing.paths ?? sheets.read(resolve(file)).paths;
          return orPartial(drawing, { unread: drawing.unread, paths }, sheets);
        },
      },
    ],
  });
  const page = (file) => ({
    file,
    what: 'page',
    draw: (source) => [
      {
        now: readPage(file, source, current),
        was: (then) => {
          const drawing = readPage(file, then, earlier().sheets);
          return orPartial(drawing, drawing, earlier().sheets);
        },
      },
    ],
  });
  // What an earlier page that brought the sheet in saw; for one that did not, what its sheets of
  // now held, which is not its own earlier version, so never all that defines.
  // Each with the mode it had then. With no such page it is a piece's when the page was one, or
  // only pieces brought the sheet in: what only a piece drew was never judged in size.
  const sheetBefore = (file, now) => {
    const { sheets } = earlier();
    const held = pagesOf(foundBefore(), file);
    const own = held.find((p) => p.page === now.page);
    if (!own) {
      const piece = pieceBefore.get(now.page) === true || (held.length > 0 && held.every((p) => p.piece));
      return partial(readPageSheet(file, sheets, importedDecls(now.paths, sheets), piece));
    }
    return orPartial(readPageSheet(file, sheets, [...own.decls, ...own.shared], own.piece), own, sheets);
  };
  const sheet = (file) => ({
    file,
    what: 'sheet',
    draw: () =>
      pagesOf(found, file).map((p) => ({
        now: readPageSheet(file, current, [...p.decls, ...p.shared], p.piece),
        was: () => sheetBefore(file, p),
      })),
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

function checkFile(job, { system, earlier, leftOut }, result, existing) {
  const { file, draw } = job;
  const views = draw(readFileSync(file, 'utf8'));
  const was = earlier && published(job, views, earlier, result.notes);
  const compared = views.map(({ now }, i) => ({ now, was: was?.[i] ?? null }));
  const left = (kind) => {
    leftOut.files.add(file);
    leftOut.kinds.add(kind);
  };
  const { added, older } = compare(file, compared, system, (kind, count) => (result.summary.checked[kind] += count), left);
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

export function checkArtboards({ tokens, files, before, root }) {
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
  if (root !== undefined && (before === undefined || !isFolder(root))) {
    const why = before === undefined ? '--root says where --before is compared from: give --before too' : 'the --root folder does not exist, or is not a folder';
    result.summary.errors.push(fatalError(root, why));
    return result;
  }
  if (root !== undefined && realOf(root) === realOf(before)) {
    result.summary.errors.push(fatalError(before, '--before and --root are the same folder: every file would be compared with itself'));
    return result;
  }
  const artboard = root !== undefined && files.find((f) => /\.dc\.html$/i.test(f));
  if (artboard) {
    result.summary.errors.push(fatalError(artboard, '--root compares plain pages and sheets, not artboards'));
    return result;
  }
  for (const message of system.errors) result.summary.errors.push({ ...fatalError(tokens, message), fatal: false });
  result.notes = missingNotes(system);

  const given = new Set(files.map((f) => resolve(f)));
  const find = (path) => (given.has(path) ? path : null);
  const current = diskSheets();
  let earlier = null;
  const jobs = jobsOf(files, { find, current, earlier: () => earlier });
  if (before !== undefined) earlier = publishedFiles({ before, root, files: jobs.map((j) => j.file) }, find);
  const existing = [];
  const leftOut = { files: new Set(), kinds: new Set() };
  for (const job of jobs) {
    try {
      checkFile(job, { system, earlier, leftOut }, result, existing);
      result.summary.files += 1;
    } catch (error) {
      result.summary.errors.push(fatalError(job.file, `the ${job.what} was not checked: ${error.message}`));
    }
  }
  if (leftOut.files.size > 0) {
    const kinds = KINDS.filter((k) => leftOut.kinds.has(k)).join(', ');
    result.notes.push(`not checked on a piece, whose sizes are its own: ${kinds}, in ${[...leftOut.files].join(', ')}`);
  }
  result.existing = groupExisting(existing);
  result.summary.existing.findings = existing.length;
  result.summary.total = result.findings.length;
  for (const f of result.findings) result.summary.byKind[f.kind] += 1;
  return result;
}
