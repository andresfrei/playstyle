// Serves one downloaded artifact on 127.0.0.1, the way its artboards ask for it on claude.ai:
// `support.js` next to any artboard is the canvas's runtime, and `/_blob/<id>` is an uploaded
// file, saved with or without its extension. The artboards' script is not ours, so nothing
// outside the folder is ever served.
import { closeSync, openSync, readFileSync, readSync, readdirSync, realpathSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { extname, join, sep } from 'node:path';

export const RUNTIME = join('artifact-type', 'dc-runtime.js');

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.avif': 'image/avif',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.otf': 'font/otf',
  '.mp4': 'video/mp4',
};

// Where the doctype that opens at `at` ends, or -1. Its `[ ]` block of declarations, as
// Illustrator writes, holds `>` of its own, as do the values in quotes.
function doctypeEnd(text, at) {
  let block = false;
  for (let i = at + 9; i < text.length; i++) {
    const char = text[i];
    if (char === '"' || char === "'") i = text.indexOf(char, i + 1);
    else if (block && text.startsWith('<!--', i)) i = text.indexOf('-->', i + 4);
    else if (char === '[') block = true;
    else if (char === ']') block = false;
    else if (char === '>' && !block) return i + 1;
    if (i === -1) return -1;
  }
  return -1;
}

// Whether `text` opens as an SVG: after a declaration, comments and a doctype comes `<svg`. Read
// once from the start, since a pattern that repeats the comments takes forever on many of them.
export function isSvg(text) {
  const blank = /\s*/y;
  let at = text.startsWith('\uFEFF') ? 1 : 0;
  let declared = false;
  for (;;) {
    blank.lastIndex = at;
    blank.exec(text);
    at = blank.lastIndex;
    const head = text.slice(at, at + 9).toLowerCase();
    let end;
    if (head.startsWith('<?xml') || (declared && head.startsWith('<?'))) {
      declared = true;
      end = '?>';
    } else if (head.startsWith('<!--')) end = '-->';
    else if (head === '<!doctype') {
      at = doctypeEnd(text, at);
      if (at === -1) return false;
      continue;
    } else return /^<svg[\s>]/i.test(text.slice(at, at + 5));
    const found = text.indexOf(end, at + 2);
    if (found === -1) return false;
    at = found + end.length;
  }
}

// Chromium sniffs a raster image by itself, but never an SVG.
function looksLikeSvg(file) {
  const head = Buffer.alloc(8192);
  const fd = openSync(file, 'r');
  try {
    return isSvg(head.toString('utf8', 0, readSync(fd, head, 0, head.length, 0)));
  } finally {
    closeSync(fd);
  }
}

// The real path of `file` when it is a file inside `root` (itself a real path), else null:
// symlinks are followed before the comparison, so none of them leads out.
export function fileInside(root, file) {
  try {
    const real = realpathSync(file);
    return real.startsWith(root + sep) && statSync(real).isFile() ? real : null;
  } catch {
    return null;
  }
}

function blobFile(root, id) {
  const folder = join(root, '_blob');
  if (fileInside(root, join(folder, id))) return join(folder, id);
  try {
    const name = readdirSync(folder).find((n) => n.startsWith(`${id}.`));
    return name ? join(folder, name) : null;
  } catch {
    return null;
  }
}

function requested(root, pathname) {
  if (pathname.endsWith('/support.js')) return join(root, RUNTIME);
  const blob = /^\/_blob\/([^/\\]+)$/.exec(pathname);
  if (blob) return blobFile(root, blob[1]);
  return join(root, pathname);
}

function answer(root, request, response) {
  const end = (status) => response.writeHead(status).end();
  if (request.method !== 'GET' && request.method !== 'HEAD') return end(405);
  let pathname;
  try {
    pathname = decodeURIComponent(request.url.split('?')[0]);
  } catch {
    return end(400);
  }
  if (!pathname.startsWith('/') || pathname.includes('\0')) return end(400);
  const file = requested(root, pathname);
  const real = file && fileInside(root, file);
  if (!real) return end(404);
  const type = TYPES[extname(file).toLowerCase()] ?? (looksLikeSvg(real) ? TYPES['.svg'] : undefined);
  const body = readFileSync(real);
  response.writeHead(200, { 'content-length': body.length, ...(type && { 'content-type': type }) });
  response.end(request.method === 'HEAD' ? undefined : body);
}

// { origin, close() }
export async function serve(folder) {
  const root = realpathSync(folder);
  const server = createServer((request, response) => {
    try {
      answer(root, request, response);
    } catch {
      response.destroy();
    }
  });
  await new Promise((done, fail) => server.once('error', fail).listen(0, '127.0.0.1', done));
  return {
    origin: `http://127.0.0.1:${server.address().port}`,
    close: () =>
      new Promise((done) => {
        server.close(done);
        server.closeAllConnections();
      }),
  };
}
