// floor/token-color on Tailwind classes.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { runStatic } from '../../plugins/playstyle/checker/static/run.js';
import { project } from './temp-project.js';

const PALETTE = (cls) => `Palette colour in class ${cls}: use a colour token.`;
const LITERAL = (text, cls) => `Literal colour ${text} in class ${cls}: use a colour token.`;

const V4 = {
  'package.json': {},
  'src/index.css': '@import "tailwindcss"; @theme { --color-brand: #123456; --color-green-500: #0a0; }',
};
const V3 = {
  'package.json': {},
  'tailwind.config.js': `module.exports = { presets: [require('nativewind/preset')], theme: { extend: {
    colors: { brand: '#123456', green: { 500: '#0a0' } } } } };`,
};

const web = (classes) => `export const A = () => <div className="${classes}" />;\n`;
const native = (classes) => `import { View } from 'react-native';\nexport const A = () => <View className="${classes}" />;\n`;

function run(dir, options = {}) {
  const result = runStatic({ paths: [join(dir, 'src')], rules: ['floor/token-color'], cwd: dir, ...options });
  assert.deepEqual(result.summary.errors, []);
  return result;
}

// The messages of the classes of one component in an app.
function messages(t, app, source) {
  const dir = project(t, { ...app, 'src/a.tsx': source });
  return run(dir).findings.filter((f) => f.file === 'src/a.tsx').map((f) => f.message);
}

for (const [name, app, component, platform] of [
  ['v4 on the web', V4, web, 'web'],
  ['v3 with NativeWind', V3, native, 'native'],
]) {
  test(`${name}: a palette or hand-written colour fails, the theme's own pass`, (t) => {
    const passing = 'bg-brand text-green-500 border-transparent text-current fill-inherit p-4 text-sm bg-[var(--x)] bg-(--y)';
    const dir = project(t, { ...app, 'src/pass.tsx': component(passing), 'src/fail.tsx': component('bg-red-500 text-white to-[#fff]') });
    const { findings, summary } = run(dir);
    assert.ok(summary.platforms[platform] >= 2);
    assert.deepEqual(findings.map((f) => [f.file, f.message]), [
      ['src/fail.tsx', PALETTE('bg-red-500')],
      ['src/fail.tsx', PALETTE('text-white')],
      ['src/fail.tsx', LITERAL('#fff', 'to-[#fff]')],
    ]);
  });
}

const KINDS = [
  'bg', 'text', 'border', 'border-x', 'border-y', 'border-t', 'border-r', 'border-b', 'border-l', 'border-s', 'border-e',
  'border-bs', 'border-be', 'divide', 'outline', 'ring', 'ring-offset', 'inset-ring', 'shadow', 'inset-shadow',
  'drop-shadow', 'text-shadow', 'from', 'via', 'to', 'fill', 'stroke', 'accent', 'caret', 'decoration', 'placeholder',
  'scrollbar-thumb', 'scrollbar-track',
];

test('each kind of utility: palette and hand-written fail, a theme colour passes', (t) => {
  for (const make of [(k) => `${k}-slate-950`, (k) => `${k}-black`]) {
    const classes = KINDS.map(make);
    assert.deepEqual(messages(t, V4, web(classes.join(' '))), classes.map(PALETTE));
  }
  const literals = KINDS.map((k) => `${k}-[#f00]`);
  assert.deepEqual(messages(t, V4, web(literals.join(' '))), literals.map((c) => LITERAL('#f00', c)));
  assert.deepEqual(messages(t, V4, web(KINDS.map((k) => `${k}-brand`).join(' '))), []);
});

test('what is not a colour of a colour utility passes', (t) => {
  const classes = [
    'w-red-500', 'mask-b-from-black', 'bg-red-550', 'bg-crimson-500', 'text-[13px]', 'bg-[url(/a.png)]', 'from-50%',
    'bg-[rgb(var(--c)/0.5)]', 'shadow-[0_0_4px_var(--c)]', 'w-[#fff]', 'red-500', 'border-2', 'shadow-lg', '[width:10px]',
  ];
  assert.deepEqual(messages(t, V4, web(classes.join(' '))), []);
});

