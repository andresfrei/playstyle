#!/usr/bin/env node
// Static checker: runs the playstyle rules whose check is "static" over code and reports JSON.
//
// usage: check-static.js [options] <path>...
//
//   <path>              a file or a directory. Directories are walked for .css, .tsx, .jsx, .ts and
//                       .js files; node_modules, dist, build and .git are skipped.
//   --tokens <path>     a token definition file or directory (repeatable, or comma separated).
//                       Literal colours, font sizes and spacing in these files are definitions, not
//                       breaches; the scales they define (space, spacing, gap; radius, rounded; size)
//                       feed floor/spacing-token and reflex/off-scale. Without this option, a file
//                       counts as a token file when it is called tokens, token, design-tokens, theme,
//                       themes, colors, colours, palette, variables or brand (any extension), or sits
//                       in a directory called tokens, design-tokens, theme or themes. In every CSS file,
//                       custom properties inside :root, html, body, :host or [data-theme] rules are
//                       definitions too.
//   --platform <p>      web or native. Default: detected per file. A .css file is web. A script is
//                       native when it imports react-native, expo or an expo-* or react-native-*
//                       package, or calls StyleSheet.create; otherwise web. With --platform native,
//                       .css files are skipped.
//   --rule <id>         run only this rule (repeatable, or comma separated).
//   --help              print this text.
//
// Output (stdout): { findings: [{ rule, tier, file, line, column, message }], summary: { files,
// platforms, total, byTier, byRule, notes, errors } }. notes says what a run could not compare with
// (for example, no spacing scale in the tokens); errors lists files that did not parse.
//
// Exit codes:
//   0  no Floor finding (Reflex and Finish findings do not change the code)
//   1  at least one Floor finding
//   2  usage error, or a file that did not parse, or a rule that crashed
//
// Rules and their platforms come from plugins/playstyle/rules/rules.json; the checks live in
// plugins/playstyle/checker/static/, one module per rule, named by the rule id.
import { parseArgs } from 'node:util';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { runStatic, UsageError } from '../checker/static/run.js';

const USAGE = 'usage: check-static.js [--tokens <path>] [--platform web|native] [--rule <id>] <path>...';

const split = (list) => (list ?? []).flatMap((v) => v.split(',')).filter((v) => v !== '');

export function main(argv, out = process.stdout) {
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
  try {
    const tokens = split(args.values.tokens);
    const rules = split(args.values.rule);
    const result = runStatic({
      paths: args.positionals,
      tokens: tokens.length > 0 ? tokens : null,
      platform: args.values.platform ?? null,
      rules: rules.length > 0 ? rules : null,
    });
    out.write(`${JSON.stringify(result, null, 2)}\n`);
    if (result.summary.errors.length > 0) return 2;
    return result.summary.byTier.floor > 0 ? 1 : 0;
  } catch (error) {
    console.error(error instanceof UsageError ? `${error.message}\n${USAGE}` : error.message);
    return 2;
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exitCode = main(process.argv.slice(2));
}
