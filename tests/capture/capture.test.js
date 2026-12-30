import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { chromium } from 'playwright';
import { parseArgs, shotName, capture, UsageError } from '../../plugins/playstyle/scripts/capture.js';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const fixture = resolve(root, 'tests/fixtures/rendered/cli/clean.html');

test('parseArgs reads out, widths, timeout and sources', () => {
  const o = parseArgs(['--out', 'x', '--widths', '390,1440', '--timeout', '5000', 'https://a.test/p', fixture]);
  assert.equal(o.out, 'x');
  assert.deepEqual(o.widths, [390, 1440]);
  assert.equal(o.timeout, 5000);
  assert.deepEqual(o.sources.map((s) => s.source), ['https://a.test/p', fixture]);
  assert.equal(o.sources[1].url, pathToFileURL(fixture).href);
});

test('parseArgs defaults to phone, tablet and desktop', () => {
  assert.deepEqual(parseArgs(['--out', 'x', 'http://localhost:3000/']).widths, [390, 820, 1440]);
});

test('parseArgs reads the height and the colour scheme, 800 and light unless said', () => {
  const o = parseArgs(['--out', 'x', '--height', '900', '--scheme', 'dark', 'http://a.test']);
  assert.deepEqual([o.height, o.scheme], [900, 'dark']);
  const d = parseArgs(['--out', 'x', 'http://a.test']);
  assert.deepEqual([d.height, d.scheme], [800, 'light']);
});

test('parseArgs rejects bad input', () => {
  const bad = [
    [],
    ['--out', 'x'],
    ['http://a.test'],
    ['--out'],
    ['--out', 'x', '--widths', '10', 'http://a.test'],
    ['--out', 'x', '--widths', 'a,b', 'http://a.test'],
    ['--out', 'x', '--timeout', '0', 'http://a.test'],
    ['--out', 'x', '--height', '10', 'http://a.test'],
    ['--out', 'x', '--height', '80.5', 'http://a.test'],
    ['--out', 'x', '--scheme', 'sepia', 'http://a.test'],
    ['--out', 'x', '--scale', '0', 'http://a.test'],
    ['--out', 'x', '--scale', '1.5', 'http://a.test'],
    ['--out', 'x', '--scale', '5', 'http://a.test'],
    ['--out', 'x', '--nope', 'http://a.test'],
    ['--out', 'x', 'ftp://a.test/f'],
    ['--out', 'x', 'notes.txt'],
  ];
  for (const argv of bad) assert.throws(() => parseArgs(argv), UsageError, JSON.stringify(argv));
});

test('shotName is a safe png name, stable, and apart for different sources and widths', () => {
  const a = shotName('http://localhost:3000/lugares', 390);
  assert.match(a, /^[A-Za-z0-9-]+-[0-9a-f]{8}-390\.png$/);
  assert.equal(a, shotName('http://localhost:3000/lugares', 390));
  assert.notEqual(a, shotName('http://localhost:3000/lugares', 820));
  assert.notEqual(a, shotName('http://localhost:3000/lugares/', 390));
  assert.match(shotName('///', 390), /^page-/);
  assert.equal(shotName('http://a.test', 390, 1), shotName('http://a.test', 390));
  assert.match(shotName('http://a.test', 390, 2), /-390-2x\.png$/);
});

test('capture writes a PNG of a local html fixture', async (t) => {
  let browser;
  try {
    browser = await chromium.launch();
  } catch (error) {
    t.skip(`Chromium is not available: ${String(error.message).split('\n')[0]}`);
    return;
  }
  try {
    const out = mkdtempSync(join(tmpdir(), 'playstyle-capture-'));
    const { shots, errors } = await capture(parseArgs(['--out', out, '--widths', '390', fixture]), browser);
    assert.deepEqual(errors, []);
    assert.equal(shots.length, 1);
    assert.equal(shots[0].width, 390);
    assert.ok(existsSync(shots[0].path));
    assert.ok(statSync(shots[0].path).size > 0);
    const one = readFileSync(shots[0].path);
    assert.equal(one.subarray(1, 4).toString(), 'PNG');
    // Twice the pixels in the same window: the shot of before stays beside it.
    const twice = await capture(parseArgs(['--out', out, '--widths', '390', '--scale', '2', fixture]), browser);
    const two = readFileSync(twice.shots[0].path);
    assert.equal(twice.shots[0].width, 390);
    assert.notEqual(twice.shots[0].path, shots[0].path);
    for (const at of [16, 20]) assert.equal(two.readUInt32BE(at), 2 * one.readUInt32BE(at));
  } finally {
    await browser.close();
  }
});

test('capture reports a source that cannot load, without a shot', async (t) => {
  let browser;
  try {
    browser = await chromium.launch();
  } catch {
    t.skip('Chromium is not available');
    return;
  }
  try {
    const out = mkdtempSync(join(tmpdir(), 'playstyle-capture-'));
    const { shots, errors } = await capture(
      parseArgs(['--out', out, '--widths', '390', '--timeout', '3000', 'http://127.0.0.1:1/']),
      browser,
    );
    assert.deepEqual(shots, []);
    assert.equal(errors.length, 1);
    assert.equal(errors[0].width, 390);
  } finally {
    await browser.close();
  }
});

