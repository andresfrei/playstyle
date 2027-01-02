// A small web server that shows a design folder on the local network. It only reads, it serves
// nothing outside the folder but the `design.md` beside it, and it listens on one address, the machine's own in that network.
import { createHash } from 'node:crypto';
import { createSocket } from 'node:dgram';
import { createReadStream, existsSync, lstatSync, realpathSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { networkInterfaces } from 'node:os';
import { dirname, extname, join, sep } from 'node:path';
import { pipeline } from 'node:stream';

export const ID_PATH = '/.playstyle';
export const STOP_HEADER = 'x-playstyle-stop';
const IDLE_MS = 12 * 60 * 60 * 1000;
const WATCH_MS = 20 * 1000;

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.md': 'text/plain; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.avif': 'image/avif',
  '.gif': 'image/gif',
  '.ico': 'image/x-icon',
  '.pdf': 'application/pdf',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.ttf': 'font/ttf',
  '.otf': 'font/otf',
};

const PRIVATE = /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/;
// The networks of containers and VPNs: a phone on the Wi-Fi is not in them, and others may be.
const VIRTUAL = /^(docker|br-|veth|virbr|vmnet|vboxnet|vEthernet|tun|tap|utun|wg|ppp|ipsec|tailscale|zt|nordlynx|proton)/i;

// The address to listen on, among the machine's interfaces: the one the system leaves by when it
// is of a local network, else another of a local network, else only this machine. Never a public
// one, which the internet could reach.
export function chooseAddress(routed, interfaces) {
  const local = Object.entries(interfaces)
    .filter(([name]) => !VIRTUAL.test(name))
    .flatMap(([, list]) => list)
    .filter((a) => a.family === 'IPv4' && !a.internal && PRIVATE.test(a.address))
    .map((a) => a.address);
  return local.includes(routed) ? routed : local[0] ?? '127.0.0.1';
}

// Every IPv4 address of this machine.
export const ownAddresses = () => Object.values(networkInterfaces()).flat()
  .filter((a) => a.family === 'IPv4').map((a) => a.address);

// Connecting a UDP socket picks the route and sends nothing; 192.0.2.1 is reserved for examples.
export async function localAddress() {
  const routed = await new Promise((resolve) => {
    const socket = createSocket('udp4');
    const end = (address) => {
      socket.close();
      resolve(address);
    };
    socket.once('error', () => end(null));
    socket.connect(9, '192.0.2.1', () => end(socket.address().address));
  });
  return chooseAddress(routed, networkInterfaces());
}

// What tells the server of one folder from that of another, without giving its path away.
export const folderId = (folder) => createHash('sha256').update(realpathSync(folder)).digest('hex');

// The ports a folder may have, always the same ones, so a link goes on working after a restart.
export function folderPorts(folder) {
  const first = 41000 + (parseInt(folderId(folder).slice(0, 8), 16) % 800) * 10;
  return Array.from({ length: 10 }, (_, i) => first + i);
}

