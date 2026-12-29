// CSS of a <style> and of the sheets, and which sheets they bring in. Where a sheet is looked for
// is given by the caller, as `sheets`: { refer(address, from), source(path), key(path) }.
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { buildCssModel } from '../checker/static/lib/css-model.js';
import { loadPostcss } from '../lib/deps.js';
import { positions, piece } from './html.js';
import { showHoles } from './declarations.js';

const postcss = await loadPostcss();

const FONTS = /^(?:https?:)?\/\/fonts\.(?:googleapis|gstatic)\.com\//i;
export const REMOTE = /^(?:[a-z][a-z0-9+.-]+:|\/\/)/i;

export const isSheet = (file) => /\.css$/i.test(file);

export const decoded = (text) => {
  try {
    return decodeURIComponent(text);
  } catch {
    return text;
  }
};

// What an address written in `from` brings into an artboard: { path } of a sheet to read, { reason } when it is
// not read, or null for Google Fonts. `find` gives the file that stands for a path, or null.
export function sheetRef(address, from, find) {
  if (FONTS.test(address)) return null;
  if (REMOTE.test(address)) return { reason: 'a remote sheet is not read' };
  const name = decoded(address.split(/[?#]/)[0]);
  if (name === '') return { reason: 'a sheet with no address is not read' };
  const path = resolve(dirname(from), name);
  if (find(path) !== null) return { path };
  return { reason: `${showHoles(name)} is not among the files given: pass that file too` };
}

// An artboard reads only the sheets given with it, which `find` says.
export const canvasSheets = (find) => ({
  refer: (address, from) => sheetRef(address, from, find),
  source: (path) => readFileSync(find(path), 'utf8'),
  key: (path) => path,
});

const importAddress = (params) => /^(?:url\(\s*)?(?:"([^"]*)"|'([^']*)'|([^\s)"']*))/i.exec(params).slice(1).find((g) => g !== undefined) ?? '';

// The declarations of one piece of CSS, what of it cannot be read, and the sheets it imports.
export function readCss(file, body, { from, refer, label }) {
  const decls = [];
  const unread = [];
  const paths = [];
  const local = positions(body.text);
  const at = (line, column) => body.at(local.lineStart(line) + column - 1);
  const skip = (offset, property, value, reason) => unread.push({ offset, property, value, reason });
  try {
    for (const block of buildCssModel(file, body.text).blocks) {
      for (const d of block.decls) decls.push({ prop: d.prop, value: d.value, offset: at(d.line, d.column) });
    }
    // What the model has no block for: an import, and declarations straight inside an at-rule.
    const root = postcss.parse(body.text, { from: file });
    root.walkAtRules('import', (rule) => {
      const ref = refer(importAddress(rule.params), from);
      if (ref?.path) paths.push(ref.path);
      else if (ref) skip(at(rule.source.start.line, rule.source.start.column), '@import', rule.params, ref.reason);
    });
    root.walkDecls((d) => {
      for (let p = d.parent; p.type !== 'root'; p = p.parent) {
        if (p.type === 'rule' || /keyframes$|^font-face$/.test(p.name)) return;
      }
      const where = d.parent.type === 'root' ? 'outside any rule' : `straight inside @${d.parent.name}`;
      skip(at(d.source.start.line, d.source.start.column), d.prop, d.value, `a declaration ${where} is not read`);
    });
  } catch (error) {
    if (error.name !== 'CssSyntaxError') throw error;
    skip(at(error.line ?? 1, error.column ?? 1), label, '', `the ${label === '<style>' ? label : 'sheet'} does not parse, none of it is checked: ${error.reason}`);
  }
  return { decls, unread, paths };
}

function readSheetText(path, source, sheets) {
  return readCss(path, piece(source, 0), { from: path, refer: sheets.refer, label: '<sheet>' });
}

// The declarations of the sheets at `paths` and of all they import. One that cannot be read gives
// none, so what needs it stays unresolved; the file itself is reported when it is checked.
export function importedDecls(paths, sheets) {
  const seen = new Set();
  const queue = [...paths];
  const decls = [];
  for (const path of queue) {
    let sheet;
    try {
      const key = sheets.key(path);
      if (seen.has(key)) continue;
      seen.add(key);
      sheet = readSheetText(path, sheets.source(path), sheets);
    } catch {
      continue;
    }
    decls.push(...sheet.decls);
    queue.push(...sheet.paths);
  }
  return decls;
}

// A sheet checked as a file of its own, with the shape of a page read; `paths` are its imports.
// `beside` are the sheets that share a document with it, whose variables it sees too: given for a
// sheet that pages bring in, so that what is said undefined is looked for there as well.
export function readSheetFrom(path, source, sheets, beside) {
  const { decls, unread, paths } = readSheetText(path, source, sheets);
  const shared = importedDecls([...paths, ...(beside ?? [])], sheets);
  const where = beside ? 'sheet, nor in those its pages bring in' : 'sheet';
  return { decls, shared, paints: [], unread, paths, position: positions(source), where };
}

// A sheet of an artboard's canvas.
export const readSheet = (file, source, find) => readSheetFrom(resolve(file), source, canvasSheets(find));
