// floor/token-type and floor/min-text-size on Tailwind classes.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { runStatic } from '../../plugins/playstyle/checker/static/run.js';
import { project } from './temp-project.js';

const TYPE = 'floor/token-type';
const SIZE = 'floor/min-text-size';

const SIZE_AT = (cls) => `Literal font size in class ${cls}: use a type token.`;
const FAMILY_AT = (cls) => `Literal font family in class ${cls}: use a type token.`;
const UNDER = (cls, px) => `Font size in class ${cls} is ${px} px: nothing goes below 11 px.`;
const RUNNING = (cls, px) => `Running text at ${px} px in class ${cls}: it needs 13 px.`;

const V4 = { 'package.json': {}, 'src/index.css': '@import "tailwindcss";' };
const V3 = {
  'package.json': {},
  'tailwind.config.js': `module.exports = { presets: [require('nativewind/preset')], theme: { extend: {} } };`,
};
const v4 = (theme) => ({ 'package.json': {}, 'src/index.css': `@import "tailwindcss"; @theme { ${theme} }` });
const v3 = (fontSize) => ({
  'package.json': {},
  'tailwind.config.js': `module.exports = { presets: [require('nativewind/preset')], theme: { extend: { fontSize: ${fontSize} } } };`,
});

const SENTENCE = 'This is a sentence of running text';
const web = (classes, text = 'Label') => `export const A = () => <p className="${classes}">${text}</p>;\n`;
const native = (classes, text = 'Label') =>
  `import { Text } from 'react-native';\nexport const A = () => <Text className="${classes}">${text}</Text>;\n`;

function run(dir, rule, options = {}) {
  const result = runStatic({ paths: [join(dir, 'src')], rules: [rule], cwd: dir, ...options });
  assert.deepEqual(result.summary.errors, []);
  return result;
}

// The messages of one component in an app.
function messages(t, rule, app, source) {
  const dir = project(t, { ...app, 'src/a.tsx': source });
  return run(dir, rule).findings.filter((f) => f.file === 'src/a.tsx').map((f) => f.message);
}

for (const [name, app, component, platform] of [
  ['v4 on the web', V4, web, 'web'],
  ['v3 with NativeWind', V3, native, 'native'],
]) {
  test(`${name}: a size or family written by hand fails, the scale passes`, (t) => {
    const passing = 'text-sm font-sans text-base/[20px] font-bold text-[var(--s)] font-[var(--f)] text-[#fff]';
    const dir = project(t, { ...app, 'src/pass.tsx': component(passing), 'src/fail.tsx': component('text-[13px]/[20px] font-[Inter]') });
    const { findings, summary } = run(dir, TYPE);
    assert.ok(summary.platforms[platform] >= 2);
    assert.deepEqual(findings.map((f) => [f.file, f.message]), [
      ['src/fail.tsx', SIZE_AT('text-[13px]/[20px]')],
      ['src/fail.tsx', FAMILY_AT('font-[Inter]')],
    ]);
  });

  test(`${name}: too small a size fails, a large enough one passes`, (t) => {
    assert.deepEqual(messages(t, SIZE, app, component('text-base text-lg text-[16px] text-2xl', SENTENCE)), []);
    assert.deepEqual(messages(t, SIZE, app, component('text-[10px]')), [UNDER('text-[10px]', 10)]);
  });
}

test('text-[...]: a size is reported, a colour or a token is not', (t) => {
  const sizes = [
    'text-[1.1em]', 'text-[90%]', 'text-[calc(1rem+2px)]', 'text-[clamp(1rem,2vw,2rem)]', 'text-[min(1rem,2vw)]',
    'text-[max(1rem,2vw)]', 'text-[length:13px]', 'text-[percentage:90%]', 'text-[absolute-size:large]',
    'text-[relative-size:larger]', 'md:!text-[13px]', '[font-size:13px]',
  ];
  assert.deepEqual(messages(t, TYPE, V4, web(sizes.join(' '))), sizes.map(SIZE_AT));
  const others = [
    'text-[#fff]', 'text-[red]', 'text-[color:13px]', 'text-[rgb(0,0,0)]', 'text-[var(--x)]', 'text-(--x)',
    'text-(length:--x)', 'text-[length:var(--x)]', 'text-[calc(var(--x)*2)]', 'text-[length:inherit]',
    'text-shadow-[0_1px_2px_black]', '[font-size:inherit]', '[font-size:var(--x)]', '[line-height:20px]',
  ];
  assert.deepEqual(messages(t, TYPE, V4, web(others.join(' '))), []);
});

test('font-[...]: a family is reported, a weight or a token is not', (t) => {
  const families = ['font-[Inter]', "font-['Open_Sans']", 'font-[family-name:Inter]', 'font-[generic-name:serif]', '[font-family:Inter]'];
  assert.deepEqual(messages(t, TYPE, V4, web(families.join(' '))), families.map(FAMILY_AT));
  const others = ['font-[600]', 'font-[weight:bold]', 'font-[number:var(--w)]', 'font-(--f)', 'font-[inherit]', '[font-family:var(--f)]'];
  assert.deepEqual(messages(t, TYPE, V4, web(others.join(' '))), []);
  assert.deepEqual(messages(t, TYPE, V4, web('[font:600_13px/1.2_Inter]')), [
    'Literal font shorthand (family and size) in class [font:600_13px/1.2_Inter]: use a type token.',
  ]);
});

