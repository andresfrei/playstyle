import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { splitNew } from '../../plugins/playstyle/scripts/gate-compare.js';
import { main } from '../../plugins/playstyle/scripts/gate-stop.js';
import { runStatic } from '../../plugins/playstyle/checker/static/run.js';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
delete process.env.CLAUDE_PROJECT_DIR;
const scratch = realpathSync(mkdtempSync(join(tmpdir(), 'playstyle-new-')));
test.after(() => rmSync(scratch, { recursive: true, force: true }));
let counter = 0;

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

const SESSION = 's-new';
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
function edit(data, cwd, file, content) {
  const input = { cwd, tool_input: { file_path: file } };
  hook('gate-before.js', data, input);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, content);
  hook('gate-record.js', data, input);
}

const readGate = (data, suffix) => {
  const file = join(data, 'gate', `${SESSION}${suffix}`);
  return existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : null;
};
const copies = (data) => readGate(data, '.before.json');
const listOf = (data) => readGate(data, '.json');

// The file is on disk with `from`, then edited to `to`; returns the stop's answer.
function change(from, to, name = 'src/A.tsx', prepare = () => {}) {
  const { data, cwd } = setup();
  const file = join(cwd, name);
  if (from !== null) write(cwd, name, from);
  prepare(cwd, data);
  edit(data, cwd, file, to);
  return { data, cwd, file, json: stop(data, cwd) };
}

const RED = "<p style={{ color: '#ff0000' }}>hi</p>";
const BLUE = "<p style={{ color: '#0000ff' }}>hi</p>";
const comp = (...body) => `export const A = () => (<div>\n${body.join('\n')}\n</div>);\n`;
const HEADINGS = '<h1>a</h1><h3>b</h3>';
const NOTE = (floor, reflex) =>
  `${floor + reflex} older finding(s) stay in the files changed, not blocking (Floor: ${floor}, Reflex: ${reflex}); /playstyle:audit lists them.`;
const PASS = 'playstyle gate: 1 changed file(s) pass (static checks only).';
const count = (json) => Number(json.reason.match(/^playstyle gate: (\d+) finding/)[1]);

test('old findings pass and are counted by tier, and the file leaves the list', () => {
  const r = change(comp(RED, HEADINGS), comp(RED, HEADINGS, '<p>more</p>'));
  assert.equal(r.json.decision, undefined);
  assert.equal(r.json.systemMessage, `${PASS} ${NOTE(1, 1)}`);
  assert.deepEqual(listOf(r.data), []);
  assert.deepEqual(copies(r.data), {});
});

