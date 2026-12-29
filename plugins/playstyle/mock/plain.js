// A plain page: HTML of a repository, opened from the disk with no server, no network and no
// runtime. The sheets it links or imports are read from the disk, without being given.
import { createHash } from 'node:crypto';
import { readFileSync, realpathSync, statSync } from 'node:fs';
import { basename, dirname, isAbsolute, join, normalize, resolve } from 'node:path';
import { readMarkup } from './read.js';
import { customProperties } from './rules.js';
import { REMOTE, decoded, importedDecls, readSheetText } from './sheets.js';

export const isPage = (file) => /\.html?$/i.test(file) && !/\.dc\.html$/i.test(file);

const EMBEDS = new Set(['iframe', 'object', 'embed']);

export const realOf = (path) => {
  try {
    return realpathSync(path);
  } catch {
    return resolve(path);
  }
};

// Where an address written in `from` points: { path, name }, or { reason } when no file of the disk
// can be it. The path stays relative when `from` is, so that a finding names it as the pages were.
function target(address, from) {
  const url = address.trim();
  if (/^(?:https?:|\/\/)/i.test(url)) return { reason: 'a remote sheet is not read' };
  if (REMOTE.test(url)) return { reason: `a sheet at a ${url.slice(0, url.indexOf(':'))}: address is not read` };
  const name = decoded(url.split(/[?#]/)[0]);
  if (name === '') return { reason: 'a sheet with no address is not read' };
  if (!/\.css$/i.test(name)) return { reason: `${name} is not a .css file, so it is not read` };
  return { name, path: isAbsolute(name) ? normalize(name) : join(dirname(from), name) };
}

// The sheets of the disk, in the shape sheets.js asks for. `stand` gives the file read in the place
// of a path: itself, or its published version. One file under two names is one `key`. Each sheet is
// read and parsed once, however many pages bring it in.
export function diskSheets(stand = (path) => path) {
  const sources = new Map();
  const parsed = new Map();
  const source = (path) => {
    if (!sources.has(path)) sources.set(path, readFileSync(stand(path), 'utf8'));
    return sources.get(path);
  };
  const problem = (path) => {
    try {
      const stat = statSync(stand(path));
      if (stat.isDirectory()) return 'is a folder, not a sheet';
      if (!stat.isFile()) return 'is not a file';
      source(path);
      return null;
    } catch (error) {
      return error.code === 'ENOENT' || error.code === 'ENOTDIR' ? 'does not exist on the disk' : `cannot be read: ${error.code}`;
    }
  };
  const sheets = {
    key: (path) => realpathSync(stand(path)),
    refer: (address, from) => {
      const { path, name, reason } = target(address, from);
      if (reason) return { reason };
      const why = problem(path);
      return why ? { reason: `${name} ${why}` } : { path };
    },
    read: (path) => {
      if (!parsed.has(path)) parsed.set(path, readSheetText(path, source(path), sheets));
      return parsed.get(path);
    },
  };
  return sheets;
}

// The published sheets. A sheet with no version in `before`, whose name two files have, or whose
// version does not parse, takes no part: the current file must not stand in for it, or what the change adds would pass as old. Its
// variables are defined as unreadable, so that not even a fallback of a var() answers for them.
export function publishedSheets(before, twice, current) {
  const there = (path) => join(before, basename(path));
  const version = (path) => (!twice.has(basename(path)) && statSync(there(path), { throwIfNoEntry: false })?.isFile() ? there(path) : null);
  const published = diskSheets((path) => version(path) ?? path);
  const unknown = (path) => {
    const now = current.read(path);
    const decls = [...now.decls, ...importedDecls(now.paths, current)]
      .filter((d) => d.prop.startsWith('--'))
      .map((d) => ({ ...d, value: 'var(--no-published-version)' }));
    return { decls, unread: [], paths: [], position: now.position };
  };
  const broken = (path) => version(path) !== null && published.read(path).unread.some((u) => u.property === '<sheet>');
  const sheets = { ...published, read: (path) => (version(path) && !broken(path) ? published.read(path) : unknown(path)) };
  return { sheets, version, broken };
}

// The start of a script, for the eye, and a mark of all of it, so that a changed one is another.
function told(code) {
  const text = code.trim().replace(/\s+/g, ' ');
  const mark = createHash('sha256').update(code.trim()).digest('hex').slice(0, 8);
  return `${text.slice(0, 80)} [${mark}]`;
}

// What a page of a repository must not hold, since none of it is read.
function foreign({ name, attrs, offset, body }, { skip }) {
  const first = (...names) => names.map((n) => attrs.get(n)?.text).find((text) => text !== undefined);
  const script = 'a script is not read, nor the styles it adds';
  for (const [attr, piece] of attrs) {
    if (/^on[a-z]+$/.test(attr) && piece.text.trim()) skip(piece.at(0), attr, told(piece.text), script);
  }
  if (name === 'script') {
    if (/json/i.test(attrs.get('type')?.text ?? '')) return;
    const src = first('src', 'href', 'xlink:href');
    if (src !== undefined) skip(offset, '<script>', src, script);
    else if (body.text.trim()) skip(offset, '<script>', told(body.text), script);
  } else if (EMBEDS.has(name)) {
    skip(offset, `<${name}>`, first('src', 'data') ?? '', 'what is inside an embedded page or object is not read');
  }
}

// The shape of readArtboard. {{ }}, style-* and the runtime's elements mean nothing here.
export function readPage(file, source, sheets) {
  let refer = sheets.refer;
  const read = readMarkup(file, source, {
    text: (raw) => raw,
    isStyle: (attr) => attr === 'style',
    refer: (address, from) => refer(address, from),
    // <base href> moves every address of the page: following them from the file would read others.
    opening: (elements, skip) => {
      const base = elements.find((e) => e.name === 'base' && e.attrs.has('href'));
      if (!base) return;
      skip(base.offset, '<base>', base.attrs.get('href').text, '<base href> changes where addresses resolve, and is not supported');
      refer = () => ({ reason: 'not read: the page has a <base href>' });
    },
    other: foreign,
  });
  return { ...read, shared: importedDecls(read.paths, sheets), where: 'page' };
}

// The sheets the pages bring in, through imports too: real path -> { path, the one first naming it,
// pages: what was read of each page that brings it }. A browser puts a page and all of its sheets
// in one document. `source` gives a page's content; what fails to be read here fails again, and is
// said, when its file is checked.
export function sheetsOfPages(pages, sheets, source) {
  const found = new Map();
  for (const page of pages) {
    let read;
    try {
      read = readPage(page, source(page), sheets);
    } catch {
      continue;
    }
    const queue = [...read.paths];
    const brought = new Set();
    for (const path of queue) {
      const real = realOf(path);
      if (brought.has(real)) continue;
      brought.add(real);
      if (!found.has(real)) found.set(real, { path, pages: [] });
      found.get(real).pages.push(read);
      try {
        queue.push(...sheets.read(path).paths);
      } catch {
        // Said by the check of the sheet.
      }
    }
  }
  return found;
}

// A sheet as each page that brings it sees it, with the page's own declarations and its sheets:
// what one page defines does not stand in for another. Pages that give the variables the same
// values see the same, so one of them speaks for all. With no page, its own imports are all it has.
export function readPageSheet(path, sheets, pages) {
  const { decls, unread, paths, position } = sheets.read(path);
  const beside = pages.length > 0 ? pages.map((p) => [...p.decls, ...p.shared]) : [importedDecls(paths, sheets)];
  const seen = new Map();
  for (const shared of beside) {
    const vars = customProperties([...decls, ...shared]);
    const same = JSON.stringify([...vars].map(([name, values]) => [name, [...values].sort()]).sort());
    if (!seen.has(same)) seen.set(same, { decls, shared, paints: [], unread, position, where: 'sheet, nor by a page that brings it in' });
  }
  return [...seen.values()];
}