test('capture warns when the picture is wider than the window, and says why', async (t) => {
  let browser;
  try {
    browser = await chromium.launch();
  } catch {
    t.skip('Chromium is not available');
    return;
  }
  const dir = mkdtempSync(join(tmpdir(), 'playstyle-capture-'));
  const shoot = async (name, body, ...args) => {
    const file = join(dir, `${name}.html`);
    writeFileSync(file, `<!doctype html><style>body{margin:0}</style>${body}`);
    const { shots, errors } = await capture(parseArgs(['--out', dir, ...args, file]), browser);
    assert.deepEqual(errors, []);
    return shots;
  };
  const wide = '<div style="width:483px;height:50px;background:red"></div>';
  const wider = 'the page is 483 px wide in a window of 390 px, so the picture is wider: ';
  const warning = `${wider}it scrolls sideways`;
  const cut = `${wider}the page cuts what is past the window, and a person does not see it`;
  try {
    const [phone, desktop] = await shoot('wide', wide, '--widths', '390,1440');
    assert.deepEqual([phone.width, phone.warnings], [390, [warning]]);
    assert.deepEqual(desktop.warnings, []);

    const [twice] = await shoot('wide', wide, '--widths', '390', '--scale', '2');
    assert.deepEqual(twice.warnings, [warning]);

    const quiet = {
      fits: '<p>Short</p>',
      tall: '<div style="height:3000px"></div>',
      inside: `<div style="overflow:hidden">${wide}</div>`,
    };
    for (const [name, body] of Object.entries(quiet)) {
      const [shot] = await shoot(name, body, '--widths', '390');
      assert.deepEqual(shot.warnings, [], name);
    }

    // The overflow cut on the root, on the body or on both: nobody can scroll to it, and the
    // picture is wider all the same.
    for (const at of ['html', 'body', 'html,body']) {
      for (const how of ['hidden', 'clip']) {
        const name = `${how}-${at.replace(',', '-')}`;
        const [shot] = await shoot(name, `<style>${at}{overflow-x:${how}}</style>${wide}`, '--widths', '390');
        assert.equal(readFileSync(shot.path).readUInt32BE(16), 483, name);
        assert.deepEqual(shot.warnings, [cut], name);
      }
    }
  } finally {
    await browser.close();
  }
});

// Size of a PNG and the colour of its first pixel, read by the browser that made it.
async function look(browser, path) {
  const page = await browser.newPage();
  try {
    const src = `data:image/png;base64,${readFileSync(path).toString('base64')}`;
    return await page.evaluate(async (from) => {
      const img = new Image();
      img.src = from;
      await img.decode();
      const canvas = document.createElement('canvas');
      const paint = canvas.getContext('2d');
      paint.drawImage(img, 0, 0);
      const [r, g, b] = paint.getImageData(0, 0, 1, 1).data;
      return { width: img.width, height: img.height, pixel: [r, g, b] };
    }, src);
  } finally {
    await page.close();
  }
}

// Red while it loads; once /data answers, green in the light scheme and blue in the dark one.
const APP = `<!doctype html><style>
html,body{margin:0;background:#f00}
html.ready,html.ready body{background:#0f0}
@media (prefers-color-scheme: dark){html.ready,html.ready body{background:#00f}}
</style><script>
addEventListener('load', async () => {
  await fetch('/data');
  document.documentElement.className = 'ready';
});
</script>`;

test('capture waits for the data, at the height and colour scheme asked, and tells where it ended', async (t) => {
  let browser;
  try {
    browser = await chromium.launch();
  } catch {
    t.skip('Chromium is not available');
    return;
  }
  const server = createServer((req, res) => {
    if (req.url === '/moved') res.writeHead(302, { location: '/login' }).end();
    else if (req.url === '/data') setTimeout(() => res.end('{}'), 300);
    else if (req.url === '/never') return;
    else if (req.url === '/stuck') res.setHeader('content-type', 'text/html').end(APP.replace('/data', '/never'));
    else res.setHeader('content-type', 'text/html').end(APP);
  });
  await new Promise((done) => server.listen(0, '127.0.0.1', done));
  const base = `http://127.0.0.1:${server.address().port}`;
  const shoot = async (path, ...args) => {
    const out = mkdtempSync(join(tmpdir(), 'playstyle-capture-'));
    const options = parseArgs(['--out', out, '--widths', '400', ...args, `${base}${path}`]);
    const { shots, errors } = await capture(options, browser);
    assert.deepEqual(errors, []);
    return { ...shots[0], ...(await look(browser, shots[0].path)) };
  };
  try {
    const light = await shoot('/');
    assert.deepEqual(light.pixel, [0, 255, 0]);
    assert.deepEqual([light.width, light.height], [400, 800]);
    assert.deepEqual([light.url, light.status, light.warnings], [`${base}/`, 200, []]);

    const dark = await shoot('/', '--scheme', 'dark', '--height', '600');
    assert.deepEqual(dark.pixel, [0, 0, 255]);
    assert.equal(dark.height, 600);

    assert.equal((await shoot('/moved')).url, `${base}/login`);

    const stuck = await shoot('/stuck');
    assert.deepEqual(stuck.pixel, [255, 0, 0]);
    assert.match(stuck.warnings.join(), /did not end/);
  } finally {
    server.closeAllConnections();
    server.close();
    await browser.close();
  }
});

test('the critic agent can only read', () => {
  const text = readFileSync(resolve(root, 'plugins/playstyle/agents/critic.md'), 'utf8');
  const front = /^---\n([\s\S]*?)\n---/.exec(text)[1];
  assert.match(front, /^name: critic$/m);
  assert.match(front, /^description: .+/m);
  assert.equal(/^tools:\s*(.+)$/m.exec(front)[1].split(',').map((s) => s.trim()).join(','), 'Read,Glob,Grep');
});

test('the critique skill has a name and a description', () => {
  const text = readFileSync(resolve(root, 'plugins/playstyle/skills/critique/SKILL.md'), 'utf8');
  const front = /^---\n([\s\S]*?)\n---/.exec(text)[1];
  assert.match(front, /^name: critique$/m);
  assert.match(front, /^description: .{40,}/m);
});
