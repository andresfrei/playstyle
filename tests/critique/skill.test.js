import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const plugin = resolve(dirname(fileURLToPath(import.meta.url)), '../../plugins/playstyle');
const read = (path) => readFileSync(join(plugin, path), 'utf8');
const skill = read('skills/critique/SKILL.md');
const agent = read('agents/critic.md');
const mock = read('skills/mock/SKILL.md');
const scripts = join(plugin, 'scripts');

test('the skill has its name and a description of at most 1024 characters', () => {
  const description = /^---\nname: critique\ndescription: (.*)\n---\n/.exec(skill)?.[1];
  assert.ok(description, 'no name and one-line description in the frontmatter');
  assert.ok(description.length <= 1024, `${description.length} characters`);
  // An unquoted YAML value ends at ": ", so the frontmatter would not parse.
  assert.ok(!description.includes(': '));
});

test('the critic can only read', () => {
  assert.match(agent, /^---\n[\s\S]*?^tools: Read, Glob, Grep$[\s\S]*?^---$/m);
});

test('neither the skill nor the agent names a claude-artifacts tool or the runtime of a canvas', () => {
  const gone = /publish_files|create_from_type|read_artifact|upload_asset|read_asset|list_files|read_file|get_artifact|mcp__|claude-artifacts|canvas\.json|dc-runtime|render-artboards\.js/;
  assert.doesNotMatch(skill, gone);
  assert.doesNotMatch(agent, gone);
});

const usageOf = (name) => /^const USAGE =\s*([\s\S]*?);$/m.exec(readFileSync(join(scripts, name), 'utf8'))[1];

test('every script the skill runs exists, and takes the flags it is given', () => {
  const commands = skill.split('\n').filter((line) => line.includes('node "'));
  assert.ok(commands.length > 0);
  for (const line of commands) {
    const name = /node "\$\{CLAUDE_PLUGIN_ROOT\}\/scripts\/([\w-]+\.js)"/.exec(line)?.[1];
    assert.ok(name && existsSync(join(scripts, name)), line);
    for (const flag of line.match(/(?<![\w(-])--[a-z][a-z-]*/g) ?? []) {
      assert.ok(usageOf(name).includes(flag), `${name} does not take ${flag}`);
    }
  }
});

test('the parts of a README that the skill and the agent read are in the template of mock', () => {
  const step = mock.slice(mock.indexOf('6. **Open the draft.**'), mock.indexOf('7. **Settle'));
  const template = /```markdown\n([\s\S]*?)```/.exec(step)[1];
  for (const [text, label] of [
    [skill, 'Route:'],
    [skill, 'Mode:'],
    [agent, '## States not drawn'],
  ]) {
    assert.ok(text.includes(`\`${label}\``), `${label} is not named`);
    assert.ok(template.includes(label), `${label} is not in the template of mock`);
  }
});

test('the critic names the critic rules of rules.json, those of a landing apart', () => {
  const rules = JSON.parse(read('rules/rules.json')).filter((r) => r.checks.includes('critic'));
  const idsIn = (text) => [...text.matchAll(/`((?:floor|reflex|finish)\/[a-z0-9-]+)`/g)].map((m) => m[1]).sort();
  const step = agent.slice(agent.indexOf('\n2. Read `rules.json`'), agent.indexOf('\n3. Judge beyond'));
  const [, always, landing] = /Always: (.*?) On a Landing also: (.*?) Judge each/.exec(step) ?? [];
  assert.ok(always && landing, 'the two lists are not there');
  const idsWhere = (test) => rules.filter(test).map((r) => r.id).sort();
  assert.deepEqual(idsIn(always), idsWhere((r) => !r.modes));
  assert.deepEqual(idsIn(landing), idsWhere((r) => r.modes?.includes('landing')));
});

test('the critic names the critic rules of a piece, and leaves out what rules.json excepts', () => {
  const rules = JSON.parse(read('rules/rules.json')).filter((r) => r.checks.includes('critic'));
  const listed = /On a Piece the critic rules are these: (.*?) There:/.exec(agent)?.[1];
  assert.ok(listed, 'the list of a piece is not there');
  const named = [...listed.matchAll(/`((?:floor|reflex|finish)\/[a-z0-9-]+)`/g)].map((m) => m[1]).sort();
  const holds = (r) => (r.modes ? r.modes.includes('piece') : !r.except?.includes('piece'));
  assert.deepEqual(named, rules.filter(holds).map((r) => r.id).sort());
  assert.ok(agent.includes('one with `except` that does list it'));
});

test('the skill looks for a drawing of a landing too, and renders it at three widths', () => {
  assert.match(skill, /docs\/playbook\/design\/screens\/\*\/README\.md/);
  assert.match(skill, /docs\/playbook\/design\/pages\/\*\/README\.md/);
  assert.match(skill, /1280, 820 and 390/);
  assert.match(skill, /docs\/playbook\/design\/pages\/<page>\/<state>\.html/);
  assert.ok(skill.includes('`## Pictures to provide`'));
});

test('the skill finds a drawn piece, and gives the critic its seen and quarter pictures', () => {
  assert.match(/^description: (.*)$/m.exec(skill)[1], /graphic piece \(a post, a poster\)/);
  assert.match(skill, /`docs\/playbook\/design\/pieces\/\*\/README\.md`/);
  assert.match(skill, /scripts\/render-piece\.js" --out <scratch>\/shots docs\/playbook\/design\/pieces\/<piece>\/<format>\.html/);
  for (const text of [skill, agent]) {
    for (const name of ['<format>-seen.png', '<format>-quarter.png', '<format>.png']) {
      assert.ok(text.includes(`\`${name}\``), `${name} is not named`);
    }
  }
  // The headings of the README of a piece, as `mock` writes them.
  for (const heading of ['## Formats', '## Where each fact comes from', '## Pictures to provide']) {
    assert.ok(skill.includes(`\`${heading}\``), `the skill does not name ${heading}`);
  }
  assert.ok(agent.includes('`## Where each fact comes from`'));
});

test('step 3, which compare and audit point to, is the one that finds the code', () => {
  assert.match(skill, /^3\. \*\*Find the code\.\*\*/m);
  assert.match(skill, /^4\. \*\*Take the screenshots\*\*/m);
});
