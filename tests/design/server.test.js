import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { request } from 'node:http';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { promisify } from 'node:util';
import { chooseAddress, fileOf, findServer, folderId, folderPorts, ID_PATH, serve, STOP_HEADER } from '../../plugins/playstyle/design/server.js';

const script = resolve(import.meta.dirname, '../../plugins/playstyle/scripts/serve-design.js');
const run = (...args) => promisify(execFile)(process.execPath, [script, ...args]);
const host = '127.0.0.1';

// A request as it is written, since fetch tidies the path and sets the host by itself.
function ask(port, path, { method = 'GET', headers = {}, ...options } = {}) {
  return new Promise((done, fail) => {
    const sent = request({ host, port, path, method, headers, ...options }, (response) => {
      let body = '';
      response.on('data', (chunk) => { body += chunk; });
      response.on('end', () => done({ status: response.statusCode, headers: response.headers, body }));
    });
    sent.on('error', fail);
    sent.end();
  });
}

function makeFolder() {
  const root = mkdtempSync(join(tmpdir(), 'serve-design-'));
  const design = join(root, 'design');
  mkdirSync(join(design, 'screens', 'my place'), { recursive: true });
  writeFileSync(join(root, 'secret.txt'), 'secret');
  writeFileSync(join(design, 'index.html'), '<h1>Page</h1>');
  writeFileSync(join(design, 'tokens.css'), ':root {}');
  writeFileSync(join(design, '.env'), 'secret');
  writeFileSync(join(design, 'screens', 'my place', 'default.html'), '<h1>Place</h1>');
  symlinkSync(join(root, 'secret.txt'), join(design, 'leak.txt'));
  symlinkSync(join(design, '.env'), join(design, 'notes.txt'));
  writeFileSync(join(design, 'back\\slash.html'), 'secret');
  return { root, design };
}

describe('the server of a design folder', () => {
  let folder;
  let server;
  let port;
  before(async () => {
    folder = makeFolder();
    server = await serve({ folder: folder.design, host, ports: [0] });
    port = server.address().port;
  });
  after(() => {
    server.close();
    server.closeAllConnections();
    rmSync(folder.root, { recursive: true });
  });

  test('gives the page at the root, and each file with its type and never from a cache', async () => {
    const page = await ask(port, '/');
    assert.equal(page.status, 200);
    assert.equal(page.body, '<h1>Page</h1>');
    assert.equal(page.headers['cache-control'], 'no-store');
    assert.match(page.headers['content-security-policy'], /script-src 'none'/);
    assert.match((await ask(port, '/tokens.css')).headers['content-type'], /^text\/css/);
    assert.equal((await ask(port, '/screens/my%20place/default.html?x=1')).body, '<h1>Place</h1>');
  });

  test('gives the design.md beside the folder, which the page links, unless it leads elsewhere', async () => {
    const beside = join(folder.root, 'design.md');
    assert.equal((await ask(port, '/design.md')).status, 404);
    writeFileSync(beside, '# Design');
    assert.equal((await ask(port, '/design.md')).body, '# Design');
    rmSync(beside);
    symlinkSync(join(folder.root, 'secret.txt'), beside);
    assert.equal((await ask(port, '/design.md')).status, 404);
  });

  for (const path of ['/../secret.txt', '/%2e%2e/secret.txt', '/..%2fsecret.txt', '/back%5cslash.html', '/leak.txt', '/notes.txt', '/.env', '/screens', '/%', '/none.html']) {
    test(`does not give ${path}`, async () => {
      const answer = await ask(port, path);
      assert.equal(answer.status, 404);
      assert.doesNotMatch(answer.body, /secret/);
    });
  }

  test('only reads', async () => {
    assert.equal((await ask(port, '/index.html', { method: 'PUT' })).status, 405);
  });

  test('refuses a request made to another name', async () => {
    assert.equal((await ask(port, '/', { headers: { host: `evil.example:${port}` } })).status, 403);
  });

  test('is not stopped without its header', async () => {
    assert.equal((await ask(port, ID_PATH, { method: 'POST' })).status, 403);
    assert.equal((await ask(port, '/')).status, 200);
  });

  // Only Linux answers on all of 127.0.0.0/8, which gives a second address to try from.
  const linux = { skip: process.platform !== 'linux' };
  test('is not stopped from another address, though it sends the header', linux, async () => {
    const headers = { [STOP_HEADER]: folderId(folder.design) };
    assert.equal((await ask(port, ID_PATH, { method: 'POST', headers, localAddress: '127.0.0.2' })).status, 403);
    assert.equal((await ask(port, '/')).status, 200);
  });

  test('listens only on its address', linux, async () => {
    await assert.rejects(ask(port, '/', { host: '127.0.0.2' }), { code: 'ECONNREFUSED' });
  });

  test('a second one for the same folder is not started on a port that has it', async () => {
    assert.equal(await serve({ folder: folder.design, host, ports: [port, 0] }), null);
  });

  test('is found by its folder, and not by another one', async () => {
    assert.equal(await findServer({ folder: folder.design, host, ports: [port] }), port);
    assert.equal(await findServer({ folder: folder.root, host, ports: [port] }), null);
  });
});

