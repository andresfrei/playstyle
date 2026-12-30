import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { main } from '../../plugins/playstyle/scripts/gate-stop.js';
import { record } from '../../plugins/playstyle/scripts/gate-record.js';
import { parseDesign, parseDevServers, routeUrl } from '../../plugins/playstyle/scripts/gate-rendered.js';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
delete process.env.CLAUDE_PROJECT_DIR;

const scratch = realpathSync(mkdtempSync(join(tmpdir(), 'playstyle-rgate-')));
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

const SESSION = 'rsess';
const GOOD = "export const A = () => <p style={{ color: 'var(--ink)' }}>hi</p>;\n";
const WAIVERS_HEAD = '| Rule | File | Reason | Date | Decided by |\n| --- | --- | --- | --- | --- |\n';
const DESIGN = [
  '# Design',
  '',
  '## Screen modes',
  '',
  '| Screen | Route | Mode | Why |',
  '|---|---|---|---|',
  '| Places | apps/panel /lugares | Read | text |',
  '| Inbox | `apps/panel /` | Operate | list |',
  '| Mobile | | Operate | not rendered |',
  '',
  'Dev server: apps/panel http://localhost:5173',
  '',
].join('\n');

// One stop of the gate with fakes; returns the parsed output and the calls.
async function stopWith(data, cwd, { renderUrls, probe = async () => true, budgetMs, now, retryMs = 0 } = {}) {
  let text = '';
  const calls = [];
  const probed = [];
  const out = { write: (s) => { text += s; } };
  const fakeRender = renderUrls
    ? async (urls, options) => {
        calls.push({ urls, options });
        return renderUrls(urls, options);
      }
    : null;
  const code = await main({
    input: { session_id: SESSION, cwd },
    data,
    out,
    renderUrls: fakeRender,
    probe: async (url) => { probed.push(url); return probe(url); },
    budgetMs,
    now,
    retryMs,
  });
  assert.equal(code, 0);
  return { json: text === '' ? null : JSON.parse(text), calls, probed };
}

const listOf = (data) => {
  const file = join(data, 'gate', `${SESSION}.json`);
  return existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : null;
};

// A project with one web app: design.md, a package.json and a changed file.
function project(design = DESIGN) {
  const { data, cwd } = setup();
  write(cwd, 'docs/playbook/design.md', design);
  write(cwd, 'apps/panel/package.json', '{}');
  const file = write(cwd, 'apps/panel/src/A.tsx', GOOD);
  record({ session_id: SESSION, cwd, tool_input: { file_path: file } }, { data });
  return { data, cwd, file };
}

const result = (findings = [], errors = []) => ({ findings, errors, summary: {} });
const finding = (rule, tier, width, selector = 'main > p', message = 'a message') => ({ rule, tier, url: 'u', width, selector, message });

// --- parsing ---

test('parseDevServers: plain, list item, backticks, a path in the url, a bad line', () => {
  const text = [
    'Dev server: apps/panel http://localhost:5173',
    '- Dev server: `./apps/web/` `https://localhost:3000/base/`',
    '* dev server: `apps/x http://localhost:1`',
    'Dev server: apps/y ftp://nope',
    'Dev server: apps/z',
    'Not a Dev server: apps/q http://q',
  ].join('\n');
  assert.deepEqual(parseDevServers(text), [
    { dir: 'apps/panel', url: 'http://localhost:5173' },
    { dir: 'apps/web', url: 'https://localhost:3000/base/' },
    { dir: 'apps/x', url: 'http://localhost:1' },
  ]);
});

test('parseDesign: columns found by name in any order, other columns ignored, empty Route skipped', () => {
  const text = [
    '## Screen modes',
    '',
    '| Why | MODE | Screen | route |',
    '|:--|:-:|---|---|',
    '| w | Operate | Inbox | apps/panel / |',
    '| w | read | Guide | `apps/panel   /guia` |',
    '| w | Other | Odd | apps/panel /odd |',
    '| w | Operate | Mobile |  |',
    '',
    '## Other',
    '| Why | Mode | Screen | Route |',
    '| w | Read | Late | apps/panel /late |',
    '',
    '- Dev server: `apps/panel` `http://localhost:5173`',
  ].join('\n');
  const { servers, routes, ignored } = parseDesign(text);
  assert.equal(servers.length, 1);
  assert.deepEqual(ignored, []);
  assert.deepEqual(routes.map((r) => [r.app, r.path, r.mode, r.written, r.bare]), [
    ['apps/panel', '/', 'operate', 'apps/panel /', false],
    ['apps/panel', '/guia', 'read', 'apps/panel /guia', false],
    ['apps/panel', '/odd', undefined, 'apps/panel /odd', false],
  ]);
});

