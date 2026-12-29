import { before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import {
  cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync,
} from 'node:fs';
import { createServer, request } from 'node:http';
import { tmpdir } from 'node:os';
import fs from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import {
  parseArgs, renderArtboards, shotName, UsageError,
} from '../../plugins/playstyle/scripts/render-artboards.js';
import { fontSheet, guard, isPublic } from '../../plugins/playstyle/mock/render-network.js';
import { serve } from '../../plugins/playstyle/mock/render-server.js';

const here = dirname(fileURLToPath(import.meta.url));
const runtime = resolve(here, '../fixtures/mock/render/dc-runtime.js');
const script = resolve(here, '../../plugins/playstyle/scripts/render-artboards.js');

const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGP4z8DwHwAFAAH/iZk9HQAAAABJRU5ErkJggg==',
  'base64',
);
const SVG = '<?xml version="1.0"?>\n<!-- logo -->\n<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><rect width="10" height="10" fill="red"/></svg>';

const temp = () => mkdtempSync(join(tmpdir(), 'playstyle-render-'));

const page = (body, { values = '', preview = { width: 300, height: 200 }, logic } = {}) =>
  `<!doctype html><html><head><meta charset="utf-8"><script src="./support.js"></script></head><body><x-dc>${body}</x-dc>
<script type="text/x-dc" data-dc-script data-props='${JSON.stringify({ $preview: preview ?? undefined })}'>
class Component extends DCLogic { renderVals(){ ${logic ?? `return {${values}};`} } }
</script></body></html>`;

// A downloaded artifact: `artboards` by path under project/, `boards` for its canvas.json.
function artifact(artboards, { boards = {}, withRuntime = true } = {}) {
  const root = temp();
  for (const folder of ['project/sub', 'artifact-type', '_blob']) {
    mkdirSync(join(root, folder), { recursive: true });
  }
  if (withRuntime) cpSync(runtime, join(root, 'artifact-type/dc-runtime.js'));
  writeFileSync(join(root, '_blob/aaa.png'), PNG);
  writeFileSync(join(root, '_blob/bbb'), SVG);
  for (const name of ['bad.png', 'bad.woff2', 'bad.mp4']) {
    writeFileSync(join(root, '_blob', name), 'not what it says');
  }
  writeFileSync(join(root, 'project/canvas.json'), JSON.stringify({ boards }));
  for (const [name, html] of Object.entries(artboards)) {
    writeFileSync(join(root, 'project', name), html);
  }
  return root;
}

const sizeOf = (png) => {
  const bytes = readFileSync(png);
  return [bytes.readUInt32BE(16), bytes.readUInt32BE(20)];
};

test('parseArgs reads the options and refuses bad input', () => {
  const root = temp();
  const o = parseArgs(['--root', root, '--out', 'x', '--timeout', '500', 'A.dc.html', 'sub/B.dc.html', 'A.dc.html']);
  assert.deepEqual([o.root, o.out, o.timeout, o.artboards], [root, 'x', 500, ['A.dc.html', 'sub/B.dc.html']]);
  const base = ['--root', root, '--out', 'x'];
  for (const argv of [
    [], base, ['--out', 'x', 'A.dc.html'], ['--root', root, 'A.dc.html'],
    ['--root', join(root, 'none'), '--out', 'x', 'A.dc.html'],
    [...base, 'A.html'], [...base, '../A.dc.html'], [...base, '/etc/A.dc.html'],
    [...base, '--timeout', '-1', 'A.dc.html'], [...base, '--nope', 'A.dc.html'],
  ]) assert.throws(() => parseArgs(argv), UsageError, JSON.stringify(argv));
});

test('shotName is the path when safe, and never shared', () => {
  assert.equal(shotName('404-Celular.dc.html'), '404-Celular.png');
  const names = ['a-b.dc.html', 'a/b.dc.html', 'a b.dc.html', 'a?b.dc.html', '.a.dc.html'].map((a) => shotName(a));
  assert.equal(new Set(names).size, names.length);
  for (const name of names) assert.match(name, /^[A-Za-z0-9_~-]+\.png$/);
});