test('chooses an address of the local network, and never a public one or that of a VPN', () => {
  const ip = (address, internal = false) => [{ family: 'IPv4', address, internal }];
  const lo = ip('127.0.0.1', true);
  const wifi = ip('192.168.0.10');
  assert.equal(chooseAddress('192.168.0.10', { lo, docker0: ip('172.17.0.1'), wlan0: wifi }), '192.168.0.10');
  assert.equal(chooseAddress('10.8.0.2', { lo, tun0: ip('10.8.0.2'), wlan0: wifi }), '192.168.0.10');
  assert.equal(chooseAddress('203.0.113.5', { lo, eth0: ip('203.0.113.5') }), '127.0.0.1');
  assert.equal(chooseAddress('172.32.0.1', { lo, eth0: ip('172.32.0.1') }), '127.0.0.1');
  assert.equal(chooseAddress(null, { lo, docker0: ip('172.17.0.1') }), '127.0.0.1');
});

test('a folder whose files are asked for without a server follows the same rule', () => {
  const folder = makeFolder();
  try {
    assert.ok(fileOf(folder.design, '/tokens.css'));
    assert.equal(fileOf(folder.design, '/../secret.txt'), null);
  } finally {
    rmSync(folder.root, { recursive: true });
  }
});

test('a server stops when its address or its folder is gone, and a visit keeps it on', async () => {
  const folder = makeFolder();
  try {
    const moved = Promise.withResolvers();
    await serve({ folder: folder.design, host, ports: [0], watchMs: 20, addresses: () => ['192.168.0.10'], onStop: moved.resolve });
    await moved.promise;

    let stopped = false;
    const visited = await serve({ folder: folder.design, host, ports: [0], idleMs: 600, onStop: () => { stopped = true; } });
    for (let i = 0; i < 5; i += 1) {
      await new Promise((done) => { setTimeout(done, 200); });
      await ask(visited.address().port, '/');
    }
    assert.equal(stopped, false);
    visited.close();
    visited.closeAllConnections();

    const gone = Promise.withResolvers();
    await serve({ folder: folder.design, host, ports: [0], watchMs: 20, onStop: gone.resolve });
    rmSync(folder.design, { recursive: true });
    await gone.promise;
  } finally {
    rmSync(folder.root, { recursive: true });
  }
});

test('a server stops by its header, and by itself when nobody visits it', async () => {
  const folder = makeFolder();
  try {
    const stopped = Promise.withResolvers();
    const one = await serve({ folder: folder.design, host, ports: [0], onStop: stopped.resolve });
    const headers = { [STOP_HEADER]: folderId(folder.design) };
    assert.equal((await ask(one.address().port, ID_PATH, { method: 'POST', headers })).status, 200);
    await stopped.promise;

    const idle = Promise.withResolvers();
    await serve({ folder: folder.design, host, ports: [0], idleMs: 50, onStop: idle.resolve });
    await idle.promise;
  } finally {
    rmSync(folder.root, { recursive: true });
  }
});

test('takes the next port when one is taken', async () => {
  const folder = makeFolder();
  const servers = [];
  try {
    servers.push(await serve({ folder: folder.design, host, ports: [0] }));
    const taken = servers[0].address().port;
    servers.push(await serve({ folder: folder.root, host, ports: [taken, 0] }));
    assert.notEqual(servers[1].address().port, taken);
    await assert.rejects(serve({ folder: folder.root, host, ports: [taken] }), /no free port/);
  } finally {
    for (const server of servers) {
      server.close();
      server.closeAllConnections();
    }
    rmSync(folder.root, { recursive: true });
  }
});

test('the script leaves one server running, gives a link for each file, and stops it', async () => {
  const folder = makeFolder();
  const file = join(folder.design, 'screens', 'my place', 'default.html');
  try {
    const first = JSON.parse((await run('--design', folder.design, file)).stdout);
    assert.equal(first.started, true);
    assert.ok(folderPorts(folder.design).includes(Number(new URL(first.url).port)));
    assert.deepEqual(first.links, [{ file, url: `${first.url}screens/my%20place/default.html` }]);
    assert.equal(await (await fetch(first.links[0].url)).text(), '<h1>Place</h1>');
    const second = JSON.parse((await run('--design', folder.design)).stdout);
    assert.deepEqual(second, { url: first.url, started: false, links: [] });
  } finally {
    assert.deepEqual(JSON.parse((await run('--design', folder.design, '--stop')).stdout), { stopped: true });
    rmSync(folder.root, { recursive: true });
  }
});

test('the script refuses a file outside the folder, one that is not there and a missing folder', async () => {
  const folder = makeFolder();
  try {
    const cases = [
      [['--design', folder.design, join(folder.root, 'secret.txt')], /not in/],
      [['--design', folder.design, join(folder.design, 'none.html')], /no such file/],
      [['--design', join(folder.root, 'none')], /no such folder/],
      [['--nope'], /usage/],
    ];
    for (const [args, message] of cases) {
      await assert.rejects(run(...args), (error) => error.code === 2 && message.test(error.stderr));
    }
    assert.deepEqual(JSON.parse((await run('--design', folder.design, '--stop')).stdout), { stopped: false });
  } finally {
    rmSync(folder.root, { recursive: true });
  }
});
