#!/usr/bin/env node
// Saves artboards of a claude.ai Design canvas, already downloaded, as plain HTML in a project's
// design folder: it looks like the canvas, opens from the disk, and holds no script and no remote
// address.
//
//   save-artboard.js --root <dir> --design <dir> [--shots <dir>] [--allow-font <family>]...
//                    [--replace] [--timeout ms] <artboard>=<target>...
//
// <root> and <artboard> are as in render-artboards.js. <design> is the project's design folder.
// <target> is relative to it: screens/<screen>/<state>.html, or the same under pages/ or pieces/,
// or components/<name>.html, each name in kebab-case. An existing target is refused without
// --replace. --shots receives the canvas's picture and the saved file's, as <name>.canvas.png and
// <name>.saved.png. --timeout (30000 ms) is the budget of each render of an artboard.
//
// Fonts go to <design>/fonts/ and images to <design>/assets/images/, each named with a hash of its
// bytes, so the same file is written once. Only the target is ever written over, and for a
// component components.css too, and for a logo or icons their SVG files: a font or an image that is
// there with other bytes refuses the artboard, with --replace too.
//
// A component. The artboard links the canvas's project/components.css, and project/tokens.css,
// from its <head>. A block of components.css opens at a top-level comment with the component's name
// whose rules, past any comment right behind it, have a selector with the name in kebab-case as its
// first class ("Botón" is .boton; `.dialog .boton` is the dialog's). The block is cleaned and
// written in <design>/components.css, in place of the block it had, or at the end; every other byte
// stays. A block that differs is refused without --replace. The HTML links ../tokens.css, which
// must be there, and ../components.css, and holds only the other sheets. Refused: no block for the
// target on the canvas; no element with a class of it (the name, or the name and a hyphen); two
// blocks of one name; a rule in the block, or in the one a replace would take out, with no class of
// the component; the repository's sheet using the class first in a selector outside any block of
// its name when there is none; an element of another component, by a class its block names, whose
// block <design>/components.css would not have (pairs are saved in the order given, so that one
// goes first); and a components.css that changed while the artboard was being saved. Told in
// `warnings`: such a block that is not as on the canvas, what cleaning dropped from the block, and
// a look of this component that stays outside it (an inline style in one of its elements, or a
// style of the artboard's own sheets). The saved file is compared as the repository shows it, with
// its own tokens.css.
//
// Logo and icons. components/logo.html and components/icons.html are not components: they need no
// block. Each outermost <svg> of <body> marked data-asset="logo/<name>" or "icons/<name>", in the
// sheet of that folder and once, is saved as <design>/assets/<folder>/<name>.svg: its root keeps
// viewBox, width, height, preserveAspectRatio, presentation attributes and, of its own style, the
// declarations of those, and has a <title>, its own or the root's aria-label. The file stands
// alone. Refused: another mark, or one elsewhere; a logo sheet with none; no viewBox or no name;
// <text> (letters are not saved yet), <foreignObject>, <style>, var(), or in a logo currentColor; a
// reference that does not lead, in the page, into the same drawing; and a paint or a shape that the
// file loaded alone does not have as the artboard computes it (an icon gets the artboard's
// `color`). Refused too, on the root: a background, border, padding, outline or shadow (draw the
// ground inside the <svg>), overflow visible, a border-radius that cuts the drawing, and in a logo,
// as the <img> would repeat them, opacity, filter, transform, clip-path or mask; and in a logo, an
// element outside a marked drawing that points into it. In the saved logo.html each marked drawing
// is an <img> of its file with its class, style, width and height (and data-logo, data-code); in
// icons.html it stays inline, and a sheet of icons may have no mark. The sheet links ../tokens.css
// when the artboard links the canvas's, and it must be there; it links ../components.css when the
// artboard does and the folder has it, else `warnings` tells it. Neither is written. A file that is
// there with another drawing is refused without --replace.
//
// A font that does not come from fonts.gstatic.com has an unknown licence: it is withheld, and
// listed, unless --allow-font names its family. So is one an SVG image carries (source "inside
// <image>"). A face the page declares and never asked for (hover, print, dark) is listed with
// reason "never fetched" and keeps its local() names; one with a unicode-range is left out when
// its family is already listed, as it is only a subset the page has no letters for.
//
// An address left anywhere but in the text a reader sees refuses the artboard, also one that is
// only copy, in a `content` string or in an attribute. Each SVG image is opened on its own, and
// refused when it asks for anything.
//
// What draws and cannot be kept (canvas, video, iframe, object, embed, a shadow root, an element
// that is not on the list) refuses the artboard, and nothing of a refused artboard is written.
// What does not draw and goes (scripts, handlers, comments, attributes off the list) is counted by
// kind in `removed`.
//
// What the checker and render-piece.js read is kept, written again in the <head> when it is known:
// the mode (operate, read, landing or piece), from <meta name="playstyle-mode"> or else from
// data-mode on <html> or <body>; on a piece, <meta name="playstyle:seen"> when pieces/formats.js
// takes it, and in <meta name="playstyle:size"> the size as written (such as 297x420mm) when it is
// the frame's. Everywhere else the size is the frame's in px. In <body>, data-logo is kept with no
// value, and data-code when it is a distance such as 0.3m; one of the two that a sheet reads keeps
// its value as written. Told in `warnings`: a size or a `seen` of a piece and a data-code that are
// not kept as written. Refused: an unknown mode in the <meta> over a known data-mode that a sheet
// reads, as the sheet would keep it and it would count.
//
// Not kept, so the pictures differ: how far a box was scrolled, a dialog opened as modal, an
// indeterminate checkbox, a font or a rule added without a sheet. Only the frame is compared:
// content below it is saved and not looked at.
//
// Output, on stdout, as JSON:
//   { saved:  [{ artboard, path, width, height, files: [], removed: { kind: count },
//                different: null | { pixels, ratio, box: { x, y, width, height } },
//                noise?: pixels that differ, too few to be told,
//                shots: null | { canvas, saved }, warnings: [],
//                component?: { name, block: 'added' | 'replaced' | 'same' },
//                identity?: { assets: [{ path, state: 'added' | 'replaced' | 'same' }] } }],
//     fonts:  [{ family, withheld, source, reason? }],
//     errors: [{ artboard, message }] }
//
// Exit codes: 0 everything saved and the same; 1 saved, but something looks different or a font
// was withheld; 2 a usage error, or an artboard refused or failed.
import { mkdirSync, realpathSync, rmSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { serve } from '../mock/render-server.js';
import { confined, shotNames } from './render-artboards.js';

const USAGE =
  'usage: save-artboard.js --root <dir> --design <dir> [--shots <dir>] [--allow-font <family>]... ' +
  '[--replace] [--timeout ms] <artboard>=<target>...';

const NAME = '[a-z0-9]+(-[a-z0-9]+)*';
const TARGET = new RegExp(`^((screens|pages|pieces)/${NAME}/${NAME}|components/${NAME})\\.html$`);

export class UsageError extends Error {}

const isFolder = (path) => statSync(path, { throwIfNoEntry: false })?.isDirectory() === true;

export function parseArgs(argv) {
  const options = {
    root: undefined, design: undefined, shots: undefined, allowFonts: [], replace: false,
    timeout: 30000, pairs: [],
  };
  const value = (i, flag) => {
    if (i + 1 >= argv.length) throw new UsageError(`${flag} needs a value`);
    return argv[i + 1];
  };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--root' || arg === '--design' || arg === '--shots') {
      options[arg.slice(2)] = value(i++, arg);
    } else if (arg === '--allow-font') {
      options.allowFonts.push(value(i++, arg));
    } else if (arg === '--replace') {
      options.replace = true;
    } else if (arg === '--timeout') {
      const ms = Number(value(i++, arg));
      if (!Number.isInteger(ms) || ms <= 0) throw new UsageError('--timeout takes milliseconds');
      options.timeout = ms;
    } else if (arg.startsWith('--')) {
      throw new UsageError(`unknown option ${arg}`);
    } else {
      const at = arg.lastIndexOf('=');
      if (at === -1) throw new UsageError(`give <artboard>=<target>, not ${arg}`);
      const [artboard, target] = [arg.slice(0, at), arg.slice(at + 1)];
      const parts = artboard.split('/');
      if (!artboard.endsWith('.dc.html') || parts.some((p) => p === '' || p === '.' || p === '..')) {
        throw new UsageError(`not an artboard's path under project/: ${artboard}`);
      }
      if (!TARGET.test(target)) {
        throw new UsageError(
          `a target is screens|pages|pieces/<name>/<name>.html or components/<name>.html in kebab-case, not ${target}`,
        );
      }
      if (options.pairs.some((pair) => pair.target === target)) {
        throw new UsageError(`two artboards for one target: ${target}`);
      }
      options.pairs.push({ artboard, target });
    }
  }
  if (!options.root) throw new UsageError('--root <dir> is required');
  if (!options.design) throw new UsageError('--design <dir> is required');
  if (!isFolder(options.root)) throw new UsageError(`not a folder: ${options.root}`);
  if (!isFolder(options.design)) throw new UsageError(`not a folder: ${options.design}`);
  if (options.pairs.length === 0) throw new UsageError('give at least one <artboard>=<target>');
  return options;
}

