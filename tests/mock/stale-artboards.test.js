import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { staleArtboards } from '../../plugins/playstyle/mock/stale.js';
import { project } from '../static/temp-project.js';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const script = join(root, 'plugins/playstyle/scripts/stale-artboards.js');
const fixtures = join(root, 'tests/fixtures/mock/stale');
const installed = join(fixtures, 'installed.json');
const current = join(fixtures, 'current.json');
const old = join(fixtures, 'old.dc.html');
const fresh = join(fixtures, 'fresh.dc.html');
const read = (file) => JSON.parse(readFileSync(file, 'utf8'));

const run = (...args) => {
  const r = spawnSync(process.execPath, [script, ...args], { encoding: 'utf8' });
  return { status: r.status, json: r.stdout ? JSON.parse(r.stdout) : null };
};
const both = ['--installed', installed, '--current', current];

// One artboard against two systems written for the test.
function stale(t, body, { before = read(installed), after = read(current) } = {}) {
  const dir = project(t, { 'a.dc.html': `<x-dc>\n${body}\n</x-dc>\n`, 'old.json': before, 'new.json': after });
  return staleArtboards({ installed: join(dir, 'old.json'), current: join(dir, 'new.json'), files: [join(dir, 'a.dc.html')] });
}
const values = (result) => result.artboards.flatMap((a) => a.values);
const listed = (result) => values(result).map((v) => `${v.kind} ${v.value} x${v.count} ${v.tokens.join(',')} -> ${v.now.join(',')}`);

const all = () => staleArtboards({ installed, current, files: [old, fresh] });

test('only the artboard with old values is listed, grouped by value', () => {
  const result = all();
  assert.deepEqual(result.summary, { files: 2, stale: 1, errors: [] });
  assert.equal(result.artboards[0].file, old);
  assert.deepEqual(listed(result).sort(), [
    'color #005c3b x3 brand -> #0a7a52',
    'color #eeeeee x1 ink (dark) -> #dddddd',
    'color var(--veil) x1 veil -> ',
    'font-family inter x1 text -> Roboto, sans-serif',
    'font-size 16px x1 body -> 17px',
    'radius 8px x1 radius-md -> 10px',
    'shadow 0 2px 8px rgba(0,0,0,0.1) x1 sm -> 0 4px 8px rgba(0,0,0,0.1)',
    'spacing 12px x3 space-3 -> 14px',
    'spacing 20px x1 space-5 -> ',
    'spacing var(--space-5) x1 space-5 -> ',
  ]);
  assert.deepEqual(values(result).find((v) => v.value === '#005c3b').lines, [2, 7]);
  assert.deepEqual(values(result).find((v) => v.value === 'var(--veil)').now, [null]);
});

test('the tokens: changed, removed, added and reused; a usage note or a way of writing is no change', () => {
  const { tokens } = all();
  const names = (list) => list.map((t) => (t.theme ? `${t.name} ${t.theme}` : t.name)).sort();
  assert.deepEqual(names(tokens.changed), ['accent', 'body', 'brand', 'ink dark', 'radius-md', 'sm', 'space-3', 'text']);
  assert.deepEqual(tokens.changed.find((c) => c.name === 'ink'), { kind: 'color', name: 'ink', theme: 'dark', from: '#eeeeee', to: '#dddddd' });
  assert.deepEqual(names(tokens.removed), ['space-5', 'veil']);
  assert.deepEqual(names(tokens.added), ['link']);
  assert.deepEqual(tokens.reused, [{ kind: 'color', name: 'accent', value: '#ff0000', by: ['alert'] }]);
});

test('a reused value is not stale; neither is a value of no system', () => {
  const result = staleArtboards({ installed, current, files: [fresh] });
  assert.deepEqual(result.artboards, []);
  assert.equal(result.notChecked[0].count, 1);
});

test('the same tokens twice: nothing is stale and nothing differs', () => {
  const result = staleArtboards({ installed, current: installed, files: [old] });
  assert.deepEqual(result.tokens, { changed: [], removed: [], added: [], reused: [] });
  assert.deepEqual(result.artboards, []);
});

test('what only notChecked holds: paint, calc(), var(), a paint of a removed token', (t) => {
  const result = stale(t, '<p style="padding: calc(100% - 12px); margin: var(--nope) var(--space-5)">x</p><svg><rect stroke="#005c3b" fill="var(--veil)"/></svg>');
  assert.deepEqual(listed(result).sort(), [
    'color #005c3b x1 brand -> #0a7a52',
    'color var(--veil) x1 veil -> ',
    'spacing 12px x1 space-3 -> 14px',
    'spacing var(--space-5) x1 space-5 -> ',
  ]);
  assert.equal(result.notChecked[0].count, 1); // var(--nope)
  const same = stale(t, '<p style="padding: calc(100% - 4px); margin: var(--nope)">x</p><svg><rect stroke="#999"/></svg>');
  assert.deepEqual(same.artboards, []);
  assert.equal(same.notChecked[0].count, 2);
});