test('parseDesign: a bare path belongs to the only Dev server; with two, or none, it is ignored', () => {
  const table = '## Screen modes\n| Route | Mode |\n|---|---|\n| /lugares | Read |\n| apps/web /x | Operate |\n| apps/gone /y | Read |\n';
  const one = parseDesign(`${table}\nDev server: apps/panel http://localhost:5173\n`);
  assert.deepEqual(one.routes.map((r) => [r.app, r.path, r.bare]), [['apps/panel', '/lugares', true]]);
  assert.deepEqual(one.ignored.map((i) => i.written), ['apps/web /x', 'apps/gone /y']);

  const two = parseDesign(`${table}\nDev server: apps/panel http://localhost:5173\nDev server: apps/web http://localhost:3000\n`);
  assert.deepEqual(two.routes.map((r) => [r.app, r.path]), [['apps/web', '/x']]);
  assert.deepEqual(two.ignored.map((i) => i.written), ['/lugares', 'apps/gone /y']);
  assert.match(two.ignored[0].why, /several Dev server/);

  const none = parseDesign(table);
  assert.deepEqual(none.routes, []);
});

test('routeUrl joins the server url and the path without a double slash', () => {
  assert.equal(routeUrl('http://localhost:5173', '/lugares'), 'http://localhost:5173/lugares');
  assert.equal(routeUrl('http://localhost:5173/', '/'), 'http://localhost:5173/');
  assert.equal(routeUrl('http://localhost:5173/base/', '/a/b'), 'http://localhost:5173/base/a/b');
});

// --- the gate with fakes ---

test('a rendered Floor finding blocks and the app files stay; a fix passes and clears the list', async () => {
  const { data, cwd, file } = project();
  let broken = true;
  const renderUrls = (urls, { mode }) =>
    result(broken && urls[0].endsWith('/lugares') ? [finding('floor/no-sideways-scroll', 'floor', 390, 'html', 'scrolls sideways'), finding('floor/no-sideways-scroll', 'floor', 820, 'html', 'scrolls sideways')] : []);
  const first = await stopWith(data, cwd, { renderUrls });
  assert.equal(first.json.decision, 'block');
  assert.match(first.json.reason, /^playstyle gate: 1 finding\(s\)/);
  // widths collapsed into one line
  assert.match(first.json.reason, /apps\/panel \/lugares @390,820px floor\/no-sideways-scroll \(floor\): html scrolls sideways/);
  assert.match(first.json.reason, /Floor finding must be fixed/);
  assert.match(first.json.reason, /Static checks; rendered apps\/panel: 2 route\(s\)\.$/);
  assert.deepEqual(listOf(data), [file]);
  // each route once, with its mode, at the default widths, one URL at a time
  assert.deepEqual(first.calls.map((c) => [c.urls, c.options.mode, c.options.timeout]), [
    [['http://localhost:5173/lugares'], 'read', 20000],
    [['http://localhost:5173/'], 'operate', 20000],
  ]);
  assert.deepEqual(first.probed, ['http://localhost:5173']);

  broken = false;
  const second = await stopWith(data, cwd, { renderUrls });
  assert.equal(second.json.decision, undefined);
  assert.equal(second.json.systemMessage, 'playstyle gate: 1 changed file(s) pass (static checks; rendered apps/panel: 2 route(s)).');
  assert.deepEqual(listOf(data), []);
});

