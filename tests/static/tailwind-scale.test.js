// floor/spacing-token and reflex/off-scale on Tailwind classes.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { runStatic } from '../../plugins/playstyle/checker/static/run.js';
import { project } from './temp-project.js';

const TOKEN = 'floor/spacing-token';
const OFF = 'reflex/off-scale';
const RAW = (text, cls) => `Raw ${text} in class ${cls} matches a spacing token: use the token.`;
const OFF_SCALE = (text, cls, category, scale) => `${text} in class ${cls} is off the ${category} scale (${scale}).`;

const TOKENS = `export const spacing = { sm: 8, md: 16 };
export const radius = { md: 8 };
export const size = { icon: 24 };
`;

const v4 = (theme = '--spacing-gutter: 20px; --radius-*: initial; --radius-lg: 12px;', tokens = TOKENS) => ({
  'package.json': {},
  'src/index.css': `@import "tailwindcss"; @theme { ${theme} }`,
  'src/tokens.ts': tokens,
});
const v3 = (theme = "extend: { spacing: { gutter: '20px' }, borderRadius: { lg: '12px' } }", tokens = TOKENS) => ({
  'package.json': {},
  'tailwind.config.js': `module.exports = { presets: [require('nativewind/preset')], theme: { ${theme} } };`,
  'src/tokens.ts': tokens,
});

const web = (classes) => `export const A = () => <div className="${classes}" />;\n`;
const native = (classes) => `import { View } from 'react-native';\nexport const A = () => <View className="${classes}" />;\n`;

function run(dir, options = {}) {
  const result = runStatic({ paths: [join(dir, 'src')], rules: [TOKEN, OFF], cwd: dir, ...options });
  assert.deepEqual(result.summary.errors, []);
  return result;
}

// The messages of one rule on the classes of one component in an app.
function messages(t, rule, app, source) {
  const dir = project(t, { ...app, 'src/a.tsx': source });
  return run(dir).findings.filter((f) => f.file === 'src/a.tsx' && f.rule === rule).map((f) => f.message);
}

for (const [name, app, component, platform] of [
  ['v4 on the web', v4(), web, 'web'],
  ['v3 with NativeWind', v3(), native, 'native'],
]) {
  test(`${name}: floor/spacing-token fails a token's value, passes names and other values`, (t) => {
    const dir = project(t, {
      ...app,
      'src/pass.tsx': component('p-4 gap-gutter rounded-lg p-[13px] w-[8px] rounded-[8px]'),
      'src/fail.tsx': component('p-[8px] mt-[20px]'),
    });
    const { findings, summary } = run(dir, { rules: [TOKEN] });
    assert.ok(summary.platforms[platform] >= 2);
    assert.deepEqual(findings.map((f) => [f.file, f.message]), [
      ['src/fail.tsx', RAW('8px', 'p-[8px]')],
      ['src/fail.tsx', RAW('20px', 'mt-[20px]')],
    ]);
  });

  test(`${name}: reflex/off-scale fails a value off each scale, passes the ones on it`, (t) => {
    const dir = project(t, {
      ...app,
      'src/pass.tsx': component('p-4 rounded-lg w-full p-[16px] p-[20px] rounded-[8px] rounded-[12px] w-[24px]'),
      'src/fail.tsx': component('p-[13px] rounded-[20px] w-[18px]'),
    });
    const { findings } = run(dir, { rules: [OFF] });
    assert.deepEqual(findings.map((f) => [f.file, f.message]), [
      ['src/fail.tsx', OFF_SCALE('13px', 'p-[13px]', 'spacing', '8, 16, 20')],
      ['src/fail.tsx', OFF_SCALE('20px', 'rounded-[20px]', 'radius', '8, 12')],
      ['src/fail.tsx', OFF_SCALE('18px', 'w-[18px]', 'size', '24')],
    ]);
  });
}

