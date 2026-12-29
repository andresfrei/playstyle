// Finds the token tables of a Markdown file, keeping where each cell is so that only its
// value can be replaced. Lines keep their own ending, so joining them gives the file back.

const FENCE = /^[\s>]*(`{3,}(?=[^`]*$)|~{3,})/;
const DELIMITER_CELL = /^\s*:?-+:?\s*$/;
// What ends a table besides a blank line or a line with no pipe.
const BLOCK_START = /^\s*(?:#{1,6}(?:\s|$)|>|<!--|`{3,}|~{3,}|[-*+]\s|\d+[.)]\s)/;

export function splitLines(text) {
  const parts = text.split(/(\r\n|\n|\r)/);
  const lines = [];
  for (let i = 0; i < parts.length; i += 2) lines.push({ body: parts[i], end: parts[i + 1] ?? '' });
  return lines;
}

// Whether an HTML comment is still open after this line. A mark inside backticks is text.
function commentAfter(body, open) {
  let rest = open ? body : body.replace(/(`+)(?:(?!\1).)*\1/g, '');
  let inside = open;
  for (;;) {
    const mark = inside ? '-->' : '<!--';
    const at = rest.indexOf(mark);
    if (at === -1) return inside;
    rest = rest.slice(at + mark.length);
    inside = !inside;
  }
}

// The cells of a row as { start, end } in the line. A pipe splits also inside backticks,
// as GitHub does, unless a backslash escapes it.
export function cellsOf(body) {
  const cells = [];
  let start = body.startsWith('\uFEFF') ? 1 : 0;
  let slashes = 0;
  for (let i = start; i < body.length; i += 1) {
    if (body[i] === '|' && slashes % 2 === 0) {
      cells.push({ start, end: i });
      start = i + 1;
    }
    slashes = body[i] === '\\' ? slashes + 1 : 0;
  }
  if (cells.length === 0) return [{ start, end: body.length }];
  cells.push({ start, end: body.length });
  const blank = (c) => body.slice(c.start, c.end).trim() === '';
  if (blank(cells[0])) cells.shift();
  if (cells.length && blank(cells.at(-1))) cells.pop();
  return cells;
}

// A cell's content without its padding and wrapping backticks, and where that content is.
export function readCell(body, cell) {
  if (!cell) return { text: '', start: null, end: null, ticks: false };
  const raw = body.slice(cell.start, cell.end);
  let start = cell.start + raw.length - raw.trimStart().length;
  let text = raw.trim();
  const wrapped = /^(`+)([^`]*)\1$/.exec(text);
  if (wrapped) {
    const inner = wrapped[2];
    start += wrapped[1].length + inner.length - inner.trimStart().length;
    text = inner.trim();
  }
  return { text: text.replace(/\\\|/g, '|'), start, end: start + (wrapped ? text : raw.trim()).length, ticks: Boolean(wrapped) };
}

const isDelimiter = (body) => {
  if (!body.includes('-')) return false;
  const cells = cellsOf(body);
  return cells.length > 0 && cells.every((c) => DELIMITER_CELL.test(body.slice(c.start, c.end)));
};

const headerText = (body, cell) => readCell(body, cell).text.replace(/^\*\*(.*)\*\*$/, '$1').trim();

// Tables whose first header is Token: { section, headers, rows: [{ index, cells }] },
// `index` being the line, counted from 0. Code fences and comments are not read.
export function tokenTables(lines) {
  const tables = [];
  let fence = null;
  let comment = false;
  let section = '';
  for (let i = 0; i < lines.length; i += 1) {
    const body = lines[i].body.replace(/^\uFEFF/, '');
    if (fence) {
      const close = FENCE.exec(body);
      if (close && close[1][0] === fence[0] && close[1].length >= fence.length && body.trim().endsWith(close[1])) fence = null;
      continue;
    }
    if (comment) {
      comment = commentAfter(body, true);
      continue;
    }
    const open = FENCE.exec(body);
    if (open) {
      fence = open[1];
      continue;
    }
    const heading = /^ {0,3}##\s+(.*?)(?:\s+#+)?\s*$/.exec(body);
    if (heading) section = heading[1];
    const next = lines[i + 1]?.body;
    if (!heading && body.includes('|') && !/^(?: {4}|\t)/.test(body) && !body.trim().startsWith('<!--') && next !== undefined && isDelimiter(next)) {
      const header = cellsOf(lines[i].body);
      if (header.length === cellsOf(next).length) {
        const headers = header.map((c) => headerText(lines[i].body, c));
        const rows = [];
        comment = commentAfter(body, comment);
        let j = i + 2;
        for (; !comment && j < lines.length; j += 1) {
          const row = lines[j].body;
          if (!row.includes('|') || BLOCK_START.test(row)) break;
          rows.push({ index: j, cells: cellsOf(row) });
          comment = commentAfter(row, comment);
        }
        if (headers[0]?.toLowerCase() === 'token') tables.push({ section, headers, rows });
        i = j - 1;
        continue;
      }
    }
    comment = commentAfter(body, comment);
  }
  return tables;
}
