import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { missingLines } from '../plugins/playstyle/scripts/keeps-lines.js';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const script = resolve(root, 'plugins/playstyle/scripts/keeps-lines.js');

const before = ['# Design', '', '## Type', '', '- Titles: Barlow', '- Text: Barlow', ''].join('\n');

test('appended sections pass', () => {
  const after = `${before}\n## Audience\n\nNeighbours, on a phone.\n`;
  assert.deepEqual(missingLines(before, after), []);
});

test('a missing section can also be added in the middle', () => {
  const after = before.replace('## Type', '## Colours\n\n- Green\n\n## Type');
  assert.deepEqual(missingLines(before, after), []);
});

test('a deleted line fails', () => {
  const after = before.replace('- Text: Barlow\n', '');
  assert.deepEqual(missingLines(before, after), ['- Text: Barlow']);
});

test('an edited line fails', () => {
  const after = before.replace('- Titles: Barlow', '- Titles: Barlow Condensed');
  assert.deepEqual(missingLines(before, after), ['- Titles: Barlow']);
});

test('a whitespace change fails', () => {
  const after = before.replace('- Text: Barlow', '- Text:  Barlow');
  assert.deepEqual(missingLines(before, after), ['- Text: Barlow']);
});

test('reordered lines fail', () => {
  const after = ['# Design', '## Type', '- Text: Barlow', '- Titles: Barlow'].join('\n');
  assert.deepEqual(missingLines(before, after), ['- Text: Barlow']);
});

test('blank lines are ignored', () => {
  const after = before.replace(/\n\n/g, '\n').replace(/\n$/, '\n\n\n');
  assert.deepEqual(missingLines(before, after), []);
  assert.deepEqual(missingLines('a\n\n\nb\n', 'a\nb\n'), []);
});

test('a repeated line must appear as many times as before', () => {
  assert.deepEqual(missingLines('a\nb\na\n', 'a\nb\n'), ['a']);
  assert.deepEqual(missingLines('a\nb\na\n', 'a\nb\nx\na\n'), []);
});

const run = (beforeText, afterText) => {
  const dir = mkdtempSync(join(tmpdir(), 'keeps-lines-'));
  const a = join(dir, 'before.md');
  const b = join(dir, 'after.md');
  writeFileSync(a, beforeText);
  writeFileSync(b, afterText);
  return spawnSync(process.execPath, [script, a, b], { encoding: 'utf8' });
};

test('the CLI exits 0 when nothing is missing', () => {
  const result = run(before, `${before}\n## Audience\n`);
  assert.equal(result.status, 0);
  assert.equal(result.stdout, '');
});

test('the CLI exits 1 and prints each missing line', () => {
  const result = run(before, before.replace('- Text: Barlow\n', '').replace('## Type\n', ''));
  assert.equal(result.status, 1);
  assert.deepEqual(result.stdout.trim().split('\n'), ['## Type', '- Text: Barlow']);
});

test('the CLI exits 2 on bad arguments', () => {
  const result = spawnSync(process.execPath, [script], { encoding: 'utf8' });
  assert.equal(result.status, 2);
});

test('the init skill has frontmatter with name init and a description', () => {
  const text = readFileSync(resolve(root, 'plugins/playstyle/skills/init/SKILL.md'), 'utf8');
  const match = text.match(/^---\n([\s\S]*?)\n---\n/);
  assert.ok(match, 'SKILL.md starts with frontmatter');
  const fields = Object.fromEntries(
    match[1].split('\n').map((line) => {
      const i = line.indexOf(':');
      return [line.slice(0, i).trim(), line.slice(i + 1).trim()];
    }),
  );
  assert.equal(fields.name, 'init');
  assert.ok(fields.description && fields.description.length > 0, 'description is not empty');
});
