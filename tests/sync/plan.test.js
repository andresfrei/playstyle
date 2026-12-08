import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { planSync } from '../../plugins/playstyle/sync/plan.js';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const script = resolve(root, 'plugins/playstyle/scripts/sync-plan.js');

const code = () => ({
  version: 1,
  name: 'Acme',
  color: {
    themes: [{ id: 'light', name: 'Light' }],
    tokens: [
      { name: 'ground', value: '#ffffff', usage: 'Page background' },
      { name: 'ink', value: '#111111', usage: '' },
    ],
  },
  type: {
    fonts: [],
    families: { sans: '"Inter"' },
    groups: [{ name: 'Text', family: 'sans', styles: [{ name: 'base', fontSize: '16px', lineHeight: '24px', fontWeight: 400 }] }],
  },
  spacing: { tokens: [{ name: 'space-1', value: '4px', usage: '' }] },
  radius: { tokens: [{ name: 'radius-1', value: '8px', usage: '' }] },
  meta: { source: 'code', paths: { tokens: ['a.css'] }, synced: '2026-01-01' },
});

const SYNCED = '2026-12-08';
const first = (c = code()) => planSync(c, undefined, { synced: SYNCED });

test('first sync: the code tokens with meta.synced, every name added', () => {
  const r = first();
  assert.equal(r.changed, true);
  assert.equal(r.tokens.meta.synced, SYNCED);
  assert.equal(r.tokens.meta.source, 'code');
  assert.deepEqual(r.added, ['ground', 'ink', 'space-1', 'radius-1', 'type:family/sans', 'type:Text/base']);
  assert.deepEqual(r.updated, []);
  assert.deepEqual(r.removed, []);
});

test('accepts the { tokens, skipped } the reader prints', () => {
  const r = planSync({ tokens: code(), skipped: [] }, undefined, { synced: SYNCED });
  assert.equal(r.tokens.name, 'Acme');
  assert.equal(r.tokens.color.tokens.length, 2);
});

test('a second run over the same code changes nothing and returns the current as is', () => {
  const one = first();
  const two = planSync(code(), one.tokens, { synced: '2027-02-02' });
  assert.equal(two.changed, false);
  assert.deepEqual(two.tokens, one.tokens);
  assert.equal(JSON.stringify(two.tokens), JSON.stringify(one.tokens));
  assert.equal(two.tokens.meta.synced, SYNCED);
  assert.deepEqual([two.added, two.updated, two.removed], [[], [], []]);
});

test('a usage note written on the page wins over the code', () => {
  const current = first().tokens;
  current.color.tokens[0].usage = 'Written on the page';
  const c = code();
  c.color.tokens[0].usage = 'From the code';
  const r = planSync(c, current, { synced: SYNCED });
  assert.equal(r.changed, false);
  assert.equal(r.tokens.color.tokens[0].usage, 'Written on the page');
  // an empty page note takes the code's
  current.color.tokens[0].usage = '';
  const r2 = planSync(c, current, { synced: SYNCED });
  assert.equal(r2.tokens.color.tokens[0].usage, 'From the code');
  assert.equal(r2.changed, true);
});

test('a token the code no longer defines is kept after the code tokens and listed', () => {
  const current = first().tokens;
  current.spacing.tokens.push({ name: 'space-old', value: '99px', usage: 'legacy' });
  const r = planSync(code(), current, { synced: SYNCED });
  assert.deepEqual(r.removed, ['space-old']);
  assert.deepEqual(r.tokens.spacing.tokens.map((t) => t.name), ['space-1', 'space-old']);
  assert.equal(r.tokens.spacing.tokens[1].usage, 'legacy');
  assert.equal(r.changed, false);
});

test('an updated value comes from the code and is listed', () => {
  const current = first().tokens;
  const c = code();
  c.color.tokens[1].value = '#222222';
  const r = planSync(c, current, { synced: '2026-12-09' });
  assert.equal(r.changed, true);
  assert.deepEqual(r.updated, [{ name: 'ink', from: '#111111', to: '#222222' }]);
  assert.equal(r.tokens.color.tokens[1].value, '#222222');
  assert.equal(r.tokens.meta.synced, '2026-12-09');
});

test('a new token and a new theme from the code are added; the old theme stays', () => {
  const current = first().tokens;
  current.color.themes.push({ id: 'sepia', name: 'Sepia' });
  const c = code();
  c.color.themes.push({ id: 'dark', name: 'Dark' });
  c.color.tokens.push({ name: 'accent', value: { light: '#0a0', dark: '#0f0' }, usage: '' });
  const r = planSync(c, current, { synced: SYNCED });
  assert.deepEqual(r.tokens.color.themes.map((t) => t.id), ['light', 'dark', 'sepia']);
  assert.deepEqual(r.added, ['accent']);
  assert.equal(r.changed, true);
});

test('a family only on the page is kept as is', () => {
  const current = first().tokens;
  current.motion = { tokens: [{ name: 'fast', value: '120ms', usage: 'hover' }] };
  current.notes = { text: 'page-added' };
  const r = planSync(code(), current, { synced: SYNCED });
  assert.equal(r.changed, false);
  assert.deepEqual(r.tokens.motion, current.motion);
  assert.deepEqual(r.tokens.notes, current.notes);
  assert.deepEqual(r.removed, []);
});

