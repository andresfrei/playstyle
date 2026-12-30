// Reads a design folder: the tokens, the drawings and the assets. Everything comes back sorted
// by name, with paths relative to the folder. What cannot be read is a warning, and a symbolic
// link that leaves the folder is not followed.
import { lstatSync, readdirSync, readFileSync, realpathSync, statSync } from 'node:fs';
import { join, sep } from 'node:path';
import { parseSize } from '../scripts/render-file.js';

const ASSET = /\.(svg|png|jpe?g|webp)$/i;
const GROUPS = ['screens', 'pages', 'pieces'];

// Without the extension, so `default.html` comes before `default-dark.html`.
const stem = (name) => name.replace(/\.[^.]*$/, '');
const order = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
const byName = (a, b) => order(stem(a), stem(b)) || order(a, b);

export function openFolder(folder) {
  const root = realpathSync(folder);
  const warnings = [];
  const warn = (rel, text) => warnings.push(`${rel}: ${text}`);

  // What `rel` is, or null with no entry there. `error` says why it is not to be read.
  function look(rel) {
    const path = join(root, rel);
    try {
      lstatSync(path);
    } catch (error) {
      return error.code === 'ENOENT' ? null : { error: `cannot be read (${error.code})` };
    }
    try {
      const real = realpathSync(path);
      const inside = real === root || real.startsWith(root.endsWith(sep) ? root : root + sep);
      if (!inside) return { error: 'a symbolic link that leaves the design folder; not read' };
      const stats = statSync(real);
      return { real, isFile: stats.isFile(), isDir: stats.isDirectory() };
    } catch (error) {
      return { error: `cannot be read (${error.code})` };
    }
  }

  // The text of a file, or null when it is not there. Throws when it is there and not readable.
  function text(rel) {
    const found = look(rel);
    if (!found) return null;
    if (found.error) throw new Error(found.error);
    if (!found.isFile) throw new Error('is not a file');
    return readFileSync(found.real, 'utf8');
  }

  function textOrWarn(rel) {
    try {
      return text(rel);
    } catch (error) {
      warn(rel, error.code ? `cannot be read (${error.code})` : error.message);
      return null;
    }
  }

  // The entries of a folder, without the hidden ones.
  function list(rel) {
    const found = look(rel);
    if (!found) return [];
    if (found.error) {
      warn(rel, found.error);
      return [];
    }
    let names;
    try {
      names = readdirSync(found.real);
    } catch (error) {
      warn(rel, `cannot be read (${error.code})`);
      return [];
    }
    const out = [];
    for (const name of names.filter((n) => !n.startsWith('.')).sort(byName)) {
      const child = `${rel}/${name}`;
      const entry = look(child);
      if (!entry) continue;
      if (entry.error) warn(child, entry.error);
      else out.push({ name, rel: child, ...entry });
    }
    return out;
  }

  const isFolder = (rel) => look(rel)?.isDir === true;

  // Why `rel` is not a file of the folder that the CSS can declare, or null when it is.
  function fileProblem(rel) {
    const found = look(rel);
    if (!found) return 'the file is not there';
    if (found.error) return found.error;
    return found.isFile ? null : 'the path is not a file';
  }

  return { root, list, text, textOrWarn, isFolder, fileProblem, warn, warnings };
}

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: '\u00a0' };

function decode(value) {
  return value.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (whole, body) => {
    if (body[0] !== '#') return ENTITIES[body.toLowerCase()] ?? whole;
    const code = body[1] === 'x' || body[1] === 'X' ? parseInt(body.slice(2), 16) : Number(body.slice(1));
    return code <= 0x10ffff ? String.fromCodePoint(code) : whole;
  });
}

// A commented-out title or meta is not the drawing's.
function uncommented(html) {
  let out = '';
  let from = 0;
  for (;;) {
    const start = html.indexOf('<!--', from);
    if (start === -1) return out + html.slice(from);
    out += html.slice(from, start);
    const end = html.indexOf('-->', start + 4);
    if (end === -1) return out;
    from = end + 3;
  }
}

function titleOf(html) {
  const found = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(html);
  const title = found ? decode(found[1]).replace(/\s+/g, ' ').trim() : '';
  return title || null;
}

