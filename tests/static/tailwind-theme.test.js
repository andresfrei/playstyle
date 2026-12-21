import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, symlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { createThemeReader } from '../../plugins/playstyle/checker/static/lib/tailwind-theme.js';
import { project } from './temp-project.js';

const themeOf = (dir, app = '.') => createThemeReader().themeFor(join(dir, app, 'src/a.tsx'));
const specifiers = (theme) => theme.missing.map((m) => m.specifier).sort();
const sorted = (set) => [...set].sort((a, b) => a - b);
const defined = (theme, names) => names.filter((n) => theme.colors.defines(n));

test('v4: an inline theme with var chains and calc', (t) => {
  const dir = project(t, {
    'package.json': {},
    'src/index.css': `@import "tailwindcss";
      :root { --radius: 0.75rem; --step: var(--radius); --tone: #000; }
      @media screen { @theme inline {
        --color-green: var(--tone); --color-brand-500: #111; --color-gone: initial; --color-*: initial;
        --radius-sm: calc(var(--step) - 4px); --radius-lg: var(--step); --radius-none: 0;
        --spacing-gutter: 1.5rem; --spacing-half: 50%; --spacing-twice: calc(var(--radius) * 2);
        --text-body: 1.0625rem; --text-body--line-height: 1.5; --text-shadow-soft: 0 1px #000; --text-odd: 1em;
      } }`,
  });
  const theme = themeOf(dir);
  assert.deepEqual(defined(theme, ['green', 'green-500', 'brand-500', 'brand', 'gone', 'white', 'tone']), ['green', 'brand-500']);
  assert.deepEqual(sorted(theme.radius.values), [8, 12]);
  assert.equal(theme.radius.complete, true);
  assert.deepEqual(sorted(theme.spacing.values), [24]);
  assert.equal(theme.spacing.complete, true);
  assert.deepEqual([...theme.text], [['body', 17], ['odd', null]]);
  assert.deepEqual(theme.missing, []);
});

test('a scale with a name that cannot be resolved is incomplete: two values, unknown var, cycle', (t) => {
  const dir = project(t, {
    'package.json': {},
    'src/index.css': `@import "tailwindcss";
      :root { --r: 4px; --a: var(--b); --b: var(--a); --same: 1rem; }
      .dark { --r: 6px; --same: 16px; }
      @theme { --radius-sm: var(--r); --radius-md: var(--same); --radius-lg: 12px; --spacing-x: var(--a); --spacing-y: var(--nope); }`,
  });
  const theme = themeOf(dir);
  assert.deepEqual(sorted(theme.radius.values), [12, 16]);
  assert.equal(theme.radius.complete, false);
  assert.deepEqual(sorted(theme.spacing.values), []);
  assert.equal(theme.spacing.complete, false);
});

test('v4: imports from a workspace package through a symlink, and packages with a style condition or subpaths', (t) => {
  const dir = project(t, {
    'apps/web/package.json': {},
    'apps/web/src/index.css': `@import "tailwindcss";
      @import url("https://fonts.example/x.css");
      @import "@acme/brand/colors.css";
      @import "animate";
      @import "@font/inter/400.css";
      @import "styled";
      @import "./local" layer(base);`,
    'apps/web/src/local.css': '@import "./index.css"; @theme { --color-local: red; }',
    'packages/brand/package.json': { name: '@acme/brand', exports: { './*': './src/*' } },
    'packages/brand/src/colors.css': '@import "./more.css"; @theme { --color-brand: red; }',
    'packages/brand/src/more.css': '@import "inner"; @theme { --color-more: red; }',
    'packages/brand/node_modules/inner/package.json': { main: 'inner.css' },
    'packages/brand/node_modules/inner/inner.css': '@theme { --color-inner: red; }',
    'node_modules/animate/package.json': { exports: { '.': { style: './dist/a.css' } } },
    'node_modules/animate/dist/a.css': '@theme inline { --color-animate: red; }',
    'node_modules/@font/inter/package.json': { exports: { '.': './index.css', './*': './*.css', './*.css': './*.css' } },
    'node_modules/@font/inter/400.css': '@font-face { font-family: Inter; }',
    'node_modules/styled/package.json': { style: 'x.css' },
    'node_modules/styled/x.css': '@theme { --color-styled: red; }',
    'node_modules/tailwindcss/package.json': { style: 'index.css' },
    'node_modules/tailwindcss/index.css': '@theme default { --color-green-500: red; }',
  });
  mkdirSync(join(dir, 'node_modules/@acme'), { recursive: true });
  symlinkSync(join(dir, 'packages/brand'), join(dir, 'node_modules/@acme/brand'));
  const theme = themeOf(dir, 'apps/web');
  assert.deepEqual(theme.missing, []);
  const names = ['brand', 'more', 'inner', 'animate', 'styled', 'local', 'green-500'];
  assert.deepEqual(defined(theme, names), names.slice(0, -1));
  assert.ok(!theme.sources.some((s) => s.includes('tailwindcss')));
});

