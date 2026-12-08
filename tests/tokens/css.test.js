import { test } from 'node:test';
import assert from 'node:assert/strict';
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
  assert.deepEqual(color(tokens, 'ink').value, { light: '#2b2118', dark: '#f3ece3' });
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
  assert.equal(tokens.shadow.tokens[0].value, '0 1px 4px #2b2118');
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

test('a duplicate name keeps the first value and lists the other', () => {
  const { tokens, skipped } = read('theme.css');
  assert.equal(color(tokens, 'ink').value.light, '#2b2118');
  const [entry] = skippedFor(skipped, 'ink');
  assert.equal(entry.value, '#000000');
  assert.match(entry.reason, /duplicate name/);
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
  assert.equal(color(tokens, 'ink').usage, 'Text on surface-100.');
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
