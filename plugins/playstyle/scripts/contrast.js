#!/usr/bin/env node
// Prints the WCAG contrast of each pair of colours, as a JSON list:
//   contrast.js <foreground> <background> [<foreground> <background> ...]
//   [{ foreground, background, ratio, text, large }]
// `ratio` is cut to two decimals, never rounded up to a limit it does not reach. `text` says
// whether it reaches 4.5 (text), `large` whether it reaches 3 (large text, icons, the edge of a
// control). A foreground with alpha is laid over its background first.
// Colours: hex, rgb(), hsl() and basic names.
// Exit codes: 0 printed, also when a pair fails; 2 a usage error, a colour that cannot be read, or
// a background that is not opaque, since what is behind it is not known.
import { realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { contrastRatio, parseColor } from '../checker/static/lib/color.js';

const USAGE = 'usage: contrast.js <foreground> <background> [<foreground> <background> ...]';

const over = (top, base) => {
  const mix = (key) => top[key] * top.a + base[key] * (1 - top.a);
  return { r: mix('r'), g: mix('g'), b: mix('b'), a: 1 };
};

function read(text) {
  const color = parseColor(text);
  if (!color) throw new Error(`cannot read the colour \`${text}\`: use hex, rgb(), hsl() or a basic name`);
  return color;
}

export function contrastOf(foreground, background) {
  const base = read(background);
  if (base.a < 1) throw new Error(`the background \`${background}\` is not opaque: give the colour seen behind the text`);
  const exact = contrastRatio(over(read(foreground), base), base);
  // The nudge keeps a value such as 21 from being cut to 20.99 by its binary form.
  const ratio = Math.floor(exact * 100 + 1e-9) / 100;
  return { foreground, background, ratio, text: exact >= 4.5, large: exact >= 3 };
}

function main(argv) {
  if (argv.length === 0 || argv.length % 2 !== 0) {
    console.error(USAGE);
    return 2;
  }
  const pairs = [];
  for (let i = 0; i < argv.length; i += 2) pairs.push(contrastOf(argv[i], argv[i + 1]));
  console.log(JSON.stringify(pairs, null, 2));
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
