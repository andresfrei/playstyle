import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const script = (name) => join(root, 'plugins/playstyle/scripts', name);

delete process.env.CLAUDE_PROJECT_DIR;
const scratch = realpathSync(mkdtempSync(join(tmpdir(), 'playstyle-guard-')));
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

const spawnHook = (name, data, stdin) => {
  const r = spawnSync(process.execPath, [script(name)], { input: stdin, encoding: 'utf8', env: { ...process.env, CLAUDE_PLUGIN_DATA: data } });
  let json = null;
  try {
    json = JSON.parse(r.stdout);
  } catch {
    // no output
  }
  return { status: r.status, stdout: r.stdout, json };
};

const SESSION = 's-guard';
const payload = (cwd, file) => JSON.stringify({ session_id: SESSION, cwd, tool_input: { file_path: file } });
const before = (data, cwd, file) => spawnHook('gate-before.js', data, payload(cwd, file));
const record = (data, cwd, file) => spawnHook('gate-record.js', data, payload(cwd, file));
const stop = (data, cwd) => spawnHook('gate-stop.js', data, JSON.stringify({ session_id: SESSION, cwd }));
const beforeMap = (data) => {
  const f = join(data, 'gate', `${SESSION}.before.json`);
  return existsSync(f) ? JSON.parse(readFileSync(f, 'utf8')) : null;
};
const listOf = (data) => JSON.parse(readFileSync(join(data, 'gate', `${SESSION}.json`), 'utf8'));

// One edit as the hooks see it: PreToolUse, the change on disk, PostToolUse.
function edit(data, cwd, file, content) {
  before(data, cwd, file);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, content);
  record(data, cwd, file);
}

const PAGE = `
export const Page = () => (
  <main>
    <h1>Lugares</h1>
    <a href="/lugares">Ver</a>
    <input name="email" aria-label="Email" />
    <button onClick={handleSave}>Guardar</button>
  </main>
);
`;
const WAIVERS_HEAD = '| Rule | File | Reason | Date | Decided by |\n| --- | --- | --- | --- | --- |\n';

// Starts from PAGE on disk, edits it to `next`, and returns the stop's answer.
function redesign(next) {
  const { data, cwd } = setup();
  const file = write(cwd, 'src/Page.tsx', PAGE);
  edit(data, cwd, file, next);
  return { data, cwd, file, ...stop(data, cwd) };
}

test('a redesign that keeps every link, field, handler and heading passes', () => {
  const r = redesign(PAGE.replace('<main>', '<section className="new">').replace('</main>', '</section>').replace('Ver', 'Abrir'));
  assert.equal(r.json.decision, undefined);
  assert.match(r.json.systemMessage, /pass/);
  assert.deepEqual(beforeMap(r.data), {});
});

test('a dropped link blocks, with the file and the line of the before copy', () => {
  const r = redesign(PAGE.replace('<a href="/lugares">Ver</a>', ''));
  assert.equal(r.json.decision, 'block');
  assert.match(r.json.reason, /src\/Page\.tsx:5 redesign\/dropped \(reflex\): the link "\/lugares" is gone/);
  assert.match(r.json.reason, /putting it back/);
  assert.match(r.json.reason, /`redesign\/dropped`/);
  assert.deepEqual(listOf(r.data), [r.file]);
});

test('a dropped field blocks', () => {
  const r = redesign(PAGE.replace('<input name="email" aria-label="Email" />', ''));
  assert.equal(r.json.decision, 'block');
  assert.match(r.json.reason, /the field input "email" is gone/);
});

test('a dropped handler blocks', () => {
  const r = redesign(PAGE.replace('onClick={handleSave}', ''));
  assert.equal(r.json.decision, 'block');
  assert.match(r.json.reason, /the handler onClick=handleSave is gone/);
});

test('a dropped heading blocks', () => {
  const r = redesign(PAGE.replace('<h1>Lugares</h1>', '<p>Lugares</p>'));
  assert.equal(r.json.decision, 'block');
  assert.match(r.json.reason, /the heading "Lugares" is gone/);
});