test('a new finding blocks and the message counts the older ones', () => {
  const r = change(comp(RED), comp(RED, BLUE));
  assert.equal(r.json.decision, 'block');
  assert.equal(count(r.json), 1);
  assert.match(r.json.reason, /src\/A\.tsx:3 floor\/token-color \(floor\): .*#0000ff/);
  assert.doesNotMatch(r.json.reason, /#ff0000/);
  assert.ok(r.json.reason.endsWith(`${NOTE(1, 0)}\nStatic checks only.`));
  assert.deepEqual(listOf(r.data), [r.file]);
});

test('the same finding on another line passes', () => {
  const r = change(comp(RED), comp('<p>a</p>', '<p>b</p>', RED));
  assert.equal(r.json.systemMessage, `${PASS} ${NOTE(1, 0)}`);
});

test('a second equal finding blocks and says where all of them are; removing it passes', () => {
  const r = change(comp(RED), comp(RED, '<p>a</p>', RED));
  assert.equal(r.json.decision, 'block');
  assert.equal(count(r.json), 1);
  assert.match(r.json.reason, /src\/A\.tsx:4 floor\/token-color .*\(the same finding is on lines 2, 4; 1 was there before\)/);
  edit(r.data, r.cwd, r.file, comp(RED, '<p>a</p>'));
  assert.equal(stop(r.data, r.cwd).systemMessage, `${PASS} ${NOTE(1, 0)}`);
});

test('a new file blocks on all its findings', () => {
  const r = change(null, comp(RED, BLUE));
  assert.equal(count(r.json), 2);
  assert.doesNotMatch(r.json.reason, /older finding/);
});

test('a file with no copy blocks on all its findings', () => {
  const { data, cwd } = setup();
  const file = write(cwd, 'src/A.tsx', comp(RED));
  hook('gate-record.js', data, { cwd, tool_input: { file_path: file } });
  const json = stop(data, cwd);
  assert.equal(json.decision, 'block');
  assert.doesNotMatch(json.reason, /older finding/);
  // A later edit does not take the changed content for the file's "before".
  edit(data, cwd, file, comp(RED, '<p>x</p>'));
  assert.equal(stop(data, cwd).decision, 'block');
});

test('a file changed while a stop runs stays on the list with its copy', async () => {
  const { data, cwd } = setup();
  const a = write(cwd, 'src/A.tsx', comp('<p>a</p>'));
  const b = write(cwd, 'src/B.tsx', comp('<p>b</p>'));
  edit(data, cwd, a, comp('<p>c</p>'));
  let ran = false;
  const during = (options) => {
    if (!ran) edit(data, cwd, b, comp(RED));
    ran = true;
    return runStatic(options);
  };
  await main({ input: { session_id: SESSION, cwd }, data, runStatic: during, out: { write() {} } });
  assert.deepEqual(listOf(data), [b]);
  assert.equal(copies(data)[b], comp('<p>b</p>'));
  assert.equal(stop(data, cwd).decision, 'block');
});

test('a listed file edited during a stop, after the checker read it, stays listed with its first copy', async () => {
  const { data, cwd } = setup();
  const file = write(cwd, 'src/A.tsx', comp(RED));
  edit(data, cwd, file, comp(RED, '<p>x</p>'));
  const during = (options) => {
    const result = runStatic(options);
    edit(data, cwd, file, comp(RED, BLUE));
    return result;
  };
  await main({ input: { session_id: SESSION, cwd }, data, runStatic: during, out: { write() {} } });
  assert.deepEqual(listOf(data), [file]);
  assert.deepEqual(copies(data), { [file]: comp(RED) });
  const json = stop(data, cwd);
  assert.equal(json.decision, 'block');
  assert.equal(count(json), 1);
  assert.match(json.reason, /#0000ff/);
});

test('a copy cleared between PreToolUse and PostToolUse comes back from originalFile', () => {
  for (const [to, blocks] of [[comp(RED, '<p>x</p>'), false], [comp(RED, BLUE), true]]) {
    const { data, cwd } = setup();
    const file = write(cwd, 'src/A.tsx', comp(RED));
    const input = { cwd, tool_input: { file_path: file } };
    hook('gate-before.js', data, input);
    rmSync(join(data, 'gate', `${SESSION}.before.json`));
    writeFileSync(file, to);
    hook('gate-record.js', data, { ...input, tool_response: { originalFile: comp(RED) } });
    assert.deepEqual(copies(data), { [file]: comp(RED) });
    const json = stop(data, cwd);
    if (blocks) {
      assert.equal(count(json), 1);
      assert.ok(json.reason.includes(NOTE(1, 0)));
    } else {
      assert.equal(json.systemMessage, `${PASS} ${NOTE(1, 0)}`);
    }
  }
});

test('PostToolUse takes a copy from the input only for a file with no copy that is not listed yet', () => {
  const { data, cwd } = setup();
  const record = (name, tool_response) =>
    hook('gate-record.js', data, { cwd, tool_input: { file_path: join(cwd, name) }, tool_response });
  record('new.css', { type: 'create', originalFile: null });
  record('none.css');
  record('odd.css', { originalFile: null });
  record('none.css', { originalFile: '.a {}' });
  record('new.css', { originalFile: '.b {}' });
  assert.deepEqual(copies(data), { [join(cwd, 'new.css')]: null });
  assert.equal(listOf(data).length, 3);
  // A copy kept by PreToolUse wins over the input.
  const kept = write(cwd, 'kept.css', '.k {}');
  hook('gate-before.js', data, { cwd, tool_input: { file_path: kept } });
  record('kept.css', { originalFile: '.other {}' });
  assert.equal(copies(data)[kept], '.k {}');
});

test('a CSS copy that does not parse blocks on all, with no error of the run', () => {
  const r = change('.a { color: #ff0000;\n', '.a { color: #ff0000; }\n', 'src/A.css');
  assert.equal(r.json.decision, 'block');
  assert.equal(count(r.json), 1);
  assert.doesNotMatch(r.json.reason, /older finding|Not checked/);
});

test('a script copy that does not parse blocks on all, and the guard still warns', () => {
  const r = change(`export const = <div>;\n${RED}\n`, comp(RED));
  assert.equal(r.json.decision, 'block');
  assert.equal(count(r.json), 1);
  assert.match(r.json.reason, /Not checked, not blocking: src\/A\.tsx: the copy kept before the edit does not parse/);
  assert.doesNotMatch(r.json.reason, /older finding/);
});

test('a CSS file blocked twice blocks only on its new finding both times, and its copy stays', () => {
  const old = '.a { color: #ff0000; }\n';
  const r = change(old, `${old}.b { color: #0000ff; }\n`, 'src/A.css');
  for (const json of [r.json, stop(r.data, r.cwd)]) {
    assert.equal(json.decision, 'block');
    assert.equal(count(json), 1);
    assert.match(json.reason, /src\/A\.css:2 floor\/token-color/);
    assert.ok(json.reason.includes(NOTE(1, 0)));
    assert.deepEqual(copies(r.data), { [r.file]: old });
  }
  edit(r.data, r.cwd, r.file, old);
  assert.equal(stop(r.data, r.cwd).systemMessage, `${PASS} ${NOTE(1, 0)}`);
  assert.deepEqual(copies(r.data), {});
});

test('a file with an old nested card passes after a line is added above it', () => {
  const cards = '<Card><ProductCard>x</ProductCard></Card>';
  const r = change(comp(cards), comp('<p>new</p>', cards));
  assert.equal(r.json.systemMessage, `${PASS} ${NOTE(0, 1)}`);
});

test('a token added in the same turn does not turn an old literal into a new finding', () => {
  const { data, cwd } = setup();
  const file = write(cwd, 'src/A.css', '.a { padding: 13px; }\n');
  const tokens = write(cwd, 'src/tokens/space.css', ':root {}\n');
  edit(data, cwd, tokens, ':root { --space-4: 16px; }\n');
  edit(data, cwd, file, '.a { padding: 13px; }\n.b { margin: 0; }\n');
  const json = stop(data, cwd);
  assert.equal(json.decision, undefined);
  assert.match(json.systemMessage, /2 changed file\(s\) pass .* older finding\(s\) stay/);
});

test('waived findings are counted as waived, never as older', () => {
  const waive = (cwd) =>
    write(cwd, 'docs/playbook/design-waivers.md',
      '| Rule | File | Reason | Date | Decided by |\n| --- | --- | --- | --- | --- |\n| reflex/heading-order | src/A.tsx | owner: fine | 2026-12-21 | Owner |\n');
  const r = change(comp(HEADINGS), comp(HEADINGS, '<p>x</p>'), 'src/A.tsx', waive);
  assert.equal(r.json.systemMessage, 'playstyle gate: 1 changed file(s) pass, 1 waived Reflex finding(s) (static checks only).');
});

test('the message of a gate that could not run counts the older findings', () => {
  const { data, cwd } = setup();
  const a = write(cwd, 'src/A.tsx', comp(RED));
  edit(data, cwd, a, comp(RED, '<p>x</p>'));
  edit(data, cwd, join(cwd, 'src/B.tsx'), 'export const = <div>;\n');
  const json = stop(data, cwd);
  assert.match(json.systemMessage, /^playstyle gate could not run: src\/B\.tsx: /);
  assert.ok(json.systemMessage.endsWith(`. ${NOTE(1, 0)}`), json.systemMessage);
});

const FALLBACK = '@media (prefers-reduced-motion: reduce) { * { animation: none; } }\n';
const ANIMATED = '.a { animation: spin 1s; }\n';

test('removing the reduced-motion fallback blocks on the animations it covered', () => {
  const r = change(`${ANIMATED}${FALLBACK}`, ANIMATED, 'src/A.css');
  assert.equal(r.json.decision, 'block');
  assert.match(r.json.reason, /src\/A\.css:1 floor\/reduced-motion/);
  assert.doesNotMatch(r.json.reason, /older finding/);
});

test('a fallback removed from another file that passed stays removed for the next stop', () => {
  const { data, cwd } = setup();
  const motion = write(cwd, 'src/motion.css', FALLBACK);
  const file = write(cwd, 'src/A.css', ANIMATED);
  edit(data, cwd, motion, '.m { margin: 0; }\n');
  edit(data, cwd, file, `${ANIMATED}.b { margin: 0; }\n`);
  assert.equal(stop(data, cwd).decision, 'block');
  assert.deepEqual(listOf(data), [file]);
  assert.equal(stop(data, cwd).decision, 'block');
});

test('a fallback in a file deleted since counts as removed', () => {
  const { data, cwd } = setup();
  const motion = write(cwd, 'src/motion.css', FALLBACK);
  const file = write(cwd, 'src/A.css', ANIMATED);
  edit(data, cwd, motion, `${FALLBACK}.m { margin: 0; }\n`);
  rmSync(motion);
  edit(data, cwd, file, `${ANIMATED}.b { margin: 0; }\n`);
  const json = stop(data, cwd);
  assert.equal(json.decision, 'block');
  assert.match(json.reason, /src\/A\.css:1 floor\/reduced-motion/);
});

test('runStatic: before is returned apart, and only when asked', () => {
  const { cwd } = setup();
  const file = write(cwd, 'A.css', '.a { color: #ff0000; }\n');
  const plain = runStatic({ paths: [cwd], cwd });
  assert.equal(Object.hasOwn(plain, 'before'), false);
  const { before, ...rest } = runStatic({ paths: [cwd], cwd, before: { [file]: '.a {', [join(cwd, 'skipped.css')]: '.a {}' } });
  assert.deepEqual(rest, plain);
  assert.deepEqual(before, { findings: [], uncompared: ['A.css'] });
});

test('splitNew: extras of a finding are new, and nothing to compare with makes all new', () => {
  const f = (line, message = 'm') => ({ rule: 'r', message, line });
  assert.deepEqual(splitNew([f(1), f(2)], null), { added: [f(1), f(2)], older: [] });
  assert.deepEqual(splitNew([f(1)], [f(9), f(10)]), { added: [], older: [f(1)] });
  const { added, older } = splitNew([f(1), f(2, 'other'), f(3), f(4)], [f(7), f(8)]);
  assert.deepEqual(older, [f(1), f(3)]);
  assert.deepEqual(added.map((a) => a.line), [2, 4]);
  assert.equal(added[0].message, 'other');
  assert.equal(added[1].message, 'm (the same finding is on lines 1, 3, 4; 2 were there before)');
});
