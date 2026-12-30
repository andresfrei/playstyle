// The five rules that judge a graphic piece at the size at which it is seen, and at its edges.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { launch, run } from './browser.js';
import { checkUrls, rules } from '../../plugins/playstyle/checker/rendered/index.js';

const dir = mkdtempSync(join(tmpdir(), 'playstyle-piece-size-'));
let browser;
before(async () => {
  browser = await launch();
});
after(async () => {
  await browser.close();
  rmSync(dir, { recursive: true, force: true });
});

const POST = '1080x1350';
const A3 = '297x420mm';

let files = 0;
// `size` null gives a screen.
const page = (body, { size = POST, style = '' } = {}) => {
  const file = join(dir, `${files++}.html`);
  const meta = size
    ? `<meta name="playstyle-mode" content="piece"><meta name="playstyle:size" content="${size}">`
    : '';
  writeFileSync(
    file,
    `<!doctype html><html lang="en"><head><meta charset="utf-8">${meta}<title>t</title>` +
      `<style>body{margin:0;font:48px/1.3 sans-serif;color:#111;background:#fff}p{margin:80px}${style}</style></head><body>${body}</body></html>`,
  );
  return pathToFileURL(file).href;
};

const check = async (ids, body, options) => {
  const chosen = [ids].flat().map((id) => rules.find((r) => r.id === id));
  const result = await checkUrls([page(body, options)], { widths: [390], settleMs: 0, browser, rules: chosen });
  assert.deepEqual(result.errors, []);
  return result.findings;
};
const messages = async (...args) => (await check(...args)).map((f) => f.message);
const none = async (...args) => assert.deepEqual(await messages(...args), []);
const count = async (n, ...args) => {
  const found = await messages(...args);
  assert.equal(found.length, n, found.join('\n'));
  return found;
};

const CONTRAST = 'floor/contrast';
const grey = (size, extra = '') => `<p style="color:#888;font-size:${size}px;${extra}">Adopt a friend</p>`;

test('contrast decides large text with the seen size', async () => {
  // #888 on white is 3.5:1. On a screen 24 px are large; on a post they are seen at 8.7.
  await none(CONTRAST, grey(24), { size: null });
  const [message] = await count(1, CONTRAST, grey(24));
  assert.match(message, /below 4\.5:1/);
  await none(CONTRAST, grey(67));
  // 18.66 px seen, bold: large. 24 px on paper read from 1 m are 17 seen.
  await none(CONTRAST, grey(52, 'font-weight:700'));
  await count(1, CONTRAST, grey(52));
  await count(1, CONTRAST, grey(24), { size: A3 });
  await none(CONTRAST, grey(34), { size: A3 });
});

const svg = (inner, extra = '') => `<svg width="1080" height="600" viewBox="0 0 1080 600" style="display:block;${extra}">${inner}</svg>`;
const label = (fill, more = '') => `<text x="100" y="300" font-size="48" fill="${fill}" ${more}>Adopt a friend</text>`;
const rect = (fill, more = '') => `<rect x="0" y="0" width="1080" height="600" fill="${fill}" ${more}/>`;

test('contrast reads the text of an SVG over the solid shapes behind it', async () => {
  await none(CONTRAST, svg(label('#111')));
  const [message] = await count(1, CONTRAST, svg(label('#aaa')));
  assert.match(message, /rgb\(170, 170, 170\) on rgb\(255, 255, 255\)/);
  await count(1, CONTRAST, svg(rect('#000') + label('#222')));
  await none(CONTRAST, svg(rect('#000') + label('#fff')));
  // A translucent fill over the background of the page and of the svg.
  await count(1, CONTRAST, svg(rect('#000', 'fill-opacity="0.5"') + label('#fff', 'fill-opacity="0.5"')));
  await count(1, CONTRAST, `<div style="background:#000">${svg(label('#222'))}</div>`);
  await count(1, CONTRAST, svg(label('#222'), 'background:#000'));
  // A shape elsewhere is not behind.
  await count(1, CONTRAST, svg('<rect width="50" height="50" fill="#000"/>' + label('#aaa')));
  // A screen says nothing of it, as before.
  await none(CONTRAST, svg(label('#aaa')), { size: null });
});

