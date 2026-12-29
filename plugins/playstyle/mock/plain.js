// A plain page: HTML of a repository, opened from the disk with no server, no network and no
// runtime. The sheets it links or imports are read from the disk, without being given.
import { readFileSync, realpathSync, statSync } from 'node:fs';
import { dirname, isAbsolute, join, normalize } from 'node:path';
import { readMarkup } from './read.js';
import { REMOTE, decoded, importedDecls } from './sheets.js';

export const isPage = (file) => /\.html?$/i.test(file) && !/\.dc\.html$/i.test(file);

const EMBEDS = new Set(['iframe', 'object', 'embed']);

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
// of a path: itself, or its published version. One file under two names is one `key`.
export function diskSheets(stand = (path) => path) {
  const key = (path) => realpathSync(stand(path));
  const source = (path) => readFileSync(stand(path), 'utf8');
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
  const refer = (address, from) => {
    const { path, name, reason } = target(address, from);
    if (reason) return { reason };
    const why = problem(path);
    return why ? { reason: `${name} ${why}` } : { path };
  };
  return { refer, source, key };
}

// What a page of a repository must not hold, since none of it is read.
function foreign({ name, attrs, offset, body }, { skip }) {
  const first = (...names) => names.map((n) => attrs.get(n)?.text).find((text) => text !== undefined);
  if (name === 'script') {
    if (/json/i.test(attrs.get('type')?.text ?? '')) return;
    const src = first('src', 'href', 'xlink:href');
    if (src !== undefined || body.text.trim()) skip(offset, '<script>', src ?? '', 'a script is not read, nor the styles it adds');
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