// The content of the `playstyle:size` meta, or null when there is none.
function sizeOf(html) {
  for (const [tag] of html.matchAll(/<meta\b(?:"[^"]*"|'[^']*'|[^'">])*>/gi)) {
    const attributes = new Map();
    for (const [, name, double, single, bare] of tag.matchAll(/([^\s"'<>/=]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+))/g)) {
      attributes.set(name.toLowerCase(), decode(double ?? single ?? bare));
    }
    if (attributes.get('name')?.toLowerCase() === 'playstyle:size') return attributes.get('content') ?? '';
  }
  return null;
}

function drawing(folder, entry) {
  const content = folder.textOrWarn(entry.rel);
  if (content === null) return null;
  const html = uncommented(content);
  const asked = sizeOf(html);
  let size = null;
  // The size as the drawing says it: what is for paper is known by its mm, not by its px.
  let measure = null;
  if (asked !== null) {
    try {
      const { px, value, unit } = parseSize(asked.trim());
      size = px;
      if (unit !== 'px') measure = `${value.width} x ${value.height} ${unit}`;
    } catch {
      folder.warn(entry.rel, `the playstyle:size \`${asked}\` is not <W>x<H>[px|mm|in]; the default size is used`);
    }
  }
  return { rel: entry.rel, file: entry.name, title: titleOf(html) ?? entry.name, size, measure };
}

function drawingsIn(folder, rel, entries) {
  const out = entries
    .filter((e) => e.isFile && /\.html$/i.test(e.name))
    .map((e) => drawing(folder, e))
    .filter(Boolean);
  if (out.length === 0) folder.warn(rel, 'a drawing folder with no HTML');
  return out;
}

// The lines that a reader of the Markdown sees: none of a code fence or an HTML comment.
function shownLines(content) {
  const out = [];
  let fence = null;
  let comment = false;
  for (const line of content.split(/\r?\n/)) {
    if (!comment) {
      const mark = /^\s*(`{3,}|~{3,})/.exec(line)?.[1];
      if (fence) {
        if (mark?.startsWith(fence) && line.trim() === mark) fence = null;
        continue;
      }
      if (mark) {
        fence = mark;
        out.push('');
        continue;
      }
    }
    let rest = line;
    let kept = '';
    while (rest) {
      if (comment) {
        const end = rest.indexOf('-->');
        if (end === -1) break;
        rest = rest.slice(end + 3);
        comment = false;
        continue;
      }
      // A `<!--` inside a code span opens no comment.
      const found = /(`+)[\s\S]*?\1|<!--/.exec(rest);
      if (!found) {
        kept += rest;
        break;
      }
      comment = found[0] === '<!--';
      kept += rest.slice(0, comment ? found.index : found.index + found[0].length);
      rest = rest.slice(found.index + found[0].length);
    }
    // A commented row does not end its table, so it leaves no blank line behind.
    if (kept.trim() || (!comment && !line.trim())) out.push(kept);
  }
  return out;
}

const cellsOf = (line) =>
  line
    .trim()
    .replace(/^\|/, '')
    .replace(/(?<!\\)\|$/, '')
    .split(/(?<!\\)\|/)
    .map((cell) => cell.replace(/\\\|/g, '|').trim());

const DELIMITER = /^\s*\|?\s*:?-+:?\s*(\|\s*:?-+:?\s*)*\|?\s*$/;

// The file names a cell holds: in backticks or as the target of a link, else the text itself.
function namesIn(cell) {
  const marked = [...cell.matchAll(/\[(?:[^\]]*)\]\(<?([^)>]*)>?\)|`([^`]+)`/g)].map((m) => m[1] ?? m[2]);
  return (marked.length ? marked : cell.split(/,| and /)).map((name) => name.trim().replace(/^\.\//, ''));
}

// The rows of every table with the columns File and Picture, or null with no such table.
function pictureRows(content) {
  const lines = shownLines(content);
  let rows = null;
  for (let i = 0; i + 1 < lines.length; i++) {
    if (!lines[i].includes('|') || !lines[i + 1].includes('|') || !DELIMITER.test(lines[i + 1])) continue;
    const head = cellsOf(lines[i]).map((name) => name.toLowerCase());
    const [file, picture, size] = ['file', 'picture', 'size'].map((name) => head.indexOf(name));
    let end = i + 2;
    while (end < lines.length && lines[end].includes('|')) end++;
    if (file !== -1 && picture !== -1) {
      rows ??= [];
      for (const cells of lines.slice(i + 2, end).map(cellsOf)) {
        const shown = cells[picture] ?? '';
        rows.push({
          file: namesIn(cells[file] ?? '')[0],
          pictures: /^not approved/i.test(shown) ? [] : namesIn(shown).filter((n) => /\.(png|pdf)$/i.test(n)),
          size: (cells[size] ?? '').replace(/`/g, ''),
          // The first column says what the row is: the state or the format.
          name: file === 0 ? '' : cells[0].replace(/`/g, ''),
        });
      }
    }
    i = end - 1;
  }
  return rows;
}

// What the table of an approved README leaves out: a drawing by its title, or one size of it, or
// one state of those that share a file and a size.
function unapproved(drawings, rows) {
  return drawings.flatMap((drawing) => {
    const own = rows.filter((row) => row.file === drawing.file);
    const approved = own.filter((row) => row.pictures.length);
    if (approved.length === 0) return [drawing.title];
    const sizes = new Set(approved.map((row) => row.size));
    const left = own
      .filter((row) => !row.pictures.length)
      .map((row) => (row.size && !sizes.has(row.size) ? row.size : row.name))
      .filter(Boolean);
    return [...new Set(left)].map((which) => `${drawing.title} (${which})`);
  });
}

// The first `# ` heading and the first `Status:` line, outside code fences, and the picture rows.
function readme(folder, entry) {
  const content = entry && folder.textOrWarn(entry.rel);
  if (content === null || content === undefined) return { title: null, status: null, rows: null };
  let title = null;
  let status = null;
  let fenced = false;
  const text = content.replace(/^\uFEFF/, '');
  for (const line of text.split(/\r?\n/)) {
    if (/^\s*(```|~~~)/.test(line)) fenced = !fenced;
    if (fenced) continue;
    if (title === null && line.startsWith('# ')) title = line.slice(2).trim() || null;
    if (status === null && line.startsWith('Status:')) status = line.slice('Status:'.length).trim() || null;
  }
  if (status === null) folder.warn(entry.rel, 'no `Status:` line');
  return { title, status, rows: pictureRows(text) };
}

export function readComponents(folder) {
  // `list` gives nothing both for an absent folder and for an empty one.
  if (!folder.isFolder('components')) return folder.list('components');
  return drawingsIn(folder, 'components', folder.list('components'));
}

// The folders of screens, pages or pieces:
// { kind, folders: [{ title, status, drawings, pictures, unapproved }] }.
export function readGroups(folder) {
  return GROUPS.map((kind) => ({
    kind,
    folders: folder
      .list(kind)
      .filter((e) => e.isDir)
      .map((dir) => {
        const entries = folder.list(dir.rel);
        const { title, status, rows } = readme(folder, entries.find((e) => e.isFile && e.name === 'README.md'));
        // The default state and its variants go first: the others are read against it.
        const isDefault = (d) => /^default(-|$)/.test(stem(d.file));
        const drawings = drawingsIn(folder, dir.rel, entries).sort((a, b) => isDefault(b) - isDefault(a));
        const approved = status?.startsWith('Approved') ?? false;
        const pictures = approved ? entries.filter((e) => e.isFile && /\.(png|pdf)$/i.test(e.name)) : [];
        if (approved && drawings.length) {
          const rel = `${dir.rel}/README.md`;
          if (!rows) folder.warn(rel, 'approved, with no table that says the picture of each drawing');
          const there = new Set(pictures.map((p) => p.name));
          for (const name of (rows ?? []).flatMap((row) => row.pictures)) {
            if (!there.has(name)) folder.warn(rel, `the picture \`${name}\` is not in the folder`);
          }
        }
        return {
          title: title ?? dir.name,
          status,
          drawings,
          pictures: pictures.map(({ name, rel }) => ({ name, rel })),
          unapproved: approved && rows ? unapproved(drawings, rows) : [],
        };
      })
      .filter((f) => f.drawings.length > 0),
  }));
}

export function readAssets(folder) {
  const out = [];
  const visit = (rel, seen) => {
    for (const entry of folder.list(rel)) {
      if (entry.isFile && ASSET.test(entry.name)) out.push({ rel: entry.rel });
      // A link back to a folder above would not end.
      else if (entry.isDir && !seen.has(entry.real)) visit(entry.rel, new Set(seen).add(entry.real));
    }
  };
  visit('assets', new Set([folder.root]));
  return out;
}
