import { test } from 'node:test';
import assert from 'node:assert/strict';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readTokens } from '../../plugins/playstyle/tokens/read.js';

const fixtures = resolve(dirname(fileURLToPath(import.meta.url)), '../fixtures/tokens/rn');
const read = (...names) => readTokens(names.map((n) => join(fixtures, n)), { synced: '2026-12-08' });
const color = (tokens, name) => tokens.color.tokens.find((t) => t.name === name);

test('lightColors and darkColors objects become light and dark values of one token', () => {
  const { tokens } = read('theme.ts');
  assert.deepEqual(tokens.color.themes, [
    { id: 'light', name: 'Light' },
    { id: 'dark', name: 'Dark' },
  ]);
  assert.deepEqual(color(tokens, 'background').value, { light: '#fbf7f1', dark: '#1d1a17' });
  assert.deepEqual(color(tokens, 'text').value, { light: '#2b2118', dark: '#f3ece3' });
  assert.deepEqual(color(tokens, 'primary').value, { light: 'rgb(23, 128, 58)', dark: '#6fc07f' });
  assert.equal(color(tokens, 'background').usage, 'Page background.');
});

test('groundLight and groundDark keys join into one token', () => {
  const { tokens } = read('theme.ts');
  assert.deepEqual(color(tokens, 'ground').value, { light: '#f4efe3', dark: '#15181b' });
});

test('a theme object with light and dark branches is read', () => {
  const { tokens } = read('nested.tsx');
  assert.deepEqual(color(tokens, 'background').value, { light: '#ffffff', dark: '#000000' });
  assert.deepEqual(color(tokens, 'card').value, { light: '#f6f6f6', dark: '#111111' });
  assert.equal(tokens.radius.tokens.find((t) => t.name === 'radius-card').value, '12px');
});

test('a key that is only `dark` among colour names is a name, not the dark theme', () => {
  const { tokens } = read('theme.ts');
  assert.deepEqual(color(tokens, 'dark').value, { light: '#26292d' });
});

test('a trailing comment is the usage', () => {
  const { tokens } = read('theme.ts');
  assert.equal(color(tokens, 'accent').usage, 'Marks what matters.');
});

test('a name with / is normalized', () => {
  const { tokens } = read('theme.ts');
  assert.equal(color(tokens, 'surface-100').value.light, '#ffffff');
});

test('a named colour is dropped and listed', () => {
  const { tokens, skipped } = read('theme.ts');
  assert.equal(color(tokens, 'border'), undefined);
  assert.ok(skipped.some((s) => s.name === 'border' && /named colour `red`/.test(s.reason)));
});

test('a JS expression is skipped and noted, with its location', () => {
  const { tokens, skipped } = read('theme.ts');
  assert.equal(color(tokens, 'from-code'), undefined);
  const call = skipped.find((s) => s.name === 'colors.fromCode');
  assert.match(call.reason, /JS expression/);
  assert.match(call.location, /theme\.ts:\d+$/);
  assert.ok(skipped.some((s) => s.name === 'colors.fromName'));
});

test('spacing, radius and font scales: numbers become px', () => {
  const { tokens } = read('theme.ts');
  const spacing = Object.fromEntries(tokens.spacing.tokens.map((t) => [t.name, t.value]));
  assert.deepEqual(spacing, { 'spacing-xs': '4px', 'spacing-sm': '8px', 'spacing-md': '16px', 'spacing-4': '24px' });
  const radius = Object.fromEntries(tokens.radius.tokens.map((t) => [t.name, t.value]));
  assert.deepEqual(radius, { 'radius-sm': '4px', 'radius-md': '8px' });
});

test('font sizes pair with line heights by key, and fonts become families', () => {
  const { tokens } = read('theme.ts');
  assert.deepEqual(tokens.type.groups[0].styles, [
    { name: 'body', fontSize: '15px', lineHeight: '22px' },
    { name: 'title', fontSize: '22px' },
  ]);
  assert.deepEqual(tokens.type.families, { title: '"Barlow Condensed"', text: 'Barlow' });
});

test('an object whose name does not say it holds tokens is ignored', () => {
  const { tokens, skipped } = read('theme.ts');
  assert.equal(color(tokens, 'foo'), undefined);
  assert.ok(!skipped.some((s) => /foo|green/.test(s.name)));
});

test('a syntax error throws with the file name', () => {
  assert.throws(() => readTokens([join(fixtures, '../broken/broken.ts')]), /broken\.ts/);
});
