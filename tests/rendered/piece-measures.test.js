// The helpers of dom.js that the rules of a graphic piece share.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { launch } from './browser.js';
import { installHelpers } from '../../plugins/playstyle/checker/rendered/dom.js';

let browser;
let page;
before(async () => {
  browser = await launch();
  page = await browser.newPage({ viewport: { width: 1080, height: 1350 } });
});
after(() => browser.close());

const load = async (body) => {
  await page.setContent(`<!doctype html><body style="margin:0;font:20px sans-serif">${body}</body>`);
  await page.evaluate(installHelpers);
};
const sizes = () =>
  page.evaluate(() =>
    Object.fromEntries(
      [...document.querySelectorAll('[id]')].map((el) => [el.id, Math.round(window.__playstyle.drawnTextSize(el) * 100) / 100]),
    ),
  );

test('the size of a text as drawn, with what is around it', async () => {
  const svg = (inside, more = '') => `<svg viewBox="0 0 100 100" width="400" height="400" ${more}>${inside}</svg>`;
  await load(
    '<p id="plain">a</p>' +
      '<div style="transform:scale(.5) rotate(20deg)"><p id="turned">a</p></div>' +
      '<div style="scale:3"><p id="scaled">a</p></div>' +
      '<div style="scale:1 4"><p id="stretched">a</p></div>' +
      '<p>a <span id="inline" style="transform:scale(5)">a</span></p>' +
      `<div style="zoom:2"><p id="zoomed">a</p>${svg('<text id="svgzoomed" y="20" font-size="10">a</text>')}</div>` +
      svg('<text id="svg" y="20" font-size="10">a</text><g transform="scale(2)"><text y="20" font-size="10"><tspan id="span">a</tspan></text></g>') +
      `<div style="transform:scale(.5)">${svg('<text id="svgturned" y="20" font-size="10">a</text>')}</div>` +
      svg('<foreignObject width="100" height="100"><p id="foreign" style="font-size:10px;scale:2">a</p></foreignObject>') +
      `<div style="zoom:2">${svg('<foreignObject width="100" height="100"><p id="foreignzoomed" style="font-size:10px">a</p></foreignObject>')}</div>`,
  );
  assert.deepEqual(await sizes(), {
    plain: 20,
    turned: 10,
    scaled: 60,
    stretched: 40,
    inline: 20,
    zoomed: 40,
    svgzoomed: 80,
    svg: 40,
    span: 80,
    svgturned: 20,
    foreign: 80,
    foreignzoomed: 80,
  });
});

test('the colour of a text, in HTML and in an SVG', async () => {
  await load(
    '<p id="html" style="color:rgb(1,2,3)">a</p>' +
      '<svg color="red"><linearGradient id="g"><stop offset="0"/></linearGradient>' +
      '<text id="fill" fill="rgb(4,5,6)" fill-opacity="0.5">a</text><text id="none" fill="none" stroke="red">a</text>' +
      '<text id="paint" fill="url(#g)">a</text></svg>',
  );
  const color = (id) => page.evaluate((i) => window.__playstyle.textColor(document.getElementById(i)), id);
  assert.deepEqual(await color('html'), [1, 2, 3, 1]);
  assert.deepEqual(await color('fill'), [4, 5, 6, 0.5]);
  assert.equal(await color('none'), null);
  assert.equal(await color('paint'), null);
});

test('the text a piece says leaves out what is decoration', async () => {
  await load('<h1>Adopt</h1><p aria-hidden="true">ADOPT</p><p hidden>No</p><svg><text y="20">Today</text></svg>');
  const said = await page.evaluate(() => window.__playstyle.spokenText().map(({ node }) => node.nodeValue));
  assert.deepEqual(said, ['Adopt', 'Today']);
});

const box = 'width="50" height="50"';

test('the codes, marked or by their name, with the distance they are scanned from', async () => {
  await load(
    `<div id="marked" data-code="0.3m" style="width:9px;height:9px"><img id="inside" src="qr.svg" ${box}></div>` +
      `<img id="far" data-code="1m" aria-hidden="true" ${box}><img id="empty" data-code ${box}><img id="unit" data-code="30cm" ${box}>` +
      `<img id="file" src="assets/shop-qr.svg?v=2" ${box}><img id="alt" alt="QR code of the shop" ${box}><svg id="qrcode" ${box}></svg>` +
      `<svg id="titled" ${box}><title>Código QR</title></svg><img id="no" src="data:image/png;base64,/qr/" alt="Marqrs" ${box}>` +
      `<img id="qr-hidden" style="display:none" ${box}>`,
  );
  const codes = await page.evaluate(() => window.__playstyle.codes().map(({ el, distance }) => [el.id, distance]));
  assert.deepEqual(codes, [
    ['marked', 0.3],
    ['far', 1],
    ['empty', null],
    ['unit', null],
    ['file', null],
    ['alt', null],
    ['qrcode', null],
    ['titled', null],
  ]);
});

test('a description names a code or a logo when it starts with the name or is short', async () => {
  await load(
    `<img id="photo" alt="Tres medallas con su código QR grabado" ${box}><img id="shop" alt="Código QR de la tienda de la esquina" ${box}>` +
      `<img id="en" alt="QR code of the shop at the corner" ${box}><img id="short" aria-label="Scan this QR" ${box}>` +
      `<img id="logo" alt="Logo de Huellitas, la medalla para perros" ${box}><img id="mark" alt="Huellitas ID logo" ${box}>` +
      `<img id="shirt" alt="A dog wearing a shirt with our logo" ${box}>`,
  );
  const ids = (name) => page.evaluate((n) => window.__playstyle[n]().map((c) => (c.el ?? c).id), name);
  assert.deepEqual(await ids('codes'), ['shop', 'en', 'short']);
  assert.deepEqual(await ids('logos'), ['logo', 'mark']);
});

test('the logos, marked or by their name, and not an ornament', async () => {
  await load(
    `<p id="marked" data-logo>Huellitas</p><img id="file" src="../../assets/logo-white.svg" ${box}><svg id="b" class="brand wordmark" ${box}></svg>` +
      `<img id="ornament" src="logo.svg" aria-hidden="true" ${box}><img id="no" src="logout.svg" alt="Catalogo" ${box}>`,
  );
  const logos = await page.evaluate(() => window.__playstyle.logos().map((el) => el.id));
  assert.deepEqual(logos, ['marked', 'file', 'b']);
});