test('a type group or style only on the page is kept and listed; fonts and name stay', () => {
  const current = first().tokens;
  current.name = 'Renamed on the page';
  current.type.fonts = [{ family: 'Inter', file: 'assets/Inter.woff2' }];
  current.type.groups[0].styles.push({ name: 'small', fontSize: '12px', fontWeight: 400 });
  current.type.groups.push({ name: 'Display', styles: [{ name: 'hero', fontSize: '48px' }] });
  const r = planSync(code(), current, { synced: SYNCED });
  assert.deepEqual(r.removed, ['type:Text/small', 'type:Display/hero']);
  assert.equal(r.tokens.name, 'Renamed on the page');
  assert.deepEqual(r.tokens.type.fonts, current.type.fonts);
  assert.deepEqual(r.tokens.type.groups.map((g) => g.name), ['Text', 'Display']);
  assert.equal(r.changed, false);
});

test('type styles take the code values', () => {
  const current = first().tokens;
  const c = code();
  c.type.groups[0].styles[0].fontSize = '18px';
  const r = planSync(c, current, { synced: SYNCED });
  assert.equal(r.tokens.type.groups[0].styles[0].fontSize, '18px');
  assert.equal(r.updated[0].name, 'type:Text/base');
});

test('the output has a stable key order', () => {
  const r = first();
  assert.deepEqual(Object.keys(r.tokens), ['version', 'name', 'color', 'type', 'spacing', 'radius', 'meta']);
  const shuffled = JSON.parse(JSON.stringify(r.tokens));
  const again = planSync(code(), { meta: shuffled.meta, radius: shuffled.radius, spacing: shuffled.spacing, type: shuffled.type, color: shuffled.color, name: 'Acme', version: 1 }, { synced: SYNCED });
  assert.equal(again.changed, false);
});

// CLI

const dir = mkdtempSync(join(tmpdir(), 'sync-plan-'));
const file = (name, content) => {
  const path = join(dir, name);
  writeFileSync(path, typeof content === 'string' ? content : JSON.stringify(content));
  return path;
};
const run = (...args) => spawnSync(process.execPath, [script, ...args], { encoding: 'utf8' });

test('cli: --code alone prints the plan and exits 0; feeding it back says nothing changed', () => {
  const codeFile = file('code.json', { tokens: code(), skipped: [] });
  const r = run('--code', codeFile, '--synced', SYNCED);
  assert.equal(r.status, 0);
  const plan = JSON.parse(r.stdout);
  assert.deepEqual(Object.keys(plan), ['tokens', 'changed', 'added', 'updated', 'removed']);
  assert.equal(plan.changed, true);
  const current = file('current.json', plan.tokens);
  const again = run('--code', codeFile, '--current', current, '--synced', '2027-01-01');
  assert.equal(again.status, 0);
  const second = JSON.parse(again.stdout);
  assert.equal(second.changed, false);
  assert.deepEqual(second.tokens, plan.tokens);
});

test('cli: a missing --code exits 2 with a JSON error', () => {
  const r = run();
  assert.equal(r.status, 2);
  assert.match(JSON.parse(r.stderr).error, /--code/);
});

test('cli: bad JSON exits 2 and names the file', () => {
  const bad = file('bad.json', '{ nope');
  const r = run('--code', bad);
  assert.equal(r.status, 2);
  assert.match(JSON.parse(r.stderr).error, /bad\.json/);
  const ok = file('ok.json', code());
  assert.equal(run('--code', ok, '--current', bad).status, 2);
});

test('cli: a missing file, an unknown option and a bad date exit 2', () => {
  assert.equal(run('--code', join(dir, 'nope.json')).status, 2);
  const ok = file('ok2.json', code());
  assert.equal(run('--code', ok, '--wat', 'x').status, 2);
  assert.equal(run('--code', ok, '--synced', 'yesterday').status, 2);
});

test('a reader family the code no longer has lists its tokens as removed', () => {
  const c = code();
  c.shadow = { tokens: [{ name: 'shadow-1', value: '0 1px 2px #0003', usage: '' }] };
  const r = planSync(code(), first(c).tokens, { synced: SYNCED });
  assert.deepEqual(r.removed, ['shadow-1']);
  assert.equal(r.tokens.shadow.tokens[0].name, 'shadow-1');
});

test('a colour value for a theme added on the page is kept', () => {
  const current = first().tokens;
  current.color.themes.push({ id: 'sepia', name: 'Sepia' });
  current.color.tokens[0].value = { light: '#ffffff', sepia: '#f4ecd8' };
  const r = planSync(code(), current, { synced: SYNCED });
  assert.deepEqual(r.tokens.color.tokens[0].value, { light: '#ffffff', sepia: '#f4ecd8' });
  assert.equal(r.changed, false);
  const changedCode = code();
  changedCode.color.tokens[0].value = '#fafafa';
  const r2 = planSync(changedCode, current, { synced: SYNCED });
  assert.deepEqual(r2.tokens.color.tokens[0].value, { light: '#fafafa', sepia: '#f4ecd8' });
});

test('a type style key the code does not set is kept', () => {
  const current = first().tokens;
  const c = code();
  delete c.type.groups[0].styles[0].lineHeight;
  const r = planSync(c, current, { synced: SYNCED });
  assert.equal(r.tokens.type.groups[0].styles[0].lineHeight, '24px');
  assert.equal(r.changed, false);
});

test('a theme renamed on the page keeps its name', () => {
  const current = first().tokens;
  current.color.themes[0].name = 'Claro';
  const r = planSync(code(), current, { synced: SYNCED });
  assert.equal(r.tokens.color.themes[0].name, 'Claro');
  assert.equal(r.changed, false);
});
