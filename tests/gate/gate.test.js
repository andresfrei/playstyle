import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { main, parseWaivers } from '../../plugins/playstyle/scripts/gate-stop.js';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const recordScript = join(root, 'plugins/playstyle/scripts/gate-record.js');
const stopScript = join(root, 'plugins/playstyle/scripts/gate-stop.js');

// The gate prefers CLAUDE_PROJECT_DIR to the hook's cwd; a test sets it only where it means to.
delete process.env.CLAUDE_PROJECT_DIR;

const scratch = realpathSync(mkdtempSync(join(tmpdir(), 'playstyle-gate-')));
test.after(() => rmSync(scratch, { recursive: true, force: true }));
let counter = 0;

// A data folder and a project folder for one test.
function setup() {
  const dir = join(scratch, `case-${counter++}`);
  const data = join(dir, 'data');
  const cwd = join(dir, 'project');
  mkdirSync(data, { recursive: true });
  mkdirSync(cwd, { recursive: true });
  return { data, cwd };
}

const write = (dir, name, content) => {
  const file = join(dir, name);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, content);
  return file;
};

const spawnHook = (script, data, stdin, env = {}) => {
  const r = spawnSync(process.execPath, [script], {
    input: stdin,
    encoding: 'utf8',
    env: { ...process.env, CLAUDE_PLUGIN_DATA: data, ...env },
  });
  let json = null;
  try {
    json = JSON.parse(r.stdout);
  } catch {
    // no output
  }
  return { status: r.status, stdout: r.stdout, json };
};

const SESSION = 'sess-1';
const record = (data, cwd, file, tool = 'Edit') =>
  spawnHook(recordScript, data, JSON.stringify({ session_id: SESSION, cwd, tool_name: tool, tool_input: { file_path: file } }));
const stop = (data, cwd, extra = {}) =>
  spawnHook(stopScript, data, JSON.stringify({ session_id: SESSION, cwd, hook_event_name: 'Stop', ...extra }));
const listOf = (data) => {
  const file = join(data, 'gate', `${SESSION}.json`);
  return existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : null;
};

const BAD = "export const A = () => <p style={{ color: '#ff0000' }}>hi</p>;\n";
const GOOD = "export const A = () => <p style={{ color: 'var(--ink)' }}>hi</p>;\n";
const REFLEX = 'export const A = () => (<div><h1>a</h1><h3>b</h3></div>);\n';
const WAIVERS_HEAD = '| Rule | File | Reason | Date | Decided by |\n| --- | --- | --- | --- | --- |\n';

test('record: an Edit or a Write of a .tsx is recorded once, a .md is not', () => {
  const { data, cwd } = setup();
  const file = write(cwd, 'src/A.tsx', GOOD);
  assert.equal(record(data, cwd, file, 'Edit').status, 0);
  const second = record(data, cwd, file, 'Write');
  assert.equal(second.status, 0);
  assert.equal(second.stdout, '');
  assert.deepEqual(listOf(data), [file]);
  // A relative path is resolved against cwd.
  record(data, cwd, 'src/B.css');
  assert.deepEqual(listOf(data), [file, join(cwd, 'src/B.css')]);
  record(data, cwd, write(cwd, 'notes.md', '# hi'));
  record(data, cwd, 'package.json');
  assert.equal(listOf(data).length, 2);
});

test('record: malformed or empty stdin exits 0 and records nothing', () => {
  const { data } = setup();
  for (const stdin of ['', 'not json', '{"tool_input":', '[]', '{"tool_input":{"file_path":3}}']) {
    const r = spawnHook(recordScript, data, stdin);
    assert.equal(r.status, 0);
    assert.equal(r.stdout, '');
  }
  assert.equal(existsSync(join(data, 'gate')), false);
});

