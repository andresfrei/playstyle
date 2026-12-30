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

const skill = read('skills/compare/SKILL.md');
const comparer = read('agents/comparer.md');

test('the description fits 1024 characters', () => {
  const description = /^description: (.*)$/m.exec(front('skills/compare/SKILL.md'))[1];
  assert.ok(description.length <= 1024, `${description.length} characters`);
});

test('every script the skill runs exists, and takes the flags it is given', () => {
  const commands = skill.split('\n').filter((line) => line.includes('node "'));
  assert.ok(commands.length > 0);
  for (const line of commands) {
    const name = /\/scripts\/([\w-]+\.js)/.exec(line)[1];
    const usage = /^const USAGE =\s*([\s\S]*?);$/m.exec(read(`scripts/${name}`))[1];
    for (const flag of line.match(/(?<![\w(-])--[a-z][a-z-]*/g) ?? []) {
      assert.ok(usage.includes(flag), `${name} does not take ${flag}`);
    }
  }
});

test('the skill and the agent name what a landing adds to a README', () => {
  for (const text of [skill, comparer]) {
    for (const heading of ['## Pictures to provide', '## When the link is shared']) {
      assert.ok(text.includes(`\`${heading}\``), `${heading} is not named`);
    }
  }
});

test('the skill and the agent look in every place of an approved drawing', () => {
  for (const text of [skill, comparer]) {
    assert.match(text, /docs\/playbook\/design\/screens\//);
    assert.match(text, /docs\/playbook\/design\/pages\//);
    assert.match(text, /docs\/playbook\/design\/pieces\//);
    assert.match(text, /docs\/playbook\/works\/(\*|<work>)\/mocks\//);
  }
});

test('the skill and the agent name what they read of a piece, and its description names it', () => {
  for (const text of [skill, comparer]) {
    assert.ok(text.includes('`## Published beside it`'));
    for (const label of ['Description', 'Text', '`piece.css`', '`og:image:alt`']) {
      assert.ok(text.includes(label), `${label} is not named`);
    }
  }
  assert.ok(skill.includes('`## Formats`'));
  assert.ok(skill.includes('Picture column'));
  assert.match(front('skills/compare/SKILL.md'), /^description: .*docs\/playbook\/design\/pieces\//m);
  assert.match(skill, /`docs\/playbook\/design\/pieces\/\*\/README\.md`/);
  assert.match(skill, /scripts\/render-piece\.js" --out <scratch>\/now <folder>\/<format>\.html/);
});

test('neither names a claude-artifacts tool', () => {
  const tools = /publish_files|create_from_type|upload_asset|describe_type|list_types|list_files|read_file|get_artifact|copy_file|mcp__|claude-artifacts/;
  for (const text of [skill, comparer]) assert.doesNotMatch(text, tools);
});

test('what the skill reads of an approval is what approve.md writes', () => {
  const approve = read('skills/mock/references/approve.md');
  const written = [
    'Status: Approved (',
    'Approved before:',
    'Replaced by',
    'not approved',
    'Drawn, but not to be built:',
    'Drawn, but still to define',
    '## States',
    'Picture',
    'Size',
    'Where each value and action comes from',
    'Note',
    'Asked for and not drawn',
    'States not drawn',
    '<state>-<theme>.png',
  ];
  for (const label of written) {
    assert.ok(skill.includes(label), `the skill does not name ${label}`);
    assert.ok(approve.includes(label), `approve.md does not write ${label}`);
  }
  const headings = new Set([...approve.matchAll(/^## (.+)$/gm)].map((found) => found[1]));
  const pointers = [...skill.matchAll(/"(When [^"]+)"/g)];
  assert.ok(pointers.length > 0);
  for (const [, name] of pointers) assert.ok(headings.has(name), `no heading ${name}`);
});

test('capture.js accepts every option the compare command uses', () => {
  const command = /^\s*node "\$\{CLAUDE_PLUGIN_ROOT\}\/scripts\/capture\.js" (.+)$/m.exec(read('skills/compare/SKILL.md'))[1];
  const values = { '<scratch>/shots': 'shots', '<w>': '1440', '<h>': '900', '<s>': 'dark', '<url>': 'http://localhost:3000/' };
  const argv = command.split(' ').map((word) => values[word] ?? word);
  const options = parseArgs(argv);
  assert.deepEqual([options.widths, options.height, options.scheme], [[1440], 900, 'dark']);
});
