import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readTokens } from '../../plugins/playstyle/tokens/read.js';

const fixtures = resolve(dirname(fileURLToPath(import.meta.url)), '../fixtures/tokens/css');
const read = (...names) => readTokens(names.map((n) => join(fixtures, n)), { synced: '2026-12-08' });
const color = (tokens, name) => tokens.color.tokens.find((t) => t.name === name);
const skippedFor = (skipped, name) => skipped.filter((s) => s.name === name);

test('light is the first theme and dark follows, from a theme selector', () => {
  const { tokens } = read('theme.css');
  assert.deepEqual(tokens.color.themes, [
    { id: 'light', name: 'Light' },
    { id: 'dark', name: 'Dark' },
  ]);
  assert.deepEqual(color(tokens, 'surface-100').value, { light: '#fbf7f1', dark: '#1d1a17' });
  assert.deepEqual(color(tokens, 'ink').value, { light: '#000000', dark: '#f3ece3' });
});

test('a prefers-color-scheme: dark block gives the dark value', () => {
  const { tokens } = read('media.css');
  assert.deepEqual(color(tokens, 'ground').value, { light: '#f4efe3', dark: '#15181b' });
  assert.deepEqual(color(tokens, 'dark').value, { light: '#26292d' });
});

test('hex is lowercased and rgb() and oklch() are kept as written', () => {
  const { tokens } = read('theme.css');
  assert.equal(color(tokens, 'surface-100').value.light, '#fbf7f1');
  assert.equal(color(tokens, 'brand').value.light, 'rgb(23 128 58)');
  assert.equal(color(tokens, 'accent').value.light, 'oklch(0.85 0.17 95)');
});

test('a colour that is var() becomes an alias to the other token', () => {
  const { tokens } = read('theme.css');
  assert.deepEqual(color(tokens, 'link').value, { light: '{brand}' });
});

test('a var() to a token that does not exist is dropped and listed', () => {
  const { tokens, skipped } = read('theme.css');
  assert.equal(color(tokens, 'missing-alias'), undefined);
  const [entry] = skippedFor(skipped, 'missing-alias');
  assert.match(entry.reason, /not defined/);
  assert.match(entry.location, /theme\.css:\d+$/);
});

test('a length that references a variable gets the literal value', () => {
  const { tokens } = read('theme.css');
  const card = tokens.spacing.tokens.find((t) => t.name === 'space-card');
  assert.equal(card.value, '16px');
});

test('a shadow that references a colour variable gets the literal value', () => {
  const { tokens } = read('theme.css');
  assert.equal(tokens.shadow.tokens[0].value, '0 1px 4px #000000');
});

test('calc() and color-mix() are skipped and noted', () => {
  const { tokens, skipped } = read('theme.css');
  assert.equal(tokens.spacing.tokens.find((t) => t.name === 'space-wide'), undefined);
  assert.equal(color(tokens, 'brand-soft'), undefined);
  assert.match(skippedFor(skipped, 'space-wide')[0].reason, /calc\(\)/);
  assert.match(skippedFor(skipped, 'brand-soft')[0].reason, /color-mix\(\)/);
});

test('named colours are dropped and listed', () => {
  const { tokens, skipped } = read('theme.css');
  assert.equal(color(tokens, 'warning'), undefined);
  assert.equal(color(tokens, 'overlay'), undefined);
  assert.match(skippedFor(skipped, 'warning')[0].reason, /named colour `red`/);
  assert.match(skippedFor(skipped, 'overlay')[0].reason, /named colour `transparent`/);
});

test('in one file the later declaration of a name wins, and the earlier one is listed', () => {
  const { tokens, skipped } = read('theme.css');
  assert.equal(color(tokens, 'ink').value.light, '#000000');
  const [entry] = skippedFor(skipped, 'ink');
  assert.equal(entry.value, '#2b2118');
  assert.match(entry.reason, /overridden by a later declaration/);
});

test('across files the first file read wins and the second goes to skipped', () => {
  const { tokens, skipped } = read('media.css', 'other.css');
  assert.equal(color(tokens, 'ground').value.light, '#f4efe3');
  const [entry] = skippedFor(skipped, 'ground');
  assert.equal(entry.value, '#000000');
  assert.match(entry.reason, /duplicate name/);
  assert.match(entry.location, /other\.css:\d+$/);
  assert.equal(color(tokens, 'other-only').value.light, '#123456');
});

test('a name with / or . is normalized', () => {
  const { tokens } = read('theme.css');
  assert.equal(color(tokens, 'surface-200').value.light, '#f0e9de');
  assert.equal(tokens.radius.tokens.find((t) => t.name === 'radius-lg').value, '12px');
});