test('the script: a number, a colour in a string and a data-props option', (t) => {
  const result = stale(t, `<script type="text/x-dc" data-dc-script data-props='{"tone":{"editor":"color","default":"#005c3b"}}'>
const a = { gap: 12, color: '#005c3b' };
</script>`);
  assert.deepEqual(listed(result).sort(), ['color #005c3b x2 brand -> #0a7a52', 'spacing 12px x1 space-3 -> 14px']);
});

test('a line with no blur: its old colour is listed, and a note says what is not', (t) => {
  const ring = (value) => ({ ...read(installed), shadow: { tokens: [{ name: 'ring', value }] } });
  const result = stale(t, '<p style="box-shadow: 0 0 0 2px #123456">x</p>', { before: ring('0 0 0 2px #123456'), after: ring('0 0 0 2px #654321') });
  assert.deepEqual(listed(result), ['shadow 0 0 0 2px #123456 x1 ring -> 0 0 0 2px #654321']);
  assert.ok(result.notes.some((n) => /`ring`.*no blur/.test(n)));
});

for (const which of ['installed', 'current']) {
  test(`a kind missing from the ${which} tokens is not compared, and a note says so`, (t) => {
    const lacking = read(which === 'installed' ? installed : current);
    delete lacking.spacing;
    const result = stale(t, '<p style="padding: 12px; margin: 9px; gap: var(--space-5); color: #005c3b">x</p>', which === 'installed' ? { before: lacking } : { after: lacking });
    assert.deepEqual(values(result).map((v) => v.kind), ['color']);
    assert.ok(result.notes.includes(`no spacing scale in the ${which} tokens: spacing is not compared`));
    assert.ok(![...result.tokens.added, ...result.tokens.removed].some((token) => token.kind === 'spacing'));
  });
}

test('CLI: a stale artboard exits 1, a clean one 0', () => {
  const found = run(...both, old);
  assert.equal(found.status, 1);
  assert.deepEqual(Object.keys(found.json), ['tokens', 'artboards', 'notChecked', 'notes', 'summary']);
  assert.deepEqual(Object.keys(found.json.artboards[0].values[0]), ['kind', 'value', 'tokens', 'now', 'count', 'lines']);
  assert.equal(run(...both, fresh).status, 0);
});

test('CLI: with no artboard, 1 when a value changed or was removed and 0 when not', (t) => {
  const changed = run(...both);
  assert.equal(changed.status, 1);
  assert.equal(changed.json.summary.files, 0);
  assert.ok(changed.json.tokens.changed.length > 0);
  const added = read(installed);
  added.spacing.tokens.push({ name: 'space-9', value: '36px' });
  const dir = project(t, { 'added.json': added });
  assert.equal(run('--installed', installed, '--current', join(dir, 'added.json')).status, 0);
});

test('CLI: usage, a missing file and bad tokens exit 2', (t) => {
  assert.equal(run('--installed', installed).status, 2);
  assert.equal(run('--current', current, old).status, 2);
  const missing = run(...both, old, join(fixtures, 'nope.dc.html'));
  assert.equal(missing.status, 2);
  assert.equal(missing.json.artboards.length, 1);
  assert.ok(missing.json.summary.errors[0].fatal);
  const dir = project(t, { 'bad.json': '{' });
  const bad = run('--installed', join(dir, 'bad.json'), '--current', current);
  assert.equal(bad.status, 2);
  assert.match(bad.json.summary.errors[0].message, /tokens cannot be read/);
});

test('an old value written in a given sheet is listed under the sheet, a length at its use', (t) => {
  const dir = project(t, {
    'theme.css': ':root { --c: #005c3b; --gap: 12px }\n.a { margin: 12px }',
    'a.dc.html': '<x-dc>\n<link rel="stylesheet" href="theme.css"><p style="color: var(--c); gap: var(--gap)">x</p>\n</x-dc>\n',
  });
  const files = ['theme.css', 'a.dc.html'].map((f) => join(dir, f));
  const result = staleArtboards({ installed, current, files });
  assert.deepEqual(result.artboards.map((a) => [a.file, a.values.map((v) => v.value).sort()]), [
    [files[0], ['#005c3b', '12px']],
    [files[1], ['12px']],
  ]);
  assert.deepEqual(result.notChecked, []);
});
