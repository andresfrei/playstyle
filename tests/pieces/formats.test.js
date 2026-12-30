import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  FORMATS,
  PieceError,
  resolvePiece,
  RUNNING_TEXT_MIN,
  seenSize,
  SHORT_TEXT_MIN,
  TITLE_MIN,
} from '../../plugins/playstyle/pieces/formats.js';

const MM = 96 / 25.4;
const PT = 96 / 72;
const close = (value, expected, what) => assert.ok(Math.abs(value - expected) < 0.01, `${what}: ${value}, not ${expected}`);

// The table of rules-pieces.md: the smallest running text, short text and title of each format, in
// the unit it is drawn in, and how much less than that has to fail.
const TABLE = [
  ['1080x1350', 36, 31, 67, 1, 1, 1],
  ['1080x1080', 36, 31, 67, 1, 1, 1],
  ['1080x1920', 36, 31, 67, 1, 1, 1],
  ['1200x630', 40, 34, 74, 1, 1, 1],
  ['297x420mm', 14 * PT, 12 * PT, 76 * PT, PT, PT, PT],
  ['210x297mm', 14 * PT, 12 * PT, 51 * PT, PT, PT, PT],
  ['148x210mm', 10 * PT, 8.5 * PT, 18 * PT, PT / 2, PT / 2, PT],
];

test('the smallest sizes of the table pass at the seen size, and a step less fails', () => {
  assert.equal(TABLE.length, FORMATS.length);
  for (const [size, running, short, title, runningStep, shortStep, titleStep] of TABLE) {
    const piece = resolvePiece(size);
    for (const [drawn, step, scale, min] of [
      [running, runningStep, piece.scale, RUNNING_TEXT_MIN],
      [short, shortStep, piece.scale, SHORT_TEXT_MIN],
      [title, titleStep, piece.titleScale, TITLE_MIN],
    ]) {
      assert.ok(seenSize(drawn, scale) >= min, `${size}: ${drawn} px passes ${min}`);
      assert.ok(seenSize(drawn - step, scale) < min, `${size}: ${drawn - step} px fails ${min}`);
    }
  }
});

test('the seen size is rounded to a tenth, so 76 pt at 3 m passes as 24', () => {
  const { titleScale } = resolvePiece('297x420mm');
  assert.ok(76 * PT * titleScale < TITLE_MIN);
  assert.equal(seenSize(76 * PT, titleScale), 24);
  assert.equal(seenSize(75 * PT, titleScale), 23.7);
});

test('each format of the table resolves with its margins and words', () => {
  const mm = 5 * MM;
  for (const [size, format, margins, words] of [
    ['1080x1350', 'post', [65, 65, 65, 65], 40],
    ['1080x1080', 'square', [65, 65, 65, 65], 40],
    ['1080x1920', 'story', [268.8, 64.8, 672, 64.8], 30],
    ['1200x630', 'link', [60, 60, 60, 60], 20],
    ['297x420mm', 'poster-a3', [mm, mm, mm, mm], 100],
    ['210x297mm', 'poster-a4', [mm, mm, mm, mm], 100],
    ['148x210mm', 'hand-a5', [mm, mm, mm, mm], 150],
  ]) {
    const piece = resolvePiece(size);
    assert.equal(piece.format, format);
    assert.equal(piece.like, format);
    assert.equal(piece.words, words);
    ['top', 'right', 'bottom', 'left'].forEach((side, i) => close(piece.margins[side], margins[i], `${format} ${side}`));
  }
  const a3 = resolvePiece('297x420mm');
  assert.deepEqual([a3.width, a3.height, a3.seen], [1123, 1587, { on: 'paper', distance: 1, titleDistance: 3 }]);
  assert.deepEqual(resolvePiece('1080x1350px').seen, { on: 'phone' });
});

test('a size out of the table fails without where it is seen, and takes the nearest format with it', () => {
  assert.throws(() => resolvePiece('1440x2560'), (error) => error instanceof PieceError && /playstyle:seen/.test(error.message));
  const story = resolvePiece('1440x2560', 'phone');
  assert.deepEqual([story.format, story.like, story.words], [null, 'story', 30]);
  close(story.margins.top, 0.14 * 2560, 'top');
  close(story.margins.bottom, 0.35 * 2560, 'bottom');
  close(story.margins.left, 0.06 * 1440, 'left');
  const link = resolvePiece('1600x900', 'phone');
  assert.equal(link.like, 'link');
  close(link.margins.left, (60 / 1200) * 1600, 'left');
  close(link.margins.top, (60 / 630) * 900, 'top');
  assert.equal(resolvePiece('1000x1200', 'phone').like, 'post');
  assert.equal(resolvePiece('900x880', 'phone').like, 'square');
});

test('a paper size out of the table has 5 mm, and the words of the hand up to 0.71 m', () => {
  for (const [seen, like, words] of [
    ['hand', 'hand-a5', 150],
    ['0.5m title 0.5m', 'hand-a5', 150],
    ['0.71m title 2m', 'hand-a5', 150],
    ['0.72m title 2m', 'poster-a3', 100],
    ['2m title 5.5m', 'poster-a3', 100],
  ]) {
    const piece = resolvePiece('100x200mm', seen);
    assert.deepEqual([piece.like, piece.words], [like, words], seen);
    close(piece.margins.top, 5 * MM, 'top');
    close(piece.margins.left, 5 * MM, 'left');
  }
});

test('a distance under 0.71 m never enlarges', () => {
  const near = resolvePiece('100x200mm', '0.3m title 0.5m');
  assert.deepEqual([near.scale, near.titleScale], [1, 1]);
  const far = resolvePiece('100x200mm', '1.42m title 7.1m');
  close(far.scale, 0.5, 'scale');
  close(far.titleScale, 0.1, 'title scale');
});

test('what the piece says of where it is seen wins over the table', () => {
  const a4 = resolvePiece('210x297mm', '2m title 4m');
  assert.deepEqual([a4.format, a4.seen], ['poster-a4', { on: 'paper', distance: 2, titleDistance: 4 }]);
  close(a4.scale, 0.355, 'scale');
});

test('a seen or a size that cannot be read fails', () => {
  for (const seen of ['', 'desk', '1m', '1m title', 'title 3m', '0m title 3m', '1m title 0m', '1 title 3']) {
    assert.throws(() => resolvePiece('1080x1350', seen), PieceError, JSON.stringify(seen));
  }
  for (const size of [undefined, '', 'large', '1080', '10.5x20', '99999x10']) {
    assert.throws(() => resolvePiece(size, 'phone'), (e) => e instanceof PieceError && /playstyle:size/.test(e.message), String(size));
  }
});
