#!/usr/bin/env node
// Checks that an edited file keeps every line the original had.
// missingLines(before, after) returns the non-blank lines of `before` that do not
// appear in `after` in the same relative order. Lines are compared exactly,
// whitespace included; blank lines are ignored on both sides.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const contentLines = (text) => text.split(/\r?\n/).filter((line) => line.trim() !== '');

export function missingLines(before, after) {
  const kept = contentLines(after);
  const missing = [];
  let from = 0;
  for (const line of contentLines(before)) {
    const at = kept.indexOf(line, from);
    if (at === -1) missing.push(line);
    else from = at + 1;
  }
  return missing;
}

function main(argv) {
  if (argv.length !== 2) {
    console.error('usage: keeps-lines.js <before> <after>');
    return 2;
  }
  const [before, after] = argv.map((path) => readFileSync(path, 'utf8'));
  const missing = missingLines(before, after);
  for (const line of missing) console.log(line);
  return missing.length === 0 ? 0 : 1;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    process.exitCode = main(process.argv.slice(2));
  } catch (error) {
    console.error(error.message);
    process.exitCode = 2;
  }
}
