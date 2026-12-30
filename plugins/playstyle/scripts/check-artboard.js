#!/usr/bin/env node
// Checks the values drawn in design files against the Design System's tokens.json: claude.ai
// Design artboards, before they are published (mocks-4), and the plain HTML of a repository.
//
// usage: check-artboard.js --tokens <tokens.json> [--before <folder> [--root <folder>]] <page.html | artboard.dc.html | sheet.css>...
//
//   --tokens <file>   the tokens.json of the Design System.
//   --before <folder> the published version of the files, each under its base name: only what
//                     the change adds is listed. A file with none there is new.
//   --root <folder>   with --before, which is then a copy of this folder taken before the change:
//                     the earlier version of a file, given or brought in by a page, is at the same
//                     path in --before as in --root. A file outside --root has none, also one that
//                     leaves it through a symbolic link. For plain pages and sheets, not for
//                     artboards, and --before must be another folder.
//   --help            print this text.
//
// A file named *.dc.html is an artboard. Any other .html or .htm file is a plain page. A sheet
// given is checked itself, and its variables resolve in the files that link or import it. A sheet
// that pages bring in is judged once for each of them, with that page's own declarations and its
// sheets, and what is raised at one place is listed once.
//
// An artboard reads only the sheets given with it. Read: style and style-* attributes, <style>,
// the literal values of the data-dc-script, the colours offered by data-props and the paint
// attributes of SVG.
//
// A plain page reads from the disk the local sheets it links or imports, without their being
// given, and each is checked once, as a file of its own. Read: style attributes, <style>, those
// sheets and the paint attributes of SVG. Not read, and said in notChecked: a sheet that is
// missing, cannot be read, is remote (Google Fonts too) or is not .css; scripts, on* attributes
// included; <iframe>,
// <object> and <embed>; and a page with <base href> has none of its sheets read.
//
// A plain page is a graphic piece (a post, a poster) when it declares the mode `piece` as the
// rendered checker reads it: <meta name="playstyle-mode" content="piece">, or data-mode="piece" on
// <html> or <body>, in that order. Its sizes belong to the piece, so it is compared in color,
// font-family (that of the `font` shorthand too) and shadow, and not in font-size, spacing or
// radius: no finding, nothing in notChecked and nothing in summary.checked of those, and one note
// says which files and kinds were left out. A sheet is judged in the mode of each page that brings
// it in, so one a piece and a screen share is judged for the screen whole. A sheet with no page,
// and an artboard, have no mode. With --before, each earlier version is read in the mode it
// declared, so a page that stopped being a piece has all its sizes listed as added; and so has a
// sheet that only pieces brought in and a screen now does.
//
// Output (stdout): { findings: [{ file, line, column, kind, property, value, nearest, message }],
// notChecked: [{ file, line, property, value, reason }], existing: [{ kind, value, nearest, count,
// files }], notes, summary: { files, checked, total, byKind, existing: { findings, notChecked },
// errors } }. summary.files counts every file checked, the sheets found included. kind is color, font-size, font-family, spacing, radius or shadow. nearest is
// the closest token, { name, value }, or null. notChecked is what could not be read or compared:
// it is not clean, look at it. notes names the kinds the system has no tokens for.
//
// For a plain page, a file whose published version is not there, cannot be known (without --root,
// a name two files have; with it, outside the folder) or does not parse takes no part in the
// published reading: what may have been there cannot be known, so it is listed as added.
//
// A sheet is compared once for each page that brings it in now: with what that page's earlier
// version brought beside it or, when it did not bring the sheet in, with the earlier versions of
// the sheets the page links now, without the page's own declarations. What any of them adds is
// listed. In an earlier reading that lacks definitions (a sheet unknown, refused, gone or not
// parsing, a <style> that does not parse, <base href>) or is not of the page's own earlier version,
// a variable nothing defines is unreadable: neither its fallback nor "not defined" was there
// before. CSS that does not parse is never already there.
//
// With --before, findings and notChecked hold only what was added: the same kind, property and
// value, on any line, was there before, and more of it than before is added. existing is what was
// already there, by kind and value, the most used first; summary.existing counts it and the older
// notChecked. notes says which file could not be compared. total and byKind count findings only.
//
// Exit codes:
//   0  no finding (existing alone is 0)
//   1  at least one finding
//   2  usage error; tokens.json, a file, or the --before or --root folder that cannot be read;
//      --root without --before, with an artboard or the same folder as --before; or the check
//      not loading (the JSON, with the error, is still printed)
//
// The logic is in plugins/playstyle/mock/.
import { parseArgs } from 'node:util';
import { realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const USAGE = 'usage: check-artboard.js --tokens <tokens.json> [--before <folder> [--root <folder>]] <page.html | artboard.dc.html | sheet.css>...';

export async function main(argv, out = process.stdout) {
  let args;
  try {
    args = parseArgs({
      args: argv,
      allowPositionals: true,
      options: { tokens: { type: 'string' }, before: { type: 'string' }, root: { type: 'string' }, help: { type: 'boolean', short: 'h' } },
    });
  } catch (error) {
    console.error(`${error.message}\n${USAGE}`);
    return 2;
  }
  if (args.values.help) {
    out.write(`${USAGE}\n`);
    return 0;
  }
  if (!args.values.tokens || args.positionals.length === 0) {
    console.error(USAGE);
    return 2;
  }
  let result;
  try {
    // Loaded here so a missing @babel/parser or postcss ends as JSON and exit 2, never exit 1.
    const { checkArtboards } = await import('../mock/check.js');
    result = checkArtboards({ tokens: args.values.tokens, files: args.positionals, before: args.values.before, root: args.values.root });
  } catch (error) {
    const message = `the artboard check did not run: ${error.message}`;
    result = {
      findings: [],
      notChecked: [],
      existing: [],
      notes: [],
      summary: { files: 0, checked: {}, total: 0, byKind: {}, existing: { findings: 0, notChecked: 0 }, errors: [{ file: null, fatal: true, message, line: null, column: null }] },
    };
  }
  out.write(`${JSON.stringify(result, null, 2)}\n`);
  if (result.summary.errors.some((e) => e.fatal)) return 2;
  return result.findings.length > 0 ? 1 : 0;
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
  process.exitCode = await main(process.argv.slice(2));
}
