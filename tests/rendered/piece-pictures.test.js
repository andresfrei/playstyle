// The rules of a graphic piece that look at what is painted: text over a picture, QR codes and the
// pixels of pictures.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { fixtureDir, launch, run } from './browser.js';
import { checkUrls, rules } from '../../plugins/playstyle/checker/rendered/index.js';

const dir = mkdtempSync(join(tmpdir(), 'playstyle-pictures-'));
let browser;
before(async () => {
  browser = await launch();
});
after(async () => {
  await browser.close();
  rmSync(dir, { recursive: true, force: true });
});

const TEXT = 'floor/text-on-picture';
const CODE = 'floor/scannable-code';
const SHARP = 'finish/sharp-pictures';

let files = 0;
const page = (body, { size = '1080x1350', style = '' } = {}) => {
  const file = join(dir, `${files++}.html`);
  writeFileSync(
    file,
    `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="playstyle-mode" content="piece">` +
      `<meta name="playstyle:size" content="${size}"><title>t</title>` +
      `<style>body{margin:0;font:700 80px/1.2 sans-serif;color:#fff}p{margin:0}${style}</style></head><body>${body}</body></html>`,
  );
  return pathToFileURL(file).href;
};

const found = async (id, body, options, rule = rules.find((r) => r.id === id)) => {
  const result = await checkUrls([page(body, options)], { settleMs: 0, browser, rules: [rule] });
  assert.deepEqual(result.errors, []);
  return result.findings.map((f) => f.message);
};
const count = async (...args) => (await found(...args)).length;

for (const id of [TEXT, CODE, SHARP]) {
  test(`${id}: its fixtures`, async () => {
    assert.deepEqual(await run(browser, id, 'pass'), []);
    assert.equal((await run(browser, id, 'fail')).length, 1);
  });
}

// One colour painted as a picture, so that the ratio is exact.
const ground = (colour) => `linear-gradient(${colour},${colour})`;
const on = (colour, text = '<p>Adopt a friend</p>', extra = '') =>
  `<div style="width:1000px;height:600px;padding:40px;background:${ground(colour)};${extra}">${text}</div>`;
const small = (px, weight = 700, more = '') => `<p style="font-size:${px}px;font-weight:${weight};${more}">Adopt a friend</p>`;

test('text needs 4.5:1, and 3:1 when it is large at its seen size', async () => {
  // White on #767676 is 4.54:1, on #777 4.48:1, on #888 3.54:1 and on #999 2.85:1.
  assert.equal(await count(TEXT, on('#767676', small(40))), 0);
  assert.equal(await count(TEXT, on('#777', small(40))), 1);
  // On a phone 67 px are seen at 24.2 and 66 at 23.8.
  assert.equal(await count(TEXT, on('#888', small(67, 400))), 0);
  assert.equal(await count(TEXT, on('#888', small(66, 400))), 1);
  assert.equal(await count(TEXT, on('#999', small(90))), 1);
  // Bold: 52 px are seen at 18.8 and 51 at 18.4.
  assert.equal(await count(TEXT, on('#888', small(52))), 0);
  assert.equal(await count(TEXT, on('#888', small(51))), 1);
  const [message] = await found(TEXT, on('#888', small(51)));
  assert.match(message, /3\.54:1.*70%.*4\.5:1.*18\.4 px/);
});

test('on paper the seen size is that of the distance of reading', async () => {
  // Read from 1 m: 34 px are seen at 24.1 and 33 at 23.4.
  const poster = { size: '297x420mm' };
  assert.equal(await count(TEXT, on('#888', small(34, 400)), poster), 0);
  assert.equal(await count(TEXT, on('#888', small(33, 400)), poster), 1);
});

test('the colour and the opacity of the letters count', async () => {
  assert.equal(await count(TEXT, on('#000', small(40, 700, 'opacity:.5'))), 0);
  assert.equal(await count(TEXT, on('#000', small(40, 700, 'opacity:.4'))), 1);
  assert.equal(await count(TEXT, on('#000', small(40, 700, 'color:rgba(255,255,255,.4)'))), 1);
});

const halves = 'linear-gradient(90deg,#111 50%,#eee 50%)';
const across = (top, width = 1000) =>
  `<div style="width:1080px;height:600px;background:${halves}"></div><p style="position:absolute;top:${top}px;left:40px;width:${width}px;white-space:nowrap">Adopt a friend of yours today</p>`;

