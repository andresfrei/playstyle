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

// Playwright does not route the hops of a redirect, so they are followed here, one by one, each
// checked like the first request.
async function fetchPublic(route, block) {
  let url = route.request().url();
  for (let hop = 0; hop < 10; hop++) {
    if (!(await isPublic(url))) return block(url);
    const response = await route.fetch({ url, maxRedirects: 0 });
    const { location } = response.headers();
    if (response.status() < 300 || response.status() >= 400 || !location) {
      return route.fulfill({ response });
    }
    url = new URL(location, url).href;
  }
  return route.abort();
}

// Guards every request of `context`; onBlocked(url) names what was refused.
export async function guard(context, origin, onBlocked) {
  await context.route('**/*', async (route) => {
    const url = route.request().url();
    const block = (refused) => {
      onBlocked(refused, url);
      return route.abort('blockedbyclient');
    };
    try {
      if (new URL(url).origin === origin) await route.continue();
      else await fetchPublic(route, block);
    } catch {
      await route.abort().catch(() => {});
    }
  });
  // Never connected to a server: a mock has nothing to talk to.
  await context.routeWebSocket(/.*/, (socket) => socket.close());
}