test('a custom property under a component selector is listed, not read', () => {
  const { tokens, skipped } = read('theme.css');
  assert.equal(color(tokens, 'card-border'), undefined);
  assert.match(skippedFor(skipped, 'card-border')[0].reason, /component selector/);
});

test('type: families, and sizes paired with line heights and weights', () => {
  const { tokens } = read('theme.css');
  assert.equal(tokens.type.families.sans, '"Acme Sans", system-ui, sans-serif');
  assert.deepEqual(tokens.type.groups[0].styles, [
    { name: 'body', fontSize: '15px', lineHeight: '22px', fontWeight: 400 },
  ]);
});

test('usage comes from the comment above or on the same line', () => {
  const { tokens } = read('theme.css');
  assert.equal(color(tokens, 'surface-100').usage, 'Page background.');
  assert.equal(color(tokens, 'ink').usage, 'Text on surface-100.'); // kept from the overridden declaration
  assert.equal(color(tokens, 'brand').usage, '');
});

test('lists, not maps, and names follow the grammar and are used once', () => {
  const { tokens } = read('theme.css');
  const all = [...tokens.color.tokens, ...tokens.spacing.tokens, ...tokens.radius.tokens, ...tokens.shadow.tokens];
  for (const family of [tokens.color, tokens.spacing, tokens.radius, tokens.shadow]) {
    assert.ok(Array.isArray(family.tokens));
  }
  const names = all.map((t) => t.name);
  assert.equal(new Set(names).size, names.length);
  for (const name of names) assert.match(name, /^[A-Za-z0-9][A-Za-z0-9_.-]{0,63}$/);
});

test('meta says the tokens come from code, with the paths and the date', () => {
  const { tokens } = read('theme.css', 'media.css');
  assert.equal(tokens.meta.source, 'code');
  assert.equal(tokens.meta.synced, '2026-12-08');
  assert.equal(tokens.meta.paths.tokens.length, 2);
});

test('a CSS syntax error throws with the file name', () => {
  assert.throws(() => readTokens([join(fixtures, '../broken/broken.css')]), /broken\.css/);
});

test('currentColor is a named colour: dropped and listed', () => {
  const { tokens, skipped } = read('fallback.css');
  assert.equal(color(tokens, 'current'), undefined);
  assert.match(skippedFor(skipped, 'current')[0].reason, /named colour `currentColor`/);
});

test('var() with a fallback: the fallback when the variable is missing, an alias when it exists', () => {
  const { tokens } = read('fallback.css');
  assert.equal(color(tokens, 'with-fallback').value, '#abcdef');
  assert.equal(color(tokens, 'defined-fallback').value, '{primary}');
  assert.equal(tokens.spacing.tokens.find((t) => t.name === 'space-fallback').value, '8px');
});

test('--a: var(--a) is dropped as a cycle and listed', () => {
  const { tokens, skipped } = read('fallback.css');
  assert.equal(color(tokens, 'loop'), undefined);
  assert.match(skippedFor(skipped, 'loop')[0].reason, /cycle/);
});

test('the same name in two families: the first family keeps it, the other is listed', () => {
  const { tokens, skipped } = read('names.css');
  assert.equal(tokens.radius.tokens.find((t) => t.name === 'radius-z').value, '4px');
  assert.equal(color(tokens, 'radius-z'), undefined);
  assert.match(skippedFor(skipped, 'radius.z')[0].reason, /already used by a radius token/);
});

test('name grammar edge cases', () => {
  const { tokens, skipped } = read('names.css');
  assert.ok(color(tokens, 'under'), 'a leading _ is dropped');
  assert.ok(color(tokens, 'triple'), 'a leading - is dropped');
  assert.ok(color(tokens, 'cafe-1'), 'accents are removed');
  const long = tokens.color.tokens.find((t) => t.name.startsWith('aaaaaaaaaabbbbbbbbbb'));
  assert.equal(long.name.length, 64);
  assert.equal(color(tokens, '日本'), undefined);
  assert.match(skippedFor(skipped, '日本')[0].reason, /no letter or digit/);
  for (const t of tokens.color.tokens) assert.match(t.name, /^[A-Za-z0-9][A-Za-z0-9_.-]{0,63}$/);
});

test('a dark block that comes before :root still gives light first', () => {
  const { tokens } = read('dark-first.css');
  assert.deepEqual(tokens.color.themes.map((t) => t.id), ['light', 'dark']);
  assert.deepEqual(color(tokens, 'bg').value, { light: '#ffffff', dark: '#111111' });
  assert.deepEqual(Object.keys(color(tokens, 'bg').value), ['light', 'dark']);
});

