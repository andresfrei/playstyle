import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { copyFileSync, existsSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative, resolve } from 'node:path';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { LAUNCH } from '../../plugins/playstyle/render/file.js';
import { parseArgs } from '../../plugins/playstyle/scripts/render-piece.js';
import { UsageError } from '../../plugins/playstyle/scripts/render-file.js';

const here = dirname(fileURLToPath(import.meta.url));
const fixtures = resolve(here, '../fixtures/pieces');
const scripts = resolve(here, '../../plugins/playstyle/scripts');

const temp = () => mkdtempSync(join(tmpdir(), 'playstyle-piece-'));
const fixture = (name) => join(fixtures, `${name}.html`);
const SUFFIXES = ['.png', '-seen.png', '-quarter.png', '.pdf'];

// The size a PNG says in its header.
const sizeOf = (path) => {
  const bytes = readFileSync(path);
  return [bytes.readUInt32BE(16), bytes.readUInt32BE(20)];
};

async function run(script, ...args) {
  try {
    const { stdout, stderr } = await promisify(execFile)(process.execPath, [join(scripts, script), ...args]);
    return { code: 0, result: JSON.parse(stdout), stderr };
  } catch (error) {
    return { code: error.code, result: JSON.parse(error.stdout), stderr: error.stderr };
  }
}

test('parseArgs takes a folder, a timeout and files', () => {
  const { pieces, timeout } = parseArgs(['--out', 'o', '--timeout', '5000', 'a.html', 'sub/b.html']);
  assert.equal(timeout, 5000);
  assert.deepEqual(pieces.map((p) => p.file), ['a.html', 'sub/b.html']);
  assert.deepEqual(Object.values(pieces[1].paths), SUFFIXES.map((s) => resolve('o', `b${s}`)));
  assert.equal(parseArgs(['--out', 'o', 'a.html']).timeout, 30000);
});

test('parseArgs refuses bad input and outputs that would collide', () => {
  const out = ['--out', 'o'];
  for (const argv of [
    [], ['a.html'], out, ['a.html', '--out'], [...out, '--out', 'p', 'a.html'],
    [...out, '--theme', 'dark', 'a.html'], [...out, '--timeout', '0', 'a.html'],
    [...out, 'a.html', 'a.html'], [...out, 'post.html', 'sub/post.html'],
    [...out, 'post.html', 'post-seen.html'], [...out, 'post-quarter.html', 'post.html'],
    ['--out', '.', 'post.png'],
  ]) assert.throws(() => parseArgs(argv), UsageError, JSON.stringify(argv));
});

test('a usage error answers in JSON, exits 2 and touches no file', async () => {
  const out = temp();
  writeFileSync(join(out, 'post.png'), 'an earlier run');
  const { code, result, stderr } = await run('render-piece.js', '--out', out, fixture('post'), fixture('post'));
  assert.equal(code, 2);
  assert.deepEqual(result.pieces, []);
  assert.match(result.errors[0].message, /would both write/);
  assert.match(stderr, /usage: render-piece\.js --out/);
  assert.equal(readFileSync(join(out, 'post.png'), 'utf8'), 'an earlier run');
});