test('only public https is let out', async () => {
  const to = (address) => async () => [{ address }];
  assert.equal(await isPublic('https://fonts.example/a', to('142.250.0.1')), true);
  assert.equal(await isPublic('http://fonts.example/a', to('142.250.0.1')), false);
  assert.equal(await isPublic('file:///etc/passwd'), false);
  for (const address of ['127.0.0.1', '10.1.2.3', '192.168.0.1', '169.254.169.254', '::1', 'fd00::1', 'fe80::1', '::ffff:127.0.0.1']) {
    assert.equal(await isPublic('https://name.example/', to(address)), false, address);
  }
  assert.equal(await isPublic('https://[::1]/'), false);
  assert.equal(await isPublic('https://2130706433/'), false);
});

test('a redirect is checked hop by hop', async () => {
  let handler;
  await guard(
    { route: async (_, h) => { handler = h; }, routeWebSocket: async () => {} },
    'http://127.0.0.1:1',
    (refused) => calls.push(`blocked ${refused}`),
  );
  const calls = [];
  await handler({
    request: () => ({ url: () => 'https://93.184.216.34/a' }),
    fetch: async ({ url, maxRedirects }) => {
      calls.push(`fetched ${url} ${maxRedirects}`);
      return { status: () => 302, headers: () => ({ location: 'https://127.0.0.1/secret' }) };
    },
    abort: async () => {},
  });
  assert.deepEqual(calls, ['fetched https://93.184.216.34/a 0', 'blocked https://127.0.0.1/secret']);
});

test('a font sheet that names cut files is asked for again, and kept for the run', async () => {
  const cut = '@font-face { src: url(https://fonts.gstatic.com/l/font?kit=a) }';
  const usual = '@font-face { src: url(https://fonts.gstatic.com/s/inter/a.woff2) }';
  const answers = (...bodies) => {
    const ask = async () => {
      ask.count++;
      return { status: () => 200, headers: () => ({}), body: async () => Buffer.from(bodies.shift()) };
    };
    ask.count = 0;
    return ask;
  };
  const url = 'https://fonts.googleapis.com/css2?family=Inter';
  const sheets = new Map();
  const ask = answers(cut, cut, usual, cut);
  assert.equal((await fontSheet(url, ask, sheets)).body.toString(), usual);
  assert.equal((await fontSheet(url, ask, sheets)).body.toString(), usual);
  assert.equal(ask.count, 3);
  const always = answers(cut, cut, cut, cut, cut);
  assert.equal((await fontSheet(url, always)).body.toString(), cut);
  assert.equal(always.count, 4);
  const text = answers(cut, cut);
  await fontSheet(`${url}&text=Hola`, text);
  assert.equal(text.count, 1);
  assert.equal(await fontSheet('https://fonts.gstatic.com/s/inter/a.woff2', answers()), undefined);
});

test('a redirect of a font sheet is checked too', async () => {
  let handler;
  const calls = [];
  await guard(
    { route: async (_, h) => { handler = h; }, routeWebSocket: async () => {} },
    'http://127.0.0.1:1',
    (refused) => calls.push(`blocked ${refused}`),
  );
  await handler({
    request: () => ({ url: () => 'https://fonts.googleapis.com/css2?family=Inter' }),
    fetch: async () => ({ status: () => 302, headers: () => ({ location: 'https://127.0.0.1/secret' }), body: async () => Buffer.from('') }),
    fulfill: async () => calls.push('fulfilled'),
    abort: async () => {},
  });
  assert.deepEqual(calls, ['blocked https://127.0.0.1/secret']);
});

