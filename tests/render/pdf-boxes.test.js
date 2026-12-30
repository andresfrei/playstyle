import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium } from 'playwright';
import { withTrimBox } from '../../plugins/playstyle/render/pdf-boxes.js';

const MM = 96 / 25.4;
const A3 = { bleed: 3 * MM, width: 297 * MM, height: 420 * MM };
const mm = (pt) => (pt / 72) * 25.4;

const has = (command, flag) => !spawnSync(command, [flag], { stdio: 'ignore' }).error;
const pdfinfo = has('pdfinfo', '-v');
const gs = has('gs', '--version');

const boxOf = (text, name) =>
  new RegExp(`/${name} \\[([^\\]]+)\\]`).exec(text)[1].trim().split(/\s+/).map(Number);

// A small PDF with a correct xref table. Objects are numbered from 1, the first is the catalog.
function build(objects, trailer = '') {
  let text = '%PDF-1.4\n';
  const offsets = objects.map((body, i) => {
    const at = text.length;
    text += `${i + 1} 0 obj\n${body}\nendobj\n`;
    return at;
  });
  const xref = text.length;
  const size = objects.length + 1;
  text += `xref\n0 ${size}\n0000000000 65535 f \n`;
  text += offsets.map((at) => `${String(at).padStart(10, '0')} 00000 n \n`).join('');
  text += `trailer\n<</Size ${size}\n/Root 1 0 R${trailer}>>\nstartxref\n${xref}\n%%EOF`;
  return Buffer.from(text, 'latin1');
}

const CATALOG = '<</Type /Catalog /Pages 2 0 R>>';
const PAGES = '<</Type /Pages /Count 1 /Kids [3 0 R]>>';
const PAGE = '<</Type /Page /Parent 2 0 R /MediaBox [0 0 112 212]>>';
// In CSS px: a page of 112x212 pt with 6 pt of bleed.
const SMALL = { bleed: 8, width: 100 / 0.75, height: 200 / 0.75 };

// The offset the update's xref and startxref give is where their things are.
function assertOffsets(out) {
  const text = out.toString('latin1');
  const xref = Number(/startxref\n(\d+)\n%%EOF\n$/.exec(text)[1]);
  const [, num, at] = /^xref\n(\d+) 1\n(\d{10}) 00000 n \ntrailer\n/.exec(text.slice(xref));
  assert.ok(text.startsWith(`${num} 0 obj\n`, Number(at)), 'the page is at its offset');
  const prev = Number(/\/Prev (\d+)>>/.exec(text.slice(xref))[1]);
  assert.ok(text.startsWith('xref', prev), '/Prev is the old xref');
}

test('adds both boxes to a page, with what it inherits and what a text imitates', () => {
  const stream = '/Type /Page /MediaBox [0 0 1 1]\nendobj\nxref\ntrailer';
  const data = build(
    [
      CATALOG,
      '<</Type /Pages /Count 1 /Kids [3 0 R] /MediaBox 5 0 R>>',
      '<</Type /Page /Parent 2 0 R /Contents 4 0 R /Note (a \\) >> /TrimBox \\() /Id <2F>>>',
      `<</Length ${stream.length}>>\nstream\n${stream}\nendstream`,
      '[0 0 112 212]',
    ],
    ' /ID [<AB> <CD>]',
  );
  const out = withTrimBox(data, SMALL);
  assert.ok(out.subarray(0, data.length).equals(data));
  const update = out.subarray(data.length).toString('latin1');
  assert.deepEqual(boxOf(update, 'TrimBox'), [6, 6, 106, 206]);
  assert.deepEqual(boxOf(update, 'BleedBox'), [0, 0, 112, 212]);
  assert.match(update, /\/Note \(a \\\) >> \/TrimBox \\\(\) \/Id <2F>\n/);
  assert.match(update, /\/ID \[<AB> <CD>\]/);
  assert.match(update, /\/Size 6\n/);
  assertOffsets(out);
});

test('refuses what it cannot read, and says what', () => {
  const refuses = (data, message, size = SMALL) => assert.throws(() => withTrimBox(data, size), message);
  const good = build([CATALOG, PAGES, PAGE]);
  const page = (extra) => build([CATALOG, PAGES, PAGE.replace('>>', ` ${extra}>>`)]);

  refuses(Buffer.from('hello'), /not a PDF/);
  refuses(good.subarray(0, good.length - 6), /startxref/);
  refuses(Buffer.from('%PDF-1.5\n1 0 obj\n<</Type /XRef>>\nendobj\nstartxref\n9\n%%EOF'), /xref stream/);
  refuses(Buffer.from(good.toString('latin1').replace(/startxref\n\d+/, 'startxref\n3')), /xref table/);
  refuses(Buffer.from(good.toString('latin1').replace('3 0 obj', '8 0 obj')), /not where the xref table says/);
  refuses(build([CATALOG, '<</Type /Pages /Count 2 /Kids [3 0 R 4 0 R]>>', PAGE, PAGE]), /2 pages/);
  refuses(build([CATALOG, '<</Type /Pages /Count 0 /Kids []>>']), /0 pages/);
  refuses(build([CATALOG, '<</Type /Pages /Kids [2 0 R]>>']), /circles/);
  refuses(build([CATALOG, PAGES, '<</Type /Page /Parent 2 0 R>>']), /no \/MediaBox/);
  refuses(build([CATALOG, PAGES, PAGE.replace('112 212', '112')]), /four numbers/);
  refuses(page('/TrimBox [0 0 1 1]'), /already has a \/TrimBox/);
  refuses(page('/BleedBox [0 0 1 1]'), /already has a \/BleedBox/);
  refuses(page('/CropBox [0 0 1 1]'), /CropBox/);
  refuses(page('/Rotate 90'), /rotated/);
  refuses(build([CATALOG, PAGES, PAGE], ' /Prev 9'), /already updated/);
  refuses(build([CATALOG, PAGES, PAGE], ' /Encrypt 3 0 R'), /encrypted/);
  refuses(withTrimBox(good, SMALL), /already updated/);
  refuses(good, /not the .* pt of the cut/, { ...SMALL, width: 50 });
  refuses(good, /not sizes/, { ...SMALL, bleed: -1 });
});

