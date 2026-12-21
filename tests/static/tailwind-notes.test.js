// What the run's notes and summary.tailwind say about the apps that use Tailwind.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { loadRuleMeta, runStatic } from '../../plugins/playstyle/checker/static/run.js';
import { STATIC_RULES } from '../../plugins/playstyle/checker/static/index.js';
import { project } from './temp-project.js';

const TOKEN = 'floor/spacing-token';
const OFF = 'reflex/off-scale';

const web = (classes) => `export const A = () => <div className="${classes}" />;\n`;
const native = (classes) => `import { View } from 'react-native';\nexport const A = () => <View className="${classes}" />;\n`;

const v4 = (theme = '', files = {}) => ({
  'package.json': {},
  'src/index.css': `@import "tailwindcss"; @theme { ${theme} }`,
  'src/a.tsx': web('p-4'),
  ...files,
});
const v3 = (theme = '', files = {}) => ({
  'package.json': {},
  'tailwind.config.js': `module.exports = { presets: [require('nativewind/preset')], theme: { ${theme} } };`,
  'src/a.tsx': native('p-4'),
  ...files,
});

// Some apps in one folder, run together.
function run(t, apps, options = {}) {
  const files = {};
  for (const [app, content] of Object.entries(apps)) {
    for (const [path, text] of Object.entries(content)) files[`${app}/${path}`] = text;
  }
  const dir = project(t, files);
  const { summary } = runStatic({ paths: [dir], cwd: dir, ...options });
  assert.deepEqual(summary.errors, []);
  return summary;
}

const about = (notes, start) => notes.filter((n) => n.startsWith(start));
const themeNotes = (summary) => about(summary.notes, 'Tailwind theme of');

