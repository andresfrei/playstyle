import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { launch } from './browser.js';
import { parseArgs } from '../../plugins/playstyle/scripts/check-rendered.js';
import { checkUrls, rules } from '../../plugins/playstyle/checker/rendered/index.js';

const here = dirname(fileURLToPath(import.meta.url));
const script = resolve(here, '../../plugins/playstyle/scripts/check-rendered.js');
const page = (name) => pathToFileURL(resolve(here, `../fixtures/rendered/cli/theme-${name}.html`)).href;
const cli = (...args) => spawnSync(process.execPath, [script, ...args], { encoding: 'utf8' });

let browser;
before(async () => {
  browser = await launch();
});
after(async () => {
  await browser.close();
});

const contrast = async (name, theme) => {
  const result = await checkUrls([page(name)], {
    widths: [390],
    settleMs: 20,
    theme,
    browser,
    rules: rules.filter((r) => r.id === 'floor/contrast'),
  });
  assert.deepEqual(result.errors, []);
  return result;
};

for (const name of ['attribute', 'scheme', 'transition']) {
  test(`${name}: the contrast passes without a theme and in light, and fails in dark`, async () => {
    const plain = await contrast(name);
    assert.deepEqual(plain.findings, []);
    assert.ok(!('theme' in plain.summary));
    const light = await contrast(name, 'light');
    assert.deepEqual(light.findings, []);
    assert.equal(light.summary.theme, 'light');
    const dark = await contrast(name, 'dark');
    assert.ok(dark.findings.length >= 2, JSON.stringify(dark.findings));
    assert.equal(dark.summary.theme, 'dark');
  });
}

test('the colour measured is the one at the end of the transition', async () => {
  const [ended, still] = await Promise.all([
    contrast('transition', 'dark'),
    contrast('attribute', 'dark'),
  ]);
  // Same final colours, so the same messages, ratio included.
  const messages = (result) => [...new Set(result.findings.map((f) => f.message))].sort();
  assert.deepEqual(messages(ended), messages(still));
});

test('a page with good colours in both themes passes in both', async () => {
  for (const theme of [undefined, 'light', 'dark']) {
    assert.deepEqual((await contrast('pass', theme)).findings, [], String(theme));
  }
});

test('--theme: exit 1 and `theme` in the summary; without it, exit 0 and no `theme`', () => {
  const dark = cli('--widths', '390', '--theme', 'dark', page('attribute'));
  assert.equal(dark.status, 1, dark.stderr);
  assert.equal(JSON.parse(dark.stdout).summary.theme, 'dark');
  const plain = cli('--widths', '390', page('attribute'));
  assert.equal(plain.status, 0, plain.stderr + plain.stdout);
  assert.ok(!('theme' in JSON.parse(plain.stdout).summary));
});

test('a bad or missing --theme value is a usage error, exit 2', () => {
  for (const args of [['--theme', 'a b', page('pass')], ['--theme', '"]', page('pass')], [page('pass'), '--theme']]) {
    const result = cli(...args);
    assert.equal(result.status, 2, JSON.stringify(args));
    assert.match(result.stderr, /--theme (takes letters, digits, - and _|needs a value)\nusage:/);
    assert.equal(result.stdout, '');
  }
  assert.equal(parseArgs(['--theme', 'high_contrast-2', page('pass')]).theme, 'high_contrast-2');
});