describe('render of pieces', () => {
  let reason;
  let browser;
  before(async () => {
    try {
      browser = await chromium.launch(LAUNCH);
    } catch (error) {
      reason = `Chromium is not available: ${String(error.message).split('\n')[0]}`;
    }
  });
  after(() => browser?.close());
  const it = (name, body) => test(name, (t) => (browser ? body(t) : t.skip(reason)));

  // One run for every good file, shared by the tests that read its outputs.
  let shared;
  const good = () =>
    (shared ??= (async () => {
      const out = join(temp(), 'new');
      const names = ['post', 'poster', 'hand', 'own-size', 'pattern'];
      // A file is told back as it was given, here by a relative path.
      const files = names.map((name) => relative(process.cwd(), fixture(name)));
      const answer = await run('render-piece.js', '--out', out, ...files);
      const pieces = Object.fromEntries(answer.result.pieces.map((piece, i) => [names[i], piece]));
      return { ...answer, out, files, pieces };
    })());

  const sizes = (piece) => piece.outputs.map((o) => [o.width, o.height]);
  const written = (piece) => piece.outputs.filter((o) => o.format === 'png').map((o) => sizeOf(o.path));

  // The lowest, mean and highest grey of a PNG, read by the browser.
  async function greys(path) {
    const page = await browser.newPage();
    try {
      return await page.evaluate(async (base64) => {
        const bytes = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
        const bitmap = await createImageBitmap(new Blob([bytes], { type: 'image/png' }));
        const paint = new OffscreenCanvas(bitmap.width, bitmap.height).getContext('2d');
        paint.drawImage(bitmap, 0, 0);
        const { data } = paint.getImageData(0, 0, bitmap.width, bitmap.height);
        const values = [];
        for (let i = 0; i < data.length; i += 4) values.push(data[i]);
        const lowest = values.reduce((a, b) => Math.min(a, b));
        const highest = values.reduce((a, b) => Math.max(a, b));
        return { lowest, mean: values.reduce((a, b) => a + b) / values.length, highest };
      }, readFileSync(path).toString('base64'));
    } finally {
      await page.close();
    }
  }

  it('renders every good file and exits 0', async () => {
    const { code, result, files } = await good();
    assert.deepEqual([code, result.errors], [0, []]);
    assert.deepEqual(result.pieces.map((p) => p.file), files);
    assert.deepEqual(result.pieces.map((p) => p.warnings), [[], [], [], [], []]);
  });

  it('writes a post at 1:1, as seen and at a quarter, and no PDF', async () => {
    const { out, pieces: { post } } = await good();
    assert.deepEqual(
      [post.format, post.width, post.height, post.seen],
      ['post', 1080, 1350, { on: 'phone' }],
    );
    assert.deepEqual(post.outputs, [
      { path: join(out, 'post.png'), format: 'png', width: 1080, height: 1350, unit: 'px' },
      { path: join(out, 'post-seen.png'), format: 'png', width: 390, height: 488, unit: 'px' },
      { path: join(out, 'post-quarter.png'), format: 'png', width: 98, height: 122, unit: 'px' },
    ]);
    assert.deepEqual(written(post), sizes(post));
    assert.equal(existsSync(join(out, 'post.pdf')), false);
  });

  it('writes the 1:1 PNG with the bytes render-file.js gives', async () => {
    const { out } = await good();
    for (const [name, size] of [['post', '1080x1350'], ['poster', '297x420mm']]) {
      const plain = join(temp(), 'o.png');
      assert.equal((await run('render-file.js', '--size', size, '--out', plain, fixture(name))).code, 0);
      assert.ok(readFileSync(plain).equals(readFileSync(join(out, `${name}.png`))), name);
    }
  });

  it('writes for an A3 poster the seen picture at 0.71 and a PDF of 303x426 mm in one page', async () => {
    const { out, pieces: { poster } } = await good();
    assert.deepEqual(
      [poster.format, poster.seen],
      ['poster-a3', { on: 'paper', distance: 1, titleDistance: 3 }],
    );
    assert.deepEqual(sizes(poster), [[1123, 1587], [797, 1127], [199, 282], [303, 426]]);
    assert.deepEqual(written(poster), sizes(poster).slice(0, 3));
    assert.deepEqual(poster.outputs[3], {
      path: join(out, 'poster.pdf'), format: 'pdf', width: 303, height: 426, unit: 'mm', bleed: '3mm',
    });
    // Up to its first end the PDF is Chromium's; the update after it holds the page again.
    const [text, update] = readFileSync(join(out, 'poster.pdf'), 'latin1').split('%%EOF');
    assert.equal(text.match(/\/Type\s*\/Page\b/g)?.length, 1, 'one page');
    const [x0, y0, x1, y1] = /\/TrimBox \[([^\]]+)\]/.exec(update)[1].split(' ').map((pt) => (pt * 25.4) / 72);
    const near = (mm, expected) => assert.ok(Math.abs(mm - expected) < 0.01, `${mm} mm, not ${expected}`);
    near(x1 - x0, 297);
    near(y1 - y0, 420);
    near(x0, 3);
    const [, w, h] = /\/MediaBox\s*\[\s*0 0 ([\d.]+) ([\d.]+)\s*\]/.exec(text);
    assert.ok(Math.abs(w - 858.9) <= 1 && Math.abs(h - 1207.56) <= 1, `MediaBox ${w}x${h}`);
  });

  it('writes for a hand A5, seen as drawn, the same picture as the seen one', async () => {
    const { out, pieces: { hand } } = await good();
    assert.equal(hand.format, 'hand-a5');
    assert.deepEqual(sizes(hand), [[559, 794], [559, 794], [140, 199], [154, 216]]);
    assert.ok(readFileSync(join(out, 'hand.png')).equals(readFileSync(join(out, 'hand-seen.png'))));
  });

  it('takes a size out of the table that says where it is seen', async () => {
    const { pieces } = await good();
    const own = pieces['own-size'];
    assert.deepEqual([own.format, own.seen], [null, { on: 'phone' }]);
    assert.deepEqual(sizes(own), [[800, 600], [390, 293], [98, 73]]);
    assert.deepEqual(written(own), sizes(own));
  });

  it('reduces by averaging: a pattern of 1 px ends mid grey at a quarter', async () => {
    const { out } = await good();
    const drawn = await greys(join(out, 'pattern.png'));
    assert.deepEqual([drawn.lowest, drawn.highest], [0, 255], 'the drawing has the pattern');
    assert.deepEqual(sizeOf(join(out, 'pattern-quarter.png')), [100, 100]);
    const { lowest, mean, highest } = await greys(join(out, 'pattern-quarter.png'));
    assert.ok(lowest > 110 && highest < 145, `from ${lowest} to ${highest}`);
    assert.ok(Math.abs(mean - 127.5) < 3, `mean ${mean}`);
  });

  it('leaves nothing of a file that fails, not even an earlier run, and renders the others', async () => {
    const dir = temp();
    const out = join(dir, 'out');
    const source = join(dir, 'gone.html');
    const failing = ['no-mode', 'no-seen', 'broken'];
    const names = [...failing, 'gone'];
    const earlier = names.flatMap((name) => SUFFIXES.map((suffix) => join(out, `${name}${suffix}`)));
    // A first run makes the folder; its files are then stood in for.
    copyFileSync(fixture('own-size'), source);
    assert.equal((await run('render-piece.js', '--out', out, source)).code, 0);
    for (const path of earlier) writeFileSync(path, 'an earlier run');

    const files = [...failing.map(fixture), join(dir, 'gone.html'), fixture('own-size')];
    writeFileSync(source, '<meta name="playstyle-mode" content="piece">');
    const { code, result } = await run('render-piece.js', '--out', out, ...files);

    assert.equal(code, 2);
    assert.deepEqual(result.pieces.map((p) => p.file), [fixture('own-size')]);
    const messages = (file) => result.errors.filter((e) => e.file === file).map((e) => e.message).join('\n');
    assert.match(messages(fixture('no-mode')), /write <meta name="playstyle-mode" content="piece">/);
    assert.match(messages(fixture('no-seen')), /800x600 is not a size of the table.*playstyle:seen/);
    assert.match(messages(fixture('broken')), /ERR_FILE_NOT_FOUND.*none\.png/);
    assert.match(messages(source), /A piece says its size/);
    assert.deepEqual(readdirSync(out).sort(), ['own-size-quarter.png', 'own-size-seen.png', 'own-size.png']);
  });
});