test('native fields, Link components and header roles are read', () => {
  const { data, cwd } = setup();
  const native = `export const S = () => (<View><Text accessibilityRole="header">Perfil</Text>
<TextInput placeholder="Nombre" /><Switch accessibilityLabel="Avisos" /><Link to="/a">a</Link><NavLink href={path}>b</NavLink></View>);\n`;
  const file = write(cwd, 'src/S.tsx', native);
  edit(data, cwd, file, 'export const S = () => (<View />);\n');
  const { json } = stop(data, cwd);
  for (const m of ['heading "Perfil"', 'field TextInput "Nombre"', 'field Switch "Avisos"', 'link "/a"', 'link "path"']) {
    assert.ok(json.reason.includes(`the ${m} is gone`), m);
  }
});

test('an item moved into another changed file, such as an extracted component, passes', () => {
  const { data, cwd } = setup();
  const file = write(cwd, 'src/Page.tsx', PAGE);
  edit(data, cwd, file, 'import { Form } from "./Form";\nexport const Page = () => (<main><Form /></main>);\n');
  const form = join(cwd, 'src/Form.tsx'); // a new file
  edit(data, cwd, form, PAGE.replace('Page', 'Form'));
  assert.equal(beforeMap(data)[form], null);
  const { json } = stop(data, cwd);
  assert.equal(json.decision, undefined);
  assert.match(json.systemMessage, /2 changed file\(s\) pass/);
});

test('a new file has an empty before: nothing in it can be dropped', () => {
  const { data, cwd } = setup();
  const file = join(cwd, 'src/New.tsx');
  edit(data, cwd, file, PAGE);
  assert.deepEqual(beforeMap(data), { [file]: null });
  assert.equal(stop(data, cwd).json.decision, undefined);
});

test('editing an inline handler body that calls the same function passes; calling another does not', () => {
  const page = (body) => `export const P = () => (<button onClick={() => { ${body} }}>x</button>);\n`;
  let { data, cwd } = setup();
  let file = write(cwd, 'src/P.tsx', page('track(1); save();'));
  edit(data, cwd, file, page('const x = 2; save(); track(x);'));
  assert.equal(stop(data, cwd).json.decision, undefined);

  ({ data, cwd } = setup());
  file = write(cwd, 'src/P.tsx', page('save();'));
  edit(data, cwd, file, page('remove();'));
  const { json } = stop(data, cwd);
  assert.equal(json.decision, 'block');
  assert.match(json.reason, /the handler onClick=save\(\) is gone/);
});

test('a waiver row for redesign/dropped and that file passes, for all its drops', () => {
  const { data, cwd } = setup();
  const file = write(cwd, 'src/Page.tsx', PAGE);
  edit(data, cwd, file, 'export const Page = () => (<main />);\n');
  assert.equal(stop(data, cwd).json.decision, 'block');
  write(cwd, 'docs/playbook/design-waivers.md', `${WAIVERS_HEAD}| redesign/dropped | src/Page.tsx | owner: "quitá todo eso" | 2026-12-08 | Owner |\n`);
  const { json } = stop(data, cwd);
  assert.equal(json.decision, undefined);
  assert.match(json.systemMessage, /4 waived/);
});

test('a waiver for another file or another rule does not waive the drop', () => {
  const { data, cwd } = setup();
  const file = write(cwd, 'src/Page.tsx', PAGE);
  edit(data, cwd, file, 'export const Page = () => (<main />);\n');
  write(cwd, 'docs/playbook/design-waivers.md', `${WAIVERS_HEAD}| redesign/dropped | src/Other.tsx | r | 2026-12-08 | Owner |\n| reflex/heading-order | src/Page.tsx | r | 2026-12-08 | Owner |\n`);
  assert.equal(stop(data, cwd).json.decision, 'block');
});