describe('the PDF Chromium prints', () => {
  let browser;
  let reason;
  let data;
  let out;
  let paths;

  before(async () => {
    try {
      browser = await chromium.launch();
    } catch (error) {
      reason = `Chromium is not available: ${String(error.message).split('\n')[0]}`;
      return;
    }
    const page = await browser.newPage();
    const [width, height] = [A3.width + 2 * A3.bleed, A3.height + 2 * A3.bleed];
    // Red exactly over the cut, and words that look like a page where the bytes keep them as text.
    await page.setContent(
      `<title>/Type /Page /MediaBox [0 0 1 1]</title>
      <style>@page{size:${width}px ${height}px;margin:0} html{-webkit-print-color-adjust:exact} body{margin:0}
      div{width:${A3.width}px;height:${A3.height}px;background:red;transform:translate(${A3.bleed}px,${A3.bleed}px)}
      </style><div><a href="https://a.test//Type/Page/MediaBox">/Type /Page /MediaBox</a></div>`,
    );
    data = await page.pdf({ preferCSSPageSize: true, printBackground: true, pageRanges: '1' });
    out = withTrimBox(data, A3);
    const dir = mkdtempSync(join(tmpdir(), 'playstyle-boxes-'));
    paths = { before: join(dir, 'before.pdf'), after: join(dir, 'after.pdf'), dir };
    writeFileSync(paths.before, data);
    writeFileSync(paths.after, out);
  });
  after(() => browser?.close());
  const it = (name, run, without) =>
    test(name, (t) => (!browser ? t.skip(reason) : without ? t.skip(without) : run(t)));

  it('is cut at 297x420 mm, 3 mm in from the left and the top', () => {
    assert.ok(out.subarray(0, data.length).equals(data), 'the printed bytes are untouched');
    const update = out.subarray(data.length).toString('latin1');
    const [x0, y0, x1, y1] = boxOf(update, 'TrimBox');
    const media = boxOf(update, 'BleedBox');
    const close = (got, want) => assert.ok(Math.abs(got - want) <= 0.1, `${got} mm, not ${want}`);
    close(mm(x1 - x0), 297);
    close(mm(y1 - y0), 420);
    close(mm(x0 - media[0]), 3);
    close(mm(media[3] - y1), 3);
    assertOffsets(out);
  });

  it('gives pdfinfo the boxes', () => {
    const run = spawnSync('pdfinfo', ['-box', paths.after], { encoding: 'utf8' });
    assert.deepEqual([run.status, run.stderr], [0, '']);
    const box = (name) => new RegExp(`^${name}:(.*)$`, 'm').exec(run.stdout)[1].trim().split(/\s+/).map(Number);
    assert.match(run.stdout, /^Pages:\s+1$/m);
    const [x0, y0, x1, y1] = box('TrimBox');
    assert.ok(Math.abs(mm(x1 - x0) - 297) <= 0.1 && Math.abs(mm(y1 - y0) - 420) <= 0.1, run.stdout);
    assert.deepEqual(box('BleedBox'), box('MediaBox'));
  }, pdfinfo ? undefined : 'pdfinfo is not installed');

  it('renders as before, and cut at the TrimBox shows only what is inside', () => {
    const render = (pdf, name, ...args) => {
      const image = join(paths.dir, name);
      const log = execFileSync(
        'gs',
        ['-dBATCH', '-dNOPAUSE', '-dSAFER', '-sDEVICE=ppmraw', '-r72', ...args, `-sOutputFile=${image}`, pdf],
        { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] },
      );
      assert.doesNotMatch(log, /warning|error|repair/i);
      return readFileSync(image);
    };
    assert.ok(render(paths.after, 'after.ppm').equals(render(paths.before, 'before.ppm')), 'the same picture');

    const cut = render(paths.after, 'trim.ppm', '-dUseTrimBox');
    const [header, w, h] = /^P6\n(?:#.*\n)*(\d+) (\d+)\n255\n/.exec(cut.toString('latin1', 0, 100));
    assert.ok(Math.abs(w - 842) <= 1 && Math.abs(h - 1191) <= 1, `${w}x${h}`);
    let white = 0;
    // One px at each edge is left to the rounding.
    for (let y = 1; y < h - 1; y++) {
      for (let x = 1; x < w - 1; x++) {
        // Green: nothing of red, all of white. The link's text is dark, so it does not count.
        if (cut[header.length + (y * Number(w) + x) * 3 + 1] > 128) white++;
      }
    }
    assert.equal(white, 0);
  }, gs ? undefined : 'gs is not installed');
});