test('a line is looked at along its whole length, not only at its centre', async () => {
  // Light text over a picture half dark and half light.
  assert.equal(await count(TEXT, across(100)), 1);
  assert.equal(await count(TEXT, '<div style="width:1080px;height:600px;background:linear-gradient(90deg,#111,#222)"></div><p style="position:absolute;top:100px;left:40px">Adopt a friend</p>'), 0);
  // A line that starts on a plain ground and ends over the picture.
  const ends = (colour) =>
    `<div style="position:absolute;left:700px;top:0;width:380px;height:600px;background:${ground(colour)}"></div><p style="position:absolute;top:100px;left:40px;color:#111;white-space:nowrap">Adopt a friend of yours today</p>`;
  assert.equal(await count(TEXT, ends('#eee'), { style: 'body{background:#fff}' }), 0);
  assert.equal(await count(TEXT, ends('#333'), { style: 'body{background:#fff}' }), 1);
});

test('a scrim, a halo and an outline count as what is behind', async () => {
  const sky = (more, text = '') => `<div style="position:relative;width:1080px;height:600px;background:${ground('#eee')}">${more}<p style="position:absolute;top:400px;left:40px;${text}">Adopt a friend</p></div>`;
  assert.equal(await count(TEXT, sky('')), 1);
  assert.equal(await count(TEXT, sky('<div style="position:absolute;inset:300px 0 0;background:linear-gradient(transparent,rgba(0,0,0,.8) 30%)"></div>')), 0);
  assert.equal(await count(TEXT, sky('', 'text-shadow:0 0 6px #000,0 0 6px #000,0 0 6px #000,0 0 6px #000')), 0);
  assert.equal(await count(TEXT, sky('', '-webkit-text-stroke:12px #000;paint-order:stroke fill')), 0);
  // A stroke of the colour of the letters only makes them thicker.
  assert.equal(await count(TEXT, on('#111', '<p style="-webkit-text-stroke:2px #fff">Adopt a friend</p>')), 0);
  assert.equal(await count(TEXT, sky('', '-webkit-text-stroke:2px #fff')), 1);
});

test('text inside an SVG is judged, and a stroke there too', async () => {
  const svg = (colour, more = '') =>
    `<svg width="1080" height="600"><defs><linearGradient id="g"><stop offset="0" stop-color="${colour}"/><stop offset="1" stop-color="${colour}"/></linearGradient></defs>` +
    `<rect width="1080" height="600" fill="url(#g)"/><text x="40" y="200" font-size="80" fill="#fff" ${more}>Adopt a friend</text></svg>`;
  assert.equal(await count(TEXT, svg('#111')), 0);
  assert.equal(await count(TEXT, svg('#eee')), 1);
  assert.equal(await count(TEXT, svg('#eee', 'stroke="#000" stroke-width="10" paint-order="stroke"')), 0);
});

test('what is not seen, or says nothing, is left alone', async () => {
  const hidden = [
    small(80, 700, 'opacity:0'),
    small(80, 700, 'color:transparent'),
    small(80, 700, 'visibility:hidden'),
    '<p data-logo>Huellitas</p>',
    '<p style="mix-blend-mode:difference">Adopt a friend</p>',
    '<div style="position:relative"><p>Adopt a friend</p><div style="position:absolute;inset:0;background:#000"></div></div>',
  ];
  for (const body of hidden) assert.equal(await count(TEXT, on('#eee', body)), 0, body);
  // Text on a colour that is known is floor/contrast's.
  assert.equal(await count(TEXT, '<p>Adopt a friend</p>', { style: 'body{background:#eee}' }), 0);
});

test('a halo cast by a filter counts, as that of a text-shadow', async () => {
  const halo = 'drop-shadow(0 0 6px #000) drop-shadow(0 0 6px #000) drop-shadow(0 0 6px #000)';
  assert.equal(await count(TEXT, on('#eee', `<p style="filter:${halo}">Adopt a friend</p>`)), 0);
  const svg =
    '<svg width="0" height="0"><filter id="h" x="-50%" y="-50%" width="200%" height="200%">' +
    '<feMorphology in="SourceAlpha" operator="dilate" radius="6"/><feMerge><feMergeNode/><feMergeNode in="SourceGraphic"/></feMerge></filter></svg>';
  assert.equal(await count(TEXT, svg + on('#eee', '<p style="filter:url(#h)">Adopt a friend</p>')), 0);
});