test('record: the session id is made safe for a file name', () => {
  const { data, cwd } = setup();
  spawnHook(recordScript, data, JSON.stringify({ session_id: '../../evil/id', cwd, tool_input: { file_path: 'a.css' } }));
  const names = readdirSync(join(data, 'gate'));
  assert.equal(names.length, 1);
  assert.match(names[0], /^[A-Za-z0-9_-]+\.json$/);
});

test('stop: an empty or missing list gives no output and exit 0', () => {
  const { data, cwd } = setup();
  let r = stop(data, cwd);
  assert.equal(r.status, 0);
  assert.equal(r.stdout, '');
  // A list whose files are gone counts as empty.
  record(data, cwd, join(cwd, 'gone.tsx'));
  r = stop(data, cwd);
  assert.equal(r.status, 0);
  assert.equal(r.stdout, '');
  r = spawnHook(stopScript, data, '');
  assert.equal(r.status, 0);
});

test('a Floor finding blocks; after the fix the stop passes and the list is cleared', () => {
  const { data, cwd } = setup();
  const file = write(cwd, 'src/A.tsx', BAD);
  record(data, cwd, file);
  const blocked = stop(data, cwd);
  assert.equal(blocked.status, 0);
  assert.equal(blocked.json.decision, 'block');
  assert.match(blocked.json.reason, /src\/A\.tsx:1 floor\/token-color \(floor\): /);
  assert.match(blocked.json.reason, /Floor finding must be fixed/);
  assert.match(blocked.json.reason, /Static checks only\.$/);
  assert.deepEqual(listOf(data), [file]);

  // It keeps blocking while the finding stands, also with stop_hook_active.
  assert.equal(stop(data, cwd, { stop_hook_active: true }).json.decision, 'block');

  write(cwd, 'src/A.tsx', GOOD);
  record(data, cwd, file);
  const passed = stop(data, cwd);
  assert.equal(passed.status, 0);
  assert.equal(passed.json.decision, undefined);
  assert.equal(passed.json.systemMessage, 'playstyle gate: 1 changed file(s) pass (static checks only).');
  assert.deepEqual(listOf(data), []);
  assert.equal(stop(data, cwd).stdout, '');
});

test('a Reflex finding blocks until a waiver row with a reason covers that rule and file', () => {
  const { data, cwd } = setup();
  const file = write(cwd, 'src/A.tsx', REFLEX);
  record(data, cwd, file);
  const blocked = stop(data, cwd);
  assert.equal(blocked.json.decision, 'block');
  assert.match(blocked.json.reason, /src\/A\.tsx:1 reflex\/heading-order \(reflex\): /);
  assert.doesNotMatch(blocked.json.reason, /Floor finding must be fixed/);

  // A waiver for another file or another rule does not apply.
  write(cwd, 'docs/playbook/design-waivers.md',
    `${WAIVERS_HEAD}| reflex/heading-order | src/B.tsx | other file | 2026-12-08 | Owner |\n| reflex/no-eyebrow | src/A.tsx | other rule | 2026-12-08 | Owner |\n`);
  assert.equal(stop(data, cwd).json.decision, 'block');

  // An empty reason does not count.
  write(cwd, 'docs/playbook/design-waivers.md',
    `${WAIVERS_HEAD}| reflex/heading-order | src/A.tsx |  | 2026-12-08 | Owner |\n`);
  assert.equal(stop(data, cwd).json.decision, 'block');

  write(cwd, 'docs/playbook/design-waivers.md',
    `${WAIVERS_HEAD}| reflex/heading-order | src/A.tsx | The owner: "the h3 is a label here" | 2026-12-08 | Owner |\n`);
  const passed = stop(data, cwd);
  assert.equal(passed.json.decision, undefined);
  assert.equal(passed.json.systemMessage, 'playstyle gate: 1 changed file(s) pass, 1 waived Reflex finding(s) (static checks only).');
  assert.deepEqual(listOf(data), []);
});