test('the before copy is kept on the first edit only', () => {
  const { data, cwd } = setup();
  const file = write(cwd, 'src/Page.tsx', PAGE);
  const first = before(data, cwd, file);
  assert.equal(first.status, 0);
  assert.equal(first.stdout, '');
  writeFileSync(file, 'export const Page = () => null;\n');
  before(data, cwd, file);
  assert.deepEqual(beforeMap(data), { [file]: PAGE });
  // A .css is kept too (the gate compares it); a .md is not.
  const css = write(cwd, 'a.css', 'a{}');
  before(data, cwd, css);
  before(data, cwd, write(cwd, 'a.md', '#'));
  assert.deepEqual(Object.keys(beforeMap(data)), [file, css]);
  for (const stdin of ['', 'not json', '{"tool_input":{"file_path":3}}']) assert.equal(spawnHook('gate-before.js', data, stdin).status, 0);
});

test('the copy is kept while the file blocks and cleared when it passes', () => {
  const { data, cwd } = setup();
  const file = write(cwd, 'src/Page.tsx', PAGE);
  edit(data, cwd, file, 'export const Page = () => (<main />);\n');
  assert.equal(stop(data, cwd).json.decision, 'block');
  assert.deepEqual(beforeMap(data), { [file]: PAGE });
  // A second edit does not replace the copy; putting the items back passes and clears it.
  edit(data, cwd, file, PAGE);
  assert.deepEqual(beforeMap(data), { [file]: PAGE });
  assert.equal(stop(data, cwd).json.decision, undefined);
  assert.deepEqual(beforeMap(data), {});
  assert.deepEqual(listOf(data), []);
});

test('copies are cleared when the list is cleared', () => {
  const { data, cwd } = setup();
  const file = write(cwd, 'src/Page.tsx', PAGE);
  edit(data, cwd, file, PAGE);
  rmSync(file);
  assert.equal(stop(data, cwd).stdout, '');
  assert.deepEqual(beforeMap(data), {});
});

test('an unparseable before copy warns, does not block, and is kept', () => {
  const { data, cwd } = setup();
  const file = write(cwd, 'src/Page.tsx', 'export const = <div>;\n');
  edit(data, cwd, file, PAGE);
  const { json } = stop(data, cwd);
  assert.equal(json.decision, undefined);
  assert.match(json.systemMessage, /^playstyle gate could not run: .*src\/Page\.tsx: the copy kept before the edit does not parse/);
  assert.deepEqual(Object.keys(beforeMap(data)), [file]);
  assert.deepEqual(listOf(data), [file]);
});

const BADSTYLE = "<p style={{ color: '#ff0000' }}>hi</p>";
const GOODSTYLE = "<p style={{ color: 'var(--ink)' }}>hi</p>";
const comp = (name, body) => `export const ${name} = () => (<div>${body}</div>);\n`;

test('across two stops a link moved from A into B passes once A\'s unrelated Floor finding is fixed', () => {
  const { data, cwd } = setup();
  const a = write(cwd, 'src/A.tsx', comp('A', '<a href="/x">x</a>'));
  const b = write(cwd, 'src/B.tsx', comp('B', '<a href="/b">b</a>'));
  edit(data, cwd, a, comp('A', BADSTYLE));
  edit(data, cwd, b, comp('B', '<a href="/b">b</a><a href="/x">x</a>'));
  const first = stop(data, cwd);
  assert.equal(first.json.decision, 'block');
  assert.match(first.json.reason, /floor\/token-color/);
  assert.doesNotMatch(first.json.reason, /redesign\/dropped/);
  assert.deepEqual(Object.keys(beforeMap(data)).sort(), [a, b].sort());
  edit(data, cwd, a, comp('A', GOODSTYLE));
  const second = stop(data, cwd);
  assert.equal(second.json.decision, undefined);
  assert.deepEqual(beforeMap(data), {});
});

test('a real drop from B in the second turn is still caught', () => {
  const { data, cwd } = setup();
  const a = write(cwd, 'src/A.tsx', comp('A', '<a href="/x">x</a>'));
  const b = write(cwd, 'src/B.tsx', comp('B', '<a href="/b">b</a>'));
  edit(data, cwd, a, comp('A', BADSTYLE));
  edit(data, cwd, b, comp('B', '<a href="/b">b</a><a href="/x">x</a>'));
  assert.equal(stop(data, cwd).json.decision, 'block');
  edit(data, cwd, a, comp('A', GOODSTYLE));
  edit(data, cwd, b, comp('B', '<a href="/x">x</a>'));
  const second = stop(data, cwd);
  assert.equal(second.json.decision, 'block');
  assert.match(second.json.reason, /src\/B\.tsx:\d+ redesign\/dropped \(reflex\): the link "\/b" is gone/);
});