test('every static rule says whether it reads classes, and the code agrees', () => {
  for (const rule of STATIC_RULES) {
    assert.ok(['read', 'unread', 'none'].includes(rule.classes), rule.id);
    const file = `../../plugins/playstyle/checker/static/${rule.id.replace('/', '-')}.js`;
    const source = readFileSync(new URL(file, import.meta.url), 'utf8');
    assert.equal(/\btailwindOf\(/.test(source), rule.classes === 'read', rule.id);
  }
});

test('each app with Tailwind has its entry and note, by platform; an app without it has neither', (t) => {
  const summary = run(t, {
    web: v4(),
    native: v3(),
    plain: { 'package.json': {}, 'src/a.tsx': web('p-4') },
  });
  assert.deepEqual(summary.tailwind.map((a) => a.app), ['native', 'web']);
  const [onNative, onWeb] = summary.tailwind;
  for (const { app, unread, missing } of summary.tailwind) {
    assert.ok(unread.includes('floor/contrast'));
    assert.deepEqual(missing, []);
    assert.ok(summary.notes.includes(`Tailwind classes in ${app}: not read by ${unread.join(', ')}.`));
    const ids = STATIC_RULES.map((r) => r.id);
    assert.deepEqual(unread, ids.filter((id) => unread.includes(id)));
    assert.ok(STATIC_RULES.every((r) => r.classes === 'unread' || !unread.includes(r.id)));
  }
  // floor/tap-target skips the web itself; rules.json says which rules are web only.
  assert.ok(onNative.unread.includes('floor/tap-target') && !onWeb.unread.includes('floor/tap-target'));
  const meta = loadRuleMeta();
  for (const rule of STATIC_RULES.filter((r) => r.classes === 'unread' && !meta.get(r.id).platforms.includes('native'))) {
    assert.ok(onWeb.unread.includes(rule.id) && !onNative.unread.includes(rule.id), rule.id);
  }
  assert.ok(!summary.notes.some((n) => n.includes('plain')));
});

test('the app at cwd is "."', (t) => {
  const dir = project(t, v4());
  const { summary } = runStatic({ paths: [dir], cwd: dir });
  assert.deepEqual(summary.tailwind.map((a) => a.app), ['.']);
});

test('a missing theme file is named with the file that asked for it', (t) => {
  const summary = run(t, { web: v4('', { 'src/index.css': '@import "tailwindcss"; @import "./gone.css";' }) });
  assert.deepEqual(summary.tailwind[0].missing, ['./gone.css (from web/src/index.css)']);
  assert.deepEqual(themeNotes(summary), [
    "Tailwind theme of web: not found: ./gone.css (from web/src/index.css). Palette colours, Tailwind's default text sizes, " +
      'and values off the spacing and radius scales are not reported in its classes.',
  ]);
});

test('a theme file that does not parse is named once', (t) => {
  const summary = run(t, { native: v3("colors: require('./colors.json')", { 'colors.json': '{' }) });
  assert.deepEqual(summary.tailwind[0].missing, ['native/colors.json']);
});

test('the selected rules limit what is named', (t) => {
  const app = { web: v4('', { 'src/index.css': '@import "tailwindcss"; @import "./gone.css";' }) };
  const unread = run(t, app, { rules: ['floor/contrast'] });
  assert.deepEqual(unread.tailwind, [{ app: 'web', unread: ['floor/contrast'], missing: [] }]);
  assert.deepEqual(themeNotes(unread), []);
  const read = run(t, app, { rules: ['floor/token-color'] });
  assert.deepEqual(read.tailwind[0].unread, []);
  assert.equal(read.tailwind[0].missing.length, 1);
  assert.deepEqual(about(read.notes, 'Tailwind classes'), []);
  const none = run(t, app, { rules: ['reflex/heading-order'] });
  assert.deepEqual(none.tailwind, []);
  assert.deepEqual(about(none.notes, 'Tailwind'), []);
});

const NO_SPACING = 'No spacing scale in the token files: floor/spacing-token and reflex/off-scale (spacing) found nothing to compare with';
const NO_RADIUS = 'No radius scale in the token files: reflex/off-scale (radius) found nothing to compare with';

test('with no scale in any theme the notes on the scales stay as they were', (t) => {
  const summary = run(t, { web: v4() });
  assert.ok(summary.notes.includes(`${NO_SPACING}.`));
  assert.ok(summary.notes.includes(`${NO_RADIUS}.`));
  assert.deepEqual(themeNotes(summary), []);
});

test('the notes on the scales name the apps whose classes were compared with their theme', (t) => {
  const apps = { web: v4('--spacing-gutter: 20px; --radius-*: initial; --radius-lg: 12px;'), other: v4() };
  const summary = run(t, apps);
  assert.deepEqual(about(summary.notes, 'No spacing scale'), [
    `${NO_SPACING} in declarations, nor reflex/off-scale in classes; floor/spacing-token compared the classes of web with the spacing scale of the Tailwind theme.`,
  ]);
  assert.deepEqual(about(summary.notes, 'No radius scale'), [
    `${NO_RADIUS} in declarations; it compared the classes of web with the radius scale of the Tailwind theme.`,
  ]);
  // A rule that is not selected compared nothing.
  const unselected = run(t, apps, { rules: ['floor/contrast'] });
  assert.ok(unselected.notes.includes(`${NO_SPACING}.`));
  assert.ok(unselected.notes.includes(`${NO_RADIUS}.`));
});

const SCALES = { 'src/tokens.ts': 'export const spacing = { sm: 8 };\nexport const radius = { md: 8 };\n' };
const NOT_WHOLE = (app, what, scales, values) =>
  `Tailwind theme of ${app}: the ${what} ${scales} not read whole, so reflex/off-scale does not report ${values} values off the scale in its classes.`;

test('a scale that was not read whole, with nothing missing, has one note per app', (t) => {
  const both = run(t, { native: v3('spacing: a(), borderRadius: b()', SCALES) });
  assert.deepEqual(themeNotes(both), [NOT_WHOLE('native', 'spacing and radius', 'scales were', 'spacing or radius')]);
  const spacing = run(t, { native: v3('spacing: a()', SCALES) });
  assert.deepEqual(themeNotes(spacing), [NOT_WHOLE('native', 'spacing', 'scale was', 'spacing')]);
  // The theme's own values are enough for off-scale to have compared radius.
  const radius = run(t, { native: v3("borderRadius: { sm: '4px', md: b() }") });
  assert.deepEqual(themeNotes(radius), [NOT_WHOLE('native', 'radius', 'scale was', 'radius')]);
  assert.ok(radius.notes.includes(`${NO_RADIUS}.`));
});

test('no such note when off-scale would have skipped the category anyway, or is not selected', (t) => {
  // No scale in the token files: off-scale never compares spacing, nor a radius with no value.
  assert.deepEqual(themeNotes(run(t, { native: v3('spacing: a(), borderRadius: b()') })), []);
  const app = { native: v3('spacing: a(), borderRadius: b()', SCALES) };
  assert.deepEqual(themeNotes(run(t, app, { rules: [TOKEN] })), []);
  const missing = { native: v3('spacing: a()', { ...SCALES, 'tailwind.config.js': "module.exports = { presets: [require('./gone')] };" }) };
  const notes = themeNotes(run(t, missing, { rules: [OFF] }));
  assert.equal(notes.length, 1);
  assert.ok(notes[0].includes('not found: ./gone'));
});