test('a theme selector is the whole selector: `.dark .card` is a component, `html.dark` is a theme', () => {
  const { tokens, skipped } = read('scoped.css');
  assert.deepEqual(color(tokens, 'bg').value, { light: '#ffffff', dark: '#000000' });
  assert.equal(color(tokens, 'card-bg'), undefined);
  assert.match(skippedFor(skipped, 'card-bg')[0].reason, /component selector `\.dark \.card`/);
});

test('with an explicit light block and no dark block, the :root value it overrides is dark', () => {
  const { tokens } = read('explicit-light.css');
  assert.deepEqual(tokens.color.themes.map((t) => t.id), ['light', 'dark']);
  assert.deepEqual(color(tokens, 'bg').value, { light: '#fafafa', dark: '#0b0b0b' });
  assert.equal(tokens.spacing.tokens[0].value, '16px', 'a name the light block does not set stays light');
});

test('with explicit light and dark blocks, an overlapping :root value is listed, not guessed', () => {
  const { tokens, skipped } = read('explicit-both.css');
  assert.deepEqual(color(tokens, 'bg').value, { light: '#fafafa', dark: '#000000' });
  assert.deepEqual(color(tokens, 'fg').value, { light: '#eeeeee' });
  assert.match(skippedFor(skipped, 'bg')[0].reason, /cannot be told/);
});

test('Tailwind 4 --text-sm pairs with --text-sm--line-height', () => {
  const { tokens } = read('type.css');
  assert.deepEqual(tokens.type.groups[0].styles, [
    { name: 'sm', fontSize: '14px', lineHeight: '20px' },
    { name: 'lg', fontSize: '18px', lineHeight: '28px' },
  ]);
});

test('a type style with no fontSize is never emitted: it is listed', () => {
  const { tokens, skipped } = read('type.css');
  for (const style of tokens.type.groups[0].styles) assert.ok('fontSize' in style);
  assert.match(skippedFor(skipped, 'text-orphan--line-height')[0].reason, /no fontSize/);
  assert.match(skippedFor(skipped, 'font-weight-bold')[0].reason, /no fontSize/);
});

test('an alias chain a -> b -> c where c is dropped drops b, then a', () => {
  const { tokens, skipped } = read('chain.css');
  assert.equal(color(tokens, 'a'), undefined);
  assert.equal(color(tokens, 'b'), undefined);
  assert.match(skippedFor(skipped, 'b')[0].reason, /alias to `radius-z`/);
  assert.match(skippedFor(skipped, 'a')[0].reason, /alias to `b`/);
});

test('a CSS file that fails to parse in a folder read is listed and the read goes on', () => {
  const dir = mkdtempSync(join(tmpdir(), 'tokens-'));
  writeFileSync(join(dir, 'ok.css'), ':root { --a: #111111; }\n');
  writeFileSync(join(dir, 'bad.css'), ':root { --a: #fff;\n.oops {\n');
  mkdirSync(join(dir, '.next'));
  writeFileSync(join(dir, '.next', 'ignored.css'), ':root { --ignored: #222222; }\n');
  mkdirSync(join(dir, 'out'));
  writeFileSync(join(dir, 'out', 'ignored.css'), ':root { --ignored2: #333333; }\n');
  const { tokens, skipped } = readTokens([dir]);
  assert.deepEqual(tokens.color.tokens.map((t) => t.name), ['a']);
  assert.equal(skipped.length, 1);
  assert.match(skipped[0].name, /bad\.css$/);
  assert.match(skipped[0].reason, /could not be parsed/);
  assert.throws(() => readTokens([join(dir, 'bad.css')]), /bad\.css/);
});

test('a rule that lists :root and [data-theme="light"] is light only, with no dark theme', () => {
  const { tokens, skipped } = read('base.css');
  assert.deepEqual(tokens.color.themes.map((t) => t.id), ['light']);
  assert.equal(color(tokens, 'bg').value, '#ffffff');
  assert.equal(skipped.length, 0);
});

test('that rule in one file and a dark block in another gives light and dark', () => {
  const { tokens, skipped } = read('base.css', 'theme-dark.css');
  assert.deepEqual(color(tokens, 'bg').value, { light: '#ffffff', dark: '#111111' });
  assert.equal(skipped.length, 0);
});

test('that rule and the dark block in the same file give the same result, with no ambiguity note', () => {
  const { tokens, skipped } = read('root-with-light.css');
  assert.deepEqual(color(tokens, 'bg').value, { light: '#ffffff', dark: '#111111' });
  assert.equal(skipped.length, 0);
});