test('a rendered Reflex finding blocks until a waiver row with the route as File; a Floor row does not help', async () => {
  const { data, cwd, file } = project();
  const renderUrls = (urls) =>
    result(urls[0].endsWith('/lugares') ? [finding('reflex/line-length', 'reflex', 1440, 'main p', 'too wide')] : []);
  const blocked = await stopWith(data, cwd, { renderUrls });
  assert.equal(blocked.json.decision, 'block');
  assert.match(blocked.json.reason, /apps\/panel \/lugares @1440px reflex\/line-length \(reflex\): main p too wide/);
  assert.match(blocked.json.reason, /route as written in design\.md/);
  assert.deepEqual(listOf(data), [file]);

  // Another route, another rule or the app folder alone: not waived.
  write(cwd, 'docs/playbook/design-waivers.md',
    `${WAIVERS_HEAD}| reflex/line-length | apps/panel / | other route | 2026-12-08 | Owner |\n| reflex/line-length | apps/panel | the folder | 2026-12-08 | Owner |\n| reflex/other | apps/panel /lugares | other rule | 2026-12-08 | Owner |\n`);
  assert.equal((await stopWith(data, cwd, { renderUrls })).json.decision, 'block');

  // The route as written, whitespace collapsed.
  write(cwd, 'docs/playbook/design-waivers.md',
    `${WAIVERS_HEAD}| reflex/line-length | apps/panel   /lugares | The owner: "long lines are fine here" | 2026-12-08 | Owner |\n`);
  const passed = await stopWith(data, cwd, { renderUrls });
  assert.equal(passed.json.decision, undefined);
  assert.equal(passed.json.systemMessage, 'playstyle gate: 1 changed file(s) pass, 1 waived Reflex finding(s) (static checks; rendered apps/panel: 2 route(s)).');
  assert.deepEqual(listOf(data), []);
});

test('a bare path in the table is waived by `/path` or by `<app dir> /path`', async () => {
  const design = '## Screen modes\n| Route | Mode |\n|---|---|\n| /lugares | Read |\n\nDev server: apps/panel http://localhost:5173\n';
  const renderUrls = () => result([finding('reflex/line-length', 'reflex', 390)]);
  for (const file of ['/lugares', 'apps/panel /lugares']) {
    const { data, cwd } = project(design);
    assert.equal((await stopWith(data, cwd, { renderUrls })).json.decision, 'block');
    write(cwd, 'docs/playbook/design-waivers.md', `${WAIVERS_HEAD}| reflex/line-length | ${file} | owner: ok | 2026-12-08 | Owner |\n`);
    assert.equal((await stopWith(data, cwd, { renderUrls })).json.decision, undefined, file);
  }
});

test('a Floor finding is not waived by a row, and Finish findings never block', async () => {
  const { data, cwd } = project();
  write(cwd, 'docs/playbook/design-waivers.md', `${WAIVERS_HEAD}| floor/contrast | apps/panel /lugares | no | 2026-12-08 | Owner |\n`);
  const floor = () => result([finding('floor/contrast', 'floor', 390)]);
  assert.equal((await stopWith(data, cwd, { renderUrls: floor })).json.decision, 'block');
  const finish = () => result([finding('finish/straggler', 'finish', 390)]);
  const r = await stopWith(data, cwd, { renderUrls: finish });
  assert.equal(r.json.decision, undefined);
  assert.match(r.json.systemMessage, /pass \(static checks; rendered apps\/panel: 2 route\(s\)\)\.$/);
  assert.deepEqual(listOf(data), []);
});

test('a dev server that does not answer: static checks only, said so, no block, no render', async () => {
  const { data, cwd } = project();
  const r = await stopWith(data, cwd, { probe: async () => false, renderUrls: () => { throw new Error('must not render'); } });
  assert.equal(r.json.decision, undefined);
  assert.equal(r.json.systemMessage, 'playstyle gate: 1 changed file(s) pass (static checks only: apps/panel dev server http://localhost:5173 did not answer, static only).');
  assert.equal(r.calls.length, 0);
  assert.deepEqual(listOf(data), []);
});

test('static findings still block when the server does not answer, and the reason says so', async () => {
  const { data, cwd } = project();
  const bad = write(cwd, 'apps/panel/src/B.tsx', "export const B = () => <p style={{ color: '#ff0000' }}>hi</p>;\n");
  record({ session_id: SESSION, cwd, tool_input: { file_path: bad } }, { data });
  const r = await stopWith(data, cwd, { probe: async () => false });
  assert.equal(r.json.decision, 'block');
  assert.match(r.json.reason, /floor\/token-color/);
  assert.match(r.json.reason, /did not answer/);
  assert.equal(listOf(data).length, 1);
});