const SPACING = [
  ...['p', 'm'].flatMap((u) => ['', 'x', 'y', 't', 'r', 'b', 'l', 's', 'e', 'bs', 'be'].map((s) => `${u}${s}`)),
  'gap', 'gap-x', 'gap-y', 'space-x', 'space-y',
];
const RADIUS = ['', '-t', '-r', '-b', '-l', '-s', '-e', '-tl', '-tr', '-br', '-bl', '-ss', '-se', '-ee', '-es'].map((c) => `rounded${c}`);
const SIZE = ['w', 'h', 'min-w', 'min-h', 'max-w', 'max-h', 'size'];

test('each utility of each category', (t) => {
  for (const [utilities, category, scale] of [[SPACING, 'spacing', '8, 16, 20'], [RADIUS, 'radius', '8, 12'], [SIZE, 'size', '24']]) {
    const classes = utilities.map((u) => `${u}-[13px]`);
    assert.deepEqual(messages(t, OFF, v4(), web(classes.join(' '))), classes.map((c) => OFF_SCALE('13px', c, category, scale)));
  }
  const tokens = SPACING.map((u) => `${u}-[8px]`);
  assert.deepEqual(messages(t, TOKEN, v4(), web(tokens.join(' '))), tokens.map((c) => RAW('8px', c)));
});

test('what is not a spacing, radius or size utility passes', (t) => {
  const classes = 'text-[13px] top-[13px] inset-[13px] border-[13px] scroll-p-[13px] leading-[13px] rounded-x-[13px] [top:13px] [--p:13px] 13px';
  assert.deepEqual(messages(t, OFF, v4(), web(classes)), []);
  assert.deepEqual(messages(t, TOKEN, v4(), web('text-[8px] w-[8px] rounded-[8px] [top:8px]')), []);
});

test('an arbitrary property is judged by its category', (t) => {
  const source = web('[padding:8px] [margin-inline:13px] [border-radius:20px] [height:18px]');
  assert.deepEqual(messages(t, TOKEN, v4(), source), [RAW('8px', '[padding:8px]')]);
  assert.deepEqual(messages(t, OFF, v4(), source), [
    OFF_SCALE('13px', '[margin-inline:13px]', 'spacing', '8, 16, 20'),
    OFF_SCALE('20px', '[border-radius:20px]', 'radius', '8, 12'),
    OFF_SCALE('18px', '[height:18px]', 'size', '24'),
  ]);
});

test("a radius is compared with the theme's scale too, not only with the tokens'", (t) => {
  // coopera: --radius in :root gives the tokens 12 alone, the theme has 8, 10, 12 and 16.
  const app = {
    'package.json': {},
    'src/index.css': `@import "tailwindcss"; :root { --radius: 0.75rem; } @theme inline {
      --radius-*: initial; --radius-sm: calc(var(--radius) - 4px); --radius-md: calc(var(--radius) - 2px);
      --radius-lg: var(--radius); --radius-xl: calc(var(--radius) + 4px); }`,
  };
  assert.deepEqual(messages(t, OFF, app, web('rounded-[10px] rounded-[20px]')), [
    OFF_SCALE('20px', 'rounded-[20px]', 'radius', '8, 10, 12, 16'),
  ]);
});

test('a theme that only adds spacing makes nothing off scale', (t) => {
  const app = v4('--spacing-gutter: 20px;', '');
  assert.deepEqual(messages(t, OFF, app, web('p-[13px]')), []);
  assert.deepEqual(messages(t, TOKEN, app, web('p-[20px] p-[13px]')), [RAW('20px', 'p-[20px]')]);
});

test('a theme spacing that is not read whole silences off-scale spacing, not the token match', (t) => {
  const app = v3('spacing: makeSpacing()');
  assert.deepEqual(messages(t, OFF, app, native('p-[13px]')), []);
  assert.deepEqual(messages(t, TOKEN, app, native('p-[8px]')), [RAW('8px', 'p-[8px]')]);
});