// The pictures' paths of each pair, with those of an earlier run removed.
function clearShots({ shots, pairs }) {
  if (!shots) return pairs.map(() => null);
  mkdirSync(shots, { recursive: true });
  return shotNames(pairs.map((pair) => pair.artboard)).map((name, i, all) => {
    // One artboard saved to two targets has two pairs of pictures.
    const stem = name.replace(/\.png$/, '') + (all.indexOf(name) === i ? '' : `~${i}`);
    const paths = {
      canvas: join(resolve(shots), `${stem}.canvas.png`),
      saved: join(resolve(shots), `${stem}.saved.png`),
    };
    for (const path of Object.values(paths)) rmSync(path, { force: true });
    return paths;
  });
}

// `chromium` is Playwright's launcher. `isFree(url)` says whether a font's address is one whose
// files may be kept; `onPage(page)`, for a test, is called before an artboard loads.
export async function saveArtboards(options, chromium, { isFree, onPage } = {}) {
  // Loaded here, so that a missing dependency is told as JSON.
  const { fromGoogle, saveArtboard, withPages } = await import('../mock/save.js');
  const shots = clearShots(options);
  const root = realpathSync(options.root);
  const server = await serve(root);
  const result = { saved: [], fonts: [], errors: [] };
  const seen = new Set();
  let canvas;
  try {
    canvas = await chromium.launch(confined(server.origin));
    await withPages(chromium, async (pages) => {
      const run = {
        ...pages,
        canvas,
        origin: server.origin,
        root,
        design: realpathSync(options.design),
        allow: new Set(options.allowFonts.map((family) => family.toLowerCase())),
        isFree: isFree ?? fromGoogle,
        onPage,
        replace: options.replace,
        timeout: options.timeout,
        names: new Map(),
        // One answer of Google Fonts for the whole run, or two artboards bring two files of a font.
        sheets: new Map(),
      };
      for (const [i, pair] of options.pairs.entries()) {
        const { saved, message, fonts } = await saveArtboard(run, { ...pair, shots: shots[i] });
        if (saved) result.saved.push(saved);
        else result.errors.push({ artboard: pair.artboard, message });
        for (const font of fonts) {
          const key = JSON.stringify(font);
          if (!seen.has(key)) result.fonts.push(font);
          seen.add(key);
        }
      }
    });
  } finally {
    await canvas?.close().catch(() => {});
    await server.close();
  }
  return result;
}

export const exitCode = ({ saved, fonts, errors }) => {
  if (errors.length > 0) return 2;
  return saved.some((s) => s.different) || fonts.some((f) => f.withheld) ? 1 : 0;
};

async function main(argv) {
  let options;
  try {
    options = parseArgs(argv);
  } catch (error) {
    if (!(error instanceof UsageError)) throw error;
    console.error(`${error.message}\n${USAGE}`);
    return 2;
  }
  try {
    clearShots(options);
    const { loadChromium } = await import('../lib/deps.js');
    const result = await saveArtboards(options, await loadChromium());
    console.log(JSON.stringify(result, null, 2));
    return exitCode(result);
  } catch (error) {
    const message = `The save could not run: ${String(error.message).split('\n')[0]}`;
    console.log(JSON.stringify({ saved: [], fonts: [], errors: [{ artboard: '', message }] }, null, 2));
    return 2;
  }
}

const here = fileURLToPath(import.meta.url);
if (process.argv[1] && realpathSync(process.argv[1]) === realpathSync(here)) {
  try {
    process.exitCode = await main(process.argv.slice(2));
  } catch (error) {
    console.error(error.message);
    process.exitCode = 2;
  }
}