test('a glow of the colour of the letters is part of them, and what is beyond it is judged', async () => {
  const glow = (colour) => `<p style="text-shadow:0 0 4px ${colour},0 0 10px ${colour},0 0 20px ${colour}">Adopt a friend</p>`;
  assert.equal(await count(TEXT, on('#111', glow('#fff'))), 0);
  assert.equal(await count(TEXT, on('#eee', glow('#fff'))), 1);
  const cast = '<p style="filter:drop-shadow(0 0 6px #fff) drop-shadow(0 0 6px #fff)">Adopt a friend</p>';
  assert.equal(await count(TEXT, on('#111', cast)), 0);
});

test('a letter of another text is not judged with the colour of this one', async () => {
  // A ribbon over most of a large title, and a text in the box of a turned one.
  const ribbon =
    '<p style="font-size:200px;line-height:1">ADOPT</p><div style="position:absolute;left:0;top:150px;width:1000px;background:linear-gradient(#e5e5e5,#e5e5e5);color:#111;font-size:60px;line-height:65px;white-space:nowrap">' +
    'Saturday at the square<br>from ten until noon</div>';
  assert.deepEqual(await found(TEXT, on('#111', ribbon, 'position:relative')), []);
});

test('nor is one in the box of a turned text', async () => {
  const card = (left, top) =>
    `<div style="position:absolute;left:${left}px;top:${top}px;width:190px;padding:5px;background:linear-gradient(#eee,#eee);color:#111;font-size:30px;line-height:34px">` +
    'free entry<br>all are free<br>come at ten<br>bring a toy<br>see you all</div>';
  const turned =
    '<p style="position:absolute;left:100px;top:300px;width:640px;transform:rotate(-45deg);white-space:nowrap;font-size:40px">Adopt a friend today or later</p>' +
    card(190, 100) +
    card(460, 370);
  assert.deepEqual(await found(TEXT, on('#111', turned, 'position:relative')), []);
});

test('text over other text, both over a picture, is judged', async () => {
  const at = (left, text) => `<p style="position:absolute;left:${left}px;top:100px;font-size:90px;white-space:nowrap">${text}</p>`;
  assert.equal(await count(TEXT, on('#111', at(40, 'ADOPT ADOPT') + at(60, 'Come on Saturday'), 'position:relative')), 2);
});

test('the colour of the letters is the one they are painted with', async () => {
  // Black on a white panel, both faded over black: 7.4:1 as painted.
  const panel = (colour, opacity, ink) =>
    on('#000', `<div style="opacity:${opacity};background:${colour};padding:20px;color:${ink}">${small(40)}</div>`);
  assert.equal(await count(TEXT, panel('#fff', 0.6, '#000')), 0);
  // White on a grey panel at .8: 3.3:1, not the 4 of the colour declared.
  const [faded] = await found(TEXT, panel('#888', 0.8, '#fff'));
  assert.match(faded, /3\.[23]\d:1/);
  // A veil painted over the text by mistake.
  const veil = (alpha) => on('#000', `<p>Adopt a friend</p><div style="position:absolute;inset:0;background:rgba(0,0,0,${alpha})"></div>`, 'position:relative');
  assert.equal(await count(TEXT, veil(0.3)), 0);
  assert.equal(await count(TEXT, veil(0.75)), 1);
});

test('faint letters of an SVG and outlined letters are judged', async () => {
  const svg = (ground, text) =>
    `<svg width="1080" height="600"><defs><linearGradient id="g"><stop offset="0" stop-color="${ground}"/><stop offset="1" stop-color="${ground}"/></linearGradient></defs>` +
    `<rect width="1080" height="600" fill="url(#g)"/><text x="40" y="200" font-size="80" ${text}>Adopt a friend</text></svg>`;
  assert.equal(await count(TEXT, svg('#111', 'fill="#fff" fill-opacity=".3"')), 1);
  const outline = '-webkit-text-stroke:2px #fff;color:transparent';
  for (const [colour, findings] of [['#111', 0], ['#eee', 1]]) {
    assert.equal(await count(TEXT, on(colour, `<p style="${outline}">Adopt a friend</p>`)), findings, colour);
    assert.equal(await count(TEXT, svg(colour, 'fill="none" stroke="#fff" stroke-width="2"')), findings, colour);
  }
});