test('the server serves only what is inside the folder', async () => {
  const root = artifact({ 'A.dc.html': page('a') });
  const secret = join(temp(), 'secret.txt');
  writeFileSync(secret, 'secret');
  symlinkSync(secret, join(root, 'project/link.txt'));
  symlinkSync(secret, join(root, '_blob/out'));
  symlinkSync(dirname(secret), join(root, 'project/out'));
  const server = await serve(root);
  const get = (path, method = 'GET') =>
    new Promise((done, fail) => {
      request(server.origin, { path, method }, (response) => {
        response.resume();
        done([response.statusCode, response.headers['content-type']]);
      }).on('error', fail).end();
    });
  try {
    const up = `${'../'.repeat(12)}${secret.slice(1)}`;
    for (const path of [
      `/${up}`, `/project/${up.replaceAll('../', '%2e%2e%2f')}`, `/_blob/..%2f..%2f${up}`,
      '/project/link.txt', '/_blob/out', '/project/out/secret.txt', '/project', '/_blob/none',
    ]) assert.equal((await get(path))[0], 404, path);
    assert.equal((await get('/%zz'))[0], 400);
    assert.equal((await get('/%00'))[0], 400);
    assert.equal((await get('/project/A.dc.html', 'POST'))[0], 405);
    assert.deepEqual(await get('/_blob/aaa'), [200, 'image/png']);
    assert.deepEqual(await get('/_blob/aaa.png'), [200, 'image/png']);
    assert.deepEqual(await get('/_blob/bbb', 'HEAD'), [200, 'image/svg+xml; charset=utf-8']);
    assert.deepEqual(await get('/project/sub/support.js'), [200, 'text/javascript; charset=utf-8']);
  } finally {
    await server.close();
  }
});

let available = false;
before(async () => {
  const browser = await chromium.launch().catch(() => undefined);
  available = browser !== undefined;
  await browser?.close();
});

// Renders one artboard of a new artifact; { shot, message, root, out }.
async function render(t, html, { name = 'A.dc.html', timeout = 10000, ...options } = {}) {
  if (!available) return t.skip('Chromium is not available');
  const root = artifact({ [name]: html }, options);
  const out = temp();
  const { shots, errors } = await renderArtboards({ root, out, timeout, artboards: [name] }, chromium);
  return { shot: shots[0], message: errors[0]?.message, root, out };
}