test('contrast leaves unknown what is not one solid colour', async () => {
  const picture = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGNgYGAAAAAEAAH2FzhVAAAAAElFTkSuQmCC';
  const gradient = '<defs><linearGradient id="g"><stop stop-color="#000"/><stop offset="1" stop-color="#fff"/></linearGradient></defs>';
  for (const [what, body] of [
    ['gradient', svg(gradient + rect('url(#g)') + label('#999'))],
    ['gradient letters', svg(gradient + label('url(#g)'))],
    ['image', svg(`<image href="${picture}" width="1080" height="600"/>` + label('#999'))],
    ['filter', svg(rect('#000', 'style="filter:blur(2px)"') + label('#222'))],
    ['clip path', svg('<defs><clipPath id="c"><rect width="9" height="9"/></clipPath></defs>' + rect('#000', 'clip-path="url(#c)"') + label('#222'))],
    ['mask', svg('<g mask="url(#none)">' + rect('#000') + '</g>' + label('#222'))],
    ['blend', svg(rect('#000', 'style="mix-blend-mode:multiply"') + label('#222'))],
    ['shape in front', svg(label('#999') + rect('#000', 'fill-opacity="0.2"'))],
    ['halo', svg(label('#999', 'stroke="#000" stroke-width="6"'))],
    ['photo outside', `<div style="background:url(${picture})">${svg(label('#999'))}</div>`],
  ]) {
    assert.deepEqual(await messages(CONTRAST, body), [], what);
  }
});

const SIZE = 'floor/min-text-size';
const RUNNING = 'We rescue dogs and cats in the city and we look for a home for each of them';
const text = (size, words = RUNNING) => `<p style="font-size:${size}px">${words}</p>`;

test('min-text-size asks a phone format its seen size, and says what to draw', async () => {
  await none(SIZE, text(36));
  const [message] = await count(1, SIZE, text(24));
  assert.equal(message, 'Running text is drawn at 24px and seen at 8.7px, below 13px: draw it at 36px or more');
  // Short text: 11 px seen.
  await none(SIZE, text(31, 'Adopt'));
  assert.match((await count(1, SIZE, text(30, 'Adopt')))[0], /Functional .* below 11px: draw it at 30\.5px/);
  await none(SIZE, text(30.5, 'Adopt'));
  // What the message says to draw passes.
  await none(SIZE, text(36, RUNNING), { size: '1080x1920' });
});

test('min-text-size gives points on paper', async () => {
  await none(SIZE, text(18.4), { size: A3 });
  const [message] = await count(1, SIZE, text(16), { size: A3 });
  assert.match(message, /drawn at 16px \(12pt\) and seen at 11\.4px, below 13px: draw it at 18\.4px \(13\.8pt\)/);
  await none(SIZE, '<p style="font-size:13.8pt">' + RUNNING + '</p>', { size: A3 });
});

test('min-text-size counts the text of an SVG and what scales it', async () => {
  const scaled = (font) => `<svg width="1000" height="200" viewBox="0 0 100 20"><text x="0" y="10" font-size="${font}">Adopt</text><text x="50" y="10" font-size="4">Today</text></svg>`;
  await none(SIZE, scaled(3.1));
  const [message] = await count(1, SIZE, scaled(2));
  assert.match(message, /drawn at 20px and seen at 7\.2px.*its own font-size is 2px/);
  await none(SIZE, scaled(2), { size: null });
  await none(SIZE, '<svg width="9" height="9"><defs><text font-size="2">Unused</text></defs></svg>');
  await count(1, SIZE, '<p style="transform:scale(0.5);font-size:48px">Adopt</p>');
});

const CAPS = 'reflex/no-tracked-caps';

test('no-tracked-caps runs on a piece, at the seen size, SVG included', async () => {
  assert.deepEqual(await run(browser, CAPS, 'pass'), []);
  assert.equal((await run(browser, CAPS, 'fail')).length, 3);
  const eyebrow = (size) => `<p style="font-size:${size}px;text-transform:uppercase;letter-spacing:2px">Adoption day</p>`;
  assert.match((await count(1, CAPS, eyebrow(41)))[0], /drawn at 41px and seen at 14\.8px/);
  await none(CAPS, eyebrow(43));
  await count(1, CAPS, eyebrow(21), { size: A3 });
  await none(CAPS, eyebrow(22), { size: A3 });
  await none(CAPS, eyebrow(12), { size: null });
  // Capitals with no case, or a single initial, are not capitals.
  await none(CAPS, '<p style="font-size:30px;letter-spacing:2px">A 2026</p>');
});

const CUT = 'floor/text-overflow';
const at = (left, top, words = 'Adopt a friend', more = '') =>
  `<div style="position:absolute;left:${left}px;top:${top}px;white-space:nowrap;font-size:80px;line-height:1;${more}">${words}</div>`;

test('text-overflow reports text cut by each edge of a piece', async () => {
  await none(CUT, at(100, 100));
  for (const [body, side] of [
    [at(-60, 100), 'left'],
    [at(900, 100), 'right'],
    [at(100, -40), 'top'],
    [at(100, 1310), 'bottom'],
  ]) {
    const [message] = await count(1, CUT, body);
    assert.equal(message, `Text is cut off by the ${side} edge of the piece`);
  }
  await count(1, CUT, at(1000, 100), { size: A3 });
  await none(CUT, at(100, 100), { size: A3 });
});

test('text-overflow reports text that is wholly outside', async () => {
  for (const [body, side] of [
    [at(1200, 100), 'right'],
    [at(100, -200), 'top'],
    [at(100, 1500), 'bottom'],
    [at(-2000, 100), 'left'],
  ]) {
    const [message] = await count(1, CUT, body);
    assert.equal(message, `Text is outside the piece, past the ${side} edge: nobody sees it`);
  }
});

