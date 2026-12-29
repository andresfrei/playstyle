import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import {
  copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, statSync, symlinkSync, utimesSync, writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { tokensToCss } from '../../plugins/playstyle/tokens/to-css.js';
import { readTokens } from '../../plugins/playstyle/tokens/read.js';
import { loadPostcss } from '../../plugins/playstyle/lib/deps.js';

const here = dirname(fileURLToPath(import.meta.url));
const SCRIPT = resolve(here, '../../plugins/playstyle/scripts/tokens-css.js');
const CHECK = resolve(here, '../../plugins/playstyle/scripts/check-artboard.js');
const SYSTEM = resolve(here, '../fixtures/tokens/to-css/system.json');
const system = () => JSON.parse(readFileSync(SYSTEM, 'utf8'));
const postcss = await loadPostcss();

const temp = () => mkdtempSync(join(tmpdir(), 'to-css-'));
const run = (...args) => spawnSync(process.execPath, [SCRIPT, ...args], { encoding: 'utf8' });

// The declarations of each block, keyed by its selector, with the media query before it.
function blocksOf(css) {
  const out = {};
  postcss.parse(css).walkRules((rule) => {
    const media = rule.parent.type === 'atrule' ? `@${rule.parent.params} ` : '';
    out[media + rule.selectors.join(', ')] = Object.fromEntries(rule.nodes.map((d) => [d.prop, d.value]));
  });
  return out;
}

const colors = (themes, tokens) => ({ color: { themes: themes.map((id) => ({ id })), tokens } });
const spacing = (...tokens) => ({ spacing: { tokens: tokens.map(([name, value]) => ({ name, value })) } });
const reasons = (skipped, name) => skipped.filter((s) => s.name === name).map((s) => s.reason);

test('one theme: one block, with color-scheme, and no media query', () => {
  const { css, skipped } = tokensToCss(colors(['light'], [{ name: 'ink', value: '#222' }]));
  assert.match(css, /^\/\* Generated from tokens\.json by playstyle\. Do not edit by hand\. \*\//);
  assert.doesNotMatch(css, /@media/);
  assert.deepEqual(blocksOf(css), { ':root, [data-theme="light"]': { 'color-scheme': 'light', '--ink': '#222' } });
  assert.deepEqual(skipped, []);
});

test('light and dark: the dark block and the media query hold every themed or aliased colour', () => {
  const blocks = blocksOf(tokensToCss(system()).css);
  const dark = {
    'color-scheme': 'dark',
    '--surface': '#101010',
    '--brand': '#005c3b', // no dark value: the first theme's
    '--action': 'var(--brand)',
    '--link': 'var(--surface)',
  };
  assert.deepEqual(blocks['[data-theme="dark"]'], dark);
  assert.deepEqual(blocks['@(prefers-color-scheme: dark) :root:not([data-theme])'], dark);
  const light = blocks[':root, [data-theme="light"]'];
  assert.equal(light['--veil'], 'rgba(0, 0, 0, 0.5)'); // no theme: first block only
  assert.equal(light['--link'], 'var(--brand)');
});

test('dark first: the media query is for light', () => {
  const blocks = blocksOf(tokensToCss(colors(['dark', 'light'], [{ name: 'bg', value: { dark: '#000', light: '#fff' } }])).css);
  assert.deepEqual(Object.keys(blocks), [
    ':root, [data-theme="dark"]',
    '[data-theme="light"]',
    '@(prefers-color-scheme: light) :root:not([data-theme])',
  ]);
  assert.equal(blocks['@(prefers-color-scheme: light) :root:not([data-theme])']['--bg'], '#fff');
});

test('a theme with another id has its block, no media query and no color-scheme', () => {
  const blocks = blocksOf(tokensToCss(colors(['light', 'contrast'], [{ name: 'bg', value: { light: '#eee', contrast: '#fff' } }])).css);
  assert.deepEqual(blocks['[data-theme="contrast"]'], { '--bg': '#fff' });
  assert.equal(Object.keys(blocks).length, 2);
});

test('a themed shadow is in each theme; a plain one only in the first', () => {
  const tokens = {
    ...colors(['light', 'dark'], []),
    shadow: { tokens: [{ name: 'shadow-a', value: { light: '0 1px #000', dark: '0 1px #fff' } }, { name: 'shadow-b', value: '0 0 1px #000' }] },
  };
  const blocks = blocksOf(tokensToCss(tokens).css);
  assert.deepEqual(blocks['[data-theme="dark"]'], { 'color-scheme': 'dark', '--shadow-a': '0 1px #fff' });
  assert.equal(blocks[':root, [data-theme="light"]']['--shadow-b'], '0 0 1px #000');
});

test('numbers are px for sizes, spacing, radius and letter spacing; strings stay', () => {
  const { css } = tokensToCss({
    type: { groups: [{ styles: [{ name: 's', fontSize: 12, lineHeight: 1.5, fontWeight: 600, letterSpacing: -0.5 }, { name: 't', fontSize: '1rem', letterSpacing: '0.1em' }] }] },
    ...spacing(['space.a', 4], ['space-b', '2rem']),
    radius: { tokens: [{ name: 'radius-a', value: 0 }] },
  });
  assert.deepEqual(blocksOf(css)[':root, [data-theme="light"]'], {
    'color-scheme': 'light',
    '--font-size-s': '12px',
    '--line-height-s': '1.5',
    '--font-weight-s': '600',
    '--letter-spacing-s': '-0.5px',
    '--font-size-t': '1rem',
    '--letter-spacing-t': '0.1em',
    '--space-a': '4px',
    '--space-b': '2rem',
    '--radius-a': '0px',
  });
});

test('a value that could leave its declaration is skipped, with a reason; a closed one is written', () => {
  const bad = {
    semi: '1px; color: red', brace: '1px }', open: '{x', angle: '</style>', comment: '1px /* x', ends: '*/',
    line: '1px\n2px', quote: '"abc', paren: 'calc(1px', closer: '1px)', square: '[a', slash: 'a\\',
    url: 'URL(http://x)', empty: ' ', object: { a: 1 },
  };
  const good = { ok: 'calc(1px + var(--x, 2px))', quoted: '"a \\" ) b"' };
  const { css, skipped } = tokensToCss(spacing(...Object.entries({ ...bad, ...good })));
  assert.deepEqual(skipped.map((s) => s.name), Object.keys(bad));
  for (const entry of skipped) assert.ok(entry.reason.length > 0 && 'value' in entry);
  const root = blocksOf(css)[':root, [data-theme="light"]'];
  assert.deepEqual(Object.keys(root), ['color-scheme', '--ok', '--quoted']);
});

test('a number is not a colour', () => {
  const { skipped } = tokensToCss(colors(['light'], [{ name: 'n', value: 3 }]));
  assert.match(reasons(skipped, 'n')[0], /not a string/);
});

test('an alias across themes resolves in each; a missing target and a cycle are skipped', () => {
  const { css, skipped } = tokensToCss(colors(['light', 'dark'], [
    { name: 'a.base', value: { light: '#111', dark: '#eee' } },
    { name: 'to', value: '{a.base}' },
    { name: 'gone', value: '{nothing}' },
    { name: 'chain', value: '{gone}' },
    { name: 'x', value: '{y}' },
    { name: 'y', value: '{x}' },
  ]));
  const blocks = blocksOf(css);
  assert.equal(blocks['[data-theme="dark"]']['--to'], 'var(--a-base)');
  assert.deepEqual(Object.keys(blocks['[data-theme="dark"]']), ['color-scheme', '--a-base', '--to']);
  assert.match(reasons(skipped, 'gone')[0], /alias to `nothing`/);
  assert.match(reasons(skipped, 'chain')[0], /alias to/);
  assert.match(reasons(skipped, 'x')[0], /cycle/);
  assert.match(reasons(skipped, 'y')[0], /cycle/);
  assert.equal(skipped.length, 4);
});

test('a bad theme id is skipped and its block is not written', () => {
  const { css, skipped } = tokensToCss(colors(['light', 'a"]{', 'dark'], [{ name: 'bg', value: '#000' }]));
  assert.match(reasons(skipped, 'a"]{')[0], /theme id/);
  assert.equal(skipped.length, 1);
  assert.doesNotMatch(css, /a"\]/);
});

test('a value for a theme that is not listed, or for no usable theme, is listed', () => {
  const { skipped } = tokensToCss(colors(['light', 'dark'], [{ name: 'a', value: { light: '#000', sepia: '#111' } }, { name: 'b', value: { dark: '#111' } }]));
  assert.match(reasons(skipped, 'a')[0], /`sepia` is not in color\.themes/);
  assert.match(reasons(skipped, 'b')[0], /no value for theme `light`/);
});

test('a name with nothing left, and a variable already used: the first is kept', () => {
  const tokens = { ...colors(['light'], [{ name: 'a.b', value: '#000' }, { name: 'a/b', value: '#111' }]), ...spacing(['__', '1px'], ['a-b', '2px']) };
  const { css, skipped } = tokensToCss(tokens);
  assert.equal(blocksOf(css)[':root, [data-theme="light"]']['--a-b'], '#000');
  assert.match(reasons(skipped, 'a/b')[0], /already used/);
  assert.match(reasons(skipped, 'a-b')[0], /already used/);
  assert.match(reasons(skipped, '__')[0], /no letter or digit/);
});

const fonts = (...list) => ({ type: { fonts: list } });
const barlow = { family: 'Barlow', file: 'fonts/barlow.woff2' };

test('a font is an @font-face before the first block, with only what the entry says', () => {
  const { css, skipped } = tokensToCss({
    ...spacing(['space-a', 1]),
    ...fonts(
      { ...barlow, weight: 600, style: 'normal', unicodeRange: 'U+0000-00FF,U+0131, U+4??' },
      { family: 'Open Sans', file: 'fonts/open/Open Sans[wght].ttf', weight: '100 900' },
      { family: 'Ñandú', file: 'fonts/a.OTF', style: 'italic' },
      { family: 'B', file: 'fonts/b.woff' },
    ),
  });
  assert.deepEqual(skipped, []);
  assert.equal(css.split('\n\n')[1], [
    '@font-face {',
    '  font-family: "Barlow";',
    '  src: url("fonts/barlow.woff2") format("woff2");',
    '  font-weight: 600;',
    '  font-style: normal;',
    '  unicode-range: U+0000-00FF, U+0131, U+4??;',
    '  font-display: block;',
    '}',
  ].join('\n'));
  assert.match(css, /url\("fonts\/open\/Open%20Sans%5Bwght%5D\.ttf"\) format\("truetype"\);\n  font-weight: 100 900;\n  font-display/);
  assert.match(css, /"Ñandú";\n  src: url\("fonts\/a\.OTF"\) format\("opentype"\);\n  font-style: italic;/);
  assert.match(css, /format\("woff"\);\n  font-display: block;\n}\n\n:root/);
  assert.doesNotThrow(() => postcss.parse(css));
});

test('no fonts, or an empty list, gives the same bytes', () => {
  const plain = tokensToCss(spacing(['space-a', 1])).css;
  assert.equal(tokensToCss({ ...spacing(['space-a', 1]), ...fonts() }).css, plain);
});

test('a font entry that cannot be written is listed with its reason', () => {
  const bad = [
    [{ file: 'fonts/a.woff2' }, /family/],
    [{ ...barlow, family: 'a"b' }, /family/],
    [{ ...barlow, family: 'a\nb' }, /family/],
    [{ ...barlow, family: 'a\\' }, /family/],
    [{ family: 'x' }, /no file/],
    ...['/fonts/a.woff2', 'fonts/../a.woff2', 'fonts\\a.woff2', 'https://h/a.woff2', 'data:a.woff2', '//h/fonts/a.woff2',
      'fonts/a".woff2', "fonts/a'.woff2", 'fonts/a).woff2', 'fonts/a(.woff2', 'fonts/a\n.woff2', 'fonts/a?.woff2',
      'fonts/a#.woff2', 'fonts/a%2e.woff2'].map((file) => [{ family: 'x', file }, /the file holds|inside fonts/]),
    ...['assets/a.woff2', 'a.woff2', 'fonts//a.woff2', 'fonts/./a.woff2'].map((file) => [{ family: 'x', file }, /inside fonts/]),
    [{ family: 'x', file: 'fonts/a.eot' }, /woff2/],
    [{ family: 'x', file: 'fonts/a.constructor' }, /woff2/],
    [{ family: 'x', file: 'fonts/\ud800.woff2' }, /URL/],
    ...[0, 1001, '900px', 'bold', '100 900 1000', null].map((weight) => [{ ...barlow, weight }, /weight/]),
    [{ ...barlow, style: 'slanted' }, /style/],
    ...['latin', 'U+110000', 'U+0100-0000', 'U+0-7F; }', 7].map((unicodeRange) => [{ ...barlow, unicodeRange }, /unicodeRange/]),
    ['Barlow', /family/],
  ];
  for (const [font, reason] of bad) {
    const { css, skipped } = tokensToCss(fonts(font));
    assert.doesNotMatch(css, /@font-face/, JSON.stringify(font));
    assert.equal(skipped.length, 1, JSON.stringify(font));
    assert.match(skipped[0].reason, reason, JSON.stringify(font));
  }
  assert.match(tokensToCss({ type: { fonts: {} } }).skipped[0].reason, /not a list/);
});

test('an exact duplicate is written once and listed; another weight is another font', () => {
  const { css, skipped } = tokensToCss(fonts(barlow, { ...barlow }, { ...barlow, weight: 700 }));
  assert.equal(css.match(/@font-face/g).length, 2);
  assert.equal(skipped.length, 1);
  assert.match(skipped[0].reason, /twice/);
});

test('the url() rule stays for every other value', () => {
  const { skipped } = tokensToCss({ ...spacing(['space-a', 'url("fonts/a.woff2")']), ...fonts(barlow) });
  assert.match(reasons(skipped, 'space-a')[0], /url\(\)/);
});

test('the disk check of the caller decides which files are declared', () => {
  const { css, skipped } = tokensToCss(fonts(barlow, { family: 'Gone', file: 'fonts/gone.woff2' }), {
    fontProblem: (file) => (file.includes('gone') ? 'the file is not there' : null),
  });
  assert.doesNotMatch(css, /Gone/);
  assert.deepEqual(reasons(skipped, 'Gone'), ['the file is not there']);
});

test('CLI: only a regular file really inside the folder is declared', () => {
  const dir = temp();
  const outside = join(temp(), 'out.woff2');
  writeFileSync(outside, 'x');
  mkdirSync(join(dir, 'fonts', 'folder.woff2'), { recursive: true });
  writeFileSync(join(dir, 'fonts', 'here.woff2'), 'x');
  symlinkSync('here.woff2', join(dir, 'fonts', 'inside.woff2'));
  symlinkSync(outside, join(dir, 'fonts', 'leaves.woff2'));
  const list = ['here', 'inside', 'leaves', 'folder', 'gone'].map((name) => ({ family: name, file: `fonts/${name}.woff2` }));
  writeFileSync(join(dir, 'tokens.json'), JSON.stringify(fonts(...list)));
  const result = run(join(dir, 'tokens.json'));
  assert.equal(result.status, 0, result.stderr);
  const { skipped } = JSON.parse(result.stdout);
  assert.deepEqual(skipped.map((s) => s.name), ['leaves', 'folder', 'gone']);
  assert.match(skipped[0].reason, /symbolic link/);
  assert.match(skipped[1].reason, /not a file/);
  assert.match(skipped[2].reason, /not there/);
  const css = readFileSync(join(dir, 'tokens.css'), 'utf8');
  assert.equal(css.match(/@font-face/g).length, 2);
});

test('CLI: with a font, --out stays in the folder of the JSON', () => {
  const dir = temp();
  mkdirSync(join(dir, 'fonts'));
  writeFileSync(join(dir, 'fonts', 'barlow.woff2'), 'x');
  const json = join(dir, 'tokens.json');
  writeFileSync(json, JSON.stringify(fonts(barlow)));
  const other = join(temp(), 'tokens.css');
  const refused = run(json, '--out', other);
  assert.equal(refused.status, 2);
  assert.match(refused.stderr, /write the CSS in that folder/);
  assert.equal(existsSync(other), false);
  assert.equal(run(json, '--out', join(dir, 'other.css')).status, 0);
});

test('check-artboard reports nothing new for the @font-face, on a page and on the sheet', () => {
  const dir = temp();
  mkdirSync(join(dir, 'fonts'));
  writeFileSync(join(dir, 'fonts', 'barlow.woff2'), 'x');
  const tokens = {
    ...colors(['light'], [{ name: 'ink', value: '#111111' }]),
    type: { families: { text: 'system-ui, sans-serif' }, fonts: [{ ...barlow, weight: 600, unicodeRange: 'U+0-FF' }] },
  };
  writeFileSync(join(dir, 'tokens.json'), JSON.stringify(tokens));
  assert.equal(run(join(dir, 'tokens.json')).status, 0);
  const page = join(dir, 'page.html');
  writeFileSync(page, '<!doctype html><link rel="stylesheet" href="tokens.css"><p style="color: var(--ink); font-family: var(--font-text)">x</p>');
  const result = spawnSync(process.execPath, [CHECK, '--tokens', join(dir, 'tokens.json'), page, join(dir, 'tokens.css')], { encoding: 'utf8' });
  assert.equal(result.status, 0, result.stdout + result.stderr);
  const { findings, notChecked, summary } = JSON.parse(result.stdout);
  assert.deepEqual({ findings, notChecked, errors: summary.errors }, { findings: [], notChecked: [], errors: [] });
});

test('the same JSON gives the same bytes, and the result parses', () => {
  assert.equal(tokensToCss(system()).css, tokensToCss(system()).css);
  assert.doesNotThrow(() => postcss.parse(tokensToCss(system()).css));
});

test('a JSON that is not a tokens.json throws', () => {
  for (const value of [null, [], {}, { name: 'x' }]) assert.throws(() => tokensToCss(value), /not a tokens\.json/);
});

test('round trip through readTokens gives the values back', () => {
  const file = join(temp(), 'tokens.css');
  writeFileSync(file, tokensToCss(system()).css);
  const { tokens } = readTokens([file]);
  const values = (list) => Object.fromEntries(list.map((t) => [t.name, t.value]));
  assert.deepEqual(tokens.color.themes.map((t) => t.id), ['light', 'dark']);
  assert.deepEqual(values(tokens.color.tokens), {
    surface: { light: '#ffffff', dark: '#101010' },
    brand: { light: '#005c3b', dark: '#005c3b' },
    action: { light: '{brand}', dark: '{brand}' },
    link: { light: '{brand}', dark: '{surface}' },
    veil: { light: 'rgba(0, 0, 0, 0.5)' },
  });
  assert.deepEqual(values(tokens.spacing.tokens), { 'space-1': '4px', 'space-3': '12px' });
  assert.deepEqual(values(tokens.radius.tokens), { 'radius-md': '8px' });
  assert.deepEqual(values(tokens.shadow.tokens), { 'shadow-sm': '0 2px 8px rgba(0,0,0,0.1)' });
  assert.deepEqual(tokens.type.families, system().type.families);
  assert.deepEqual(tokens.type.groups[0].styles, [
    { name: 'base', fontSize: '16px', lineHeight: '24px', fontWeight: 400 },
    { name: 'title', fontSize: '24px', lineHeight: '1.2', fontWeight: 700 },
  ]);
});

test('CLI: writes next to the JSON, then changes nothing on a second run', () => {
  const dir = temp();
  copyFileSync(SYSTEM, join(dir, 'tokens.json'));
  const first = JSON.parse(execFileSync(process.execPath, [SCRIPT, join(dir, 'tokens.json')], { encoding: 'utf8' }));
  assert.deepEqual(first, { path: join(dir, 'tokens.css'), changed: true, skipped: [] });
  const old = new Date('2020-01-01T00:00:00Z');
  utimesSync(first.path, old, old);
  const second = JSON.parse(run(join(dir, 'tokens.json')).stdout);
  assert.equal(second.changed, false);
  assert.equal(statSync(first.path).mtimeMs, old.getTime());
});

test('CLI: --out, skipped values still exit 0, and it runs through a symlink', () => {
  const dir = temp();
  const json = join(dir, 'in.json');
  writeFileSync(json, JSON.stringify(spacing(['space-a', '1px;'])));
  const link = join(dir, 'link.js');
  symlinkSync(SCRIPT, link);
  const result = spawnSync(process.execPath, [link, json, '--out', join(dir, 'other.css')], { encoding: 'utf8' });
  assert.equal(result.status, 0);
  assert.equal(JSON.parse(result.stdout).skipped.length, 1);
  assert.match(readFileSync(join(dir, 'other.css'), 'utf8'), /Generated from/);
});

test('CLI: exit 2 on a usage error or a JSON that cannot be used', () => {
  const dir = temp();
  const file = (name, text) => {
    writeFileSync(join(dir, name), text);
    return join(dir, name);
  };
  const ok = file('ok.json', JSON.stringify(spacing(['space-a', 1])));
  for (const args of [
    [],
    [ok, ok],
    [ok, '--out'],
    [ok, '--nope'],
    [ok, '--out', ok],
    [join(dir, 'missing.json')],
    [file('broken.json', '{')],
    [file('other.json', '{"name":"x"}')],
    [ok, '--out', join(dir, 'no', 'folder.css')],
  ]) {
    const result = run(...args);
    assert.equal(result.status, 2, args.join(' '));
    assert.ok(result.stderr.length > 0);
    assert.equal(result.stdout, '');
  }
});
