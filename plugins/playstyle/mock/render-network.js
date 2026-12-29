// What a mock may ask the network for: our own server and public https. Its script was written
// by other people and runs on this machine, so it must not reach what only this machine sees.
import { lookup } from 'node:dns/promises';
import { BlockList, isIP } from 'node:net';

const PRIVATE = new BlockList();
for (const [address, prefix] of [
  ['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16],
  ['172.16.0.0', 12], ['192.0.0.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15], ['224.0.0.0', 3],
]) PRIVATE.addSubnet(address, prefix, 'ipv4');
for (const [address, prefix] of [
  ['::', 128], ['::1', 128], ['64:ff9b::', 96], ['fc00::', 7], ['fe80::', 10], ['ff00::', 8],
]) PRIVATE.addSubnet(address, prefix, 'ipv6');

export async function isPublic(url, resolve = lookup) {
  const { protocol, hostname } = new URL(url);
  if (protocol !== 'https:') return false;
  const host = hostname.replace(/^\[|\]$/g, '');
  try {
    const found = isIP(host) ? [{ address: host }] : await resolve(host, { all: true });
    return found.every(({ address }) => !PRIVATE.check(address, `ipv${isIP(address)}`));
  } catch {
    return false;
  }
}

const CUT = 'fonts.gstatic.com/l/font?kit=';

// The answer of `ask()` for a sheet of Google Fonts, or undefined for any other address. About 1
// in 20 answers of one request names other files (`/l/font?kit=`), whose letters are a little
// wider, so two renders of one page would differ: such an answer is asked for again. A sheet
// asked with `text=` always names those. `sheets` keeps the answer for the later renders of a run.
export async function fontSheet(url, ask, sheets = new Map()) {
  const { hostname, searchParams } = new URL(url);
  if (hostname !== 'fonts.googleapis.com') return undefined;
  if (sheets.has(url)) return sheets.get(url);
  let answer;
  for (let tries = 0; tries < 4; tries++) {
    const response = await ask();
    answer = { status: response.status(), headers: response.headers(), body: await response.body() };
    if (searchParams.has('text') || !answer.body.includes(CUT)) break;
  }
  if (answer.status === 200) sheets.set(url, answer);
  return answer;
}

// Playwright does not route the hops of a redirect, so they are followed here, one by one, each
// checked like the first request.
async function fetchPublic(route, block, sheets) {
  let url = route.request().url();
  for (let hop = 0; hop < 10; hop++) {
    if (!(await isPublic(url))) return block(url);
    const ask = () => route.fetch({ url, maxRedirects: 0 });
    const sheet = await fontSheet(url, ask, sheets);
    if (sheet && (sheet.status < 300 || sheet.status >= 400)) return route.fulfill(sheet);
    const response = await ask();
    const { location } = response.headers();
    if (response.status() < 300 || response.status() >= 400 || !location) {
      return route.fulfill({ response });
    }
    url = new URL(location, url).href;
  }
  return route.abort();
}

// Guards every request of `context`; onBlocked(url) names what was refused. `sheets`, a Map, is
// shared by the renders that have to come out with the same fonts.
export async function guard(context, origin, onBlocked, sheets) {
  await context.route('**/*', async (route) => {
    const url = route.request().url();
    const block = (refused) => {
      onBlocked(refused, url);
      return route.abort('blockedbyclient');
    };
    try {
      if (new URL(url).origin === origin) await route.continue();
      else await fetchPublic(route, block, sheets);
    } catch {
      await route.abort().catch(() => {});
    }
  });
  // Never connected to a server: a mock has nothing to talk to.
  await context.routeWebSocket(/.*/, (socket) => socket.close());
}
