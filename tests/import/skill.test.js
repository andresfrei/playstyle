import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { openFolder, readGroups } from '../../plugins/playstyle/design/read.js';

const plugin = resolve(dirname(fileURLToPath(import.meta.url)), '../../plugins/playstyle');
const read = (path) => readFileSync(join(plugin, path), 'utf8');
const skill = read('skills/import/SKILL.md');
const mock = read('skills/mock/SKILL.md');
const scripts = join(plugin, 'scripts');

test('the skill has its name and a description of at most 1024 characters', () => {
  const description = /^---\nname: import\ndescription: (.*)\n---\n/.exec(skill)?.[1];
  assert.ok(description, 'no name and one-line description in the frontmatter');
  assert.ok(description.length <= 1024, `${description.length} characters`);
  // An unquoted YAML value ends at ": ", so the frontmatter would not parse.
  assert.ok(!description.includes(': '));
});

const usageOf = (name) =>
  /^const USAGE =\s*([\s\S]*?);$/m.exec(readFileSync(join(scripts, name), 'utf8'))[1];
const flagsIn = (text) => text.match(/(?<![\w(-])--[a-z][a-z-]*/g) ?? [];

test('every script the skill runs exists, and takes the flags it is given', () => {
  const commands = skill.split('\n').filter((line) => line.includes('node "'));
  const names = commands.map((line) => {
    const name = /node "\$\{CLAUDE_PLUGIN_ROOT\}\/scripts\/([\w-]+\.js)"/.exec(line)?.[1];
    assert.ok(name && existsSync(join(scripts, name)), line);
    for (const flag of flagsIn(line)) assert.ok(usageOf(name).includes(flag), `${name} does not take ${flag}`);
    return name;
  });
  assert.deepEqual(names, ['save-artboard.js', 'check-artboard.js', 'design-page.js', 'serve-design.js']);
  // A script named inside a sentence, with its flags.
  const inline = [...skill.matchAll(/`\$\{CLAUDE_PLUGIN_ROOT\}\/scripts\/([\w-]+\.js) ([^`]*)`/g)];
  assert.deepEqual(inline.map(([, name]) => name), ['render-file.js']);
  for (const [, name, args] of inline) {
    for (const flag of flagsIn(args)) assert.ok(usageOf(name).includes(flag), `${name} does not take ${flag}`);
  }
  // Any other flag named in the text is the save script's.
  for (const flag of flagsIn(skill)) {
    assert.ok([...names, 'render-file.js'].some((name) => usageOf(name).includes(flag)), `no script takes ${flag}`);
  }
});

test('every step of another skill that it points to exists', () => {
  const steps = [...skill.matchAll(/step (\d+) of (?:`mock`'s `SKILL\.md`|`\$\{CLAUDE_PLUGIN_ROOT\}\/skills\/mock\/SKILL\.md`|`mock`)/g)]
    .map((found) => Number(found[1]));
  assert.deepEqual([...new Set(steps)].sort(), [3, 6, 7, 9]);
  for (const [step, heading] of [
    [3, 'Find its drawing'],
    [6, 'Open the draft'],
    [7, 'Settle what the screen shows'],
    [9, 'Record the decisions'],
  ]) {
    assert.ok(mock.includes(`\n${step}. **${heading}`), `step ${step} of mock is not "${heading}"`);
  }
});

test('the skill names no tool that writes to claude.ai', () => {
  assert.doesNotMatch(skill, /publish_files|edit_version|create_from_type|delete_artifact|upload_asset/);
});

const template = /```markdown\n([\s\S]*?)```/.exec(skill)[1].replace(/^ {3}/gm, '');

test('the README template has the parts of the one of mock', () => {
  const step = mock.slice(mock.indexOf('6. **Open the draft.**'), mock.indexOf('7. **Settle'));
  const headings = (text) => text.match(/## .+/g);
  assert.deepEqual(headings(template), headings(/```markdown\n([\s\S]*?)```/.exec(step)[1]));
});

test('the README template gives the page its title and draft status', () => {
  const root = mkdtempSync(join(tmpdir(), 'playstyle-import-'));
  try {
    const screen = join(root, 'screens/my-booking');
    mkdirSync(screen, { recursive: true });
    writeFileSync(join(screen, 'README.md'), template.replace('<Screen title>', 'My booking'));
    writeFileSync(join(screen, 'default.html'), '<title>Default</title>');
    const [folder] = readGroups(openFolder(root)).find((group) => group.kind === 'screens').folders;
    assert.equal(folder.title, 'My booking');
    assert.equal(folder.status, 'Draft');
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('mock keeps an imported draft in the copy it compares with', () => {
  assert.ok(skill.includes('\n   Imported from: '));
  assert.match(mock, /^5\. \*\*Keep a copy\*\*.*`Imported from:`/m);
});
