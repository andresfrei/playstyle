// What a page says of itself for the checker and for render-piece.js, read from the tree of
// read-tree.js. Only the cleaner reads it. A value is given back only when it is one of a list or
// has a known shape, and is written again from what was parsed.
import { PieceError, resolvePiece } from '../pieces/formats.js';
import { parseSize, UsageError } from '../scripts/render-file.js';

const MODES = new Set(['operate', 'read', 'landing', 'piece']);

const attribute = (node, name) => node?.a.find(([key]) => key === name)?.[1];

// Every <meta> of HTML in the document, in the order a browser finds them.
function metas(node, out = []) {
  if (node.k !== 'el') return out;
  if (node.n === 'meta' && node.ns === 'html') out.push(node);
  for (const child of node.c) metas(child, out);
  return out;
}

// The size as the piece wrote it, when it is the frame's.
function declaredSize(text, frame) {
  try {
    const { unit, value, px } = parseSize(text.trim());
    if (px.width !== frame.width || px.height !== frame.height) return null;
    return `${value.width}x${value.height}${unit === 'px' ? '' : unit}`;
  } catch (error) {
    if (error instanceof UsageError) return null;
    throw error;
  }
}

// Where the piece is seen, as resolvePiece takes it, or null when it does not.
function declaredSeen(text, size) {
  try {
    const { seen } = resolvePiece(size, text);
    const word = text.trim();
    const written = word === 'phone' || word === 'hand' ? word : `${seen.distance}m title ${seen.titleDistance}m`;
    // A number long enough is printed in a form that is not read back.
    resolvePiece(size, written);
    return written;
  } catch (error) {
    if (error instanceof PieceError) return null;
    throw error;
  }
}

// { mode, size, seen, used, warnings, shadowing }. `mode` and `seen` are null when none is written,
// `size` is what the saved file says, and `used` holds the <meta> elements whose value is written
// again. `shadowing` is an unknown mode of a <meta> that keeps a known data-mode from counting, else
// null.
export function readMarks(root, frame) {
  const all = metas(root);
  const child = (name) => root.c.find((node) => node.k === 'el' && node.n === name);
  // The one that wins, as ps.pageMode of the checker and declaresPiece read it.
  const meta = all.find((node) => attribute(node, 'name') === 'playstyle-mode');
  const content = attribute(meta, 'content');
  const data = attribute(root, 'data-mode') || attribute(child('body'), 'data-mode');
  const said = content || data;
  const mode = MODES.has(said) ? said : null;
  const shadowing = content && mode === null && MODES.has(data) ? content : null;
  const used = new Set();
  const warnings = [];
  let size = `${frame.width}x${frame.height}`;
  let seen = null;
  if (mode !== null && content === mode) used.add(meta);
  if (mode !== 'piece') return { mode, size, seen, used, warnings, shadowing };

  // By name in any case, as render-piece.js finds them.
  const named = (name) => all.find((node) => attribute(node, 'name')?.toLowerCase() === name);
  const sized = named('playstyle:size');
  const text = attribute(sized, 'content');
  if (text !== undefined) {
    const kept = declaredSize(text, frame);
    if (kept === null) {
      warnings.push(
        `the piece declares the size ${JSON.stringify(text.slice(0, 40))} and its frame is ${size} px: the saved file says ${size}`,
      );
    } else {
      size = kept;
      used.add(sized);
    }
  }
  const where = named('playstyle:seen');
  const distances = attribute(where, 'content');
  if (distances !== undefined) {
    seen = declaredSeen(distances, size);
    if (seen !== null) used.add(where);
    else {
      warnings.push(
        `the piece says it is seen at ${JSON.stringify(distances.slice(0, 40))}, which is not read: the saved file does not say it`,
      );
    }
  }
  return { mode, size, seen, used, warnings, shadowing };
}

// The distance of a code as ps.codes of the checker reads it, or null.
export function codeDistance(value) {
  const found = /^\s*(\d+(?:\.\d+)?)m\s*$/.exec(value);
  return found && Number(found[1]) > 0 ? `${found[1]}m` : null;
}
