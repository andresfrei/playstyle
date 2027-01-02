#!/usr/bin/env node
// Shows a design folder (default docs/playbook/design) in the browser, from this machine or from
// another one of the same network, such as a phone. Starts a small web server that stays in the
// background, or finds the one that is already running, and prints as JSON
// `{ url, started, links: [{ file, url }] }`: `url` is the visual page, and `links` has one entry
// for each file given. The server stops by itself after 12 hours with no visit, or when its folder
// or its address is gone. With no local network it listens only to this machine (127.0.0.1).
//
//   serve-design.js [--design <folder>] [<file of the folder>...]
//   serve-design.js [--design <folder>] --stop      prints `{ stopped }`
//
// Exit codes: 0 done; 2 a usage error, a folder or a file that is not there, a file outside the
// folder, or a server that cannot start.
import { spawn } from 'node:child_process';
import { realpathSync, statSync } from 'node:fs';
import { relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { fileOf, findServer, folderId, ID_PATH, localAddress, ownAddresses, serve, STOP_HEADER } from '../design/server.js';

const USAGE = 'usage: serve-design.js [--design <folder>] [--stop | <file>...]';
const START_MS = 10_000;

// The path of a file in the address, from the folder.
function addressOf(folder, file) {
  if (!statSync(file, { throwIfNoEntry: false })?.isFile()) throw new Error(`${file}: no such file`);
  const parts = relative(realpathSync(folder), realpathSync(file)).split(sep);
  const path = parts.map(encodeURIComponent).join('/');
  // Asked of the server's own rule, so no link is given that it would not answer.
  if (!fileOf(realpathSync(folder), `/${path}`)) throw new Error(`${file}: not in ${folder}, or hidden`);
  return path;
}

// Starts this same script as a process of its own, which outlives this one. Resolves to its port.
function startApart(folder, host) {
  const child = spawn(process.execPath, [fileURLToPath(import.meta.url), '--design', folder, '--serve', host], {
    detached: true,
    stdio: ['ignore', 'ignore', 'ignore', 'ipc'],
    windowsHide: true,
  });
  return new Promise((resolvePort, reject) => {
    const fail = (message) => {
      clearTimeout(timer);
      child.kill();
      reject(new Error(message));
    };
    const timer = setTimeout(() => fail('the server did not start in time'), START_MS);
    child.once('error', (error) => fail(error.message));
    child.once('exit', () => fail('the server ended before it started'));
    child.once('message', ({ port, error }) => {
      if (error) return fail(error);
      clearTimeout(timer);
      child.removeAllListeners('exit');
      child.disconnect();
      child.unref();
      resolvePort(port);
    });
  });
}

async function runServer(folder, host) {
  try {
    const server = await serve({ folder, host, onStop: () => process.exit(0) });
    const port = server ? server.address().port : await findServer({ folder, host });
    process.send({ port }, () => { if (!server) process.exit(0); });
  } catch (error) {
    process.send({ error: error.message }, () => process.exit(2));
  }
}

async function main(argv) {
  const { values, positionals } = parseArgs({
    args: argv,
    allowPositionals: true,
    options: { design: { type: 'string', default: 'docs/playbook/design' }, stop: { type: 'boolean' }, serve: { type: 'string' } },
  });
  const folder = values.design;
  if (!statSync(folder, { throwIfNoEntry: false })?.isDirectory()) throw new Error(`${folder}: no such folder`);
  if (values.serve) return runServer(folder, values.serve);
  if (values.stop && positionals.length) throw new Error(USAGE);

  if (values.stop) {
    // On every address of the machine: the network may have changed since it started.
    const stopped = await Promise.all([...new Set(ownAddresses())].map(async (host) => {
      const port = await findServer({ folder, host });
      if (port === null) return false;
      const headers = { [STOP_HEADER]: folderId(folder) };
      return (await fetch(`http://${host}:${port}${ID_PATH}`, { method: 'POST', headers })).ok;
    }));
    console.log(JSON.stringify({ stopped: stopped.includes(true) }));
    return;
  }
  const host = await localAddress();
  let port = await findServer({ folder, host });
  const paths = positionals.map((file) => ({ file, path: addressOf(folder, file) }));
  const started = port === null;
  if (started) port = await startApart(resolve(folder), host);
  const url = `http://${host}:${port}/`;
  console.log(JSON.stringify({ url, started, links: paths.map(({ file, path }) => ({ file, url: url + path })) }, null, 2));
}

try {
  await main(process.argv.slice(2));
} catch (error) {
  console.error(error.code?.startsWith('ERR_PARSE_ARGS') ? `${error.message}\n${USAGE}` : error.message);
  process.exitCode = 2;
}