test('a render error warns without blocking and keeps the app files', async () => {
  const { data, cwd, file } = project();
  const errors = [
    { url: 'u', width: 390, message: 'The page answered 404' },
    { url: 'u', width: 820, message: 'The page answered 404' },
  ];
  const r = await stopWith(data, cwd, { renderUrls: (urls) => (urls[0].endsWith('/lugares') ? result([], errors) : result()) });
  assert.equal(r.json.decision, undefined);
  assert.match(r.json.systemMessage, /^playstyle gate could not run: apps\/panel \/lugares @390,820px: The page answered 404/);
  assert.deepEqual(listOf(data), [file]);

  // A thrown error, too.
  const t = await stopWith(data, cwd, { renderUrls: () => { throw new Error('Chromium crashed\nmore'); } });
  assert.equal(t.json.decision, undefined);
  assert.match(t.json.systemMessage, /could not be rendered: Chromium crashed/);
  assert.deepEqual(listOf(data), [file]);
});

test('static findings block and the reason mentions a rendered error in one line', async () => {
  const { data, cwd } = project();
  const bad = write(cwd, 'apps/panel/src/B.tsx', "export const B = () => <p style={{ color: '#ff0000' }}>hi</p>;\n");
  record({ session_id: SESSION, cwd, tool_input: { file_path: bad } }, { data });
  const r = await stopWith(data, cwd, { renderUrls: () => result([], [{ url: 'u', width: 390, message: 'The page did not load: boom' }]) });
  assert.equal(r.json.decision, 'block');
  assert.match(r.json.reason, /floor\/token-color/);
  assert.match(r.json.reason, /Static checks only\.$/);
  assert.match(r.json.reason, /Not rendered, not blocking: apps\/panel \/lugares @390px: The page did not load: boom; apps\/panel \/ @390px/);
});

test('only an app with a changed file renders', async () => {
  const design = [
    '## Screen modes', '| Route | Mode |', '|---|---|', '| apps/panel /a | Read |', '| apps/web /b | Operate |', '',
    'Dev server: apps/panel http://localhost:5173', 'Dev server: apps/web http://localhost:3000', '',
  ].join('\n');
  const { data, cwd } = project(design);
  const r = await stopWith(data, cwd, { renderUrls: () => result() });
  assert.deepEqual(r.probed, ['http://localhost:5173']);
  assert.deepEqual(r.calls.map((c) => c.urls[0]), ['http://localhost:5173/a']);
  assert.match(r.json.systemMessage, /\(static checks; rendered apps\/panel: 1 route\(s\)\)\.$/);
});

test('rows that cannot be rendered are reported in the message', async () => {
  const design = `${DESIGN}\n| Odd | apps/gone /x | Read | no server |\n`.replace('\nDev server', '| Odd | apps/gone /x | Read | no server |\n\nDev server');
  const { data, cwd } = project(design);
  const r = await stopWith(data, cwd, { renderUrls: () => result() });
  assert.match(r.json.systemMessage, /not rendered: apps\/gone \/x \(no Dev server line for apps\/gone\)/);
});

test('with no Dev server line the message is the static one, exactly', async () => {
  const { data, cwd } = project('# Design\n\n## Screen modes\n| Route | Mode |\n|---|---|\n| apps/panel /a | Read |\n');
  const r = await stopWith(data, cwd, { renderUrls: () => { throw new Error('must not render'); } });
  assert.equal(r.json.systemMessage, 'playstyle gate: 1 changed file(s) pass (static checks only).');
});

test('an unreadable design.md warns without blocking and keeps the files', async () => {
  const { data, cwd, file } = project();
  rmSync(join(cwd, 'docs/playbook/design.md'));
  mkdirSync(join(cwd, 'docs/playbook/design.md')); // a folder: reading it fails
  const r = await stopWith(data, cwd, { renderUrls: () => result() });
  assert.equal(r.json.decision, undefined);
  assert.match(r.json.systemMessage, /^playstyle gate could not run: docs\/playbook\/design\.md could not be read/);
  assert.deepEqual(listOf(data), [file]);
});