test('hand-written values: each form of a colour', (t) => {
  const classes = ['bg-[#ff0000]', 'shadow-[0_0_4px_#fff]', 'bg-[rgb(12_42_80/0.45)]', 'text-[color:red]', 'bg-[#fff]/50'];
  const found = ['#ff0000', '#fff', 'rgb(...)', 'red', '#fff'];
  assert.deepEqual(messages(t, V4, web(classes.join(' '))), classes.map((c, i) => LITERAL(found[i], c)));
});

test('variants, the important mark and the opacity hide no class', (t) => {
  const classes = ['dark:md:bg-red-500', '!text-red-500', 'text-red-500!', 'bg-red-500/50', 'bg-red-500/[0.3]', '[&>svg]:fill-white'];
  assert.deepEqual(messages(t, V4, web(classes.join(' '))), classes.map(PALETTE));
  assert.deepEqual(messages(t, V4, web('dark:md:bg-brand !text-brand bg-green-500/50 [&>svg]:fill-current')), []);
});

test('a missing preset silences the palette, not the hand-written colours', (t) => {
  const app = { 'package.json': {}, 'tailwind.config.js': `module.exports = { presets: [require('@acme/gone/preset')] };` };
  assert.deepEqual(messages(t, app, native('bg-red-500 text-white')), []);
  assert.deepEqual(messages(t, app, native('bg-red-500 text-[#fff]')), [LITERAL('#fff', 'text-[#fff]')]);
});

test('an app without Tailwind is silent', (t) => {
  assert.deepEqual(messages(t, { 'package.json': {} }, web('bg-red-500 text-[#fff] [color:#fff]')), []);
});

test('cva outside JSX is read', (t) => {
  const source = (classes) => `import { cva } from 'class-variance-authority';\nexport const button = cva('${classes}');\n`;
  assert.deepEqual(messages(t, V4, source('bg-red-500')), [PALETTE('bg-red-500')]);
  assert.deepEqual(messages(t, V4, source('bg-brand')), []);
});

test('an arbitrary property is judged as a CSS declaration outside a definition block', (t) => {
  const classes = ['[color:#fff]', 'dark:[--tone:#fff]', '[box-shadow:0_0_2px_black]'];
  const found = ['#fff', '#fff', 'black'];
  assert.deepEqual(messages(t, V4, web(classes.join(' '))), classes.map((c, i) => LITERAL(found[i], c)));
  assert.deepEqual(messages(t, V4, web("[color:var(--x)] [--tone:var(--y)] [content:'#fff'] [width:10px]")), []);
});

test('the message stays when the lines move, and the run on the old source finds it too', (t) => {
  const dir = project(t, { ...V4, 'src/a.tsx': web('bg-red-500 text-[#fff]') });
  const file = join(dir, 'src/a.tsx');
  const old = readFileSync(file, 'utf8');
  const first = run(dir).findings;
  assert.equal(first.length, 2);
  const moved = project(t, { ...V4, 'src/a.tsx': `\n\n\n${old}` });
  const now = run(moved, { before: { [join(moved, 'src/a.tsx')]: old } });
  assert.deepEqual(now.findings.map((f) => f.line), first.map((f) => f.line + 3));
  assert.deepEqual(now.findings.map((f) => f.message), first.map((f) => f.message));
  assert.deepEqual(now.before.findings.map((f) => f.message), first.map((f) => f.message));
  assert.deepEqual(now.before.uncompared, []);
  // An old source with no colour has no old finding.
  const clean = run(moved, { before: { [join(moved, 'src/a.tsx')]: web('bg-brand') } });
  assert.deepEqual(clean.before.findings, []);
});