test('decoration that says something new is judged, and an ornament is not', async () => {
  const faint = (text) => on('#eee', `<p>Adopt a friend</p><p aria-hidden="true">${text}</p>`);
  assert.equal(await count(TEXT, faint('Only today')), 2);
  assert.equal(await count(TEXT, faint('friend')), 1);
  assert.equal(await count(TEXT, on('#eee', '<p hidden style="display:block">Only today</p>')), 0);
});

test('the page is left as it was where its policy forbids style attributes set as text', async () => {
  const rule = rules.find((r) => r.id === TEXT);
  let states;
  const watched = {
    ...rule,
    check: async (p, ctx) => {
      const state = () =>
        p.evaluate(() =>
          [...document.querySelectorAll('p, span')].map((e) => [e.getAttribute('style'), getComputedStyle(e).color, e.style.cssText]),
        );
      states = [await state()];
      const result = await rule.check(p, ctx);
      states.push(await state());
      return result;
    },
  };
  const file = join(dir, `${files++}.html`);
  writeFileSync(
    file,
    '<!doctype html><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="style-src \'nonce-x\'; script-src \'nonce-x\'">' +
      '<meta name="playstyle-mode" content="piece"><meta name="playstyle:size" content="1080x1350">' +
      `<style nonce="x">body{margin:0;font:700 80px sans-serif}div{width:1000px;height:600px;background:${ground('#eee')}}</style>` +
      '<div><p id="a">Adopt <span>a friend</span></p></div><script nonce="x">document.getElementById("a").style.color = "rgb(255, 255, 255)"</script>',
  );
  const result = await checkUrls([pathToFileURL(file).href], { settleMs: 0, browser, rules: [watched] });
  assert.equal(result.findings.length, 2);
  assert.deepEqual(states[1], states[0]);
});

test('the page is left as it was', async () => {
  let states;
  const rule = rules.find((r) => r.id === TEXT);
  const watched = {
    ...rule,
    check: async (p, ctx) => {
      const state = () => p.evaluate(() => [document.documentElement.outerHTML, scrollX, scrollY]);
      states = [await state()];
      const result = await rule.check(p, ctx);
      states.push(await state());
      return result;
    },
  };
  const body = on('#eee', '<p style="color:#fff">Adopt <span style="color:#111">a friend</span></p><p>of yours</p><svg width="400" height="100"><text y="60" fill="#fff">today</text></svg>');
  assert.equal(await count(TEXT, body, {}, watched), 3);
  assert.deepEqual(states[1], states[0]);
});

// The code of the fixtures: 25 modules a side, drawn here with the margin and colours wanted.
const path = /d="([^"]+)"/.exec(readFileSync(join(fixtureDir, CODE, 'qr.svg'), 'utf8'))[1];
const MODULE = 8;
const qr = ({ quiet = 4, module = MODULE, dark = '#000', light = '#fff', mark = 'data-code="0.3m"', more = '' } = {}) => {
  const side = 25 + 2 * quiet;
  return (
    `<svg ${mark} width="${side * module}" height="${side * module}" viewBox="${4 - quiet} ${4 - quiet} ${side} ${side}"` +
    ` style="display:block;margin:100px;background:${light};${more}"><path d="${path}" fill="${dark}"/></svg>`
  );
};
const night = { style: 'body{background:#222}' };
const poster = { size: '297x420mm' };
// The px a module takes for a code of `mm` without its margin.
const moduleOf = (mm) => (mm * 96) / 25.4 / 25;

test('a code with four modules of margin, dark on light, passes, on a phone and on paper', async () => {
  for (const options of [night, { ...night, ...poster }]) assert.deepEqual(await found(CODE, qr(), options), []);
});

