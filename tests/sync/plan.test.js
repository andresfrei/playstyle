import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs';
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

test('a family the code names alone keeps the generic one of the file, and nothing else', () => {
  const sync = (before, now) => {
    const current = first().tokens;
    current.type.families.sans = before;
    const c = code();
    c.type.families.sans = now;
    const r = planSync(c, current, { synced: SYNCED });
    return [r.tokens.type.families.sans, r.updated.length];
  };
  assert.deepEqual(sync('Barlow Condensed, sans-serif', '"Barlow Condensed"'), ['Barlow Condensed, sans-serif', 0]);
  assert.deepEqual(sync('Barlow, sans-serif', 'Inter'), ['Inter', 1]);
  assert.deepEqual(sync('Barlow, sans-serif', 'Barlow, serif'), ['Barlow, serif', 1]);
  assert.deepEqual(sync('Barlow, Arial, sans-serif', 'Barlow'), ['Barlow', 1]);
  assert.deepEqual(sync('Barlow, Arial', 'Barlow'), ['Barlow', 1]);
});

test('a colour with only its first theme is the same value written plain', () => {
  const current = first().tokens;
  current.color.tokens[0].value = { light: '#ffffff' };
  const same = planSync(code(), current, { synced: SYNCED });
  assert.deepEqual([same.changed, same.updated], [false, []]);
  current.color.tokens[0].value = { light: '#eeeeee' };
  assert.deepEqual(planSync(code(), current, { synced: SYNCED }).updated.map((u) => u.to), ['#ffffff']);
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
  assert.deepEqual(Object.keys(plan), [
    'tokens', 'changed', 'added', 'updated', 'removed', 'kept', 'unbuilt', 'partial', 'unreadable',
    'conflicts', 'renamed', 'previousSource',
  ]);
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

test('partial: what a token keeps because the code lacks it, a property or a theme', () => {
  const current = first().tokens;
  const c = code();
  assert.deepEqual(planSync(c, current, { synced: SYNCED }).partial, []);
  current.type.groups[0].styles[0].letterSpacing = '1px';
  current.color.themes.push({ id: 'sepia', name: 'Sepia' });
  current.color.tokens[0].value = { light: '#ffffff', sepia: '#f4ecd8' };
  // A token the code lacks whole is in `removed`, not here.
  current.color.tokens.push({ name: 'old', value: { light: '#123456', sepia: '#654321' }, usage: '' });
  delete c.type.groups[0].styles[0].lineHeight;
  delete c.type.groups[0].styles[0].fontWeight;
  const r = planSync(c, current, { synced: SYNCED });
  assert.deepEqual(r.partial, [
    { name: 'ground', lacks: 'sepia', value: '#f4ecd8' },
    { name: 'type:Text/base', lacks: 'lineHeight', value: '24px' },
    { name: 'type:Text/base', lacks: 'fontWeight', value: 400 },
  ]);
  // One the code has and the reader could not read is in `unreadable`, with its place.
  const skipped = [{ name: 'line-height-base', value: 'calc(1em)', reason: 'not a value', location: 'a.css:3' }];
  const unread = planSync({ tokens: c, skipped }, current, { synced: SYNCED });
  assert.deepEqual(unread.unreadable.map((e) => e.name), ['type:Text/base']);
  assert.deepEqual(unread.partial, [
    { name: 'ground', lacks: 'sepia', value: '#f4ecd8' },
    { name: 'type:Text/base', lacks: 'lineHeight', value: '24px', unread: true },
    { name: 'type:Text/base', lacks: 'fontWeight', value: 400, unread: true },
  ]);
});

test('partial: a theme that inherits the colour of the first one is not named', () => {
  const current = first().tokens;
  current.color.themes.push({ id: 'dark', name: 'Dark' });
  current.color.tokens[0].value = { light: '#ffffff', dark: '#FFFFFF' };
  assert.deepEqual(planSync(code(), current, { synced: SYNCED }).partial, []);
  const c = code();
  c.color.tokens[0].value = { light: '#fafafa' };
  assert.deepEqual(planSync(c, current, { synced: SYNCED }).partial, [{ name: 'ground', lacks: 'dark', value: '#FFFFFF' }]);
});

test('renamed: an unbuilt token built under another name; a kept one is not asked about again', () => {
  const c = code();
  c.color.tokens.push({ name: 'primary', value: '#1f6b3a', usage: '' });
  for (const [list, expected] of [['unbuilt', [{ from: 'brand', to: 'primary', value: '#1F6B3A' }]], ['kept', []]]) {
    const current = first().tokens;
    current.color.tokens.push({ name: 'brand', value: '#1F6B3A', usage: '' });
    current.meta[list] = ['brand'];
    const r = planSync(c, current, { synced: SYNCED });
    assert.deepEqual([r.renamed, r[list]], [expected, ['brand']], list);
  }
});

test('a theme renamed on the page keeps its name', () => {
  const current = first().tokens;
  current.color.themes[0].name = 'Claro';
  const r = planSync(code(), current, { synced: SYNCED });
  assert.equal(r.tokens.color.themes[0].name, 'Claro');
  assert.equal(r.changed, false);
});

// --write, --remove, --keep

const read = (path) => JSON.parse(readFileSync(path, 'utf8'));
const planned = (...args) => {
  const r = run(...args);
  assert.equal(r.status, 0, r.stderr);
  return JSON.parse(r.stdout);
};
const fails = (pattern, ...args) => {
  const r = run(...args);
  assert.equal(r.status, 2, r.stdout);
  assert.match(JSON.parse(r.stderr).error, pattern);
};

// A current file with a spacing token, a style, a family and a lone group the code lacks.
function withOld(name) {
  const current = first().tokens;
  current.spacing.tokens.push({ name: 'space-old', value: '99px', usage: '' });
  current.type.families.x = 'serif';
  current.type.groups[0].styles.push({ name: 'small', fontSize: '12px' });
  current.type.groups.push({ name: 'Display', styles: [{ name: 'hero', fontSize: '48px' }] });
  return file(name, current);
}
const OLD = ['space-old', 'type:family/x', 'type:Text/small', 'type:Display/hero'];

test('cli --write: creates the file and its folder, then leaves it byte for byte', () => {
  const codeFile = file('w-code.json', { tokens: code(), skipped: [] });
  const target = join(dir, 'new', 'design', 'tokens.json');
  const one = planned('--code', codeFile, '--write', target, '--synced', SYNCED);
  assert.equal(one.changed, true);
  assert.equal(one.path, target);
  assert.equal(one.tokens, undefined);
  assert.equal(one.previousSource, null);
  const text = readFileSync(target, 'utf8');
  assert.equal(text, `${JSON.stringify(JSON.parse(text), null, 2)}\n`);
  const two = planned('--code', codeFile, '--write', target, '--synced', '2027-01-01');
  assert.equal(two.changed, false);
  assert.equal(two.previousSource, 'code');
  assert.equal(readFileSync(target, 'utf8'), text);
});

test('cli --write: refuses --current, a link, a file that is not JSON and an empty read', () => {
  const codeFile = file('w-code2.json', code());
  const bad = file('w-bad.json', '{ nope');
  fails(/--current/, '--code', codeFile, '--write', bad, '--current', bad);
  fails(/not JSON/, '--code', codeFile, '--write', bad);
  assert.equal(readFileSync(bad, 'utf8'), '{ nope');

  const real = file('w-real.json', first().tokens);
  const link = join(dir, 'w-link.json');
  symlinkSync(real, link);
  fails(/symbolic link/, '--code', codeFile, '--write', link);
  const dangling = join(dir, 'w-dangling.json');
  symlinkSync(join(dir, 'nowhere.json'), dangling);
  fails(/symbolic link/, '--code', codeFile, '--write', dangling);
  assert.equal(existsSync(join(dir, 'nowhere.json')), false);

  const none = { ...code(), color: { themes: [], tokens: [] }, type: { fonts: [], families: {}, groups: [] } };
  none.spacing = { tokens: [] };
  none.radius = { tokens: [] };
  const empty = file('w-empty.json', none);
  const before = readFileSync(real, 'utf8');
  fails(/no colour/, '--code', empty, '--write', real);
  assert.equal(readFileSync(real, 'utf8'), before);
  fails(/no colour/, '--code', empty, '--write', join(dir, 'never.json'));
  assert.equal(existsSync(join(dir, 'never.json')), false);
});

test('cli --remove: drops what the code dropped, a group left empty too, and stays so', () => {
  const codeFile = file('r-code.json', code());
  const target = withOld('r-tokens.json');
  const flags = OLD.flatMap((name) => ['--remove', name]);
  const r = planned('--code', codeFile, '--write', target, ...flags, '--synced', SYNCED);
  assert.deepEqual(r.removed, []);
  assert.equal(r.changed, true);
  assert.deepEqual(read(target).spacing.tokens.map((t) => t.name), ['space-1']);
  assert.deepEqual(Object.keys(read(target).type.families), ['sans']);
  assert.deepEqual(read(target).type.groups.map((g) => [g.name, g.styles.length]), [['Text', 1]]);
  const again = planned('--code', codeFile, '--write', target);
  assert.deepEqual([again.changed, again.removed, again.kept], [false, [], []]);
});

test('cli --remove and --keep: a name the code did not drop writes nothing', () => {
  const codeFile = file('r-code2.json', code());
  const target = withOld('r-tokens2.json');
  const before = readFileSync(target, 'utf8');
  for (const flag of ['--remove', '--keep']) {
    fails(/not a token the code dropped/, '--code', codeFile, '--write', target, flag, 'ink');
    fails(/not a token the code dropped/, '--code', codeFile, '--write', target, flag, 'nope');
    fails(/not a token the code dropped/, '--code', codeFile, '--write', join(dir, 'r-new.json'), flag, 'space-old');
  }
  fails(/both kept and removed/, '--code', codeFile, '--write', target, '--keep', 'space-old', '--remove', 'space-old');
  assert.equal(readFileSync(target, 'utf8'), before);
});

test('cli --keep: the name moves to kept, a second run changes nothing, and it can still be removed', () => {
  const codeFile = file('k-code.json', code());
  const target = withOld('k-tokens.json');
  const r = planned('--code', codeFile, '--write', target, '--keep', 'space-old', '--synced', SYNCED);
  assert.deepEqual(r.removed, OLD);
  assert.deepEqual(read(target).meta.kept, ['space-old']);
  const text = readFileSync(target, 'utf8');
  const again = planned('--code', codeFile, '--write', target, '--keep', 'space-old');
  assert.deepEqual([again.changed, again.kept], [false, ['space-old']]);
  assert.deepEqual(again.removed, OLD.slice(1));
  assert.equal(readFileSync(target, 'utf8'), text);
  planned('--code', codeFile, '--write', target, '--remove', 'space-old');
  assert.equal(read(target).meta.kept, undefined);
});

test('cli --keep-all: every dropped name is unbuilt, but the one removed; removed in that call, unbuilt after', () => {
  const codeFile = file('a-code.json', code());
  const target = withOld('a-tokens.json');
  const one = planned('--code', codeFile, '--write', target, '--keep-all', '--remove', 'type:family/x', '--synced', SYNCED);
  const names = OLD.filter((n) => n !== 'type:family/x');
  assert.deepEqual([one.removed, one.kept, one.unbuilt], [names, [], []]);
  assert.deepEqual(read(target).meta.unbuilt, names);
  assert.equal(read(target).meta.kept, undefined);
  const text = readFileSync(target, 'utf8');
  const two = planned('--code', codeFile, '--write', target, '--keep-all');
  assert.deepEqual([two.changed, two.removed, two.kept, two.unbuilt], [false, [], [], names]);
  assert.equal(readFileSync(target, 'utf8'), text);
});

test('a name the code defines leaves meta.kept and meta.unbuilt, and an empty list is not written', () => {
  const current = first().tokens;
  current.spacing.tokens.push({ name: 'space-old', value: '99px', usage: '' }, { name: 'space-new', value: '98px', usage: '' });
  current.meta.kept = ['space-old'];
  current.meta.unbuilt = ['space-new'];
  const c = code();
  c.spacing.tokens.push({ name: 'space-old', value: '99px', usage: '' }, { name: 'space-new', value: '98px', usage: '' });
  const r = planSync(c, current, { synced: SYNCED });
  assert.equal(r.changed, true);
  assert.deepEqual([r.kept, r.unbuilt], [[], []]);
  assert.equal('kept' in r.tokens.meta, false);
  assert.equal('unbuilt' in r.tokens.meta, false);
});

test('cli --keep with --keep-all: the named go to meta.kept, the rest to meta.unbuilt', () => {
  const codeFile = file('b-code.json', code());
  const target = withOld('b-tokens.json');
  planned('--code', codeFile, '--write', target, '--keep-all', '--keep', 'space-old', '--synced', SYNCED);
  assert.deepEqual(read(target).meta.kept, ['space-old']);
  assert.deepEqual(read(target).meta.unbuilt, OLD.slice(1));
});

test('cli --keep and --remove on an unbuilt name: moved to kept, or dropped', () => {
  const codeFile = file('m-code.json', code());
  const target = withOld('m-tokens.json');
  planned('--code', codeFile, '--write', target, '--keep-all', '--synced', SYNCED);
  const moved = planned('--code', codeFile, '--write', target, '--keep', 'space-old');
  assert.equal(moved.changed, true);
  assert.deepEqual(read(target).meta.kept, ['space-old']);
  assert.deepEqual(read(target).meta.unbuilt, OLD.slice(1));
  const after = planned('--code', codeFile, '--write', target);
  assert.deepEqual([after.changed, after.removed, after.kept, after.unbuilt], [false, [], ['space-old'], OLD.slice(1)]);
  const gone = planned('--code', codeFile, '--write', target, '--remove', 'type:family/x');
  assert.deepEqual(gone.unbuilt, OLD.slice(2));
  assert.deepEqual(read(target).meta.unbuilt, OLD.slice(2));
  assert.equal('x' in read(target).type.families, false);
});

test('a file with only meta.kept: its names stay in kept, also with --keep-all', () => {
  const current = first().tokens;
  current.spacing.tokens.push({ name: 'space-old', value: '99px', usage: '' });
  current.meta.kept = ['space-old'];
  const r = planSync(code(), current, { synced: SYNCED, keepAll: true });
  assert.equal(r.changed, false);
  assert.deepEqual([r.removed, r.kept, r.unbuilt], [[], ['space-old'], []]);
  assert.deepEqual(r.tokens.meta.kept, ['space-old']);
  assert.equal('unbuilt' in r.tokens.meta, false);
});

test('unreadable: a name of meta.unbuilt is in no list of the output and stays in meta', () => {
  const current = first().tokens;
  current.color.tokens.push({ name: 'accent', value: '#f00', usage: '' });
  current.meta.unbuilt = ['accent'];
  const c = code();
  c.color.tokens[1].value = '#222222';
  const r = planWith([skip('accent', 'named colour `red` is not read')], current, c);
  assert.equal(r.changed, true);
  assert.deepEqual([r.removed, r.kept, r.unbuilt], [[], [], []]);
  assert.deepEqual(r.tokens.meta.unbuilt, ['accent']);
});

test('nothing dropped: unbuilt is empty and meta.unbuilt is not written, also with --keep-all', () => {
  const r = planSync(code(), first().tokens, { synced: SYNCED, keepAll: true });
  assert.equal(r.changed, false);
  assert.deepEqual(r.unbuilt, []);
  assert.equal('unbuilt' in r.tokens.meta, false);
  assert.deepEqual(first().unbuilt, []);
});

const skip = (name, reason, value = 'red', location = 'a.css:3') => ({ name, value, reason, location });
const planWith = (skipped, current, c = code()) => planSync({ tokens: c, skipped }, current, { synced: SYNCED });

test('unreadable: a token the code has and the reader did not read is in neither removed nor kept', () => {
  const current = first().tokens;
  current.color.tokens.push({ name: 'accent', value: '#f00', usage: '' });
  current.type.groups[0].styles.push({ name: 'small', fontSize: '12px' });
  current.spacing.tokens.push({ name: 'spacing-md', value: '8px', usage: '' });
  current.meta.kept = ['accent'];
  const r = planWith(
    [
      skip('accent', 'color-mix() is an expression, not a value; it is not read'),
      skip('font-size-small', 'fontSize `clamp(1px)` is not a length or a number'),
      skip('spacing.md', 'JS expression (Identifier), not a literal', null, 'theme.ts:4'),
      skip('unrelated', 'named colour `red` is not read'),
    ],
    current,
  );
  assert.deepEqual(r.unreadable.map((e) => e.name), ['accent', 'type:Text/small', 'spacing-md']);
  assert.deepEqual(r.unreadable[0], { name: 'accent', value: 'red', reason: 'color-mix() is an expression, not a value; it is not read', location: 'a.css:3' });
  assert.deepEqual([r.removed, r.kept], [[], []]);
});

test('unreadable: the value of one theme or one property, and not a value beside a read one', () => {
  const themed = code();
  themed.color.themes.push({ id: 'dark', name: 'Dark' });
  themed.color.tokens[1].value = { light: '#111111', dark: '#eeeeee' };
  const current = first(themed).tokens;
  const noDark = planWith([skip('ink', 'named colour `red` is not read')], current);
  assert.deepEqual(noDark.unreadable.map((e) => e.name), ['ink']);
  assert.deepEqual(noDark.tokens.color.tokens[1].value, { light: '#111111', dark: '#eeeeee' });

  const scoped = skip('ink', 'custom property under the component selector `.card`, not a theme');
  assert.deepEqual(planWith([scoped], current, themed).unreadable, []);
  assert.deepEqual(planWith([scoped], current).unreadable.map((e) => e.name), ['ink']);
  const spacing = skip('space-1', 'a spacing value in theme `dark`; only colours have themes');
  assert.deepEqual(planWith([spacing], current, themed).unreadable, []);
  const earlier = skip('ink', 'overridden by a later declaration of the same name in theme `light` (a.css:9)');
  assert.deepEqual(planWith([earlier], current, themed).unreadable, []);
  assert.deepEqual(planWith([skip('ink', 'named colour `red` is not read')], undefined).unreadable, []);
});

test('conflicts: a duplicate with another value, not one with the same', () => {
  const other = skip('ink', 'duplicate name `ink` in theme `light`; the first one is kept', '#222');
  const same = skip('ground', 'duplicate name `ground` in theme `light` (same value); the first one is kept', '#fff');
  const r = planWith([other, same], first().tokens);
  assert.deepEqual(r.conflicts, [other]);
  assert.deepEqual(r.unreadable, []);
  assert.deepEqual(planWith([other]).conflicts, [other]);
});

test('renamed: one with one of the same family and value; never a guess between two', () => {
  const current = first().tokens;
  current.spacing.tokens.push({ name: 'gap-old', value: '12px', usage: '' });
  current.color.tokens.push({ name: 'brand', value: '#AA0000', usage: '' });
  current.type.families.head = 'Barlow';
  current.type.groups[0].styles.push({ name: 'small', fontSize: '12px', usage: 'x' });
  const c = code();
  c.spacing.tokens.push({ name: 'space-3', value: '12px', usage: '' });
  c.color.tokens.push({ name: 'primary', value: '#aa0000', usage: '' });
  c.radius.tokens.push({ name: 'radius-9', value: '12px', usage: '' });
  c.type.families.title = 'Barlow';
  c.type.groups[0].styles.push({ name: 'sm', fontSize: '12px' });
  const r = planSync(c, current, { synced: SYNCED });
  assert.deepEqual(r.renamed, [
    { from: 'brand', to: 'primary', value: '#AA0000' },
    { from: 'gap-old', to: 'space-3', value: '12px' },
    { from: 'type:family/head', to: 'type:family/title', value: 'Barlow' },
    { from: 'type:Text/small', to: 'type:Text/sm', value: { fontSize: '12px' } },
  ]);
  const two = c;
  two.spacing.tokens.push({ name: 'space-4', value: '12px', usage: '' });
  current.color.tokens.push({ name: 'brand-2', value: '#aa0000', usage: '' });
  assert.deepEqual(planSync(two, current, { synced: SYNCED }).renamed.map((x) => x.from), ['type:family/head', 'type:Text/small']);
});

test('previousSource is the meta.source of the current file', () => {
  const current = first().tokens;
  current.meta.source = 'design';
  assert.equal(planSync(code(), current, { synced: SYNCED }).previousSource, 'design');
  delete current.meta;
  assert.equal(planSync(code(), current, { synced: SYNCED }).previousSource, null);
});
