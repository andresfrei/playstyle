// The rules of a graphic piece about its text: margins, title, words and sizes.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { launch, run } from './browser.js';
import { checkUrls, rules } from '../../plugins/playstyle/checker/rendered/index.js';

const dir = mkdtempSync(join(tmpdir(), 'playstyle-piece-text-'));
let browser;
before(async () => {
  browser = await launch();
});
after(async () => {
  await browser.close();
  rmSync(dir, { recursive: true, force: true });
});

const MARGINS = 'reflex/clear-margins';
const TITLE = 'reflex/title-from-afar';
const WORDS = 'reflex/few-words';
const SIZES = 'finish/few-sizes';

let files = 0;
// A post by default: 1080x1350 with margins of 65 px. The body is its frame.
const findings = async (id, body, { size = '1080x1350', style = '' } = {}) => {
  const [width, height] = size.endsWith('mm') ? [1123, 1587] : size.split('x').map(Number);
  const file = join(dir, `${files++}.html`);
  writeFileSync(
    file,
    `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="playstyle-mode" content="piece">` +
      `<meta name="playstyle:size" content="${size}"><title>t</title><style>body{margin:0;position:relative;overflow:hidden;` +
      `width:${width}px;height:${height}px;font:40px/1.3 sans-serif;color:#111;background:#fff}p,h1,h2{margin:0}` +
      `.at{position:absolute;white-space:nowrap}${style}</style></head><body>${body}</body></html>`,
  );
  const result = await checkUrls([pathToFileURL(file).href], {
    settleMs: 0,
    browser,
    rules: [rules.find((r) => r.id === id)],
  });
  assert.deepEqual(result.errors, []);
  return result.findings;
};
const count = async (...args) => (await findings(...args)).length;
const messages = async (...args) => (await findings(...args)).map((f) => f.message);

const box = (x, y, more = '') => `<div class="at" style="left:${x}px;top:${y}px;width:100px;height:100px;background:#333;${more}"></div>`;

test('each fixture: one finding when it fails, none when it passes', async () => {
  for (const id of [MARGINS, TITLE, WORDS, SIZES]) {
    assert.equal((await run(browser, id, 'fail')).length, 1, id);
    assert.deepEqual(await run(browser, id, 'pass'), [], id);
  }
});

// A block of ink of a known place: a logo marked, 100 x 100.
const logo = (x, y) => box(x, y).replace('<div ', '<div data-logo ');

test('margins: each side, its edge and the message in px drawn', async () => {
  assert.equal(await count(MARGINS, logo(65, 65) + logo(915, 1185)), 0);
  // One px into a margin is let through.
  assert.equal(await count(MARGINS, logo(64, 300)), 0);
  for (const [x, y, side] of [[63, 300, 'left'], [917, 300, 'right'], [300, 63, 'top'], [300, 1187, 'bottom']]) {
    const [message] = await messages(MARGINS, logo(x, y));
    assert.match(message, new RegExp(`enters the ${side} margin: it is 63 px from the ${side} edge, and has to be 65 px$`));
  }
  const [corner] = await messages(MARGINS, logo(0, 0));
  assert.match(corner, /top and left margins: it is 0 px from the top edge.*0 px from the left edge/);
});

test('margins: a code, on paper in mm, and a picture by its ink and not its box', async () => {
  // 5 mm are 18.9 px.
  const [message] = await messages(MARGINS, box(8, 300).replace('<div ', '<div data-code="0.3m" '), { size: '297x420mm' });
  assert.match(message, /it is 2\.1 mm from the left edge, and has to be 5 mm$/);
  // Clear space of its own around the drawing.
  const padded = (inset) =>
    `<svg class="at" data-logo style="left:0;top:300px" width="300" height="300"><rect x="${inset}" y="10" width="100" height="100"/></svg>`;
  assert.equal(await count(MARGINS, padded(70)), 0);
  assert.equal(await count(MARGINS, padded(30)), 1);
});

test('margins: text is judged by its letters, not by its line box', async () => {
  const text = (top) => `<p class="at" style="left:200px;top:${top}px;font:100px/2 sans-serif">HHH</p>`;
  // The line box starts at 20, far into the margin; the letters below 65.
  assert.equal(await count(MARGINS, text(20)), 0);
  assert.equal(await count(MARGINS, text(-20)), 1);
  // Below the baseline there is nothing: the box ends in the margin and the letters do not.
  assert.equal(await count(MARGINS, text(1140)), 0);
  assert.equal(await count(MARGINS, text(1200)), 1);
  // Past the frame, cut: no distance left. Wholly off it: not seen.
  assert.match((await messages(MARGINS, text(1270)))[0], /0 px from the bottom edge/);
  assert.equal(await count(MARGINS, text(1600)), 0);
});