const handler = (expr) => `export const P = () => (<button onClick={${expr}}>x</button>);\n`;
function swap(prev, next) {
  const { data, cwd } = setup();
  const file = write(cwd, 'src/P.tsx', prev);
  edit(data, cwd, file, next);
  return stop(data, cwd).json;
}

test('handler keys: a bare name, an inline call and a reformat of it are the same handler', () => {
  for (const [from, to] of [
    ['handleSave', '() => handleSave(id)'],
    ['() => handleSave(id)', 'handleSave'],
    ['() => { handleSave(id); }', '(e) => handleSave(e.id, 1)'],
    ['handleSave', 'handleSave.bind(null, id)'],
    ['handleSave', 'useCallback(() => handleSave(id), [id])'],
    ['ok ? handleSave : other', 'handleSave'],
    ['() => {}', '() => { noop(); }'],
  ]) {
    assert.equal(swap(handler(from), handler(to)).decision, undefined, `${from} -> ${to}`);
  }
  const dropped = swap(handler('handleSave'), handler('() => handleOther()'));
  assert.equal(dropped.decision, 'block');
  assert.match(dropped.reason, /the handler onClick=handleSave is gone/);
  assert.equal(swap(handler('handleSave'), handler('null')).decision, 'block');
});

test('link keys: a template matches by its static parts, dynamic links by count', () => {
  const link = (target) => `export const L = () => (<div>${target}</div>);\n`;
  assert.equal(swap(link('{items.map((i) => <a href={`/p/${i.id}/edit`}>e</a>)}'), link('{items.map((p) => <a href={`/p/${p.slug}/edit`}>e</a>)}')).decision, undefined);
  const gone = swap(link('{items.map((i) => <a href={`/p/${i.id}/edit`}>e</a>)}'), link('{items.map((i) => <a href={`/p/${i.id}/view`}>e</a>)}'));
  assert.equal(gone.decision, 'block');
  assert.match(gone.reason, /the link "`\/p\/\$\{i\.id\}\/edit`" is gone/);
  assert.equal(swap(link('<a href={url}>a</a>'), link('<a href={other.url}>a</a>')).decision, undefined);
  const fewer = swap(link('<a href={u1}>a</a><a href={u2}>b</a>'), link('<a href={v}>a</a>'));
  assert.equal(fewer.decision, 'block');
  assert.match(fewer.reason, /the link "u2" is gone/);
});

test('field keys: a changed placeholder or an added name is not a drop; deleting the field is', () => {
  const form = (field) => `export const F = () => (<form><label>L ${field}</label></form>);\n`;
  assert.equal(swap(form('<input placeholder="Email" />'), form('<input placeholder="Correo" />')).decision, undefined);
  assert.equal(swap(form('<input placeholder="Email" />'), form('<input name="email" placeholder="Email" />')).decision, undefined);
  const gone = swap(form('<input placeholder="Email" /><select name="s" aria-label="s" />'), form('<select name="s" aria-label="s" />'));
  assert.equal(gone.decision, 'block');
  assert.match(gone.reason, /the field input "Email" is gone/);
});

test('problems of the guard and of the checker are listed when the gate blocks', () => {
  const { data, cwd } = setup();
  const a = write(cwd, 'src/A.tsx', 'export const = <div>;\n');
  edit(data, cwd, a, comp('A', GOODSTYLE));
  const b = join(cwd, 'src/B.tsx');
  edit(data, cwd, b, comp('B', BADSTYLE));
  const { json } = stop(data, cwd);
  assert.equal(json.decision, 'block');
  assert.match(json.reason, /floor\/token-color/);
  assert.match(json.reason, /Not checked, not blocking: .*src\/A\.tsx: the copy kept before the edit does not parse/);
});