test('a waiver for a path of the project covers the same file in a Claude Code worktree, and no other file', () => {
  const { data, cwd } = setup();
  write(cwd, '.claude/worktrees/agent-1/package.json', '{}');
  const file = write(cwd, '.claude/worktrees/agent-1/src/A.tsx', REFLEX);
  record(data, cwd, file);
  write(cwd, 'docs/playbook/design-waivers.md',
    `${WAIVERS_HEAD}| reflex/heading-order | src/B.tsx | other file | 2026-12-08 | Owner |\n`);
  assert.equal(stop(data, cwd).json.decision, 'block');

  write(cwd, 'docs/playbook/design-waivers.md',
    `${WAIVERS_HEAD}| reflex/heading-order | src/A.tsx | owner: fine here | 2026-12-08 | Owner |\n`);
  assert.equal(stop(data, cwd).json.decision, undefined);
});

test('a waiver row for a Floor rule does not unblock', () => {
  const { data, cwd } = setup();
  const file = write(cwd, 'src/A.tsx', BAD);
  write(cwd, 'docs/playbook/design-waivers.md',
    `${WAIVERS_HEAD}| floor/token-color | src/A.tsx | I want this red | 2026-12-08 | Owner |\n`);
  record(data, cwd, file);
  const r = stop(data, cwd);
  assert.equal(r.json.decision, 'block');
  assert.deepEqual(listOf(data), [file]);
});

test('parseWaivers reads the table rows, skipping the header, the separator and empty reasons', () => {
  const text = `# Design waivers\n\nSome text | with a pipe\n\n${WAIVERS_HEAD}| \`reflex/no-glow\` | ./src/a.tsx | why | 2026-12-08 | Owner |\n| reflex/no-bounce | src/b.tsx |   | d | o |\n`;
  assert.deepEqual(parseWaivers(text), [{ rule: 'reflex/no-glow', file: 'src/a.tsx', reason: 'why' }]);
});

test('the token files of the app are used: a scale defined there makes a changed file a finding, var(--x) passes', () => {
  const { data, cwd } = setup();
  write(cwd, 'apps/web/package.json', '{}');
  write(cwd, 'apps/web/src/tokens/colors.css', ':root { --ink: #111111; --space-4: 16px; }\n');
  const component = write(cwd, 'apps/web/src/A.tsx', GOOD);
  const css = write(cwd, 'apps/web/src/A.css', '.a { color: var(--ink); padding: var(--space-4); }\n');
  record(data, cwd, component);
  record(data, cwd, css);
  const ok = stop(data, cwd);
  assert.equal(ok.json.systemMessage, 'playstyle gate: 2 changed file(s) pass (static checks only).');

  // The scale lives in a file that did not change; the check still sees it.
  write(cwd, 'apps/web/src/A.css', '.a { color: var(--ink); padding: 13px; }\n');
  record(data, cwd, css);
  const blocked = stop(data, cwd);
  assert.equal(blocked.json.decision, 'block');
  assert.match(blocked.json.reason, /apps\/web\/src\/A\.css:1 reflex\/off-scale/);
  assert.doesNotMatch(blocked.json.reason, /tokens\/colors\.css/);
});

test('files are grouped by the nearest package.json and findings elsewhere in the app are ignored', () => {
  const { data, cwd } = setup();
  write(cwd, 'apps/web/package.json', '{}');
  write(cwd, 'apps/mobile/package.json', '{}');
  write(cwd, 'apps/web/src/Bad.tsx', BAD); // not changed this turn
  const mobile = write(cwd, 'apps/mobile/src/Ok.tsx', GOOD);
  const web = write(cwd, 'apps/web/src/Ok.tsx', GOOD);
  record(data, cwd, mobile);
  record(data, cwd, web);
  assert.equal(stop(data, cwd).json.systemMessage, 'playstyle gate: 2 changed file(s) pass (static checks only).');
});

