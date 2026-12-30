import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { main } from '../../plugins/playstyle/scripts/audit.js';

const scratch = realpathSync(mkdtempSync(join(tmpdir(), 'playstyle-audit-')));
test.after(() => rmSync(scratch, { recursive: true, force: true }));
let counter = 0;

const write = (dir, name, content) => {
  const file = join(dir, name);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, content);
};

const DESIGN = [
  '# Design',
  '',
  '## Screen modes',
  '',
  '| Screen | Route | Mode | Why |',
  '|---|---|---|---|',
  '| Places | apps/panel /lugares | Read | text |',
  '| Inbox | apps/panel / | Operate | list |',
  '| Docs | apps/docs /guia | Read | text |',
  '',
  'Dev server: apps/panel http://localhost:5173',
  '',
].join('\n');
const WAIVERS = [
  '| Rule | File | Reason | Date | Decided by |',
  '| --- | --- | --- | --- | --- |',
  '| reflex/no-gradient-text | apps/panel/src/title.css | the brand title is a gradient | 2026-12-08 | owner |',
  '| reflex/no-eyebrow | apps/panel /lugares | eyebrow kept on places | 2026-12-08 | owner |',
  '| floor/min-text-size | apps/panel /lugares | not allowed | 2026-12-08 | owner |',
  '',
].join('\n');

function project({ design = DESIGN } = {}) {
  const cwd = join(scratch, `case-${counter++}`);
  if (design !== null) write(cwd, 'docs/playbook/design.md', design);
  write(cwd, 'docs/playbook/design-waivers.md', WAIVERS);
  write(cwd, 'apps/panel/package.json', '{}');
  write(cwd, 'apps/panel/src/card.css', '.card {\n  color: #ff0000;\n}\n'); // Floor: floor/token-color
  write(cwd, 'apps/panel/src/title.css', '.title {\n  background: linear-gradient(90deg, var(--a), var(--b));\n  -webkit-background-clip: text;\n  color: transparent;\n}\n'); // Reflex, waived
  write(cwd, 'apps/panel/src/other.css', '.t {\n  background: linear-gradient(90deg, var(--a), var(--b));\n  -webkit-background-clip: text;\n  color: transparent;\n}\n'); // Reflex, not waived
  return cwd;
}

async function run(args, opts = {}) {
  let text = '';
  const code = await main(args, { out: { write: (s) => { text += s; } }, probe: async () => true, ...opts });
  return { code, json: JSON.parse(text) };
}

const snapshot = (dir) => readdirSync(dir, { recursive: true }).sort().map((p) => `${p}:${statSync(join(dir, p)).isFile() ? readFileSync(join(dir, p), 'utf8') : ''}`);

test('app scope: Floor before Reflex, the waived Reflex apart with its reason', async () => {
  const cwd = project();
  const { code, json } = await run(['--cwd', cwd, 'apps/panel'], { probe: async () => false });
  assert.equal(code, 0);
  const tiers = json.findings.map((f) => f.tier);
  assert.equal(tiers[0], 'floor');
  assert.ok(tiers.indexOf('reflex') > tiers.lastIndexOf('floor'));
  const floor = json.findings.find((f) => f.rule === 'floor/token-color');
  assert.equal(floor.file, 'apps/panel/src/card.css');
  assert.ok(floor.line > 0);
  assert.ok(json.findings.some((f) => f.rule === 'reflex/no-gradient-text' && f.file === 'apps/panel/src/other.css'));
  assert.ok(!json.findings.some((f) => f.file === 'apps/panel/src/title.css' && f.rule === 'reflex/no-gradient-text'));
  const waived = json.waived.find((f) => f.file === 'apps/panel/src/title.css');
  assert.equal(waived.reason, 'the brand title is a gradient');
  assert.equal(json.scope.app, 'apps/panel');
});

test('route scope keeps only the findings in --files', async () => {
  const cwd = project();
  const { code, json } = await run(['--cwd', cwd, 'apps/panel', '/lugares', '--files', 'apps/panel/src/other.css'], { probe: async () => false });
  assert.equal(code, 0);
  assert.ok(json.findings.length > 0);
  assert.ok(json.findings.every((f) => f.file === 'apps/panel/src/other.css'));
  assert.equal(json.waived.length, 0);
  assert.equal(json.scope.route, 'apps/panel /lugares');
  assert.equal(json.screens.length, 1);
  // a bare route works with a single Dev server line
  const bare = await run(['--cwd', cwd, '/lugares', '--files', 'apps/panel/src/card.css'], { probe: async () => false });
  assert.equal(bare.code, 0);
  assert.deepEqual(bare.json.findings.map((f) => f.file), ['apps/panel/src/card.css']);
});

test('a dev server that does not answer marks the screens and renders nothing', async () => {
  const cwd = project();
  let rendered = 0;
  const { json } = await run(['--cwd', cwd, 'apps/panel'], { probe: async () => false, renderUrls: async () => { rendered += 1; return { findings: [], errors: [] }; } });
  assert.equal(rendered, 0);
  assert.deepEqual(json.screens.map((s) => s.rendered), ['not answering', 'not answering']);
  assert.ok(json.findings.every((f) => f.source === 'static'));
});