describe('rendering', { concurrency: true }, () => {
  test('the PNG has the frame\'s size from canvas.json, with blobs and a bound image', async (t) => {
    const html = page(
      '<p>{{ title }}</p><img src="{{ pic }}"><img src="/_blob/aaa.png"><img loading="lazy" src="/_blob/bbb" style="width:20px;margin-top:900px">',
      { values: "title: 'Hi', pic: '/_blob/aaa'" },
    );
    const r = await render(t, html, { boards: { 'A.dc.html': { w: 320, h: 480 } } });
    if (!r) return;
    assert.equal(r.message, undefined);
    assert.deepEqual(sizeOf(r.shot.path), [320, 480]);
    assert.deepEqual([r.shot.width, r.shot.height], [320, 480]);
    assert.match(r.shot.warnings[0], /content is 320x\d+, larger than the 320x480 frame/);
  });

  test('without a board the size is $preview, and imports render', async (t) => {
    const r = await render(t, page('<dc-import name="Card"></dc-import>'), {
      name: 'sub/A.dc.html',
    });
    if (!r) return;
    // Card is not there: the import is looked for next to the artboard.
    assert.match(r.message, /sibling fetch for "Card".*placeholder left in the page: Card/);
    const root = artifact({ 'A.dc.html': page('<dc-import name="Card"></dc-import>'), 'Card.dc.html': page('<b>card</b>') });
    const { shots, errors } = await renderArtboards({ root, out: temp(), timeout: 10000, artboards: ['A.dc.html'] }, chromium);
    assert.deepEqual(errors, []);
    assert.deepEqual(sizeOf(shots[0].path), [300, 200]);
    assert.deepEqual(shots[0].warnings, []);
  });

  for (const [title, html, expected, options] of [
    ['no size at all', page('a', { preview: null }), /no frame size/],
    ['a hole left', page('<p>a [{{ missing }}]</p>'), /\[dc-runtime\] A: \{\{ missing \}\} never resolved/],
    ['a logic error', page('<p>a</p>', { logic: 'throw new Error("boom");' }), /logic error: A\.renderVals\(\): boom/],
    ['a blank page', page('<div></div>'), /blank/],
    ['an image that is not there', page('<p>a</p><img src="/_blob/zzz">'), /404: \/_blob\/zzz; image not loaded: \/_blob\/zzz/],
    ['a page error', page('<p>a</p><script>nothing()</script>'), /page error: nothing is not defined/],
    ['a page that leaves', page('<p>a</p><script>location.href = "./canvas.json"</script>'), /navigated away/],
    ['a template and no runtime', page('<p>{{ title }}</p>'), /dc-runtime\.js\) is missing.*exported PNG/, { withRuntime: false }],
    ['a private https host', page('<p>a</p><img src="https://10.255.255.1/x">'), /blocked/],
    ['a script that never ends', page('<p>a</p><script>for (;;) {}</script>'), /2000 ms|Timeout/, { timeout: 2000 }],
  ]) {
    test(`fails on ${title}`, async (t) => {
      const r = await render(t, html, options);
      if (!r) return;
      assert.equal(r.shot, undefined);
      assert.match(r.message, expected);
      assert.equal(existsSync(join(r.out, 'A.png')), false);
    });
  }

  test('an artboard with no template needs no runtime', async (t) => {
    const r = await render(t, page('<p>plain</p>'), { withRuntime: false });
    if (!r) return;
    assert.equal(r.message, undefined);
    assert.ok(r.shot);
  });

  test('a failure removes the PNG of an earlier run, and does not stop the others', async (t) => {
    if (!available) return t.skip('Chromium is not available');
    const root = artifact({ 'Bad.dc.html': page('<p>{{ no }}</p>'), 'Good.dc.html': page('<p>good</p>') });
    const out = temp();
    writeFileSync(join(out, 'Bad.png'), PNG);
    const { shots, errors } = await renderArtboards(
      { root, out, timeout: 10000, artboards: ['Bad.dc.html', 'None.dc.html', 'Good.dc.html'] },
      chromium,
    );
    assert.deepEqual(shots.map((s) => s.artboard), ['Good.dc.html']);
    assert.deepEqual(errors.map((e) => e.artboard), ['Bad.dc.html', 'None.dc.html']);
    assert.equal(existsSync(join(out, 'Bad.png')), false);
  });

  test('another port of this machine is never reached, not even from a worker', async (t) => {
    if (!available) return t.skip('Chromium is not available');
    const hits = [];
    const other = createServer((asked, response) => response.end(String(hits.push(asked.url))));
    other.on('upgrade', (asked, socket) => {
      hits.push(asked.url);
      socket.destroy();
    });
    await new Promise((done) => other.listen(0, '127.0.0.1', done));
    const at = `127.0.0.1:${other.address().port}`;
    const reach = (from) =>
      `fetch('http://${at}/fetch-${from}', { mode: 'no-cors' }).catch(() => {}); new WebSocket('ws://${at}/ws-${from}');`;
    const code = (from) => `URL.createObjectURL(new Blob([${JSON.stringify(reach(from))}], { type: 'text/javascript' }))`;
    try {
      const r = await render(
        t,
        page(`<p>a</p><img src="http://${at}/img"><script>${reach('page')} new Worker(${code('worker')}); new SharedWorker(${code('shared')});</script>`),
      );
      assert.match(r.message, new RegExp(`blocked[^;]*: http://${at}/img`));
      assert.deepEqual(hits, []);
    } finally {
      other.close();
    }
  });

  for (const [title, html, expected] of [
    [
      'what componentDidMount throws',
      page('<p>a</p>', { logic: 'return {}; } componentDidMount(){ throw new Error("mountboom");' }),
      /^runtime error: Error: mountboom$/,
    ],
    [
      'what the screenshot sets off',
      page(`<style>@keyframes k { to { opacity: .5 } } p { animation: k 60s }</style><p>a</p><script>addEventListener('animationend', () => { throw new Error('late') })</script>`),
      /page error: late/,
    ],
    [
      'a background that is not an image',
      page('<style>p::before { content: "x"; background: url(/_blob/bad.png) }</style><p>a</p>'),
      /^image not loaded: \/_blob\/bad\.png$/,
    ],
    [
      'a mask that is not an image',
      page('<p>a</p><p style="mask-image: url(/_blob/bad.png)">b</p>'),
      /image not loaded: \/_blob\/bad\.png/,
    ],
    [
      'a font that is not a font',
      page('<style>@font-face { font-family: Broken; src: url(/_blob/bad.woff2) } p { font-family: Broken }</style><p>a</p>'),
      /^font not loaded: "?Broken"?$/,
    ],
    [
      'a video that is not a video',
      page('<p>a</p><video src="/_blob/bad.mp4"></video>'),
      /video not loaded: \/_blob\/bad\.mp4/,
    ],
  ]) {
    test(`fails on ${title}`, async (t) => {
      const r = await render(t, html);
      if (!r) return;
      assert.equal(r.shot, undefined);
      assert.match(r.message, expected);
    });
  }

  for (const [title, html] of [
    [
      'holes the runtime says nothing about',
      page('<div style="background: {{ no }}">a</div><sc-if value="{{ nope }}">b</sc-if><sc-for list="{{ none }}" as="i">c</sc-for>'),
    ],
    ['copy that holds {{ }}', page('<p title="{{ t }}">{{ t }}</p>', { values: "t: 'Hola {{nombre}}'" })],
    [
      'a request given up and then made again',
      page(`<p>a</p><script>const c = new AbortController(); fetch('./canvas.json', { signal: c.signal }).catch(() => {}); setTimeout(() => c.abort()); setTimeout(() => fetch('./canvas.json'), 200)</script>`),
    ],
    [
      'history rewritten without leaving',
      page(`<p>a</p><script>addEventListener('load', () => { history.pushState(0, '', '/elsewhere'); history.replaceState(0, '', '?x') })</script>`),
    ],
  ]) {
    test(`renders ${title}`, async (t) => {
      const r = await render(t, html);
      if (!r) return;
      assert.equal(r.message, undefined);
      assert.ok(r.shot);
    });
  }
});