test('margins: rotated text and SVG text', async () => {
  const turned = (left) => `<p class="at" style="left:${left}px;top:600px;transform:rotate(-90deg)">Adopt a friend today</p>`;
  assert.equal(await count(MARGINS, turned(-20)), 0);
  assert.equal(await count(MARGINS, turned(-120)), 1);
  const svg = (x) =>
    `<svg class="at" style="left:0;top:0" width="1080" height="1350"><path id="way" d="M${x},1000 V300" fill="none"/>` +
    `<text font-size="40"><textPath href="#way">Adopt a friend today</textPath></text></svg>`;
  assert.equal(await count(MARGINS, svg(200)), 0);
  assert.equal(await count(MARGINS, svg(60)), 1);
});

test('margins: one finding for a block, and what is inside a logo once', async () => {
  const block = '<p class="at" style="left:10px;top:300px">Adopt <b>a</b> <span style="color:red">friend</span></p>';
  const found = await findings(MARGINS, block);
  assert.equal(found.length, 1);
  assert.equal(found[0].selector, 'body > p.at');
  assert.equal(await count(MARGINS, '<p class="at" data-logo style="left:10px;top:300px">Huellitas</p>'), 1);
});

test('margins: an inline child that is out, and a gradient that paints the letters', async () => {
  const child = '<p class="at" style="left:200px;top:300px">Adopt <span style="position:relative;left:-300px">now</span></p>';
  assert.equal(await count(MARGINS, child), 1);
  const gradient =
    '<p class="at" style="left:10px;top:300px;background:linear-gradient(#000,#333);-webkit-background-clip:text;background-clip:text;color:transparent">Adopt</p>';
  assert.equal(await count(MARGINS, gradient), 1);
});

test('margins: what is not seen and what is decoration', async () => {
  const at = 'class="at" style="left:0;top:300px';
  // An ornament says what the piece says too; one that says something new is text.
  assert.equal(await count(MARGINS, `<p aria-hidden="true" ${at}">Adopt</p><p class="at" style="left:200px;top:700px">Adopt</p>`), 0);
  assert.equal(await count(MARGINS, `<p aria-hidden="true" ${at}">Adopt</p><p class="at" style="left:200px;top:700px">Today</p>`), 1);
  assert.equal(await count(MARGINS, `<div style="opacity:0"><p ${at}">Adopt</p></div>`), 0);
  assert.equal(await count(MARGINS, `<p ${at};color:#fff">Adopt</p>`), 0);
  assert.equal(await count(MARGINS, `<p ${at}">Adopt</p><div style="position:absolute;left:0;top:250px;width:300px;height:150px;background:#eee"></div>`), 0);
  // A ground, a photo and a border of the text that reach the edge.
  assert.equal(await count(MARGINS, box(0, 0).replace('100px;height', '1080px;height')), 0);
  assert.equal(await count(MARGINS, '<p class="at" style="left:0;top:300px;padding-left:80px;border-left:20px solid">Adopt</p>'), 0);
  assert.equal(await count(MARGINS, '<div style="position:absolute;inset:0;background:url(x.png),#dcefe3"></div>'), 0);
});

test('title: the edge on a phone, on paper and the message', async () => {
  const h1 = (size) => `<h1 style="font-size:${size}px">Adopt</h1>`;
  // 24 px seen is 66.46 px drawn; a tenth of a px is rounded.
  assert.equal(await count(TITLE, h1(67)), 0);
  assert.equal(await count(TITLE, h1(66)), 1);
  assert.match((await messages(TITLE, h1(50)))[0], /seen at 18\.1 px on a phone \(50 px drawn\): it needs 24 px \(67 px drawn\)/);
  const a3 = { size: '297x420mm' };
  // 76 pt.
  assert.equal(await count(TITLE, h1(101.34), a3), 0);
  assert.equal((await messages(TITLE, h1(89), a3))[0], 'The title is drawn at 66.8 pt, read from 2.6 m: it needs 76 pt to be read from 3 m');
});

test('title: the first visible h1, by the size of most of its letters', async () => {
  const mixed = (big, small) => `<h1><span style="font-size:90px">${big}</span> <span style="font-size:30px">${small}</span></h1>`;
  assert.equal(await count(TITLE, mixed('Adopt a friend', 'now')), 0);
  assert.equal(await count(TITLE, mixed('One', 'friend for your home')), 1);
  assert.equal(await count(TITLE, mixed('abc', 'def')), 0);
  // A hidden h1 is not the title, and a later large text does not save a small one.
  assert.equal(await count(TITLE, '<h1 style="display:none">No</h1><h1 style="font-size:40px">Adopt</h1><p style="font-size:90px">Today</p>'), 1);
  assert.equal(await count(TITLE, '<h1 style="opacity:0;font-size:90px">No</h1><p>Adopt</p>'), 1);
});

