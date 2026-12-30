import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const plugin = resolve(dirname(fileURLToPath(import.meta.url)), '../../plugins/playstyle');
const skill = readFileSync(join(plugin, 'skills/sync/SKILL.md'), 'utf8');
const scripts = join(plugin, 'scripts');

test('the description fits 1024 characters', () => {
  const description = /^---\nname: sync\ndescription: (.*)\n---\n/.exec(skill)?.[1];
  assert.ok(description, 'no name and one-line description in the frontmatter');
  assert.ok(description.length <= 1024, `${description.length} characters`);
  assert.match(description, /publishes nothing/);
});

test('the skill names no claude-artifacts tool', () => {
  const tools = /publish_files|create_from_type|upload_asset|describe_type|list_types|list_files|read_file|get_artifact|copy_file|mcp__|claude-artifacts/;
  assert.doesNotMatch(skill, tools);
});

test('the copy is kept for an approved drawing of any of the three folders', () => {
  const step = skill.slice(skill.indexOf('3. **Keep copies.**'), skill.indexOf('4. **Plan and write'));
  for (const folder of ['screens', 'pages', 'pieces']) {
    assert.ok(step.includes(`\`docs/playbook/design/${folder}/*/\``), `${folder} is not named`);
  }
});

test('what names the drawings includes the pieces', () => {
  const step = (from, to) => skill.slice(skill.indexOf(from), skill.indexOf(to));
  assert.ok(step('4. **Plan and write', '5. **Bring the files').includes('`piece.css`'));
  const page = step('8. **Write the page.**', '9. **Report**');
  assert.match(page, /scripts\/render-piece\.js" --out \S+ <scratch>\/before\/pieces\/<piece>\/<format>\.html/);
  assert.match(page, /published or printed does not change/);
  assert.ok(skill.includes('the approved screens, pages and pieces that now look different'));
});

const usageOf = (name) => /usage: [^'`\n]+/.exec(readFileSync(join(scripts, name), 'utf8'))[0];
const flagsIn = (text) => text.match(/(?<![\w(-])--[a-z][a-z-]*/g) ?? [];

test('every script the skill runs exists, and takes the flags it is given', () => {
  const commands = skill.split('\n').filter((line) => line.includes('/scripts/'));
  const used = new Set(commands.map((line) => /\/scripts\/([\w-]+\.js)/.exec(line)[1]));
  assert.deepEqual([...used].sort(), [
    'contrast.js', 'design-page.js', 'design-values.js', 'read-tokens.js', 'render-piece.js', 'sync-plan.js',
    'tokens-css.js',
  ]);
  for (const line of commands) {
    const name = /\/scripts\/([\w-]+\.js)/.exec(line)[1];
    assert.ok(existsSync(join(scripts, name)), name);
    for (const flag of flagsIn(line)) assert.ok(usageOf(name).includes(flag), `${name} does not take ${flag}`);
  }
  const all = [...used].map(usageOf).join(' ');
  // `--ignore-scripts` is npm's.
  for (const flag of flagsIn(skill)) assert.ok(all.includes(flag) || flag === '--ignore-scripts', `no script takes ${flag}`);
});

// End to end

const css = ({ ink = '#111111', gap = '8px' } = {}) => `:root {
  --ground: #ffffff;
  --ink: ${ink};
  --spacing-2: ${gap};
}

@media (prefers-color-scheme: dark) {
  :root {
    --ground: #101010;
    --ink: #eeeeee;
  }
}
`;

const DESIGN = `# Design

## Colours

| Token | Role | Light | Dark | Contrast | Why |
|-------|------|-------|------|----------|-----|
| ground | Behind every screen | #ffffff | #101010 | - | Why: the paper of the shop |
| ink | Text | #111111 | #eeeeee | 18.88:1 on ground (light) | Why: it reads outdoors |

## Spacing

| Token | Value | Use | Why |
|-------|-------|-----|-----|
| spacing-2 | 8px | Between a label and its field | Why: a thumb fits |

Why: few steps are easy to keep.
`;

// The scripts in the order of the skill, from the root of the app.
function sync(root, scratch) {
  const run = (name, ...args) =>
    execFileSync(process.execPath, [join(scripts, name), ...args], { cwd: root, encoding: 'utf8' });
  const code = join(scratch, 'code.json');
  writeFileSync(code, run('read-tokens.js', '--name', 'Shop', 'src/theme.css'));
  const tokens = 'docs/playbook/design/tokens.json';
  const had = existsSync(join(root, tokens));
  const before = join(scratch, 'tokens.json');
  if (had) copyFileSync(join(root, tokens), before);
  const plan = JSON.parse(run('sync-plan.js', '--code', code, '--write', tokens));
  const sheet = JSON.parse(run('tokens-css.js', tokens));
  const values = JSON.parse(run('design-values.js', 'docs/playbook/design.md', tokens, ...(had ? ['--before', before] : [])));
  const page = JSON.parse(run('design-page.js'));
  return { plan, sheet, values, page };
}

function snapshot(root) {
  const files = readdirSync(root, { recursive: true, withFileTypes: true }).filter((e) => e.isFile());
  return Object.fromEntries(
    files.map((e) => join(e.parentPath, e.name)).sort().map((path) => [relative(root, path), readFileSync(path, 'utf8')]),
  );
}

test('end to end: first sync, a second run that changes no byte, then a change in the code', () => {
  const root = mkdtempSync(join(tmpdir(), 'sync-app-'));
  const scratch = mkdtempSync(join(tmpdir(), 'sync-scratch-'));
  mkdirSync(join(root, 'src'));
  mkdirSync(join(root, 'docs/playbook'), { recursive: true });
  writeFileSync(join(root, 'src/theme.css'), css());
  writeFileSync(join(root, 'docs/playbook/design.md'), DESIGN);

  const one = sync(root, scratch);
  assert.equal(one.plan.changed, true);
  assert.deepEqual(one.sheet.skipped, []);
  assert.equal(one.values.changed, false);
  assert.deepEqual(one.page.warnings, []);
  const first = snapshot(root);

  const two = sync(root, scratch);
  assert.deepEqual(
    [two.plan.changed, two.sheet.changed, two.values.changed, two.page.changed],
    [false, false, false, false],
  );
  assert.deepEqual(snapshot(root), first);

  writeFileSync(join(root, 'src/theme.css'), css({ ink: '#223344', gap: '12px' }));
  const three = sync(root, scratch);
  assert.deepEqual(three.plan.updated.map((u) => u.name), ['ink', 'spacing-2']);
  const after = snapshot(root);
  for (const file of ['tokens.json', 'tokens.css', 'index.html']) {
    const text = after[`docs/playbook/design/${file}`];
    assert.match(text, /#223344/, file);
    assert.match(text, /12px/, file);
    assert.doesNotMatch(text, /#111111/, file);
  }
  // Only the two value cells differ: every role, ratio and reason is as it was.
  assert.equal(
    after['docs/playbook/design.md'],
    DESIGN.replace('| #111111 |', '| #223344 |').replace('| 8px |', '| 12px |'),
  );
});