test('a missing import and a broken file are named, not thrown', (t) => {
  const dir = project(t, {
    'package.json': {},
    'src/index.css': '@import "tailwindcss"; @import "nope/x.css"; @import "./broken.css"; @theme { --radius-sm: 2px; }',
    'src/broken.css': 'a { color: red;',
  });
  const theme = themeOf(dir);
  assert.equal(theme.missing.length, 2);
  assert.ok(specifiers(theme).includes('nope/x.css'));
  assert.ok(specifiers(theme).some((s) => s.endsWith('broken.css')));
  assert.equal(theme.radius.complete, false);
});

test('v3: a static config with DEFAULT, nesting, scales and font sizes', (t) => {
  const dir = project(t, {
    'package.json': {},
    'tailwind.config.ts': `import type { Config } from 'tailwindcss';
      import colors from 'tailwindcss/colors';
      const config = {
        theme: {
          colors: { white: '#fff' },
          extend: {
            colors: { green: { 500: '#0f0', DEFAULT: '#0e0', soft: { 1: '#efe' } }, ink: colors.slate },
            spacing: { 18: '4.5rem', gap: 6, none: '0', full: '100%' },
            borderRadius: { card: 'var(--card)' },
            fontSize: { tiny: ['0.625rem', { lineHeight: '1' }], big: '30px', odd: theme.x },
          },
        },
        plugins: [require('not-installed')],
      } satisfies Config;
      export default config;`,
    'global.css': '@tailwind base; :root { --card: 10px; }',
  });
  const theme = themeOf(dir);
  assert.deepEqual(theme.missing, []);
  const names = ['white', 'green', 'green-500', 'green-soft-1', 'ink', 'ink-500', 'green-100', 'black', 'soft'];
  assert.deepEqual(defined(theme, names), names.slice(0, 6));
  assert.deepEqual(sorted(theme.spacing.values), [6, 72]);
  assert.equal(theme.spacing.complete, true);
  assert.deepEqual(sorted(theme.radius.values), [10]);
  assert.equal(theme.radius.complete, true);
  assert.deepEqual([...theme.text], [['tiny', 10], ['big', 30], ['odd', null]]);
});

test('v3: computed colours and scales through a loaded .ts file', (t) => {
  const dir = project(t, {
    'package.json': {},
    'tailwind.config.js': `const { palette, radii } = require('./src/tokens');
      module.exports = { theme: { extend: { colors: { primary: palette.primary, ...extra }, borderRadius: radii } } };`,
    'src/tokens.ts': `import { Platform } from 'react-native';
      export * from './more';
      export const palette = { primary: { 500: '#00f' }, gray: { 500: '#888' } } as const;
      export const radii = { sm: 4 };`,
    'src/more.ts': `export const surface = { 'on-surface': '#000' };`,
    'node_modules/react-native/package.json': { main: 'index.js' },
    'node_modules/react-native/index.js': 'this is not javascript',
  });
  const theme = themeOf(dir);
  assert.deepEqual(theme.missing, []);
  assert.deepEqual(defined(theme, ['primary', 'primary-500', 'gray-500', 'on-surface', 'green-500', 'white']), ['primary', 'primary-500', 'gray-500', 'on-surface']);
  assert.equal(theme.radius.complete, false);
  assert.equal(theme.spacing.complete, true);
});

test('v3: presets through a package, nativewind/preset ignored, a missing preset named', (t) => {
  const dir = project(t, {
    'apps/m/package.json': {},
    'apps/m/tailwind.config.js': `module.exports = { presets: [
        require('nativewind/preset'), require('@acme/ds/preset'), require('@acme/gone/preset'), require('./local'),
      ], theme: { extend: {} } };`,
    'apps/m/local.js': `const { defineConfig } = require('tailwindcss/helpers'); module.exports = defineConfig({ theme: { colors: { local: 'red' } } });`,
    'packages/ds/package.json': { name: '@acme/ds', exports: { './preset': './preset.cjs' } },
    'packages/ds/preset.cjs': `const tokens = require('@acme/tokens');
      module.exports = { theme: { extend: { colors: { action: tokens.action }, borderRadius: { card: '8px' } } } };`,
    'packages/tokens/package.json': { name: '@acme/tokens' },
    'packages/tokens/index.js': `exports.action = { 1: 'red' };`,
  });
  mkdirSync(join(dir, 'node_modules/@acme'), { recursive: true });
  for (const name of ['ds', 'tokens']) symlinkSync(join(dir, 'packages', name), join(dir, 'node_modules/@acme', name));
  const theme = themeOf(dir, 'apps/m');
  assert.deepEqual(specifiers(theme), ['@acme/gone/preset']);
  assert.deepEqual(defined(theme, ['action-1', 'local', 'green-500']), ['action-1', 'local']);
  assert.deepEqual(sorted(theme.radius.values), [8]);
  assert.ok(theme.sources.some((s) => s.endsWith(join('tokens', 'index.js'))));
});

