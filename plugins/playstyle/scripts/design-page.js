#!/usr/bin/env node
// Writes the visual page `<folder>/index.html` of a design folder (default docs/playbook/design)
// and prints `{ path, changed, warnings }` as JSON. `changed` is false, and the file is not
// touched, when it already holds the same content. The same folder gives the same bytes.
// An approved folder names what is not approved, by the File and Picture columns of its README.
//
//   design-page.js [<design folder>]
//
// Exit codes: 0 written or unchanged (also with warnings); 2 a usage error, a folder that is not
// there, a tokens.json that is present and cannot be read, or a page that cannot be written.
import { lstatSync, readFileSync, realpathSync, statSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { renderPage } from '../design/page.js';
import { openFolder, readAssets, readComponents, readGroups } from '../design/read.js';
import { readValues } from '../design/values.js';

const USAGE = 'usage: design-page.js [<design folder>]';
const DEFAULT_FOLDER = 'docs/playbook/design';

// The page of a folder: { html, warnings }. Throws for a tokens.json that cannot be read.
export function buildPage(path) {
  const folder = openFolder(path);
  let values = null;
  try {
    const json = folder.text('tokens.json');
    if (json !== null) values = readValues(JSON.parse(json.replace(/^\uFEFF/, '')), { fontProblem: folder.fileProblem });
  } catch (error) {
    throw new Error(`tokens.json: ${error.message}`);
  }
  const css = folder.textOrWarn('tokens.css');
  if (values && css !== values.css) {
    const what = css === null ? 'is missing' : 'does not match tokens.json';
    folder.warn('tokens.css', `${what}; write it with scripts/tokens-css.js`);
  }
  const html = renderPage({
    values,
    linkTokens: css !== null,
    assetList: readAssets(folder),
    componentList: readComponents(folder),
    groups: readGroups(folder),
  });
  return { html, warnings: [...new Set(folder.warnings)] };
}

// The page as it is now, or null with none. A link is not written through: it may lead anywhere.
function currentPage(path) {
  try {
    if (lstatSync(path).isSymbolicLink()) throw new Error(`${path} is a symbolic link; it is not written`);
    return readFileSync(path, 'utf8');
  } catch (error) {
    if (error.code === 'ENOENT') return null;
    throw error;
  }
}

function main(argv) {
  if (argv.length > 1 || argv[0]?.startsWith('--') || argv[0] === '') {
    console.error(USAGE);
    return 2;
  }
  const folder = argv[0] ?? DEFAULT_FOLDER;
  if (!statSync(folder, { throwIfNoEntry: false })?.isDirectory()) {
    console.error(`${folder}: no such folder\n${USAGE}`);
    return 2;
  }
  const out = join(resolve(folder), 'index.html');
  const { html, warnings } = buildPage(folder);
  const changed = currentPage(out) !== html;
  if (changed) writeFileSync(out, html);
  console.log(JSON.stringify({ path: out, changed, warnings }, null, 2));
  return 0;
}

// True when this file is the script being run, also when it is run through a symlink.
function isMain() {
  if (!process.argv[1]) return false;
  try {
    return realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url));
  } catch {
    return false;
  }
}

if (isMain()) {
  try {
    process.exitCode = main(process.argv.slice(2));
  } catch (error) {
    console.error(error.message);
    process.exitCode = 2;
  }
}