test('an app with no Dev server line has its screens marked no dev server', async () => {
  const cwd = project();
  write(cwd, 'apps/docs/package.json', '{}');
  write(cwd, 'apps/docs/a.css', '.a { margin: 0; }\n');
  const { code, json } = await run(['--cwd', cwd, 'apps/docs']);
  assert.equal(code, 0);
  assert.deepEqual(json.screens.map((s) => [s.route, s.rendered]), [['apps/docs /guia', 'no dev server']]);
});

test('rendered findings: a route-cell waiver waives Reflex, never Floor', async () => {
  const cwd = project();
  const urls = [];
  const renderUrls = async (list, options) => {
    urls.push({ list, mode: options.mode });
    return {
      findings: [
        { rule: 'reflex/no-eyebrow', tier: 'reflex', selector: '.kicker', message: 'eyebrow', width: 390 },
        { rule: 'reflex/no-eyebrow', tier: 'reflex', selector: '.kicker', message: 'eyebrow', width: 820 },
        { rule: 'floor/min-text-size', tier: 'floor', selector: '.small', message: 'too small', width: 390 },
        { rule: 'finish/x', tier: 'finish', selector: '.f', message: 'polish', width: 1440 },
      ],
      errors: [],
    };
  };
  const { code, json } = await run(['--cwd', cwd, 'apps/panel', '/lugares', '--files', 'apps/panel/src/card.css'], { renderUrls });
  assert.equal(code, 0);
  assert.deepEqual(urls, [{ list: ['http://localhost:5173/lugares'], mode: 'read' }]);
  assert.deepEqual(json.screens, [{ route: 'apps/panel /lugares', mode: 'read', url: 'http://localhost:5173/lugares', rendered: 'checked' }]);
  const rendered = json.findings.filter((f) => f.source === 'rendered');
  assert.deepEqual(rendered.map((f) => f.rule), ['floor/min-text-size', 'finish/x']);
  assert.equal(rendered[0].url, 'http://localhost:5173/lugares');
  assert.equal(rendered[0].selector, '.small');
  const w = json.waived.find((f) => f.source === 'rendered');
  assert.equal(w.rule, 'reflex/no-eyebrow');
  assert.deepEqual(w.widths, [390, 820]);
  assert.equal(w.reason, 'eyebrow kept on places');
  assert.equal(json.findings[0].tier, 'floor');
});

test('app scope renders every row of the app with its mode', async () => {
  const cwd = project();
  const seen = [];
  const { json } = await run(['--cwd', cwd, 'apps/panel'], { renderUrls: async (list, o) => { seen.push([list[0], o.mode]); return { findings: [], errors: [] }; } });
  assert.deepEqual(seen, [['http://localhost:5173/lugares', 'read'], ['http://localhost:5173/', 'operate']]);
  assert.deepEqual(json.screens.map((s) => s.rendered), ['checked', 'checked']);
});

test('a Landing row passes its mode on', async () => {
  const cwd = project();
  write(cwd, 'docs/playbook/design.md', '## Screen modes\n| Route | Mode |\n|---|---|\n| apps/panel /a | Landing |\n\nDev server: apps/panel http://localhost:5173\n');
  const seen = [];
  const { json } = await run(['--cwd', cwd, 'apps/panel'], { renderUrls: async (list, o) => { seen.push(o.mode); return { findings: [], errors: [] }; } });
  assert.deepEqual(seen, ['landing']);
  assert.deepEqual(json.screens.map((s) => s.mode), ['landing']);
});

test('a render that throws marks the screen error', async () => {
  const cwd = project();
  const { code, json } = await run(['--cwd', cwd, 'apps/panel'], { renderUrls: async () => { throw new Error('boom'); } });
  assert.equal(code, 0);
  assert.deepEqual(json.screens.map((s) => s.rendered), ['error', 'error']);
  assert.ok(json.errors.some((e) => e.includes('boom')));
});

test('an unknown route and a missing design.md exit 2', async () => {
  const cwd = project();
  const unknown = await run(['--cwd', cwd, 'apps/panel', '/nada']);
  assert.equal(unknown.code, 2);
  assert.match(unknown.json.error, /unknown route/);
  const none = await run(['--cwd', project({ design: null }), 'apps/panel']);
  assert.equal(none.code, 2);
  assert.match(none.json.error, /design\.md/);
  assert.equal((await run(['--cwd', cwd])).code, 2);
  assert.equal((await run(['--cwd', cwd, 'apps/missing'])).code, 2);
});

test('the run writes no file in the project', async () => {
  const cwd = project();
  const before = snapshot(cwd);
  await run(['--cwd', cwd, 'apps/panel'], { renderUrls: async () => ({ findings: [], errors: [] }) });
  await run(['--cwd', cwd, '/lugares', '--files', 'apps/panel/src/card.css'], { probe: async () => false });
  assert.deepEqual(snapshot(cwd), before);
});