// The real path of the file that a request names, or null for anything that is not to be served.
export function fileOf(root, url) {
  let path;
  try {
    path = decodeURIComponent(url.split(/[?#]/)[0]);
  } catch {
    return null;
  }
  if (path === '/') path = '/index.html';
  // The page links `../design.md`, which a browser asks for here: the one file beside the folder
  // that is given, and only when it is no link to another place.
  const parts = path.split('/').slice(1);
  if (parts.some((part) => part === '' || part.startsWith('.') || /[\\\0:]/.test(part))) return null;
  try {
    if (path === '/design.md') {
      const beside = join(dirname(root), 'design.md');
      return lstatSync(beside).isFile() ? beside : null;
    }
    const real = realpathSync(join(root, ...parts));
    // A link inside the folder can lead out of it, or to a hidden file of its own.
    const hidden = real.slice(root.length).split(sep).some((part) => part.startsWith('.'));
    return real.startsWith(root + sep) && !hidden && statSync(real).isFile() ? real : null;
  } catch {
    return null;
  }
}

// Starts the server of `folder` on `host`, on the first of `ports` that is free. Resolves to the
// server, or to null when one of them already has the server of this folder. It stops when asked,
// when nobody has visited it in `idleMs`, and when its folder or its address is no longer there:
// after a change of network nobody would find it to stop it. `onStop` runs then.
export async function serve({
  folder, host, ports = folderPorts(folder), idleMs = IDLE_MS, watchMs = WATCH_MS, addresses = ownAddresses, onStop = () => {},
}) {
  const root = realpathSync(folder);
  const id = folderId(root);
  let timer;
  let watch;
  const stop = () => {
    clearTimeout(timer);
    clearInterval(watch);
    server.close();
    server.closeAllConnections();
    onStop();
  };
  const touch = () => {
    clearTimeout(timer);
    // The server keeps the process alive, not its clock, or a closed one would wait 12 hours.
    timer = setTimeout(stop, idleMs).unref();
  };

  const server = createServer((request, response) => {
    const end = (status, headers = {}, body = '') => {
      response.writeHead(status, { 'content-type': 'text/plain; charset=utf-8', ...headers });
      response.end(request.method === 'HEAD' ? '' : body);
    };
    // A page of the internet whose name was pointed at this address sends its own name here.
    if (request.headers.host !== `${host}:${server.address()?.port}`) return end(403);
    if (request.url === ID_PATH) {
      if (request.method === 'GET') return end(200, { 'content-type': TYPES['.json'] }, JSON.stringify({ id }));
      // Only this machine stops it. The header keeps a web page open here from doing it.
      const own = request.socket.remoteAddress === host;
      if (request.method !== 'POST' || !own || request.headers[STOP_HEADER] !== id) return end(403);
      response.once('finish', stop);
      return end(200);
    }
    if (request.method !== 'GET' && request.method !== 'HEAD') return end(405, { allow: 'GET, HEAD' });
    touch();
    const file = fileOf(root, request.url);
    if (!file) return end(404, {}, 'Not found');
    response.writeHead(200, {
      'content-type': TYPES[extname(file).toLowerCase()] ?? 'application/octet-stream',
      'cache-control': 'no-store',
      'x-content-type-options': 'nosniff',
      'referrer-policy': 'no-referrer',
      'content-security-policy': "script-src 'none'; frame-ancestors 'self'",
    });
    if (request.method === 'HEAD') return response.end();
    // Closes the file also when the visitor leaves halfway; an error only drops this answer.
    pipeline(createReadStream(file), response, () => {});
  });

  for (const port of ports) {
    const error = await new Promise((resolve) => {
      server.once('error', resolve);
      server.listen(port, host, () => {
        server.off('error', resolve);
        resolve(null);
      });
    });
    if (!error) {
      touch();
      watch = setInterval(() => {
        if (!existsSync(root) || !addresses().includes(host)) stop();
      }, watchMs).unref();
      return server;
    }
    // Two runs at once: the other one has just started this folder's server.
    if (error.code === 'EADDRINUSE' && await findServer({ folder: root, host, ports: [port] })) return null;
    // Windows answers EACCES for a port that it keeps for itself.
    if (error.code !== 'EADDRINUSE' && error.code !== 'EACCES') throw error;
  }
  throw new Error(`no free port from ${ports[0]} to ${ports.at(-1)}`);
}

// The port where the server of `folder` already answers, or null.
export async function findServer({ folder, host, ports = folderPorts(folder) }) {
  const id = folderId(folder);
  const found = await Promise.all(ports.map(async (port) => {
    try {
      const response = await fetch(`http://${host}:${port}${ID_PATH}`, { signal: AbortSignal.timeout(2000), redirect: 'error' });
      return (await response.json()).id === id ? port : null;
    } catch {
      return null;
    }
  }));
  return found.find((port) => port !== null) ?? null;
}
