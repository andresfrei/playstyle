// floor/viewport-height on Tailwind classes.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { runStatic } from '../../plugins/playstyle/checker/static/run.js';
import { project } from './temp-project.js';

const RULE = 'floor/viewport-height';
const AT = (cls, prefix = 'h') =>
  `100vh in class ${cls} is taller than the visible area on phones; use ${prefix}-dvh, ${prefix}-svh or ${prefix}-full.`;

const APPS = [
  ['v4', { 'package.json': {}, 'src/index.css': '@import "tailwindcss";' }],
  ['v3', { 'package.json': {}, 'tailwind.config.js': 'module.exports = { theme: { extend: {} } };' }],
];
const V4 = APPS[0][1];

const web = (classes) => `export const A = () => <div className="${classes}">x</div>;\n`;

function findings(t, app, source) {
  const dir = project(t, { ...app, 'src/a.tsx': source });
  const result = runStatic({ paths: [join(dir, 'src')], rules: [RULE], cwd: dir });
  assert.deepEqual(result.summary.errors, []);
  return result.findings.map((f) => f.message);
}

for (const [name, app] of APPS) {
  test(`${name}: screen heights and a 100vh by hand fail`, (t) => {
    const failing = [
      ['h-screen', 'h'], ['min-h-screen', 'min-h'], ['max-h-screen', 'max-h'], ['h-[100vh]', 'h'],
      ['min-h-[calc(100vh-4rem)]', 'min-h'], ['max-h-[calc(4rem+100vh)]', 'max-h'], ['h-[calc(100vh_-_4rem)]', 'h'],
      ['h-[length:100vh]', 'h'], ['[height:100vh]', 'h'], ['[min-height:100vh]', 'min-h'], ['[max-height:100vh]', 'max-h'],
      ['block-screen', 'block'], ['min-block-screen', 'min-block'], ['max-block-screen', 'max-block'],
      ['[block-size:100vh]', 'block'], ['md:h-screen', 'h'], ['dark:hover:min-h-screen', 'min-h'], ['!h-screen', 'h'],
      ['h-screen!', 'h'],
    ];
    assert.deepEqual(
      findings(t, app, web(failing.map(([cls]) => cls).join(' '))),
      failing.map(([cls, prefix]) => AT(cls, prefix)),
    );
  });

  test(`${name}: other units, widths and offsets pass`, (t) => {
    const passing = 'w-screen h-dvh h-svh h-lvh h-full h-[50vh] top-[100vh] translate-y-[100vh] h-[var(--x)] h-(--x) [width:100vh]';
    assert.deepEqual(findings(t, app, web(passing)), []);
  });
}

test('a dynamic class of the same element and property excuses, in any order', (t) => {
  for (const classes of [
    'h-screen h-dvh',
    'h-svh h-screen',
    'h-[100vh] h-[100lvh]',
    'min-h-screen [min-height:100dvh]',
    'min-h-[calc(100vh-4rem)] min-h-[calc(100dvh-4rem)]',
    'md:h-screen md:h-dvh',
    'md:hover:h-screen hover:md:h-dvh',
    'h-screen supports-[height:100dvh]:h-dvh',
    'md:h-screen md:supports-[height:100dvh]:h-dvh',
    'h-screen [@supports(height:100dvh)]:h-dvh',
    'h-dvh not-supports-[height:100dvh]:h-screen',
    'h-dvh [@supports_not_(height:100dvh)]:h-screen',
  ]) {
    assert.deepEqual(findings(t, V4, web(classes)), [], classes);
  }
});

test('near misses of the exceptions fail', (t) => {
  for (const [classes, ...reported] of [
    ['h-screen md:h-dvh', 'h-screen'],
    ['md:h-screen h-dvh', 'md:h-screen'],
    ['h-screen min-h-dvh', 'h-screen'],
    ['h-screen h-full', 'h-screen'],
    ['h-screen w-dvh', 'h-screen'],
    ['h-screen supports-[display:grid]:h-dvh', 'h-screen'],
    ['h-screen md:supports-[height:100dvh]:h-dvh', 'h-screen'],
    ['h-screen not-supports-[height:100dvh]:h-dvh', 'h-screen'],
    ['h-full not-supports-[height:100dvh]:h-screen', 'not-supports-[height:100dvh]:h-screen'],
  ]) {
    assert.deepEqual(findings(t, V4, web(classes)), reported.map((cls) => AT(cls)), classes);
  }
});

test('a conditional class or another element does not excuse', (t) => {
  const conditional = `export const A = ({ on }) => <div className={cn('h-screen', on && 'h-dvh')}>x</div>;\n`;
  assert.deepEqual(findings(t, V4, conditional), [AT('h-screen')]);
  const fallback = `export const A = ({ on }) => <div className={cn(on && 'h-screen', 'h-dvh')}>x</div>;\n`;
  assert.deepEqual(findings(t, V4, fallback), []);
  const apart = `export const A = () => <div className="h-screen"><p className="h-dvh">x</p></div>;\n`;
  assert.deepEqual(findings(t, V4, apart), [AT('h-screen')]);
  const outside = `import { cva } from 'class-variance-authority';\nexport const b = cva('h-screen h-dvh');\n`;
  assert.deepEqual(findings(t, V4, outside), [AT('h-screen')]);
});

test('a native file and an app without Tailwind give nothing', (t) => {
  const native = `import { View } from 'react-native';\nexport const A = () => <View className="h-screen h-[100vh]" />;\n`;
  assert.deepEqual(findings(t, APPS[1][1], native), []);
  assert.deepEqual(findings(t, { 'package.json': {} }, web('h-screen h-[100vh]')), []);
});
