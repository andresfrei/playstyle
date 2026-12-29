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

// Chromium writes the page objects of a PDF uncompressed, so its bytes say how many there are.
function assertPdf(path, width, height) {
  const text = readFileSync(path, 'latin1');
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

  const rasterize = (pdf) => {
    execFileSync('pdftoppm', ['-r', '96', '-png', '-singlefile', pdf, `${pdf}-seen`]);
    return `${pdf}-seen.png`;
  };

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
