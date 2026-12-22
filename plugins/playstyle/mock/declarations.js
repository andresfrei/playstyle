// CSS written as a plain list (a style attribute, a string of the script), and the holes of the
// template. A hole `{{ … }}` is blanked with a mark of the same length, so that the text still
// reads as CSS and every offset stays where it was.

export const HOLE = '§';

export const blankHoles = (text) => text.replace(/\{\{[\s\S]*?\}\}/g, (hole) => HOLE.repeat(hole.length));

export const showHoles = (text) => text.replace(/§+/g, '{{…}}');

// [{ prop, value, index }] of "a: 1; b: 2". A chunk with no colon has prop null. Semicolons
// inside quotes and parentheses do not split.
export function splitDeclarations(text) {
  const clean = text.replace(/\/\*[\s\S]*?\*\//g, (c) => c.replace(/[^\n]/g, ' '));
  const out = [];
  let quote = null;
  let depth = 0;
  let start = 0;
  const push = (end) => {
    const chunk = clean.slice(start, end);
    const index = start + chunk.length - chunk.trimStart().length;
    start = end + 1;
    if (chunk.trim() === '') return;
    const colon = chunk.indexOf(':');
    if (colon === -1) out.push({ prop: null, value: chunk.trim(), index });
    else {
      const value = chunk.slice(colon + 1).replace(/!\s*important\s*$/i, '').trim();
      out.push({ prop: chunk.slice(0, colon).trim(), value, index });
    }
  };
  for (let i = 0; i < clean.length; i += 1) {
    const ch = clean[i];
    if (quote) {
      if (ch === '\\') i += 1;
      else if (ch === quote) quote = null;
    } else if (ch === '"' || ch === "'") quote = ch;
    else if (ch === '(') depth += 1;
    else if (ch === ')') depth -= 1;
    else if (ch === ';' && depth <= 0) push(i);
  }
  push(clean.length);
  return out;
}