test('sizes by hand on native: px, rem at 14, em unknown', (t) => {
  assert.deepEqual(messages(t, SIZE, V3, native('text-[0.7rem] [font-size:10px] text-[0.5em] text-[50%] text-[var(--x)]')), [
    UNDER('text-[0.7rem]', 9.8),
    UNDER('[font-size:10px]', 10),
  ]);
  assert.deepEqual(messages(t, SIZE, V4, web('text-[0.7rem]')), []); // 11.2 px on the web
});

test('default named sizes: text-xs is 12 on the web and 10.5 on native', (t) => {
  assert.deepEqual(messages(t, SIZE, V4, web('text-xs')), []);
  assert.deepEqual(messages(t, SIZE, V4, web('text-xs/5', SENTENCE)), [RUNNING('text-xs/5', 12)]);
  assert.deepEqual(messages(t, SIZE, V4, web('text-sm', SENTENCE)), []);
  assert.deepEqual(messages(t, SIZE, V3, native('text-xs')), [UNDER('text-xs', 10.5)]);
  assert.deepEqual(messages(t, SIZE, V3, native('text-sm')), []);
  assert.deepEqual(messages(t, SIZE, V3, native('text-sm', SENTENCE)), [RUNNING('text-sm', 12.25)]);
});

test('a theme size overrides the default, in px not scaled and in rem scaled on native', (t) => {
  assert.deepEqual(messages(t, SIZE, v4('--text-xs: 14px;'), web('text-xs', SENTENCE)), []);
  assert.deepEqual(messages(t, SIZE, v4('--text-tiny: 10px;'), web('text-tiny')), [UNDER('text-tiny', 10)]);
  assert.deepEqual(messages(t, SIZE, v3(`{ xs: '12px', tiny: ['0.7rem', '1rem'] }`), native('text-xs text-tiny')), [
    UNDER('text-tiny', 9.8),
  ]);
  assert.deepEqual(messages(t, SIZE, v3(`{ xs: '12px' }`), native('text-xs', SENTENCE)), [RUNNING('text-xs', 12)]);
  assert.deepEqual(messages(t, SIZE, v3(`{ xs: '0.875rem' }`), native('text-xs', SENTENCE)), [RUNNING('text-xs', 12.25)]);
  // Through a variable, and mixed with px.
  const app = v4('--text-mix: calc(var(--a) + 1px); --a: 0.7rem;');
  assert.deepEqual(messages(t, SIZE, app, native('text-mix')), [UNDER('text-mix', 10.8)]);
  assert.deepEqual(messages(t, SIZE, app, web('text-mix')), []); // 12.2 px on the web
});

test('a theme size that is unknown reports nothing', (t) => {
  assert.deepEqual(messages(t, SIZE, v4('--text-xs: var(--from-script);'), native('text-xs', SENTENCE)), []);
  assert.deepEqual(messages(t, SIZE, v3('{ xs: sizes.xs }'), native('text-xs', SENTENCE)), []);
  // Sizes that cannot be read at all may set any name.
  assert.deepEqual(messages(t, SIZE, v3('sizes'), native('text-xs')), []);
  assert.deepEqual(messages(t, SIZE, v3('{ ...sizes }'), native('text-xs')), []);
  assert.deepEqual(messages(t, SIZE, v4('--text-*: initial;'), native('text-xs')), []);
});

test("metro.config: inlineRem sets the native rem", (t) => {
  const metro = (options) => ({
    ...V3,
    'metro.config.js': `const { withNativeWind } = require('nativewind/metro');\nmodule.exports = withNativeWind({}, ${options});`,
  });
  const source = native('text-xs text-[0.6rem] text-[10px]');
  const at14 = [UNDER('text-xs', 10.5), UNDER('text-[0.6rem]', 8.4), UNDER('text-[10px]', 10)];
  assert.deepEqual(messages(t, SIZE, V3, source), at14);
  assert.deepEqual(messages(t, SIZE, metro(`{ input: './g.css' } /* inlineRem */`), source), at14);
  assert.deepEqual(messages(t, SIZE, metro('{ inlineRem: 16 }'), source), [UNDER('text-[0.6rem]', 9.6), UNDER('text-[10px]', 10)]);
  for (const options of ['{ inlineRem: false }', '{ inlineRem: rem }', '{ inlineRem }']) {
    assert.deepEqual(messages(t, SIZE, metro(options), source), [UNDER('text-[10px]', 10)], options);
  }
  assert.deepEqual(messages(t, SIZE, metro('{ inlineRem: false }'), web('text-[0.6rem]')), [UNDER('text-[0.6rem]', 9.6)]);
});