test('title: with no h1, the largest text; with no text, or a drawn title, nothing', async () => {
  assert.equal(await count(TITLE, '<p style="font-size:90px">Adopt</p><p>Today</p>'), 0);
  assert.equal(await count(TITLE, '<p>Adopt</p><p style="font-size:30px">Today</p>'), 1);
  // Decoration and a lone mark are no title.
  assert.equal(await count(TITLE, '<p aria-hidden="true" style="font-size:200px">ADOPT</p><p style="font-size:200px">&mdash;</p><p>Adopt today</p>'), 1);
  assert.equal(await count(TITLE, box(100, 100)), 0);
  assert.equal(await count(TITLE, '<h1><svg width="500" height="100"><rect width="500" height="100"/></svg></h1><p>Today</p>'), 0);
});

const words = (n) => Array.from({ length: n }, (_, i) => `w${i}`).join(' ');

test('words: the maximum of the format, with the count', async () => {
  assert.equal(await count(WORDS, `<p>${words(40)}</p>`), 0);
  assert.deepEqual(await messages(WORDS, `<p>${words(41)}</p>`), ['The piece says 41 words, and at most 40']);
  const link = { size: '1200x630' };
  assert.equal(await count(WORDS, `<p>${words(20)}</p>`, link), 0);
  assert.equal(await count(WORDS, `<p>${words(21)}</p>`, link), 1);
});

test('words: what joins, what parts and what is no word', async () => {
  const said = async (body) => {
    const [message] = await messages(WORDS, `<p>${words(40)}</p>${body}`);
    return message ? Number(message.match(/says (\d+)/)[1]) - 40 : 0;
  };
  assert.equal(await said('<p>Hue<b>lli</b>tas</p>'), 1);
  assert.equal(await said('<p>Hue<span style="display:inline-block">llitas</span></p>'), 1);
  assert.equal(await said('<div>one</div><div>two</div>'), 2);
  assert.equal(await said('<p>one<br>two</p>'), 2);
  assert.equal(await said('<p><b>one</b> <b>two</b></p>'), 2);
  assert.equal(await said('<div style="display:flex"><span>one</span><span>two</span></div>'), 2);
  assert.equal(await said('<svg><text y="30">one</text><text y="80">two</text></svg>'), 2);
  assert.equal(await said('<p>&mdash; &middot; | $ ! 5 000</p>'), 2);
  assert.equal(await said('<p aria-hidden="true">W1 W2</p><p hidden>three</p><p style="opacity:0">four</p>'), 0);
  assert.equal(await said('<p aria-hidden="true">one two</p>'), 2);
  assert.equal(await said('<p style="position:absolute;left:-9999px">one</p><p style="font-size:0">two</p>'), 0);
});

const sized = (...sizes) => sizes.map((size, i) => `<p style="font-size:${size}px">Text number ${i}</p>`).join('');

test('sizes: four pass, a fifth does not, and the message lists them', async () => {
  assert.equal(await count(SIZES, sized(90, 60, 40, 30)), 0);
  assert.deepEqual(await messages(SIZES, sized(30, 90, 40, 60, 36)), [
    '5 sizes of text, and at most 4: 90 px ("Text number 1"), 60 px ("Text number 3"), 40 px ("Text number 2"), 36 px ("Text number 4"), 30 px ("Text number 0")',
  ]);
  const [paper] = await messages(SIZES, sized(100, 60, 40, 30, 20), { size: '297x420mm' });
  assert.match(paper, /^5 sizes of text, and at most 4: 75 pt \("Text number 0"\), 45 pt/);
});

test('sizes: what a rounding tells apart, decoration and lone marks', async () => {
  // Within 0.5 px, or 1% of a large one.
  assert.equal(await count(SIZES, sized(90, 89.2, 60, 40, 30, 29.6)), 0);
  assert.equal(await count(SIZES, sized(90, 88, 60, 40, 30)), 1);
  assert.equal(await count(SIZES, sized(90, 60, 40, 30, 29)), 1);
  const extra = '<p style="font-size:200px" aria-hidden="true">TEXT</p><p style="font-size:120px">&middot;</p>';
  assert.equal(await count(SIZES, sized(90, 60, 40, 30) + extra), 0);
  // As drawn: the viewBox of an SVG scales its text.
  const svg = '<svg width="200" height="200" viewBox="0 0 400 400"><text y="100" font-size="40">Seal</text></svg>';
  assert.equal(await count(SIZES, sized(90, 60, 40, 30) + svg), 1);
});
