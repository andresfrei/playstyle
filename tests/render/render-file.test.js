import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { execFile, execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { parseArgs, UsageError } from '../../plugins/playstyle/scripts/render-file.js';
import { LAUNCH, renderFile } from '../../plugins/playstyle/render/file.js';

const here = dirname(fileURLToPath(import.meta.url));
const fixtures = resolve(here, '../fixtures/render');
const script = resolve(here, '../../plugins/playstyle/scripts/render-file.js');

const temp = () => mkdtempSync(join(tmpdir(), 'playstyle-file-'));

// The size a PNG says in its header.
const sizeOf = (path) => {
  const bytes = readFileSync(path);
  return [bytes.readUInt32BE(16), bytes.readUInt32BE(20)];
};

// Chromium writes the page objects of a PDF uncompressed, so its bytes say how many there are. What
// follows its first end is the update with the TrimBox, which holds the page again.
function assertPdf(path, width, height) {
  const text = readFileSync(path, 'latin1').split('%%EOF')[0];
  assert.equal(text.match(/\/Type\s*\/Page\b/g)?.length, 1, 'one page');
  const [, w, h] = /\/MediaBox\s*\[\s*0 0 ([\d.]+) ([\d.]+)\s*\]/.exec(text);
  assert.ok(Math.abs(w - width) <= 1 && Math.abs(h - height) <= 1, `MediaBox ${w}x${h}`);
}

const hasPdftoppm = (() => {
  try {
    execFileSync('pdftoppm', ['-v'], { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
})();

test('parseArgs reads the sizes, the outputs and the options', () => {
  const o = parseArgs(['--size', '297x420mm', '--out', 'a.png', '--out', 'a.PDF', '--theme', 'dark', 'p.html']);
  assert.deepEqual(o.size.px, { width: 1123, height: 1587 });
  assert.deepEqual([o.size.unit, o.size.value], ['mm', { width: 297, height: 420 }]);
  assert.deepEqual(o.outs.map((out) => out.format), ['png', 'pdf']);
  assert.deepEqual([o.theme, o.timeout, o.html], ['dark', 30000, resolve('p.html')]);
  assert.deepEqual(parseArgs(['--size', '8.5x11in', '--out', 'a.pdf', 'p.html']).size.px, { width: 816, height: 1056 });
  assert.equal(parseArgs(['--size', '10x20', '--out', 'a.png', 'p.html']).size.unit, 'px');
});

test('parseArgs refuses bad input', () => {
  const size = ['--size', '10x10'];
  const out = ['--out', 'a.png'];
  for (const argv of [
    [], [...out, 'p.html'], [...size, 'p.html'], [...size, ...out],
    [...size, ...out, 'p.html', 'q.html'], [...size, '--out', 'p.html', 'p.html'],
    ['--size', '10', ...out, 'p.html'], ['--size', '10.5x10', ...out, 'p.html'],
    ['--size', '0x10', ...out, 'p.html'], ['--size', '20001x10', ...out, 'p.html'],
    ['--size', '10x10cm', ...out, 'p.html'],
    [...size, ...out, '--theme', 'a b', 'p.html'], [...size, ...out, '--timeout', '0', 'p.html'],
    [...size, ...out, '--nope', 'p.html'], [...size, '--out'],
  ]) assert.throws(() => parseArgs(argv), UsageError, JSON.stringify(argv));
});

test('parseArgs reads --scale, for a PNG alone and up to the largest side', () => {
  const base = ['--size', '390x844', '--out', 'a.png', 'p.html'];
  assert.equal(parseArgs(base).scale, 1);
  assert.equal(parseArgs([...base, '--scale', '3']).scale, 3);
  for (const value of ['0', '5', '1.5', '-1', 'two', '']) {
    assert.throws(() => parseArgs([...base, '--scale', value]), UsageError, value);
  }
  assert.throws(() => parseArgs([...base, '--out', 'a.pdf', '--scale', '2']), /PNG alone/);
  assert.equal(parseArgs([...base, '--out', 'a.pdf', '--scale', '1']).scale, 1);
  assert.throws(() => parseArgs(['--size', '390x10001', '--out', 'a.png', 'p.html', '--scale', '2']), /over 20000/);
});

test('parseArgs reads --bleed, and refuses it without a PDF or out of its limits', () => {
  const base = ['--size', '297x420mm', '--out', 'a.pdf', 'p.html'];
  assert.equal(parseArgs(base).bleed, undefined);
  const { bleed } = parseArgs([...base, '--bleed', '3mm']);
  assert.deepEqual([bleed.text, Math.round(bleed.px * 100) / 100], ['3mm', 11.34]);
  assert.deepEqual(parseArgs([...base, '--bleed', '12']).bleed, { px: 12, text: '12px' });
  assert.equal(parseArgs([...base, '--bleed', '0.125in']).bleed.px, 12);
  for (const value of ['0', '0mm', '-3mm', '26mm', '2in', '1.5', '1.5px', '3cm', '3x3', '']) {
    assert.throws(() => parseArgs([...base, '--bleed', value]), UsageError, value);
  }
  assert.throws(() => parseArgs([...base, '--bleed']), UsageError);
  assert.throws(() => parseArgs(['--size', '10x10', '--out', 'a.png', '--bleed', '3mm', 'p.html']), UsageError);
});

describe('render of a local file', { concurrency: true }, () => {
  let browser;
  let reason;
  before(async () => {
    try {
      browser = await chromium.launch(LAUNCH);
    } catch (error) {
      reason = `Chromium is not available: ${String(error.message).split('\n')[0]}`;
    }
  });
  after(() => browser?.close());
  const it = (name, run) => test(name, (t) => (browser ? run(t) : t.skip(reason)));

  // Renders a fixture (or a path) into a new folder.
  async function render(html, { size = '300x200', names = ['o.png'], args = [] } = {}) {
    const dir = temp();
    const outs = names.map((name) => join(dir, name));
    const argv = ['--size', size, ...outs.flatMap((out) => ['--out', out]), ...args, resolve(fixtures, html)];
    const result = await renderFile(parseArgs(argv), browser);
    return { ...result, paths: outs, messages: result.errors.map((e) => e.message).join('\n') };
  }

  // The colour of one pixel of a PNG, read by the browser.
  async function pixel(path, x = 0, y = 0) {
    const page = await browser.newPage();
    try {
      return await page.evaluate(
        async ([base64, px, py]) => {
          const bytes = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
          const bitmap = await createImageBitmap(new Blob([bytes], { type: 'image/png' }));
          const paint = new OffscreenCanvas(bitmap.width, bitmap.height).getContext('2d');
          paint.drawImage(bitmap, 0, 0);
          return [...paint.getImageData(px, py, 1, 1).data.slice(0, 3)];
        },
        [readFileSync(path).toString('base64'), x, y],
      );
    } finally {
      await page.close();
    }
  }

  const rasterize = (pdf, dpi = 96) => {
    execFileSync('pdftoppm', ['-r', String(dpi), '-png', '-singlefile', pdf, `${pdf}-seen`]);
    return `${pdf}-seen.png`;
  };

  // How many pixels of `inner` differ by more than `by` in a channel from those of `outer` that
  // are `offset` px in from its corner.
  async function differing(inner, outer, offset, [width, height], by) {
    const page = await browser.newPage();
    try {
      return await page.evaluate(
        async ([a, b, o, w, h, limit]) => {
          const read = async (base64) => {
            const bytes = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
            const bitmap = await createImageBitmap(new Blob([bytes], { type: 'image/png' }));
            const paint = new OffscreenCanvas(bitmap.width, bitmap.height).getContext('2d');
            paint.drawImage(bitmap, 0, 0);
            return paint;
          };
          const [one, two] = [await read(a), await read(b)];
          const x = one.getImageData(0, 0, w, h).data;
          const y = two.getImageData(o, o, w, h).data;
          let count = 0;
          for (let i = 0; i < x.length; i += 4) {
            if ([0, 1, 2].some((c) => Math.abs(x[i + c] - y[i + c]) > limit)) count++;
          }
          return count / (w * h);
        },
        [readFileSync(inner).toString('base64'), readFileSync(outer).toString('base64'), offset, width, height, by],
      );
    } finally {
      await page.close();
    }
  }

  // The corners and the middle of each side of the rasterized page, one px in.
  async function edges(png) {
    const [width, height] = sizeOf(png);
    const at = [];
    for (const x of [1, Math.floor(width / 2), width - 2]) {
      for (const y of [1, Math.floor(height / 2), height - 2]) {
        if (x !== Math.floor(width / 2) || y !== Math.floor(height / 2)) at.push([x, y]);
      }
    }
    const colours = [];
    for (const [x, y] of at) colours.push({ x, y, colour: await pixel(png, x, y) });
    return colours;
  }

  const close = (colour, expected, by = 12) => colour.every((v, i) => Math.abs(v - expected[i]) <= by);
  const sidesWarned = (warnings) => warnings.map((w) => /^the ground does not reach the bleed on the (\w+):/.exec(w)?.[1]);

  it('makes an A3 with 3 mm of bleed, one page of 303x426 mm, and leaves the PNG as it is', async () => {
    const plain = await render('bleed-layout.html', { size: '297x420mm', names: ['o.png', 'o.pdf'] });
    const bled = await render('bleed-layout.html', { size: '297x420mm', names: ['o.png', 'o.pdf'], args: ['--bleed', '3mm'] });
    assert.deepEqual([plain.errors, bled.errors], [[], []]);
    // Its green band ends at the top left corner of the cut, and that is said.
    assert.deepEqual(sidesWarned(bled.warnings), ['left', 'top']);
    assert.deepEqual(bled.outputs, [
      { path: bled.paths[0], format: 'png', width: 1123, height: 1587, unit: 'px' },
      { path: bled.paths[1], format: 'pdf', width: 303, height: 426, unit: 'mm', bleed: '3mm' },
    ]);
    assertPdf(bled.paths[1], 858.9, 1207.56);
    assert.ok(readFileSync(plain.paths[0]).equals(readFileSync(bled.paths[0])), 'the same PNG');
  });

  it('moves nothing inside the cut: vw, vh, %, fixed, media queries and text', async (t) => {
    if (!hasPdftoppm) return t.diagnostic('pdftoppm is not here: the inside was not compared');
    const size = '297x420mm';
    const plain = await render('bleed-layout.html', { size, names: ['o.pdf'] });
    const bled = await render('bleed-layout.html', { size, names: ['o.pdf'], args: ['--bleed', '3mm'] });
    // At 127 dpi the 3 mm are 15 px exactly.
    const [a, b] = [rasterize(plain.paths[0], 127), rasterize(bled.paths[0], 127)];
    // pdftoppm rounds a page up, so there may be 1 px more, left out of the comparison.
    const near = (size, expected) => size.every((side, i) => side - expected[i] >= 0 && side - expected[i] <= 2);
    assert.ok(near(sizeOf(a), [1485, 2100]) && near(sizeOf(b), [1515, 2130]), `${sizeOf(a)} ${sizeOf(b)}`);
    // Antialias only: under 1 px in 1000 may differ by more than 8 of 255.
    const share = await differing(a, b, 15, [1485, 2100], 8);
    assert.ok(share < 0.001, `${share} of the pixels differ`);
  });

  it('covers the bleed with a ground of one colour, and with a gradient mirrored at the edges', async (t) => {
    for (const html of ['bleed-solid.html', 'bleed-gradient.html']) {
      const { errors, warnings, paths } = await render(html, { names: ['o.pdf'], args: ['--bleed', '12px'] });
      assert.deepEqual([errors, warnings], [[], []], html);
      assertPdf(paths[0], 243, 168);
      if (!hasPdftoppm) {
        t.diagnostic('pdftoppm is not here: the bleed was not looked at');
        continue;
      }
      const seen = rasterize(paths[0]);
      assert.deepEqual(sizeOf(seen), [324, 224]);
      for (const { x, y, colour } of await edges(seen)) {
        const expected =
          html === 'bleed-solid.html' ? [51, 102, 153] : x < 12 ? [255, 0, 0] : x > 312 ? [0, 0, 255] : [128, 0, 128];
        assert.ok(close(colour, expected), `${html} at ${x},${y}: ${colour}`);
      }
    }
  });

  it('shows in the bleed a photo placed beyond the frame, though the body hides its overflow', async (t) => {
    // Stretched over an A3, the photo's grain is some px wide: it is not a ground that stops.
    const large = await render('bleed-photo.html', { size: '297x420mm', names: ['o.pdf'], args: ['--bleed', '12px'] });
    assert.deepEqual([large.errors, large.warnings], [[], []]);
    const { errors, warnings, paths } = await render('bleed-photo.html', { names: ['o.pdf'], args: ['--bleed', '12px'] });
    assert.deepEqual([errors, warnings], [[], []]);
    if (!hasPdftoppm) return t.diagnostic('pdftoppm is not here: the bleed was not looked at');
    for (const { x, y, colour } of await edges(rasterize(paths[0]))) {
      assert.ok(!close(colour, [255, 255, 255], 30), `white at ${x},${y}`);
    }
  });

  it('warns on the sides where a photo does not reach the bleed', async () => {
    const sides = async (theme) => {
      const { errors, warnings, paths } = await render('bleed-photo.html', {
        names: ['o.pdf'], args: ['--bleed', '12px', '--theme', theme],
      });
      assert.deepEqual(errors, []);
      assert.equal(existsSync(paths[0]), true, 'a warning, not an error');
      return sidesWarned(warnings);
    };
    assert.deepEqual(await sides('flush'), ['left', 'top', 'right', 'bottom']);
    assert.deepEqual(await sides('short'), ['right']);
  });

  // The sides warned of for a fixture under a theme.
  async function warned(html, theme, bleed = '12px') {
    const { errors, warnings } = await render(html, { names: ['o.pdf'], args: ['--bleed', bleed, '--theme', theme] });
    assert.deepEqual(errors, []);
    // Without the other warnings, such as content larger than the bleed.
    return sidesWarned(warnings).filter(Boolean);
  }

  for (const angle of ['45', '20', '8']) {
    it(`does not warn of an edge slanted ${angle} degrees of a shape that goes on past the cut`, async () => {
      assert.deepEqual(await warned('bleed-slant.html', `a${angle}`), []);
    });
  }

  for (const [theme, name] of [['crossing', 'a circle that crosses the cut'], ['just', 'a circle that goes just past the bleed']]) {
    it(`does not warn of ${name}`, async () => {
      assert.deepEqual(await warned('bleed-circle.html', theme), []);
    });
  }

  it('warns of a slanted band and of a circle that are clipped at the cut', async () => {
    for (const angle of ['45', '20', '8']) {
      assert.deepEqual(await warned('bleed-slant.html', `a${angle}-flush`), ['top'], angle);
    }
    assert.deepEqual(await warned('bleed-circle.html', 'crossing-flush'), ['top', 'bottom']);
    assert.deepEqual(await warned('bleed-circle.html', 'just-flush'), ['left', 'top', 'right', 'bottom']);
  });

  it('warns of a ground that stops 1 mm outside or inside the cut, or on a tenth of a side at it', async () => {
    const all = ['left', 'top', 'right', 'bottom'];
    assert.deepEqual(await warned('bleed-short.html', 'outside', '3mm'), all);
    assert.deepEqual(await warned('bleed-short.html', 'inside', '3mm'), all);
    assert.deepEqual(await warned('bleed-short.html', 'tenth'), ['top']);
  });

  it('warns of a ground that does not reach, under a slanted band that goes on', async () => {
    for (const angle of ['45', '20', '8']) {
      assert.deepEqual(await warned('bleed-slant.html', `a${angle}-over`), ['left', 'top', 'right', 'bottom'], angle);
    }
  });

  it('refuses a drawing that the bleed would change, however little of it, and leaves no file', async () => {
    for (const [html, size] of [['bleed-child.html', '300x200'], ['bleed-moved.html', '297x420mm']]) {
      const dir = temp();
      const outs = [join(dir, 'o.png'), join(dir, 'o.pdf')];
      for (const out of outs) writeFileSync(out, 'an earlier run');
      const argv = ['--size', size, '--out', outs[0], '--out', outs[1], '--bleed', '12px', join(fixtures, html)];
      const { outputs, errors, warnings } = await renderFile(parseArgs(argv), browser);
      assert.deepEqual([outputs, warnings, errors.length], [[], [], 1], html);
      assert.match(errors[0].message, /^the bleed would change the drawing inside the cut: \d+ px .*html > body/, html);
      assert.deepEqual(outs.map(existsSync), [false, false], html);
    }
  });

  it('cuts at the bleed what is larger than the frame, shrinking nothing', async (t) => {
    const { errors, warnings, paths } = await render('overflow.html', { names: ['o.pdf'], args: ['--bleed', '12px'] });
    assert.deepEqual(errors, []);
    assert.equal(warnings[0], 'the content is 600x600, larger than the 300x200 frame');
    assertPdf(paths[0], 243, 168);
    if (!hasPdftoppm) return t.diagnostic('pdftoppm is not here: the picture of the PDF was not looked at');
    const seen = rasterize(paths[0]);
    // The blue band ends 100 px into the frame, and both colours go to the right edge of the page.
    assert.deepEqual(await pixel(seen, 320, 102), [0, 0, 255]);
    assert.deepEqual(await pixel(seen, 320, 122), [0, 255, 0]);
  });

  it('keeps the colours, the sheet, the theme and the failures with bleed', async (t) => {
    const atpage = await render('atpage.html', { names: ['o.pdf'], args: ['--bleed', '12px'] });
    assert.deepEqual(atpage.errors, []);
    assertPdf(atpage.paths[0], 243, 168);
    const themed = await render('screen.html', { names: ['o.pdf'], args: ['--bleed', '12px', '--theme', 'dark'] });
    assert.deepEqual(themed.errors, []);
    if (hasPdftoppm) assert.deepEqual(await pixel(rasterize(themed.paths[0]), 1, 1), [0, 0, 128]);
    else t.diagnostic('pdftoppm is not here: the colour was not looked at');
    const broken = await render('broken.html', { names: ['o.pdf'], args: ['--bleed', '12px'] });
    assert.match(broken.messages, /font not loaded: gone/);
    assert.equal(existsSync(broken.paths[0]), false);
  });

  it('writes a PNG and a PDF of exactly the size in px', async () => {
    const { outputs, errors, warnings, paths } = await render('screen.html', { names: ['o.png', 'o.pdf'] });
    assert.deepEqual([errors, warnings], [[], []]);
    assert.deepEqual(outputs, [
      { path: paths[0], format: 'png', width: 300, height: 200, unit: 'px' },
      { path: paths[1], format: 'pdf', width: 300, height: 200, unit: 'px' },
    ]);
    assert.deepEqual(sizeOf(paths[0]), [300, 200]);
    assertPdf(paths[1], 225, 150);
  });

  it('gives a PNG with more pixels for each px and the same layout', async () => {
    const { outputs, errors, paths } = await render('screen.html', { args: ['--scale', '3'] });
    assert.deepEqual(errors, []);
    assert.deepEqual(sizeOf(paths[0]), [900, 600]);
    assert.deepEqual([outputs[0].width, outputs[0].height], [900, 600]);
    // The card is 100x60 px at 100 px from the left: its corners, three times as far.
    const white = [255, 255, 255];
    const green = [0, 255, 0];
    assert.deepEqual(await pixel(paths[0], 300, 0), white);
    assert.deepEqual(await pixel(paths[0], 599, 179), white);
    assert.deepEqual(await pixel(paths[0], 299, 0), green);
    assert.deepEqual(await pixel(paths[0], 600, 179), green);
  });

  it('takes mm, with the px used in the PNG and the mm in the PDF', async () => {
    const { outputs, errors, paths } = await render('screen.html', { size: '100x50.5mm', names: ['o.png', 'o.pdf'] });
    assert.deepEqual(errors, []);
    assert.deepEqual(outputs.map((o) => [o.width, o.height, o.unit]), [[378, 191, 'px'], [100, 50.5, 'mm']]);
    assert.deepEqual(sizeOf(paths[0]), [378, 191]);
    assertPdf(paths[1], 283.46, 143.15);
  });

  it('keeps the frame and warns when the content is larger, shrinking nothing', async (t) => {
    const { errors, warnings, paths } = await render('overflow.html', { names: ['o.png', 'o.pdf'] });
    assert.deepEqual(errors, []);
    assert.deepEqual(warnings, ['the content is 600x600, larger than the 300x200 frame']);
    assert.deepEqual(sizeOf(paths[0]), [300, 200]);
    assertPdf(paths[1], 225, 150);
    if (!hasPdftoppm) return t.diagnostic('pdftoppm is not here: the picture of the PDF was not looked at');
    // The blue band is 100 px of the frame's 200; scaled down to fit, it would end sooner.
    const seen = rasterize(paths[1]);
    assert.deepEqual(await pixel(seen, 290, 90), [0, 0, 255]);
    assert.deepEqual(await pixel(seen, 290, 110), [0, 255, 0]);
  });

  it('sets the theme on the root and emulates the colour scheme, in the PDF too', async () => {
    const ground = async (html, ...args) => {
      const { errors, paths } = await render(html, { names: ['o.png', 'o.pdf'], args });
      assert.deepEqual(errors, []);
      if (hasPdftoppm) assert.deepEqual(await pixel(rasterize(paths[1])), await pixel(paths[0]));
      return pixel(paths[0]);
    };
    assert.deepEqual(await ground('screen.html'), [0, 255, 0]);
    assert.deepEqual(await ground('screen.html', '--theme', 'brand'), [255, 0, 0]);
    assert.deepEqual(await ground('screen.html', '--theme', 'dark'), [0, 0, 128]);
    assert.deepEqual(await ground('media.html', '--theme', 'dark'), [0, 0, 255]);
    assert.deepEqual(await ground('media.html', '--theme', 'brand'), [0, 255, 0]);
  });

  it('does not let @page change the sheet', async (t) => {
    const { errors, paths } = await render('atpage.html', { names: ['o.pdf'] });
    assert.deepEqual(errors, []);
    assertPdf(paths[0], 225, 150);
    if (!hasPdftoppm) return t.diagnostic('pdftoppm is not here: the margins were not looked at');
    assert.deepEqual(await pixel(rasterize(paths[0]), 10, 10), [255, 0, 0]);
  });

  it('names everything that did not load, and leaves no file, not even an earlier one', async () => {
    const dir = temp();
    const outs = [join(dir, 'o.png'), join(dir, 'o.pdf')];
    for (const out of outs) writeFileSync(out, 'an earlier run');
    const argv = ['--size', '300x200', '--out', outs[0], '--out', outs[1], join(fixtures, 'broken.html')];
    const { outputs, errors } = await renderFile(parseArgs(argv), browser);
    const messages = errors.map((e) => e.message).join('\n');
    assert.deepEqual(outputs, []);
    for (const name of ['no-sheet.css', 'no-ground.png', 'no-image.png', 'no-font.woff2', '%7B%7Bphoto']) {
      assert.match(messages, new RegExp(`ERR_FILE_NOT_FOUND: file:.*${name}`));
    }
    assert.match(messages, /font not loaded: gone/);
    assert.match(messages, /page error: .*broken on purpose/);
    assert.match(messages, /sprite\.svg.*cannot take a mask or an SVG <use>/);
    assert.deepEqual(outs.map(existsSync), [false, false]);
  });

  it('names every remote address the page asks for', async () => {
    const { messages, paths } = await render('remote.html');
    for (const url of [
      'https://fonts.example.com/a.css', 'http://127.0.0.1:8080/logo.png', 'ws://localhost:8081/',
    ]) assert.ok(messages.includes(`reaches no network): ${url}`), messages);
    assert.equal(existsSync(paths[0]), false);
  });

  it('refuses a page of one colour', async () => {
    const { messages, paths } = await render('blank.html', { names: ['o.pdf'] });
    assert.match(messages, /the page is blank/);
    assert.equal(existsSync(paths[0]), false);
  });

  it('gives up after the timeout', async () => {
    const { messages, paths } = await render('endless.html', { args: ['--timeout', '2500'] });
    assert.match(messages, /not finished after 2500 ms/);
    assert.equal(existsSync(paths[0]), false);
  });

  it('refuses a file that is missing or not .html, and removes the earlier picture', async () => {
    for (const [html, cause] of [['none.html', /no such file/], ['screen.css', /not an \.html file/]]) {
      const out = join(temp(), 'o.png');
      writeFileSync(out, 'an earlier run');
      const { errors } = await renderFile(parseArgs(['--size', '10x10', '--out', out, join(fixtures, html)]), browser);
      assert.match(errors[0].message, cause);
      assert.equal(existsSync(out), false);
    }
  });

  it('runs from the command line through a symlink, and answers in JSON', async () => {
    const dir = temp();
    const link = join(dir, 'render-file.js');
    symlinkSync(script, link);
    const run = async (...args) => {
      try {
        const { stdout } = await promisify(execFile)(process.execPath, [link, ...args]);
        return { code: 0, result: JSON.parse(stdout) };
      } catch (error) {
        return { code: error.code, result: JSON.parse(error.stdout) };
      }
    };
    const out = join(dir, 'new', 'o.png');
    const good = await run('--size', '300x200', '--out', out, join(fixtures, 'screen.html'));
    assert.deepEqual([good.code, good.result.errors], [0, []]);
    assert.deepEqual(sizeOf(out), [300, 200]);
    const usage = await run('--out', out);
    assert.deepEqual([usage.code, usage.result.outputs], [2, []]);
    assert.equal(existsSync(out), true, 'a usage error touches no file');
  });
});