test('the margin is four modules of the ground around, up to the edge of the piece', async () => {
  const [message] = await found(CODE, qr({ quiet: 3 }), night);
  assert.match(message, /under 4 modules.*above 3\.0, below 3\.0, left 3\.0, right 3\.0.*32 px/);
  assert.equal(await count(CODE, qr({ quiet: 3.5 }), night), 1);
  // A light ground around the code is margin too.
  assert.equal(await count(CODE, qr({ quiet: 0 }), { style: 'body{background:#fff}' }), 0);
  const corner = (quiet) => `<div style="margin:-100px">${qr({ quiet })}</div>`;
  assert.equal(await count(CODE, corner(1)), 1);
  assert.equal(await count(CODE, corner(4)), 0);
  const near = (left) => `${qr()}<div style="position:absolute;top:150px;left:${left}px;width:20px;height:20px;background:#000"></div>`;
  // The code goes from 132 to 332 px: 4 modules end at 364.
  assert.equal(await count(CODE, near(356), { style: 'body{background:#fff}' }), 1);
  assert.equal(await count(CODE, near(366), { style: 'body{background:#fff}' }), 0);
});

test('a code is dark on light, with contrast enough', async () => {
  const [inverted] = await found(CODE, qr({ dark: '#fff', light: '#000' }), { style: 'body{background:#000}' });
  assert.match(inverted, /light on dark/);
  for (const [dark, light, findings] of [
    ['#1e3a5f', '#fde68a', 0],
    ['#000', '#f97316', 0],
    ['#facc15', '#fff', 1],
    ['#999', '#fff', 1],
    // 3.6:1 between two dark colours.
    ['#000', '#666', 1],
  ]) {
    const messages = await found(CODE, qr({ dark, light }), { style: `body{background:${light}}` });
    assert.equal(messages.length, findings, `${dark} on ${light}: ${messages}`);
    if (findings) assert.match(messages[0], /differ too little/);
  }
});

test('on paper a code measures a tenth of its distance, and never under 20 mm', async () => {
  const measures = (mm, distance) => count(CODE, qr({ module: moduleOf(mm), mark: `data-code="${distance}m"` }), poster);
  assert.equal(await measures(18, 0.1), 1);
  assert.equal(await measures(21, 0.1), 0);
  assert.equal(await measures(31, 0.3), 0);
  assert.equal(await measures(29, 0.3), 1);
  assert.equal(await measures(101, 1), 0);
  const [message] = await found(CODE, qr({ module: moduleOf(30), mark: 'data-code="1m"' }), poster);
  // To a tenth of a mm, as the pixels give it.
  assert.match(message, /(29\.9|30\.\d) mm.*100 mm.*1 m/);
  // On a phone the size is not looked at, nor the distance asked for.
  assert.equal(await count(CODE, qr({ module: 3 })), 0);
  assert.equal(await count(CODE, qr({ mark: 'data-code' })), 0);
  const [unsaid] = await found(CODE, qr({ mark: 'data-code' }), poster);
  assert.match(unsaid, /write data-code="0\.3m"/);
});

test('a code turned or drawn in style is read, and one that cannot be read is said so', async () => {
  const white = { style: 'body{background:#fff}' };
  assert.equal(await count(CODE, qr({ more: 'transform:rotate(12deg)' }), white), 0);
  assert.equal(await count(CODE, qr({ more: 'transform:rotate(45deg)' }), white), 0);
  assert.equal(await count(CODE, qr({ more: 'filter:blur(1px)' }), white), 0);
  // Round dots for modules, and a logo in the middle.
  const dots = [...path.matchAll(/M(\d+) (\d+)/g)]
    .map(([, x, y]) => [Number(x), Number(y)])
    .map(([x, y]) => {
      const finder = (x < 11 && y < 11) || (x >= 22 && y < 11) || (x < 11 && y >= 22);
      return finder ? `<rect x="${x}" y="${y}" width="1" height="1"/>` : `<circle cx="${x + 0.5}" cy="${y + 0.5}" r=".4"/>`;
    })
    .join('');
  const styled = `<svg data-code="0.3m" width="264" height="264" viewBox="0 0 33 33" style="margin:100px">${dots}<rect x="13" y="13" width="7" height="7" fill="#e11d48"/></svg>`;
  assert.equal(await count(CODE, styled, white), 0);
  for (const body of [
    qr({ more: 'filter:blur(8px)' }),
    `<div style="position:relative">${qr()}<div style="position:absolute;left:100px;top:100px;width:90px;height:90px;background:#e11d48"></div></div>`,
    '<div data-code="0.3m" style="width:200px;height:200px;margin:100px;background:radial-gradient(#000 30%,#fff 31%)"></div>',
  ]) {
    const [message] = await found(CODE, body, white);
    assert.match(message, /could not be read as a QR code/, body);
  }
});

