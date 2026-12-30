import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { openFolder, readGroups } from '../../plugins/playstyle/design/read.js';

const plugin = resolve(dirname(fileURLToPath(import.meta.url)), '../../plugins/playstyle');
const read = (path) => readFileSync(join(plugin, path), 'utf8');
const skill = read('skills/mock/SKILL.md');
const approve = read('skills/mock/references/approve.md');
const identity = read('skills/mock/references/identity.md');
const landing = read('skills/mock/references/landing.md');
const all = [
  skill,
  approve,
  identity,
  landing,
  read('skills/mock/references/components.md'),
  read('skills/mock/references/screen-example.md'),
];
const scripts = join(plugin, 'scripts');

test('the description fits 1024 characters', () => {
  const description = /^---\nname: mock\ndescription: (.*)\n---\n/.exec(skill)?.[1];
  assert.ok(description, 'no name and one-line description in the frontmatter');
  assert.ok(description.length <= 1024, `${description.length} characters`);
});

test('the skill names no claude-artifacts tool and no file of the canvas', () => {
  const gone = /publish_files|create_from_type|upload_asset|describe_type|list_types|list_files|read_file|get_artifact|copy_file|mcp__|claude-artifacts|canvas\.json|dc-runtime|\.dc\.html|render-artboards\.js/;
  for (const text of all) assert.doesNotMatch(text, gone);
});

const usageOf = (name) => /^const USAGE =\s*([\s\S]*?);$/m.exec(readFileSync(join(scripts, name), 'utf8'))[1];
const flagsIn = (text) => text.match(/(?<![\w(-])--[a-z][a-z-]*/g) ?? [];

test('every script the skill runs exists, and takes the flags it is given', () => {
  const commands = all
    .flatMap((text) => text.split('\n'))
    .filter((line) => /(<plugin>|\$\{CLAUDE_PLUGIN_ROOT\})\/scripts\//.test(line) && line.includes('node "'));
  assert.ok(commands.length > 0);
  for (const line of commands) {
    const name = /\/scripts\/([\w-]+\.js)/.exec(line)[1];
    assert.ok(existsSync(join(scripts, name)), name);
    for (const flag of flagsIn(line)) assert.ok(usageOf(name).includes(flag), `${name} does not take ${flag}`);
  }
});

test('every reference file the skill sends to exists', () => {
  const named = [...skill.matchAll(/\$\{CLAUDE_PLUGIN_ROOT\}\/(skills\/[\w./-]+\.md)/g)].map((found) => found[1]);
  assert.ok(named.includes('skills/mock/references/identity.md'));
  assert.ok(named.includes('skills/mock/references/landing.md'));
  for (const path of named) assert.ok(existsSync(join(plugin, path)), path);
});

test('the example logo is a file that stands alone', () => {
  const svg = /^```svg\n([\s\S]*?)^```$/m.exec(identity)[1];
  assert.match(svg, /^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg" viewBox="[\d. -]+"/);
  assert.match(svg, /<title>[^<]+<\/title>/);
  assert.doesNotMatch(svg, /var\(|<script|\son[a-z]+=|href=|url\(|<use|<image/i);
});

test('the headings of approve.md that other files point to exist', () => {
  const headings = new Set([...approve.matchAll(/^## (.+)$/gm)].map((found) => found[1]));
  const pointers = [skill, read('skills/mock/references/components.md'), read('skills/sync/SKILL.md'), approve];
  for (const text of pointers) {
    assert.ok(text.includes('"When a shared sheet changes an approved screen"'));
    for (const [, name] of text.matchAll(/"(When [^"]+)"/g)) assert.ok(headings.has(name), `no heading ${name}`);
  }
});

test('the README template of an approval gives the page its status and picture', () => {
  const template = /^```markdown\n([\s\S]*?)^```$/m.exec(approve)[1]
    .replaceAll('<decision id>', 'first-version-18')
    .replaceAll('<Screen title>', 'My booking');
  const root = mkdtempSync(join(tmpdir(), 'playstyle-approve-'));
  try {
    const screen = join(root, 'screens/my-booking');
    mkdirSync(screen, { recursive: true });
    writeFileSync(join(screen, 'README.md'), template);
    writeFileSync(join(screen, 'default.html'), '<title>Default</title>');
    writeFileSync(join(screen, 'default-light.png'), '');
    const [folder] = readGroups(openFolder(root)).find((group) => group.kind === 'screens').folders;
    assert.equal(folder.title, 'My booking');
    assert.equal(folder.status, 'Approved (first-version-18)');
    assert.deepEqual(folder.pictures.map((picture) => picture.name), ['default-light.png']);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

const blockOf = (text, kind) => new RegExp(`^\`\`\`${kind}\\n([\\s\\S]*?)^\`\`\`$`, 'm').exec(text)[1];

test('the rules landing.md names exist, and the critic ones are those of a landing', () => {
  const rules = JSON.parse(read('rules/rules.json'));
  const byId = new Map(rules.map((rule) => [rule.id, rule]));
  const named = new Set(landing.match(/\b(?:floor|reflex|finish)\/[a-z0-9-]+/g));
  for (const id of named) assert.ok(byId.has(id), `no rule ${id}`);
  const critic = (rule) => rule.checks.includes('critic');
  assert.deepEqual(
    [...named].filter((id) => critic(byId.get(id))).sort(),
    rules.filter((rule) => rule.modes?.includes('landing') && critic(rule)).map((rule) => rule.id).sort(),
  );
});

test('the README template of a landing gives the page its title and status', () => {
  const template = blockOf(landing, 'markdown').replaceAll('<Page title>', 'Home');
  const root = mkdtempSync(join(tmpdir(), 'playstyle-landing-'));
  try {
    const page = join(root, 'pages/home');
    mkdirSync(page, { recursive: true });
    writeFileSync(join(page, 'README.md'), template);
    writeFileSync(join(page, 'default.html'), '<title>Default</title>');
    const [folder] = readGroups(openFolder(root)).find((group) => group.kind === 'pages').folders;
    assert.equal(folder.title, 'Home');
    assert.equal(folder.status, 'Draft');
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('the example landing has one h1 and uses the classes its CSS defines', () => {
  const html = blockOf(landing, 'html');
  const defined = new Set([...blockOf(landing, 'css').matchAll(/\.([a-z][\w-]*)/g)].map((found) => found[1]));
  defined.add('button');
  const used = [...html.matchAll(/class="([^"]*)"/g)].flatMap((found) => found[1].split(/\s+/));
  assert.ok(used.length > 0);
  for (const name of used) assert.ok(defined.has(name), `no style for .${name}`);
  assert.equal(html.match(/<h1\b/g).length, 1);
});