test('v4 @config reads a v3 config, and a config that cannot be read is named', (t) => {
  const dir = project(t, {
    'package.json': {},
    'src/index.css': '@import "tailwindcss"; @config "../old.config.mjs"; @config "./made.js";',
    'old.config.mjs': `export default { theme: { extend: { colors: { legacy: '#123' } } } };`,
    'src/made.js': `module.exports = makeConfig(1, 2);`,
  });
  const theme = themeOf(dir);
  assert.ok(theme.colors.defines('legacy'));
  assert.deepEqual(specifiers(theme), ['config object']);
});

test('a config is never executed', (t) => {
  const dir = project(t, { 'package.json': {} });
  const marker = join(dir, 'ran');
  writeFileSync(join(dir, 'tailwind.config.js'), `require('fs').writeFileSync(${JSON.stringify(marker)}, '1');
    throw new Error('boom'); module.exports = { theme: { colors: { a: '#000' } } };`);
  assert.ok(themeOf(dir).colors.defines('a'));
  assert.equal(existsSync(marker), false);
});

test('a cycle of imports ends, in CSS and in scripts', (t) => {
  const dir = project(t, {
    'package.json': {},
    'src/a.css': '@import "./b.css"; @theme { --color-a: red; }',
    'src/b.css': '@import "./a.css"; @theme { --color-b: red; }',
    'tailwind.config.js': `module.exports = require('./x');`,
    'x.js': `module.exports = { presets: [require('./y')] };`,
    'y.js': `module.exports = { presets: [require('./x')], theme: { colors: { y: 'red' } } };`,
  });
  const theme = themeOf(dir);
  assert.deepEqual(defined(theme, ['a', 'b', 'y']), ['a', 'b', 'y']);
});

test('no Tailwind gives null; a dependency without a theme is an unknown theme; the app is the nearest package', (t) => {
  const dir = project(t, {
    'plain/package.json': {},
    'plain/src/a.css': '/* @theme */ a { color: red; }',
    'plain/nested/package.json': {},
    'plain/nested/a.css': '@theme { --color-x: red; }',
    'unknown/package.json': { devDependencies: { nativewind: '4' } },
  });
  assert.equal(themeOf(dir, 'plain'), null);
  assert.deepEqual(specifiers(themeOf(dir, 'unknown')), ['tailwind theme']);
  const reader = createThemeReader();
  const theme = reader.themeFor(join(dir, 'plain/nested/a.tsx'));
  assert.equal(theme.root, join(dir, 'plain/nested'));
  assert.equal(reader.themeFor(join(dir, 'plain/nested/b.tsx')), theme);
});

test('text sizes in px for a given rem, and the native rem of the Metro configuration', (t) => {
  const app = {
    'package.json': {},
    'src/index.css': '@import "tailwindcss"; @theme { --text-a: 1rem; --text-b: 12px; --text-c: calc(1rem + 2px); }',
  };
  const theme = themeOf(project(t, app));
  assert.deepEqual([...theme.text], [['a', 16], ['b', 12], ['c', 18]]);
  assert.deepEqual(['a', 'b', 'c', 'gone'].map((n) => theme.textPx(n, 14)), [14, 12, 16, null]);
  assert.deepEqual(['a', 'b', 'c'].map((n) => theme.textPx(n, null)), [null, 12, null]);
  assert.equal(theme.textComplete, true);
  assert.equal(theme.nativeRem, 14);
  const set = (metro) => themeOf(project(t, { ...app, 'metro.config.cjs': metro })).nativeRem;
  assert.equal(set('config.inlineRem = 16;'), 16);
  assert.equal(set('module.exports = { inlineRem: false };'), null);
  assert.equal(set('module.exports = { inlineRem: 16 }; // ({'), 16);
  assert.equal(set('module.exports = ({ inlineRem:'), null);
});
