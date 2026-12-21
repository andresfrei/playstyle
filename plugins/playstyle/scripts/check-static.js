#!/usr/bin/env node
// Static checker: runs the playstyle rules whose check is "static" over code and reports JSON.
//
// usage: check-static.js [options] <path>...
//
//   <path>              a file or a directory. Directories are walked for .css, .tsx, .jsx, .ts and
//                       .js files. A walk skips node_modules, dist, build, out, coverage, .git,
//                       .next, .expo, web-build, .turbo, storybook-static, .claude, ios/Pods and
//                       android/build, and test and story material: *.test.*, *.spec.*,
//                       *.stories.* files and __tests__, __mocks__, e2e and fixtures directories.
//                       A file named directly is always checked.
//   --tokens <path>     a token definition file or directory (repeatable, or comma separated).
//                       Literal colours, font sizes and spacing in these files are definitions, not
//                       breaches; the scales they define (space, spacing, gap; radius, rounded; size)
//                       feed floor/spacing-token and reflex/off-scale. Without this option, a file
//                       counts as a token file when it is called tokens, token, design-tokens, theme,
//                       themes, colors, colours, palette, variables or brand (any extension), or sits
//                       in a directory called tokens, design-tokens, theme or themes. In every CSS file,
//                       custom properties inside :root, html, body, :host, a theme class or attribute
//                       (.dark, .light, .theme-*, [data-theme=...]) or a prefers-color-scheme media
//                       query are definitions too.
//   --platform <p>      web or native. Default: detected per file. A .css file is web. A script is
//                       native when it imports react-native, expo or an expo-* or react-native-*
//                       package, or calls StyleSheet.create; otherwise web. With --platform native,
//                       .css files are skipped.
//   --rule <id>         run only this rule (repeatable, or comma separated).
//   --help              print this text.
//
// Output (stdout): { findings: [{ rule, tier, file, line, column, message }], summary: { files,
// platforms, total, byTier, byRule, notes, tailwind, errors } }. notes says what a run could not
// compare with (for example, no spacing scale in the tokens) and, for each app that uses Tailwind,
// which rules do not read its classes and what of its theme was not read. tailwind holds the same
// by app, [{ app, unread: [rule id], missing: [text] }]: one entry per app with classes in the run,
// [] when there is none or no selected rule has anything to do with classes. errors lists files
// that did not parse, and a failure to load the checker itself (a missing dependency), each with a
// fatal flag.
//
// Exit codes:
//   0  no Floor finding (Reflex and Finish findings do not change the code)
//   1  at least one Floor finding
//   2  usage error; a file named directly that does not parse; every file failing to parse; a rule
//      that crashed; or the checker not loading (the JSON, with the error, is still printed).
//      A file that fails to parse inside a directory walk is listed in summary.errors and the
//      run goes on, so it alone does not give exit 2.
//
// Rules and their platforms come from plugins/playstyle/rules/rules.json; the checks live in
// plugins/playstyle/checker/static/, one module per rule, named by the rule id.
import { parseArgs } from 'node:util';
import { realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const USAGE = 'usage: check-static.js [--tokens <path>] [--platform web|native] [--rule <id>] <path>...';

const split = (list) => (list ?? []).flatMap((v) => v.split(',')).filter((v) => v !== '');

// The shape of a run that could not happen, so a caller reading JSON still gets JSON.
const failure = (message) => ({
  findings: [],
  summary: {
    files: 0,
    platforms: { web: 0, native: 0 },
    total: 0,
    byTier: { floor: 0, reflex: 0, finish: 0 },
    byRule: {},
    notes: [],
    tailwind: [],
    errors: [{ file: null, fatal: true, message, line: null, column: null }],
  },
});

export async function main(argv, out = process.stdout) {
  let args;
  try {
    args = parseArgs({
      args: argv,
      allowPositionals: true,
      options: {
        tokens: { type: 'string', multiple: true },
        platform: { type: 'string' },
        rule: { type: 'string', multiple: true },
        help: { type: 'boolean', short: 'h' },
      },
    });
  } catch (error) {
    console.error(`${error.message}\n${USAGE}`);
    return 2;
  }
  if (args.values.help) {
    out.write(`${USAGE}\n`);
    return 0;
  }
  let UsageError = null;
  try {
    // Loaded here, not at the top, so a missing @babel/parser or postcss ends as JSON and exit 2
    // and never as an uncaught crash that a caller could mistake for a Floor finding (exit 1).
    const checker = await import('../checker/static/run.js');
    UsageError = checker.UsageError;
    const tokens = split(args.values.tokens);
    const rules = split(args.values.rule);
    const result = checker.runStatic({
      paths: args.positionals,
      tokens: tokens.length > 0 ? tokens : null,
      platform: args.values.platform ?? null,
      rules: rules.length > 0 ? rules : null,
    });
    out.write(`${JSON.stringify(result, null, 2)}\n`);
    if (result.summary.errors.some((e) => e.fatal)) return 2;
    return result.summary.byTier.floor > 0 ? 1 : 0;
  } catch (error) {
    if (UsageError && error instanceof UsageError) {
      console.error(`${error.message}\n${USAGE}`);
    } else {
      out.write(`${JSON.stringify(failure(`the static checker did not run: ${error.message}`), null, 2)}\n`);
    }
    return 2;
  }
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