test('text-overflow sees the cut through a wrapper or a body with overflow hidden', async () => {
  const wrapper = (body) => `<div style="position:relative;width:1080px;height:1350px;overflow:hidden">${body}</div>`;
  const hidden = { style: 'body{overflow:hidden;height:1350px}' };
  for (const body of [wrapper(at(900, 100)), wrapper(at(100, 1310)), wrapper(at(100, 1500))]) await count(1, CUT, body);
  await count(1, CUT, at(900, 100), hidden);
  await count(1, CUT, at(100, 1310), hidden);
  await none(CUT, wrapper(at(100, 100)), hidden);
  // A rule that scrolls to what is outside does not change the piece.
  await count(1, [CONTRAST, CUT], wrapper(at(100, 1500)));
  await count(1, [CONTRAST, CUT], at(100, 1500), hidden);
});

test('text-overflow counts the letters, not the line box, the font box or the last space', async () => {
  // Capitals with no descenders: the font box crosses the edge and the letters are whole.
  await none(CUT, at(100, -12, 'HOME', 'font-size:200px'));
  await none(CUT, at(100, 1350 - 190, 'HOME', 'font-size:200px'));
  await none(CUT, at(100, 0, 'Adopt a friend', 'line-height:0.8'));
  await none(CUT, `<div style="position:relative;width:1080px;height:1350px;overflow:hidden">${at(100, -12, 'HOME', 'font-size:200px;line-height:0.7;top:0')}</div>`);
  await none(CUT, at(0, 100, 'Adopt     ', 'white-space:pre;left:auto;right:-90px'));
  await count(1, CUT, at(100, -80, 'HOME', 'font-size:200px'));
});

test('text-overflow counts rotated text and the text of an SVG', async () => {
  await none(CUT, at(-200, 600, 'Adopt a friend', 'transform:rotate(-90deg);left:-200px'));
  await count(1, CUT, at(-300, 600, 'Adopt a friend', 'transform:rotate(-90deg)'));
  await none(CUT, at(10, 600, 'Adopt a friend', 'rotate:30deg'));
  await count(1, CUT, at(700, 600, 'Adopt a friend', 'rotate:30deg'));
  await none(CUT, svg(label('#111')));
  await count(1, CUT, svg('<text x="900" y="300" font-size="80">Adopt a friend</text>', 'overflow:visible'));
  await count(1, CUT, svg('<text x="900" y="300" font-size="80">Adopt a friend</text>'));
});

test('text-overflow leaves to the box what a box inside the piece cuts', async () => {
  const box = (more) => `<div style="position:absolute;left:700px;top:100px;width:300px;overflow:hidden;white-space:nowrap;${more}">Adopt a friend today and tomorrow</div>`;
  await none(CUT, box('text-overflow:ellipsis'));
  const [message] = await count(1, CUT, box(''));
  assert.match(message, /cut off on the right by/);
  await none(CUT, '<div style="height:0;overflow:hidden;position:absolute;top:1340px"><p>Closed</p></div>');
  await none(CUT, at(1200, 100, 'Adopt', 'opacity:0'));
});

test('text-overflow passes decoration cut on purpose when it says nothing of its own', async () => {
  const deco = (words) => `<div aria-hidden="true">${at(-60, 100, words, 'font-size:300px')}</div>`;
  const said = '<p style="margin-top:600px">Adopción de perros</p>';
  await none(CUT, deco('ADOPCION') + said);
  const [message] = await count(1, CUT, deco('GATOS') + said);
  assert.match(message, /says "gatos", which the piece says nowhere else/);
  await count(1, CUT, deco('PERROS'));
  await none(CUT, deco('<span>PER</span><span>ROS</span>') + said);
  await none(CUT, deco('***'));
});

const LENGTH = 'reflex/line-length';
const long = 'we rescue dogs and cats in the city and we look for a home for each of them '.repeat(4);

test('line-length counts the maximum on any block of a piece that wraps', async () => {
  const block = (width, size = 24, more = '') => `<div style="width:${width}px;font-size:${size}px;margin:40px;${more}">${long}</div>`;
  const [message] = await count(1, LENGTH, block(1000));
  assert.match(message, /About \d+ characters a line; prose should have at most 75/);
  await none(LENGTH, block(600));
  // No minimum, and a block on one line does not wrap.
  await none(LENGTH, block(200));
  await none(LENGTH, block(1000, 24, 'white-space:nowrap'));
  await none(LENGTH, `<div style="width:1000px;font-size:24px">Dogs<br>Cats<br>${'A home for each. '.repeat(3)}</div>`);
  await none(LENGTH, `<div aria-hidden="true">${block(1000)}</div>`);
  await count(1, LENGTH, block(1000, 18), { size: A3 });
  await none(LENGTH, block(1000), { size: null });
});