test('a missing preset makes the default sizes unknown, not the written ones', (t) => {
  const app = { 'package.json': {}, 'tailwind.config.js': `module.exports = { presets: [require('@acme/gone/preset')] };` };
  assert.deepEqual(messages(t, SIZE, app, native('text-xs text-[10px]')), [UNDER('text-[10px]', 10)]);
  assert.deepEqual(messages(t, TYPE, app, native('text-xs text-[10px]')), [SIZE_AT('text-[10px]')]);
});

test('an app without Tailwind is silent', (t) => {
  for (const rule of [TYPE, SIZE]) {
    assert.deepEqual(messages(t, rule, { 'package.json': {} }, web('text-[10px] font-[Inter] text-xs', SENTENCE)), []);
  }
});

test('variants: print is left out, and a pseudo element is not running text', (t) => {
  assert.deepEqual(messages(t, SIZE, V4, web('print:text-[8px] md:print:text-[9px]', SENTENCE)), []);
  assert.deepEqual(messages(t, SIZE, V4, web('placeholder:text-[10px]')), [UNDER('placeholder:text-[10px]', 10)]);
  const other = [
    'placeholder', 'before', 'after', 'file', 'marker', 'selection', 'first-letter', 'first-line', 'backdrop', '*', '**',
    '[&_span]', 'print',
  ];
  assert.deepEqual(messages(t, SIZE, V4, web(other.map((v) => `${v}:text-xs`).join(' '), SENTENCE)), []);
  const own = ['dark:text-xs', 'md:hover:text-[12px]', '[@media(width>1px)]:text-xs'];
  assert.deepEqual(messages(t, SIZE, V4, web(own.join(' '), SENTENCE)), [
    RUNNING('dark:text-xs', 12), RUNNING('md:hover:text-[12px]', 12), RUNNING('[@media(width>1px)]:text-xs', 12),
  ]);
});

test('a conditional class counts under 11 px and not as running text', (t) => {
  const source = (classes) => `export const A = ({ on }) => <p className={cn(on && '${classes}')}>${SENTENCE}</p>;\n`;
  assert.deepEqual(messages(t, SIZE, V4, source('text-xs')), []);
  assert.deepEqual(messages(t, SIZE, V4, source('text-[10px]')), [UNDER('text-[10px]', 10)]);
  const outside = `import { cva } from 'class-variance-authority';\nexport const b = cva('text-xs text-[10px]');\n`;
  assert.deepEqual(messages(t, SIZE, V4, outside), [UNDER('text-[10px]', 10)]);
});

test('of two sizes on one element the last counts, per set of variants', (t) => {
  assert.deepEqual(messages(t, SIZE, V4, web('text-xs text-base', SENTENCE)), []);
  assert.deepEqual(messages(t, SIZE, V4, web('text-xs text-[length:var(--x)]', SENTENCE)), []);
  assert.deepEqual(messages(t, SIZE, V4, web('text-base text-xs', SENTENCE)), [RUNNING('text-xs', 12)]);
  assert.deepEqual(messages(t, SIZE, V4, web('!text-xs text-base', SENTENCE)), [RUNNING('!text-xs', 12)]);
  assert.deepEqual(messages(t, SIZE, V4, web('text-xs md:text-base', SENTENCE)), [RUNNING('text-xs', 12)]);
  assert.deepEqual(messages(t, SIZE, V4, web('text-xs text-brand text-center', SENTENCE)), [RUNNING('text-xs', 12)]);
  // Under 11 px every class counts.
  assert.deepEqual(messages(t, SIZE, V4, web('text-[10px] text-base')), [UNDER('text-[10px]', 10)]);
});

test('running text is a sentence, not a short label', (t) => {
  assert.deepEqual(messages(t, SIZE, V4, web('text-xs', 'Five words are a label')), []);
  // A number or a separator is not a word.
  for (const label of ['01 — Hecho para la jornada', 'CAFÉ DEL CENTRO · MESAS · N.º 0042']) {
    assert.deepEqual(messages(t, SIZE, V4, web('text-xs', label)), []);
  }
  assert.deepEqual(messages(t, SIZE, V4, web('text-xs', SENTENCE)), [RUNNING('text-xs', 12)]);
});

test('the messages stay when the lines move, and the run on the old source finds them too', (t) => {
  for (const rule of [TYPE, SIZE]) {
    const dir = project(t, { ...V4, 'src/a.tsx': web('text-[10px] text-[12px]', SENTENCE) });
    const old = readFileSync(join(dir, 'src/a.tsx'), 'utf8');
    const first = run(dir, rule).findings;
    assert.ok(first.length > 0);
    const moved = project(t, { ...V4, 'src/a.tsx': `\n\n\n${old}` });
    const now = run(moved, rule, { before: { [join(moved, 'src/a.tsx')]: old } });
    assert.deepEqual(now.findings.map((f) => f.line), first.map((f) => f.line + 3));
    assert.deepEqual(now.findings.map((f) => f.message), first.map((f) => f.message));
    assert.deepEqual(now.before.findings.map((f) => f.message), first.map((f) => f.message));
    assert.deepEqual(now.before.uncompared, []);
  }
});
