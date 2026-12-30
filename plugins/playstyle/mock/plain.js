// A plain page: HTML of a repository, opened from the disk with no server, no network and no
// runtime. The sheets it links or imports are read from the disk, without being given.
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, realpathSync, statSync } from 'node:fs';
import { basename, dirname, isAbsolute, join, normalize, relative, resolve, sep } from 'node:path';
import { readMarkup } from './read.js';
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

// The real path, also of what is not on the disk: its folders are followed as far as they exist.
const settled = (path) => {
  try {
    return realpathSync(path);
  } catch {
    const up = dirname(path);
    return up === path ? path : join(settled(up), basename(path));
  }
};

// `path` relative to `folder`, or null when it is not in it.
const within = (folder, path) => {
  const rest = relative(folder, path);
  return rest === '..' || rest.startsWith(`..${sep}`) || isAbsolute(rest) ? null : rest;
};

// The names of `path` below the first folder on its way that is `top`, links under it kept as
// written; null when no folder on the way is `top`.
const namedBelow = (top, path) => {
  const names = [];
  let found = null;
  for (let at = resolve(path); dirname(at) !== at; ) {
    names.unshift(basename(at));
    at = dirname(at);
    if (settled(at) === top) found = names.join(sep);
  }
  return found;
};

// Where the earlier version of a file is looked for: path -> { there, why }, `why` saying that it
// cannot be known. Without `root` it is under its base name, which two of `files` cannot share.
// With `root` it is at the same path in `before` as in `root`, and there is no `there` for a file
// that is not in `root`, nor for one that a symbolic link leads elsewhere in `before`.
export function earlierPaths({ before, root, files }) {
  if (root === undefined) {
    const names = files.map((f) => basename(f));
    const twice = new Set(names.filter((n, i) => names.indexOf(n) !== i));
    return (path) => {
      const name = basename(path);
      return { there: join(before, name), why: twice.has(name) ? `more than one file given is named ${name}` : null };
    };
  }
  const top = settled(resolve(root));
  const old = settled(resolve(before));
  return (path) => {
    const now = within(top, settled(resolve(path)));
    if (now === null) return { why: 'it is not inside the --root folder' };
    const there = join(before, namedBelow(top, path) ?? now);
    if (existsSync(there) && within(old, settled(resolve(there))) !== now) {
      return { why: 'a symbolic link does not lead to the same place in the earlier version' };
    }
    return { there };
  };
}

// The published sheets. A sheet with no version that `locate` can give, or whose version does not
// parse, takes no part: the current file must not stand in for it, or what the change adds would
// pass as old.
export function publishedSheets(locate) {
  const version = (path) => {
    const { there, why } = locate(path);
    return !why && statSync(there, { throwIfNoEntry: false })?.isFile() ? there : null;
  };
  const published = diskSheets((path) => version(path) ?? path);
  const unknown = { decls: [], unread: [], paths: [], unknown: true };
  const broken = (path) => version(path) !== null && published.read(path).unread.some((u) => u.property === '<sheet>');
  const sheets = { ...published, read: (path) => (version(path) && !broken(path) ? published.read(path) : unknown) };
  return { sheets, version, broken };
}

// What in `unread` says that definitions of variables may be missing: null is HTML not read.
const HIDES = new Set([null, '<base>', '<link>', '@import', '<style>', '<sheet>']);

// Whether a reading lacks some of what defines its variables: of its own, or of a sheet it brings in.
export function lacks({ unread, paths }, sheets) {
  const hides = (read) => read.unknown === true || read.unread.some((u) => HIDES.has(u.property));
  if (hides({ unread })) return true;
  const queue = [...paths];
  const seen = new Set();
  for (const path of queue) {
    try {
      const key = sheets.key(path);
      if (seen.has(key)) continue;
      seen.add(key);
      const read = sheets.read(path);
      if (hides(read)) return true;
      queue.push(...read.paths);
    } catch {
      return true;
    }
  }
  return false;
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

// Whether the page declares the mode `piece`, read as ps.pageMode of the rendered checker does.
export function declaresPiece(elements) {
  const live = elements.filter((e) => !e.inert);
  const meta = live.find((e) => e.name === 'meta' && e.attrs.get('name')?.text === 'playstyle-mode');
  const data = (tag) => live.find((e) => e.name === tag && e.attrs.has('data-mode'))?.attrs.get('data-mode').text;
  return (meta?.attrs.get('content')?.text || data('html') || data('body')) === 'piece';
}

// The shape of readArtboard. {{ }}, style-* and the runtime's elements mean nothing here.
export function readPage(file, source, sheets) {
  let refer = sheets.refer;
  let piece = false;
  const read = readMarkup(file, source, {
    text: (raw) => raw,
    isStyle: (attr) => attr === 'style',
    refer: (address, from) => refer(address, from),
    // <base href> moves every address of the page: following them from the file would read others.
    opening: (elements, skip) => {
      piece = declaresPiece(elements);
      const base = elements.find((e) => e.name === 'base' && e.attrs.has('href'));
      if (!base) return;
      skip(base.offset, '<base>', base.attrs.get('href').text, '<base href> changes where addresses resolve, and is not supported');
      refer = () => ({ reason: 'not read: the page has a <base href>' });
    },
    other: foreign,
  });
  return { ...read, shared: importedDecls(read.paths, sheets), where: 'page', page: file, piece };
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

// A sheet as one page sees it: `shared` holds that page's own declarations and those of its sheets,
// `piece` its mode.
export function readPageSheet(path, sheets, shared, piece) {
  const { decls, unread, position } = sheets.read(path);
  return { decls, shared, paints: [], unread, position, where: 'sheet, nor by a page that brings it in', piece };
}
