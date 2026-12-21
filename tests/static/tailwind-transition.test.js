// floor/no-layout-transition on Tailwind classes.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { runStatic } from '../../plugins/playstyle/checker/static/run.js';
import { project } from './temp-project.js';

const RULE = 'floor/no-layout-transition';
const AT = (cls, property) =>
  `transition on ${property} in class ${cls}: name the properties (opacity, transform) instead of animating layout.`;

const V4 = { 'package.json': {}, 'src/index.css': '@import "tailwindcss";' };
const V3 = {
  'package.json': {},
  'tailwind.config.js': `module.exports = { presets: [require('nativewind/preset')], theme: { extend: {} } };`,
};

const web = (classes) => `export const A = () => <div className="${classes}" />;\n`;
const native = (classes) =>
  `import { View } from 'react-native';\nexport const A = () => <View className="${classes}" />;\n`;

const FAILING = [
  ['transition-all', 'all'],
  ['transition-[width]', 'width'],
  ['transition-[opacity,height]', 'height'],
  ['transition-[all]', 'all'],
  ['transition-[top]', 'top'],
  ['transition-[color,left]', 'left'],
  ['[transition:width_0.2s]', 'width'],
  ['[transition:0.2s]', 'all (no property named)'],
  ['[transition-property:height]', 'height'],
  ['md:hover:transition-all', 'all'],
  ['!transition-all', 'all'],
  ['dark:transition-[width]!', 'width'],
];

const PASSING = [
  'transition', 'transition-colors', 'transition-opacity', 'transition-shadow', 'transition-transform',
  'transition-none', 'transition-discrete', 'transition-[max-height]', 'transition-[grid-template-rows]',
  'transition-[color,box-shadow]', 'transition-[var(--x)]', 'transition-(--x)', '[transition:opacity_0.2s]',
  '[transition-property:transform]', '[transition:var(--x)]', 'duration-200', 'w-[200px]',
];

// The messages of one component in an app.
function messages(t, app, source) {
  const dir = project(t, { ...app, 'src/a.tsx': source });
  const { findings, summary } = runStatic({ paths: [join(dir, 'src')], rules: [RULE], cwd: dir });
  assert.deepEqual(summary.errors, []);
  return findings.map((f) => f.message);
}

for (const [name, app, component] of [
  ['v4 on the web', V4, web],
  ['v3 with NativeWind', V3, native],
]) {
  test(`${name}: transition-all and hand-written layout transitions fail, one per class`, (t) => {
    assert.deepEqual(
      messages(t, app, component(FAILING.map(([cls]) => cls).join(' '))),
      FAILING.map(([cls, property]) => AT(cls, property)),
    );
  });

  test(`${name}: named transitions and tokens pass`, (t) => {
    assert.deepEqual(messages(t, app, component(PASSING.join(' '))), []);
  });
}

test('a conditional class and one in cva are read', (t) => {
  const source = `import { cva } from 'class-variance-authority';
export const b = cva('transition-colors', { variants: { wide: { true: 'transition-[width]' } } });
export const A = ({ on }) => <div className={cn(on && 'transition-all')} />;
`;
  assert.deepEqual(messages(t, V4, source), [AT('transition-[width]', 'width'), AT('transition-all', 'all')]);
});

test('an app without Tailwind is silent', (t) => {
  assert.deepEqual(messages(t, { 'package.json': {} }, web('transition-all transition-[width]')), []);
});