test('an incomplete radius scale, and a complete and empty one, are silent', (t) => {
  assert.deepEqual(messages(t, OFF, v3('borderRadius: { lg: fromSomewhere() }'), native('rounded-[13px]')), []);
  const empty = v4('--radius-*: initial; --radius-lg: 0;', '');
  assert.deepEqual(messages(t, OFF, empty, web('rounded-[13px]')), []);
});

test('a pill is never off scale', (t) => {
  assert.deepEqual(messages(t, OFF, v4(), web('rounded-[999px] rounded-[9999px]')), []);
});

test('calc, var, percentages, zero, auto, vh, ch and a bare number are not lengths', (t) => {
  const classes = [
    'p-[calc(100%-13px)]', 'w-[var(--x)]', 'w-(--x)', 'w-[50%]', 'p-[0]', 'p-[0px]', 'm-[auto]', 'h-[100vh]', 'max-w-[65ch]',
    'w-[13]', 'w-1/2', 'rounded-[inherit]',
  ];
  assert.deepEqual(messages(t, OFF, v4(), web(classes.join(' '))), []);
  assert.deepEqual(messages(t, TOKEN, v4(), web(classes.join(' '))), []);
});

test('a negative counts by its absolute value, and each length of a value is read', (t) => {
  const source = web('m-[-8px] -mt-[13px] p-[8px_13px]');
  assert.deepEqual(messages(t, TOKEN, v4(), source), [RAW('-8px', 'm-[-8px]'), RAW('8px', 'p-[8px_13px]')]);
  assert.deepEqual(messages(t, OFF, v4(), source), [
    OFF_SCALE('13px', '-mt-[13px]', 'spacing', '8, 16, 20'),
    OFF_SCALE('13px', 'p-[8px_13px]', 'spacing', '8, 16, 20'),
  ]);
});

test('a rem is 16 px on the web and is not compared on native', (t) => {
  assert.deepEqual(messages(t, TOKEN, v4(), web('p-[1rem]')), [RAW('1rem', 'p-[1rem]')]);
  assert.deepEqual(messages(t, OFF, v4(), web('p-[2rem]')), [OFF_SCALE('2rem', 'p-[2rem]', 'spacing', '8, 16, 20')]);
  assert.deepEqual(messages(t, TOKEN, v3(), native('p-[1rem]')), []);
  assert.deepEqual(messages(t, OFF, v3(), native('p-[2rem] w-[2rem] rounded-[2rem]')), []);
});

test('variants and the important mark hide no class', (t) => {
  const classes = ['dark:md:p-[8px]', '!p-[8px]', 'p-[8px]!', '[&>svg]:p-[8px]'];
  assert.deepEqual(messages(t, TOKEN, v4(), web(classes.join(' '))), classes.map((c) => RAW('8px', c)));
});

test('an app without Tailwind is silent', (t) => {
  const app = { 'package.json': {}, 'src/tokens.ts': TOKENS };
  assert.deepEqual(messages(t, TOKEN, app, web('p-[8px]')), []);
  assert.deepEqual(messages(t, OFF, app, web('p-[13px] w-[13px] rounded-[13px]')), []);
});

test('the message stays when the lines move, and the run on the old source finds it too', (t) => {
  const dir = project(t, { ...v4(), 'src/a.tsx': web('p-[8px] rounded-[20px]') });
  const file = join(dir, 'src/a.tsx');
  const old = readFileSync(file, 'utf8');
  const first = run(dir).findings;
  assert.equal(first.length, 2);
  const moved = project(t, { ...v4(), 'src/a.tsx': `\n\n\n${old}` });
  const now = run(moved, { before: { [join(moved, 'src/a.tsx')]: old } });
  assert.deepEqual(now.findings.map((f) => f.line), first.map((f) => f.line + 3));
  assert.deepEqual(now.findings.map((f) => f.message), first.map((f) => f.message));
  assert.deepEqual(now.before.findings.map((f) => f.message).sort(), first.map((f) => f.message).sort());
});
