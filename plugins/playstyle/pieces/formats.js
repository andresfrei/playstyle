// The formats of a graphic piece and the size at which it is seen (rules-pieces.md of the work
// local-design). Plain ESM, no dependencies, no browser.
//
// A piece is drawn at one size and seen at another: a phone shows its width in about 390 px, and on
// paper a px read from further than 0.71 m looks smaller. A rule about size measures the seen size.
// The smallest sizes each format takes are computed from that, and not kept here.
//
// `resolvePiece(size, seen)` gives a piece as the rules take it (`ctx.piece`):
//   { format,           // id of the format of the table, or null for a size out of it
//     like,             // id of the format its margins and words come from
//     width, height,    // px drawn, as `parseSize` gives them
//     seen,             // { on: 'phone' } or { on: 'paper', distance, titleDistance } (metres)
//     scale,            // seen px for each px drawn
//     titleScale,       // the same for the title, which on paper is read from its own distance
//     margins,          // { top, right, bottom, left } in px drawn, kept clear of text, logos and codes
//     words }           // the most words the piece may say
import { parseSize } from '../scripts/render-file.js';

export const RUNNING_TEXT_MIN = 13;
export const SHORT_TEXT_MIN = 11;
export const TITLE_MIN = 24;

export const PHONE_WIDTH = 390;
// The reference distance of the CSS px, in metres: from there or nearer, paper is seen as drawn.
export const PAPER_DISTANCE = 0.71;

const PHONE = { on: 'phone' };
const paper = (distance, titleDistance) => ({ on: 'paper', distance, titleDistance });
const every = (margin) => ({ top: margin, right: margin, bottom: margin, left: margin });

// `size` is written as --size takes it. A margin in % is of the height above and below, and of the
// width at the sides.
export const FORMATS = [
  { id: 'post', name: 'Post', size: '1080x1350', seen: PHONE, margins: every('65px'), words: 40 },
  { id: 'square', name: 'Square', size: '1080x1080', seen: PHONE, margins: every('65px'), words: 40 },
  {
    id: 'story',
    name: 'Story',
    size: '1080x1920',
    seen: PHONE,
    margins: { top: '14%', right: '6%', bottom: '35%', left: '6%' },
    words: 30,
  },
  { id: 'link', name: 'Link', size: '1200x630', seen: PHONE, margins: every('60px'), words: 20 },
  { id: 'poster-a3', name: 'Poster A3', size: '297x420mm', seen: paper(1, 3), margins: every('5mm'), words: 100 },
  { id: 'poster-a4', name: 'Poster A4', size: '210x297mm', seen: paper(1, 2), margins: every('5mm'), words: 100 },
  {
    id: 'hand-a5',
    name: 'Hand A5',
    size: '148x210mm',
    seen: paper(PAPER_DISTANCE, PAPER_DISTANCE),
    margins: every('5mm'),
    words: 150,
  },
];

// What a piece says of itself cannot be read; the message says what to write.
export class PieceError extends Error {}

// The seen size of something drawn at `drawn` px, to a tenth of a px: 76 pt at 3 m is 23.98 px
// seen, and it passes a minimum of 24. `scale` is the `scale` or the `titleScale` of a piece.
export const seenSize = (drawn, scale) => Math.round(drawn * scale * 10) / 10;

const SIZE_HELP = '<meta name="playstyle:size" content="1080x1350"> (on paper, such as "297x420mm")';
const SEEN_HELP =
  '<meta name="playstyle:seen" content="..."> with "phone", "hand" or, for paper read from further, "1m title 3m" (the distance of reading, then that of the title)';

const sizeOf = (text) => {
  try {
    return parseSize(text.trim()).px;
  } catch (error) {
    throw new PieceError(`The size ${JSON.stringify(text)} cannot be read (${error.message}): write ${SIZE_HELP}`);
  }
};

const seenOf = (text) => {
  const value = text.trim();
  if (value === 'phone') return PHONE;
  if (value === 'hand') return paper(PAPER_DISTANCE, PAPER_DISTANCE);
  const found = /^(\d+(?:\.\d+)?)m\s+title\s+(\d+(?:\.\d+)?)m$/.exec(value);
  const [distance, titleDistance] = found ? [Number(found[1]), Number(found[2])] : [];
  if (!(distance > 0 && titleDistance > 0)) {
    throw new PieceError(`Where the piece is seen cannot be read from ${JSON.stringify(text)}: write ${SEEN_HELP}`);
  }
  return paper(distance, titleDistance);
};

// The margins of a format in px, on a frame of `width` x `height`.
const marginsOf = (margins, width, height) =>
  Object.fromEntries(
    Object.entries(margins).map(([side, text]) => {
      const value = Number.parseFloat(text);
      const along = side === 'top' || side === 'bottom' ? height : width;
      const px = text.endsWith('%') ? (value / 100) * along : text.endsWith('mm') ? (value * 96) / 25.4 : value;
      return [side, Math.round(px * 100) / 100];
    }),
  );

const byId = (id) => FORMATS.find((format) => format.id === id);

// The format whose ratio of width to height is closest, as a proportion, among those of a phone.
const nearestShape = ({ width, height }) => {
  const far = (format) => {
    const own = sizeOf(format.size);
    return Math.abs(Math.log(width / height / (own.width / own.height)));
  };
  return FORMATS.filter((f) => f.seen.on === 'phone').sort((a, b) => far(a) - far(b))[0];
};

// A size out of the table takes margins and words from it: on a phone as a share of its own width
// and height, on paper as they are.
const borrowed = (size, seen) => {
  if (seen.on === 'paper') {
    const like = byId(seen.distance <= PAPER_DISTANCE ? 'hand-a5' : 'poster-a3');
    return { like, margins: marginsOf(like.margins, size.width, size.height) };
  }
  const like = nearestShape(size);
  const own = sizeOf(like.size);
  const of = marginsOf(like.margins, own.width, own.height);
  const share = (side, from, to) => Math.round((of[side] / from) * to * 100) / 100;
  const margins = {
    top: share('top', own.height, size.height),
    right: share('right', own.width, size.width),
    bottom: share('bottom', own.height, size.height),
    left: share('left', own.width, size.width),
  };
  return { like, margins };
};

// `sizeText` is the size of the piece as --size writes it, `seenText` where it is seen, needed only
// for a size out of the table and winning over the table when given. Throws a PieceError.
export function resolvePiece(sizeText, seenText) {
  if (!sizeText?.trim()) throw new PieceError(`A piece says its size: write ${SIZE_HELP}`);
  const size = sizeOf(sizeText);
  const told = seenText === undefined || seenText === null ? null : seenOf(seenText);
  const format = FORMATS.find((f) => {
    const own = sizeOf(f.size);
    return own.width === size.width && own.height === size.height;
  });
  if (!format && !told) {
    throw new PieceError(`${sizeText.trim()} is not a size of the table, so the piece says where it is seen: write ${SEEN_HELP}`);
  }
  const seen = { ...(told ?? format.seen) };
  const { like, margins } = format
    ? { like: format, margins: marginsOf(format.margins, size.width, size.height) }
    : borrowed(size, seen);
  const scaleAt = (distance) =>
    seen.on === 'phone' ? PHONE_WIDTH / size.width : Math.min(1, PAPER_DISTANCE / distance);
  return {
    format: format?.id ?? null,
    like: like.id,
    width: size.width,
    height: size.height,
    seen,
    scale: scaleAt(seen.distance),
    titleScale: scaleAt(seen.titleDistance),
    margins,
    words: like.words,
  };
}