test('a write that fails leaves no PNG', async (t) => {
  if (!available) return t.skip('Chromium is not available');
  const write = fs.writeFileSync;
  const root = artifact({ 'A.dc.html': page('<p>a</p>') });
  const out = temp();
  t.mock.method(fs, 'writeFileSync', (path, data) => {
    write(path, data.subarray(0, 10));
    throw new Error('disk full');
  });
  syncBuiltinESMExports();
  try {
    const { errors } = await renderArtboards({ root, out, timeout: 10000, artboards: ['A.dc.html'] }, chromium);
    assert.match(errors[0].message, /disk full/);
    assert.equal(existsSync(join(out, 'A.png')), false);
  } finally {
    t.mock.restoreAll();
    syncBuiltinESMExports();
  }
});

test('the CLI exits 0 with every shot, and 2 on a failure or a usage error', async (t) => {
  if (!available) return t.skip('Chromium is not available');
  const run = (args) =>
    promisify(execFile)(process.execPath, [script, ...args]).then(
      (done) => ({ code: 0, ...done }),
      (error) => error,
    );
  const root = artifact({ 'A.dc.html': page('<p>a</p>') });
  const base = ['--root', root, '--out', temp()];
  const good = await run([...base, 'A.dc.html']);
  assert.equal(good.code, 0);
  assert.equal(JSON.parse(good.stdout).shots.length, 1);
  rmSync(join(root, 'project/A.dc.html'));
  const bad = await run([...base, 'A.dc.html']);
  assert.equal(bad.code, 2);
  assert.match(JSON.parse(bad.stdout).errors[0].message, /no such artboard/);
  assert.equal(existsSync(join(base[3], 'A.png')), false);
  assert.equal((await run(['A.dc.html'])).code, 2);
});
