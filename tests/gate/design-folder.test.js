import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
delete process.env.CLAUDE_PROJECT_DIR;
const scratch = realpathSync(mkdtempSync(join(tmpdir(), 'playstyle-design-')));
test.after(() => rmSync(scratch, { recursive: true, force: true }));
let counter = 0;

const SESSION = 's-design';
const BAD = '.a { color: #ff0000; }\n';

const write = (dir, name, content) => {
  const file = join(dir, name);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, content);
  return file;
};

function setup() {
  const dir = join(scratch, `case-${counter++}`);
  const data = join(dir, 'data');
  const cwd = join(dir, 'project');
  mkdirSync(data, { recursive: true });
  write(cwd, 'package.json', '{}');
  return { data, cwd };
}

const hook = (name, data, stdin) => {
  const r = spawnSync(process.execPath, [join(root, 'plugins/playstyle/scripts', name)], {
    input: JSON.stringify({ session_id: SESSION, ...stdin }),
    encoding: 'utf8',
    env: { ...process.env, CLAUDE_PLUGIN_DATA: data },
  });
  assert.equal(r.status, 0);
  return r.stdout === '' ? null : JSON.parse(r.stdout);
};
const stop = (data, cwd) => hook('gate-stop.js', data, { cwd });

// One edit as the hooks see it: PreToolUse, the change on disk, PostToolUse.
function edit(data, cwd, name, content) {
  const input = { cwd, tool_input: { file_path: name } };
  hook('gate-before.js', data, input);
  write(cwd, name, content);
  hook('gate-record.js', data, input);
}

const gateFile = (data, suffix) => join(data, 'gate', `${SESSION}${suffix}`);
const read = (data, suffix) => (existsSync(gateFile(data, suffix)) ? JSON.parse(readFileSync(gateFile(data, suffix), 'utf8')) : null);

test('an edit under docs/playbook/design/ is not recorded, also in a worktree; the app\'s own sheet blocks', () => {
  const { data, cwd } = setup();
  write(cwd, '.claude/worktrees/agent-1/package.json', '{}');
  for (const name of ['docs/playbook/design/components.css', '.claude/worktrees/agent-1/docs/playbook/design/components.css']) {
    edit(data, cwd, name, BAD);
  }
  assert.equal(stop(data, cwd), null);
  assert.equal(read(data, '.json'), null);
  assert.equal(read(data, '.before.json'), null);

  edit(data, cwd, 'app.css', BAD);
  const blocked = stop(data, cwd);
  assert.equal(blocked.decision, 'block');
  assert.match(blocked.reason, /app\.css:1 floor\/token-color/);
  assert.doesNotMatch(blocked.reason, /components\.css/);
  assert.deepEqual(read(data, '.json'), [join(cwd, 'app.css')]);
});

test('paths that only look like the design folder are recorded', () => {
  const { data, cwd } = setup();
  const names = ['docs/playbook/design-old/x.css', 'docs/playbook/design.css', 'docs/design/x.css', 'src/design/x.css'];
  for (const name of names) edit(data, cwd, name, '.a {}\n');
  assert.deepEqual(read(data, '.json'), names.map((n) => join(cwd, n)));
});

test('a design file listed by an older version of the plugin is dropped, not checked nor counted', () => {
  const { data, cwd } = setup();
  const design = write(cwd, 'docs/playbook/design/components.css', BAD);
  write(data, `gate/${SESSION}.json`, JSON.stringify([design]));
  assert.equal(stop(data, cwd), null);
  assert.deepEqual(read(data, '.json'), []);

  const app = write(cwd, 'app.css', '.a {}\n');
  write(data, `gate/${SESSION}.json`, JSON.stringify([design, app]));
  assert.equal(stop(data, cwd).systemMessage, 'playstyle gate: 1 changed file(s) pass (static checks only).');
});

test('a copy of a design file kept by an older version of the plugin does not feed the redesign guard', () => {
  const { data, cwd } = setup();
  const drawn = write(cwd, 'docs/playbook/design/x.js', 'export const X = () => null;\n');
  const app = write(cwd, 'app.css', '.a {}\n');
  write(data, `gate/${SESSION}.json`, JSON.stringify([app]));
  write(data, `gate/${SESSION}.before.json`, JSON.stringify({ [drawn]: 'export const X = () => <a href="/home">Home</a>;\n', [app]: '.a {}\n' }));
  assert.equal(stop(data, cwd).systemMessage, 'playstyle gate: 1 changed file(s) pass (static checks only).');
});