test('the rendering budget: the routes left are skipped, warned, and the files stay', async () => {
  const { data, cwd, file } = project();
  const r = await stopWith(data, cwd, { renderUrls: () => result(), budgetMs: 0 });
  assert.equal(r.json.decision, undefined);
  assert.match(r.json.systemMessage, /rendering budget of 0 s used up, not rendered: apps\/panel \/lugares, apps\/panel \//);
  assert.deepEqual(listOf(data), [file]);
});

test('the budget counts from the start of the hook: a route is skipped when the reserve for one does not fit', async () => {
  const { data, cwd, file } = project();
  // The hook starts at t=0; the static checks and the probe take 200 s, so a route (reserve 3 x 25 s)
  // no longer fits under the 240 s cap.
  let t = 0;
  const now = () => t;
  const probe = async () => { t = 200000; return true; };
  const r = await stopWith(data, cwd, { renderUrls: () => { throw new Error('must not render'); }, probe, now });
  assert.equal(r.calls.length, 0);
  assert.equal(r.json.decision, undefined);
  assert.match(r.json.systemMessage, /rendering budget of 240 s used up, not rendered: apps\/panel \/lugares, apps\/panel \//);
  assert.deepEqual(listOf(data), [file]);

  // Early enough, the routes fit: 160 s + 75 s < 240 s.
  t = 0;
  const early = await stopWith(data, cwd, { renderUrls: () => result(), probe: async () => { t = 160000; return true; }, now });
  assert.equal(early.calls.length, 2);
  assert.equal(early.json.systemMessage, 'playstyle gate: 1 changed file(s) pass (static checks; rendered apps/panel: 2 route(s)).');
});

test('a route is not started when the time spent on the previous ones leaves no reserve', async () => {
  const { data, cwd, file } = project();
  let t = 0;
  // The first route takes 170 s: 170 + 75 > 240, so the second does not start.
  const r = await stopWith(data, cwd, { renderUrls: () => { t += 170000; return result(); }, now: () => t });
  assert.equal(r.calls.length, 1);
  assert.match(r.json.systemMessage, /rendering budget of 240 s used up, not rendered: apps\/panel \/ \(/);
  assert.deepEqual(listOf(data), [file]);
});

test('the waiver File with backticks inside still matches the route', async () => {
  const { data, cwd } = project();
  const renderUrls = (urls) => result(urls[0].endsWith('/lugares') ? [finding('reflex/line-length', 'reflex', 390)] : []);
  assert.equal((await stopWith(data, cwd, { renderUrls })).json.decision, 'block');
  write(cwd, 'docs/playbook/design-waivers.md', `${WAIVERS_HEAD}| reflex/line-length | \`apps/panel\` \`/lugares\` | owner: ok | 2026-12-08 | Owner |\n`);
  assert.equal((await stopWith(data, cwd, { renderUrls })).json.decision, undefined);
});

test('parseDesign: a Landing row gives landing in any letter case, an unknown word gives no mode', () => {
  const table = '## Screen modes\n| Route | Mode |\n|---|---|\n| /a | Landing |\n| /b | LANDING |\n| /c | `landing` |\n| /d | Landing page |\n\nDev server: apps/panel http://localhost:5173\n';
  assert.deepEqual(parseDesign(table).routes.map((r) => r.mode), ['landing', 'landing', 'landing', undefined]);
});

test('a Landing row reaches the renderer as landing', async () => {
  const { data, cwd } = project('## Screen modes\n| Route | Mode |\n|---|---|\n| apps/panel /a | Landing |\n\nDev server: apps/panel http://localhost:5173\n');
  const { calls } = await stopWith(data, cwd, { renderUrls: () => result() });
  assert.deepEqual(calls.map((c) => c.options.mode), ['landing']);
});

test('parseDesign: a header like "Mode (Read/Operate)" or "Route (app path)" is found by its first word', () => {
  const text = [
    '## Screen modes', '| Screen | Route (app path) | Mode (Read/Operate) |', '|---|---|---|',
    '| Inbox | apps/panel /a | Read |', '', 'Dev server: apps/panel http://localhost:5173',
  ].join('\n');
  const { routes, notes } = parseDesign(text);
  assert.deepEqual(routes.map((r) => [r.app, r.path, r.mode]), [['apps/panel', '/a', 'read']]);
  assert.deepEqual(notes, []);
});

test('a Screen modes table with no Route column is noted, only when there are Dev server lines', async () => {
  const table = '## Screen modes\n| Screen | Mode |\n|---|---|\n| Inbox | Read |\n';
  assert.deepEqual(parseDesign(`${table}\nDev server: apps/panel http://localhost:5173\n`).notes, ['Screen modes has no Route column']);
  const { data, cwd } = project(`${table}\nDev server: apps/panel http://localhost:5173\n`);
  const r = await stopWith(data, cwd, { renderUrls: () => result() });
  assert.equal(r.json.systemMessage, 'playstyle gate: 1 changed file(s) pass (static checks only: Screen modes has no Route column).');
  const none = project(table);
  const q = await stopWith(none.data, none.cwd, { renderUrls: () => result() });
  assert.equal(q.json.systemMessage, 'playstyle gate: 1 changed file(s) pass (static checks only).');
});

test('a floor/no-load-errors finding is rendered once more and only the second result counts', async () => {
  const flake = finding('floor/no-load-errors', 'floor', 390, 'script', 'The script http://localhost:5173/src/main.tsx?t=1 failed to load');
  // Clean the second time: passes.
  const { data, cwd } = project();
  const seen = new Map();
  const once = (urls) => {
    const n = (seen.get(urls[0]) ?? 0) + 1;
    seen.set(urls[0], n);
    return result(urls[0].endsWith('/lugares') && n === 1 ? [flake] : []);
  };
  const r = await stopWith(data, cwd, { renderUrls: once });
  assert.equal(r.json.decision, undefined);
  assert.equal(r.calls.length, 3); // /lugares twice, / once
  assert.equal(r.json.systemMessage, 'playstyle gate: 1 changed file(s) pass (static checks; rendered apps/panel: 2 route(s)).');

  // Still there the second time: blocks, one line.
  record({ session_id: SESSION, cwd, tool_input: { file_path: join(cwd, 'apps/panel/src/A.tsx') } }, { data });
  const both = await stopWith(data, cwd, { renderUrls: (urls) => result(urls[0].endsWith('/lugares') ? [flake] : []) });
  assert.equal(both.json.decision, 'block');
  assert.match(both.json.reason, /apps\/panel \/lugares @390px floor\/no-load-errors \(floor\)/);
  assert.equal(both.calls.length, 3);
});

// --- end to end: a real server, a real Chromium ---

test('end to end: a page that scrolls sideways blocks, the passing page lets the stop pass', async () => {
  const fixtures = join(root, 'tests/fixtures/rendered/floor/no-sideways-scroll');
  let page = readFileSync(join(fixtures, 'fail.html'));
  const server = createServer((req, res) => {
    res.writeHead(200, { 'content-type': 'text/html' });
    res.end(page);
  });
  await new Promise((done) => server.listen(0, '127.0.0.1', done));
  const url = `http://127.0.0.1:${server.address().port}`;
  try {
    const design = `## Screen modes\n\n| Screen | Route | Mode |\n|---|---|---|\n| Home | apps/panel / | Operate |\n\n- Dev server: \`apps/panel\` ${url}\n`;
    const { data, cwd, file } = project(design);
    let text = '';
    const stopNow = async () => {
      text = '';
      await main({ input: { session_id: SESSION, cwd }, data, out: { write: (s) => { text += s; } } });
      return JSON.parse(text);
    };

    const blocked = await stopNow();
    assert.equal(blocked.decision, 'block', text);
    assert.match(blocked.reason, /apps\/panel \/ @390,820px floor\/no-sideways-scroll \(floor\): /);
    assert.deepEqual(listOf(data), [file]);

    page = readFileSync(join(fixtures, 'pass.html'));
    const passed = await stopNow();
    assert.equal(passed.decision, undefined, text);
    assert.equal(passed.systemMessage, 'playstyle gate: 1 changed file(s) pass (static checks; rendered apps/panel: 1 route(s)).');
    assert.deepEqual(listOf(data), []);
  } finally {
    await new Promise((done) => server.close(done));
  }
});

test('end to end: a server that is not there gives static checks only', async () => {
  const server = createServer();
  await new Promise((done) => server.listen(0, '127.0.0.1', done));
  const port = server.address().port;
  await new Promise((done) => server.close(done)); // the port is free now: nothing answers
  const { data, cwd } = project(`## Screen modes\n| Route | Mode |\n|---|---|\n| apps/panel / | Operate |\n\nDev server: apps/panel http://127.0.0.1:${port}\n`);
  let text = '';
  await main({ input: { session_id: SESSION, cwd }, data, out: { write: (s) => { text += s; } } });
  const json = JSON.parse(text);
  assert.equal(json.decision, undefined);
  assert.match(json.systemMessage, /static checks only: apps\/panel dev server http:\/\/127\.0\.0\.1:\d+ did not answer/);
});
