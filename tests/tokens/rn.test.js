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

test('groundLight and groundDark are two tokens with their full names, not themes', () => {
  const { tokens } = read('theme.ts');
  assert.deepEqual(color(tokens, 'ground-light').value, { light: '#f4efe3' });
  assert.deepEqual(color(tokens, 'ground-dark').value, { light: '#15181b' });
  assert.equal(color(tokens, 'ground'), undefined);
});

test('shade names are not theme variants', () => {
  const { tokens } = read('shades.ts');
  for (const [name, value] of [
    ['primary', '#17803a'],
    ['primary-light', '#4cae6a'],
    ['primary-dark', '#0f6b2f'],
    ['light-gray', '#eeeeee'],
    ['gray', '#999999'],
    ['dark', '#26292d'],
  ]) {
    assert.deepEqual(color(tokens, name).value, { light: value }, name);
  }
});

test('an object whose keys are light and dark is a theme', () => {
  const { tokens } = read('shades.ts');
  assert.deepEqual(color(tokens, 'ink').value, { light: '#111111', dark: '#f5f5f5' });
});

test('a spread of a known object is resolved, and a later key wins', () => {
  const { tokens } = read('spread.ts');
  assert.deepEqual(color(tokens, 'background').value, { light: '#ffffff', dark: '#000000' });
  assert.deepEqual(color(tokens, 'text').value, { light: '#111111', dark: '#111111' });
});

test('a spread that cannot be resolved is listed, and does not stop the read', () => {
  const { tokens, skipped } = read('spread.ts');
  assert.deepEqual(color(tokens, 'accent').value, { light: '#ffcc00' });
  assert.ok(skipped.some((s) => /spread of `shared`/.test(s.reason) && /spread\.ts:\d+$/.test(s.location)));
  assert.ok(skipped.some((s) => /loops back/.test(s.reason)));
  assert.deepEqual(color(tokens, 'loop-a').value, { light: '#abcdef' });
});

test('a spread inside the object that crashed before: darkColors = { ...lightColors, background }', () => {
  const { tokens } = readTokens([join(fixtures, 'spread.ts')]);
  assert.ok(color(tokens, 'background'));
});

test('plural scales: fontSizes, lineHeights, fontFamilies', () => {
  const { tokens } = read('plural.ts');
  assert.deepEqual(tokens.type.groups[0].styles, [
    { name: 'sm', fontSize: '12px', lineHeight: '16px' },
    { name: 'md', fontSize: '14px', lineHeight: '20px' },
  ]);
  assert.deepEqual(tokens.type.families, { sans: 'Inter', mono: 'Menlo' });
});

test('plural weights and a line height with no font size are listed, not emitted', () => {
  const { tokens, skipped } = read('plural.ts');
  for (const style of tokens.type.groups[0].styles) assert.ok('fontSize' in style);
  assert.ok(skipped.some((s) => /no fontSize/.test(s.reason) && s.name === 'font-weights-bold'));
  assert.ok(skipped.some((s) => /no fontSize/.test(s.reason) && s.name === 'typography-orphan-line-height'));
});

test('RN duplicates: a repeated key is the last one, a name used twice keeps the first', () => {
  const { tokens, skipped } = read('dupes.ts');
  assert.equal(color(tokens, 'primary').value, '#222222');
  assert.equal(color(tokens, 'surface').value, '#ffffff');
  const dup = skipped.find((s) => s.name === 'surface');
  assert.equal(dup.value, '#eeeeee');
  assert.match(dup.reason, /duplicate name/);
});

test('lists, not maps, and the name grammar hold on RN output too', () => {
  const { tokens } = read('theme.ts', 'dupes.ts', 'shades.ts');
  for (const family of [tokens.color, tokens.spacing, tokens.radius]) assert.ok(Array.isArray(family.tokens));
  const names = [...tokens.color.tokens, ...tokens.spacing.tokens, ...tokens.radius.tokens].map((t) => t.name);
  assert.equal(new Set(names).size, names.length);
  for (const name of names) assert.match(name, /^[A-Za-z0-9][A-Za-z0-9_.-]{0,63}$/);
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
