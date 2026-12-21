// What the gate's message says about the classes of the Tailwind apps of the files changed.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { main } from '../../plugins/playstyle/scripts/gate-stop.js';
import { beforeFile, readBefore, writeBefore } from '../../plugins/playstyle/scripts/gate-before.js';
import { sessionFile, writeList } from '../../plugins/playstyle/scripts/gate-record.js';
import { STATIC_RULES } from '../../plugins/playstyle/checker/static/index.js';
import { loadRuleMeta, runStatic } from '../../plugins/playstyle/checker/static/run.js';

delete process.env.CLAUDE_PROJECT_DIR;
const scratch = realpathSync(mkdtempSync(join(tmpdir(), 'playstyle-tw-')));
test.after(() => rmSync(scratch, { recursive: true, force: true }));
let counter = 0;

const SESSION = 's-tw';
const comp = (...body) => `export const A = () => (<div>\n${body.join('\n')}\n</div>);\n`;
const PLAIN = comp('<p className="p-4">a</p>');
const RED = "<p style={{ color: '#ff0000' }}>hi</p>";
const BLUE = "<p style={{ color: '#0000ff' }}>hi</p>";
const CSS = '@import "tailwindcss"; @import "./x.css";\n';

// An app under `dir`, Tailwind's with a theme file that is not there, or without Tailwind.
const app = (dir = '.', tailwind = true) => ({
  [join(dir, 'package.json')]: '{}',
  [join(dir, 'src/index.css')]: tailwind ? CSS : '.a { margin: 0; }\n',
  [join(dir, 'src/A.tsx')]: PLAIN,
});

const write = (file, content) => {
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, content);
};

// A project with `files`, then the files of `edits` changed (with their copies), then one stop.
async function stop(files, edits, options = {}) {
  const dir = join(scratch, `case-${counter++}`);
  const data = join(dir, 'data');
  const cwd = join(dir, 'project');
  for (const [name, content] of Object.entries(files)) write(join(cwd, name), content);
  const changed = [];
  for (const [name, content] of Object.entries(edits)) {
    const file = join(cwd, name);
    changed.push(file);
    writeBefore(beforeFile(SESSION, data), { ...readBefore(beforeFile(SESSION, data)), [file]: files[name] ?? null });
    write(file, content);
  }
  writeList(sessionFile(SESSION, data), changed);
  let text = '';
  await main({ input: { session_id: SESSION, cwd }, data, out: { write: (t) => (text += t) }, ...options });
  return JSON.parse(text);
}

const meta = loadRuleMeta();
// The rules that do not read classes and run on the web, by tier.
const unread = (finish) =>
  STATIC_RULES.filter((r) => r.classes === 'unread' && (meta.get(r.id).tier === 'finish') === finish)
    .filter((r) => meta.get(r.id).platforms.includes('web') && (r.platforms?.includes('web') ?? true))
    .map((r) => r.id);
const CLASSES = (name) => `Tailwind classes in ${name} were not checked by ${unread(false).join(', ')}.`;
const THEME = (name, from) =>
  `Tailwind theme of ${name}: not found: ./x.css (from ${from}), so its palette colours, default text sizes and off-scale values were not checked.`;
const BOTH = `${CLASSES('this project')} ${THEME('this project', 'src/index.css')}`;
const PASS = 'playstyle gate: 1 changed file(s) pass (static checks only).';
const OLDER = '1 older finding(s) stay in the files changed, not blocking (Floor: 1, Reflex: 0); /playstyle:audit lists them.';

test('a pass names the unread Floor and Reflex rules and the missing theme file, no Finish rule', async () => {
  assert.ok(unread(false).includes('floor/contrast'));
  assert.ok(unread(true).length > 0);
  const json = await stop(app(), { 'src/A.tsx': comp('<p className="p-4">b</p>') });
  assert.equal(json.decision, undefined);
  assert.equal(json.systemMessage, `${PASS} ${BOTH}`);
});

test('a block says the same after the older findings', async () => {
  const files = { ...app(), 'src/A.tsx': comp('<p className="p-4">a</p>', RED) };
  const json = await stop(files, { 'src/A.tsx': comp('<p className="p-4">a</p>', RED, BLUE) });
  assert.equal(json.decision, 'block');
  assert.ok(json.reason.startsWith('playstyle gate: 1 finding(s)'));
  assert.ok(json.reason.endsWith(`${OLDER}\n${CLASSES('this project')}\n${THEME('this project', 'src/index.css')}\nStatic checks only.`), json.reason);
});

test('a pass with older findings has both', async () => {
  const files = { ...app(), 'src/A.tsx': comp('<p className="p-4">a</p>', RED) };
  const json = await stop(files, { 'src/A.tsx': comp('<p className="p-4">b</p>', RED) });
  assert.equal(json.systemMessage, `${PASS} ${OLDER} ${BOTH}`);
});

test('an app without Tailwind gets neither', async () => {
  const json = await stop(app('.', false), { 'src/A.tsx': comp('<p className="p-4">b</p>') });
  assert.equal(json.systemMessage, PASS);
});

test('a Tailwind app nested under the root with no changed file is not named', async () => {
  const json = await stop({ ...app('.', false), ...app('apps/web') }, { 'src/A.tsx': comp('<p className="p-4">b</p>') });
  assert.equal(json.systemMessage, PASS);
});

test('of two sibling apps only the one with a changed file is named', async () => {
  const files = { ...app('apps/web'), ...app('apps/other') };
  const json = await stop(files, { 'apps/web/src/A.tsx': comp('<p className="p-4">b</p>') });
  assert.equal(json.systemMessage, `${PASS} ${CLASSES('apps/web')} ${THEME('apps/web', 'apps/web/src/index.css')}`);
});

test('the warning of a gate that could not run says it for the app that was checked', async () => {
  const json = await stop(app(), { 'src/A.tsx': comp('<p className="p-4">b</p>'), 'src/B.tsx': 'export const = <div>;\n' });
  assert.match(json.systemMessage, /^playstyle gate could not run: src\/B\.tsx: /);
  assert.ok(json.systemMessage.endsWith(`. ${BOTH}`), json.systemMessage);
});

test('an app whose check failed whole says nothing, and a run with no summary.tailwind has none', async () => {
  const edits = { 'src/A.tsx': comp('<p className="p-4">b</p>') };
  const failed = await stop(app(), edits, {
    runStatic: (options) => {
      const result = runStatic(options);
      result.summary.errors.push({ file: null, message: 'boom' });
      return result;
    },
  });
  assert.equal(failed.systemMessage, 'playstyle gate could not run: boom');
  const none = await stop(app(), edits, { runStatic: () => ({ findings: [], summary: { errors: [] } }) });
  assert.equal(none.systemMessage, PASS);
});