test('a changed file that the walk skips is not checked', () => {
  const { data, cwd } = setup();
  write(cwd, 'package.json', '{}');
  const file = write(cwd, 'src/A.test.tsx', BAD);
  record(data, cwd, file);
  const r = stop(data, cwd);
  assert.equal(r.json.systemMessage, 'playstyle gate: 1 changed file(s) pass (static checks only).');
});

test('a checker that throws warns without blocking and keeps the list', async () => {
  const { data, cwd } = setup();
  const file = write(cwd, 'src/A.tsx', BAD);
  record(data, cwd, file);
  let text = '';
  const out = { write: (s) => { text += s; } };
  const input = JSON.stringify({ session_id: SESSION, cwd });
  const code = await main({ input, data, out, runStatic: () => { throw new Error('boom: cannot load postcss'); } });
  assert.equal(code, 0);
  assert.deepEqual(JSON.parse(text), { systemMessage: 'playstyle gate could not run: boom: cannot load postcss' });
  assert.deepEqual(listOf(data), [file]);

  // A later stop with a working checker blocks, as the list was kept.
  text = '';
  await main({ input, data, out });
  assert.equal(JSON.parse(text).decision, 'block');
});

test('a changed file that does not parse, or a rule that crashes, warns without blocking', async () => {
  const { data, cwd } = setup();
  const file = write(cwd, 'src/A.tsx', 'export const = <div>;\n');
  record(data, cwd, file);
  const r = stop(data, cwd);
  assert.equal(r.status, 0);
  assert.equal(r.json.decision, undefined);
  assert.match(r.json.systemMessage, /^playstyle gate could not run: src\/A\.tsx: /);
  assert.deepEqual(listOf(data), [file]);

  let text = '';
  const crashing = () => ({
    findings: [],
    summary: { errors: [{ file: 'src/A.tsx', fatal: true, rule: 'floor/x', message: 'rule crashed: nope' }] },
  });
  await main({ input: { session_id: SESSION, cwd }, data, out: { write: (s) => { text += s; } }, runStatic: crashing });
  assert.match(JSON.parse(text).systemMessage, /rule crashed: nope/);
});

test('malformed stop input warns and exits 0', () => {
  const { data } = setup();
  const r = spawnHook(stopScript, data, '{not json');
  assert.equal(r.status, 0);
  assert.match(r.json.systemMessage, /^playstyle gate could not run: /);
});

test('a file that does not parse does not hide a Floor finding in another changed file', () => {
  const { data, cwd } = setup();
  write(cwd, 'package.json', '{}');
  const broken = write(cwd, 'src/Broken.tsx', 'export const B = () => <div>;\n');
  const bad = write(cwd, 'src/A.tsx', BAD);
  record(data, cwd, broken);
  record(data, cwd, bad);
  const { status, json } = stop(data, cwd);
  assert.equal(status, 0);
  assert.equal(json.decision, 'block');
  assert.match(json.reason, /floor\/token-color/);
  assert.deepEqual(new Set(listOf(data)), new Set([broken, bad]));
});

test('CLAUDE_PROJECT_DIR is the root even when the hook cwd moved into a sub-folder', () => {
  const { data, cwd } = setup();
  write(cwd, 'apps/web/package.json', '{}');
  const file = write(cwd, 'apps/web/src/A.tsx', REFLEX);
  write(cwd, 'docs/playbook/design-waivers.md', `${WAIVERS_HEAD}| reflex/heading-order | apps/web/src/A.tsx | owner: fine here | 2026-12-08 | Owner |\n`);
  const sub = join(cwd, 'apps/web');
  spawnHook(recordScript, data, JSON.stringify({ session_id: SESSION, cwd: sub, tool_input: { file_path: file } }));
  const { json } = spawnHook(stopScript, data, JSON.stringify({ session_id: SESSION, cwd: sub }), { CLAUDE_PROJECT_DIR: cwd });
  assert.equal(json.decision, undefined);
  assert.match(json.systemMessage, /pass/);
});