test('a picture that nobody marked, and that only speaks of a code, is not taken for one', async () => {
  const white = { ...poster, style: 'body{background:#fff}' };
  const block = '<rect width="400" height="300" fill="#8a6"/>';
  const photo = (more, inside = '') => `<svg ${more} width="400" height="300">${block}${inside}</svg>`;
  assert.equal(await count(CODE, photo('aria-label="A tag with its QR code engraved"'), white), 0);
  // A small code that the picture shows.
  const engraved = `<g transform="translate(20 20) scale(2)"><rect width="33" height="33" fill="#fff"/><path d="${path}"/></g>`;
  assert.equal(await count(CODE, photo('aria-label="A tag with its QR code engraved"', engraved), white), 0);
  // Nor is one with a name for a code and none in it: an icon, a frame drawn around one.
  assert.equal(await count(CODE, photo('class="lucide lucide-qr-code"'), white), 0);
  assert.equal(await count(CODE, photo('id="qr-frame"'), white), 0);
  assert.equal(await count(CODE, photo('data-code="0.3m"'), white), 1);
  // One that fills its picture is a code, marked or not.
  assert.equal(await count(CODE, qr({ mark: 'aria-label="QR code"' }), white), 1);
});

test('a code marked on an inline wrapper is read in what it holds', async () => {
  const white = { style: 'body{background:#fff}' };
  const image = `<img src="${pathToFileURL(join(fixtureDir, CODE, 'qr.svg')).href}" style="width:264px;height:264px;margin:100px">`;
  for (const [open, close] of [
    ['<picture data-code="0.3m">', '</picture>'],
    ['<a href="#x" data-code="0.3m">', '</a>'],
    ['<p><span data-code="0.3m">', '</span></p>'],
  ]) {
    assert.deepEqual(await found(CODE, `${open}${image}${close}`, white), [], open);
  }
});

// A picture of the size wanted, drawn in the page that shows it.
const picture = async (width, height) => {
  const tab = await browser.newPage();
  const url = await tab.evaluate(
    ([w, h]) => {
      const canvas = Object.assign(document.createElement('canvas'), { width: w, height: h });
      canvas.getContext('2d').fillRect(0, 0, w / 2, h);
      return canvas.toDataURL();
    },
    [width, height],
  );
  await tab.close();
  return url;
};

test('a picture has a pixel for each px drawn, and 200 for each inch on paper', async () => {
  const square = await picture(400, 400);
  const img = (size) => `<img src="${square}" style="width:${size}px;height:${size}px">`;
  assert.equal(await count(SHARP, img(400)), 0);
  assert.equal(await count(SHARP, img(401)), 0);
  assert.equal(await count(SHARP, img(410)), 1);
  // 400 px are enough for 192 px on paper, and not for 196.
  assert.equal(await count(SHARP, img(192), poster), 0);
  assert.equal(await count(SHARP, img(196), poster), 1);
  const [message] = await found(SHARP, img(800));
  assert.match(message, /has 400x400 px, is drawn at 800x800 and needs 800x800/);
});

test('what counts is the part shown at its real scale', async () => {
  const wide = await picture(400, 200);
  const img = (style) => `<img src="${wide}" style="${style}">`;
  const box = 'width:400px;height:400px';
  assert.equal(await count(SHARP, img(`${box};object-fit:contain`)), 0);
  assert.equal(await count(SHARP, img(`${box};object-fit:cover`)), 1);
  assert.equal(await count(SHARP, img(`${box};object-fit:none`)), 0);
  assert.equal(await count(SHARP, img('width:300px;transform:scale(1.3)')), 0);
  assert.equal(await count(SHARP, img('width:300px;transform:scale(2)')), 1);
  const ground = (size, extra = '') => `<div style="width:400px;height:400px;background:url(${wide}) ${extra};background-size:${size}"></div>`;
  assert.equal(await count(SHARP, ground('contain')), 0);
  assert.equal(await count(SHARP, ground('cover')), 1);
  assert.equal(await count(SHARP, ground('auto')), 0);
  assert.equal(await count(SHARP, ground('100% auto')), 0);
  assert.equal(await count(SHARP, ground('600px')), 1);
  assert.equal(await count(SHARP, ground('150% 150%', 'no-repeat')), 1);
});

