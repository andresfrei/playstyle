import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { parseArgs } from '../../plugins/playstyle/scripts/capture.js';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const read = (path) => readFileSync(resolve(root, 'plugins/playstyle', path), 'utf8');
const front = (path) => /^---\n([\s\S]*?)\n---/.exec(read(path))[1];

test('the comparer agent can only read', () => {
  const head = front('agents/comparer.md');
  assert.match(head, /^name: comparer$/m);
  assert.match(head, /^description: .+/m);
  assert.equal(/^tools:\s*(.+)$/m.exec(head)[1].split(',').map((s) => s.trim()).join(','), 'Read,Glob,Grep');
});

test('the compare skill has a name and a description', () => {
  const head = front('skills/compare/SKILL.md');
  assert.match(head, /^name: compare$/m);
  assert.match(head, /^description: .{40,}/m);
});

test('the skill that mock offers for CLAUDE.md exists', () => {
  const offered = /`\/playstyle:(compare)`/.exec(read('skills/mock/references/approve.md'));
  assert.ok(offered);
  assert.ok(existsSync(resolve(root, `plugins/playstyle/skills/${offered[1]}/SKILL.md`)));
});

test('capture.js accepts every option the compare command uses', () => {
  const command = /^\s*node "\$\{CLAUDE_PLUGIN_ROOT\}\/scripts\/capture\.js" (.+)$/m.exec(read('skills/compare/SKILL.md'))[1];
  const values = { '<scratch>/shots': 'shots', '<w>': '1440', '<h>': '900', '<s>': 'dark', '<url>': 'http://localhost:3000/' };
  const argv = command.split(' ').map((word) => values[word] ?? word);
  const options = parseArgs(argv);
  assert.deepEqual([options.widths, options.height, options.scheme], [[1440], 900, 'dark']);
});