test('pictures of a pseudo-element, a border, an SVG and a canvas are looked at', async () => {
  const wide = await picture(400, 200);
  const pseudo = (size) => `.a::after{content:"";display:block;width:${size}px;height:${size / 2}px;background:url(${wide}) center/cover}`;
  assert.equal(await count(SHARP, '<div class="a"></div>', { style: pseudo(400) }), 0);
  assert.equal(await count(SHARP, '<div class="a"></div>', { style: pseudo(600) }), 1);
  assert.equal(await count(SHARP, '<p>Adopt</p>', { style: `body{width:1080px;height:1350px;background:url(${wide}) center/cover}` }), 1);
  const border = (width) => `<div style="width:600px;height:600px;border:${width}px solid;border-image:url(${wide}) 50"></div>`;
  assert.equal(await count(SHARP, border(50)), 0);
  assert.equal(await count(SHARP, border(80)), 1);
  const svg = (width, box = 400) => `<svg width="${width}" height="${width}" viewBox="0 0 ${box} ${box}"><image href="${wide}" width="400" height="200"/></svg>`;
  assert.equal(await count(SHARP, svg(400)), 0);
  assert.equal(await count(SHARP, svg(600)), 1);
  assert.equal(await count(SHARP, svg(600, 600)), 0);
  assert.equal(await count(SHARP, '<canvas width="400" height="200" style="width:400px"></canvas>'), 0);
  assert.equal(await count(SHARP, '<canvas width="400" height="200" style="width:600px"></canvas>'), 1);
});

test('the blur and the transform of a pseudo-element are read', async () => {
  const wide = await picture(400, 200);
  const before = (width, more) =>
    `.a::before{content:"";display:block;width:${width}px;height:${width / 2}px;background:url(${wide}) center/cover;${more}}`;
  const of = (width, more) => count(SHARP, '<div class="a"></div>', { style: before(width, more) });
  assert.equal(await of(600, 'filter:blur(30px)'), 0);
  assert.equal(await of(400, 'transform:scale(2)'), 1);
  assert.equal(await of(400, 'scale:2'), 1);
});

test('a pixelated picture enlarged a whole number of times keeps its edges', async () => {
  const wide = await picture(400, 200);
  const img = (width, rendering) => `<img src="${wide}" style="width:${width}px;image-rendering:${rendering}">`;
  assert.equal(await count(SHARP, img(1200, 'pixelated')), 0);
  assert.equal(await count(SHARP, img(800, 'crisp-edges')), 0);
  assert.equal(await count(SHARP, img(1000, 'pixelated')), 1);
});

test('a background sized with calc() and a photo in a pattern are measured', async () => {
  const wide = await picture(400, 200);
  const ground = (size) => `<div style="width:600px;height:600px;background:url(${wide});background-size:${size}"></div>`;
  assert.equal(await count(SHARP, ground('calc(100% - 200px) auto')), 0);
  assert.equal(await count(SHARP, ground('calc(100% + 200px) auto')), 1);
  // As design tools export a photo that fills a shape.
  const filled = (width) =>
    `<svg width="${width}" height="${width / 2}" viewBox="0 0 400 200"><defs><pattern id="p" patternContentUnits="objectBoundingBox" width="1" height="1">` +
    `<use href="#i" transform="scale(0.0025 0.005)"/></pattern><image id="i" width="400" height="200" href="${wide}"/></defs>` +
    '<rect width="400" height="200" fill="url(#p)"/></svg>';
  assert.equal(await count(SHARP, filled(400)), 0);
  assert.equal(await count(SHARP, filled(800)), 1);
});

test('a vector, a blurred picture and one that does not load are left alone', async () => {
  const wide = await picture(40, 20);
  const vector = "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='4' height='4'/%3E";
  assert.equal(await count(SHARP, `<img src="${vector}" style="width:600px;height:600px">`), 0);
  assert.equal(await count(SHARP, `<img src="${wide}" style="width:600px;filter:blur(20px)">`), 0);
  assert.equal(await count(SHARP, `<img src="${wide}" style="width:600px;filter:blur(2px)">`), 1);
  assert.equal(await count(SHARP, '<img src="missing.png" style="width:600px;height:600px">'), 0);
  assert.equal(await count(SHARP, `<img src="${wide}" style="width:600px;display:none">`), 0);
});
