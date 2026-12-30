import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { launch } from './browser.js';
import { checkUrls, rules } from '../../plugins/playstyle/checker/rendered/index.js';

const script = resolve(dirname(fileURLToPath(import.meta.url)), '../../plugins/playstyle/scripts/check-rendered.js');
const dir = mkdtempSync(join(tmpdir(), 'playstyle-piece-'));
let browser;
before(async () => {
  browser = await launch();
});
after(async () => {
  await browser.close();
  rmSync(dir, { recursive: true, force: true });
});

let files = 0;
// A meta given as null is left out of the page.
const page = (body, { mode = 'piece', size = '1080x1350', seen = null, style = '' } = {}) => {
  const meta = (name, content) => (content === null ? '' : `<meta name="${name}" content="${content}">`);
  const file = join(dir, `${files++}.html`);
  writeFileSync(
    file,
    `<!doctype html><html lang="en"><head><meta charset="utf-8">${meta('playstyle-mode', mode)}${meta('playstyle:size', size)}${meta('playstyle:seen', seen)}<title>t</title>` +
      `<style>body{margin:0;font:40px/1.3 sans-serif;color:#111;background:#fff}${style}</style></head><body>${body}</body></html>`,
  );
  return pathToFileURL(file).href;
};
const PLAIN = '<h1>Adopt a friend</h1>';

const check = (urls, options = {}) => checkUrls([urls].flat(), { settleMs: 0, browser, ...options });

// A rule that says the window and the piece it was given.
const spy = {
  id: 'reflex/example',
  tier: 'reflex',
  check: async (p, ctx) => {
    const size = await p.evaluate(() => `${innerWidth}x${innerHeight}`);
    return [{ selector: 'body', message: `${size} ${ctx.width} ${ctx.widths} ${ctx.piece?.format}` }];
  },
};
const spied = (result) => result.findings.map((f) => [f.width, f.message]);

test('a piece is rendered once, at its own size, whatever the widths say', async () => {
  const url = page(PLAIN);
  const result = await check(url, { widths: [390, 820, 1440], rules: [spy] });
  assert.deepEqual(result.errors, []);
  assert.deepEqual(spied(result), [[1080, '1080x1350 1080 1080 post']]);
  assert.deepEqual(result.summary.widths, []);
  assert.deepEqual(result.summary.pieces, [{ url, format: 'post', width: 1080, height: 1350 }]);
});

test('a piece and a screen in one run', async () => {
  const piece = page(PLAIN, { size: '900x900', seen: 'phone' });
  const screen = page(PLAIN, { mode: null, size: null });
  const result = await check([screen, piece], { widths: [390, 820], rules: [spy] });
  assert.deepEqual(result.errors, []);
  assert.deepEqual(spied(result), [
    [390, '390x900 390 390,820 undefined'],
    [820, '820x900 820 390,820 undefined'],
    [900, '900x900 900 900 null'],
  ]);
  assert.deepEqual(result.summary.widths, [390, 820]);
  assert.deepEqual(result.summary.pieces, [{ url: piece, format: null, width: 900, height: 900 }]);
  assert.ok(!('pieces' in (await check(screen, { widths: [390], rules: [spy] })).summary));
});

test('a piece runs no rule of use or movement, and a screen none of a piece', async () => {
  const probe = rules.map((rule) => ({
    id: rule.id,
    tier: rule.tier,
    modes: rule.modes,
    except: rule.except,
    appliesAt: rule.appliesAt,
    check: async () => [{ selector: 'body', message: 'ran' }],
  }));
  const ran = async (url) => (await check(url, { widths: [390], rules: probe })).findings.map((f) => f.rule).sort();
  assert.deepEqual(await ran(page(PLAIN)), [
    'finish/few-sizes',
    'finish/heading-rhythm',
    'finish/sharp-pictures',
    'finish/straggler',
    'floor/contrast',
    'floor/min-text-size',
    'floor/no-load-errors',
    'floor/scannable-code',
    'floor/text-on-picture',
    'floor/text-overflow',
    'reflex/clear-margins',
    'reflex/few-words',
    'reflex/line-length',
    'reflex/no-card-trio',
    'reflex/no-false-steps',
    'reflex/no-pattern-ground',
    'reflex/no-tracked-caps',
    'reflex/title-from-afar',
  ]);
  const screen = await ran(page(PLAIN, { mode: null }));
  assert.ok(screen.includes('floor/tap-target') && screen.includes('floor/no-sideways-scroll'));
  const catalogOnly = (id) => rules.find((r) => r.id === id).modes?.join() === 'piece';
  assert.deepEqual(screen.filter(catalogOnly), []);
});

test('except leaves out a rule that listens to the load too', async () => {
  const listening = { ...spy, except: ['piece'], setup: () => async () => [{ selector: 'window', message: 'ran' }] };
  const ran = async (options) => (await check(page(PLAIN, options), { widths: [390], rules: [listening] })).findings.length;
  assert.equal(await ran(), 0);
  assert.equal(await ran({ mode: 'read' }), 1);
  assert.equal(await ran({ mode: null }), 1);
});

test('a forced mode makes a piece a screen, and the option piece needs no meta', async () => {
  const forced = await check(page(PLAIN), { mode: 'read', widths: [390], rules: [spy] });
  assert.deepEqual(spied(forced), [[390, '390x900 390 390 undefined']]);
  assert.ok(!('pieces' in forced.summary));
  const told = await check(page(PLAIN, { mode: null }), { mode: 'piece', rules: [spy] });
  assert.deepEqual(spied(told), [[1080, '1080x1350 1080 1080 post']]);
});

test('a piece that lacks its size, or where it is seen, is an error that says what to write', async () => {
  for (const [options, message] of [
    [{ size: null }, /playstyle:size/],
    [{ size: 'big' }, /cannot be read.*playstyle:size/],
    [{ size: '1000x1000' }, /not a size of the table.*playstyle:seen/],
    [{ seen: 'desk' }, /playstyle:seen/],
  ]) {
    const url = page(PLAIN, options);
    const result = await check(url, { widths: [390, 820], rules: [spy] });
    assert.deepEqual(result.findings, []);
    assert.equal(result.errors.length, 1, JSON.stringify(options));
    assert.equal(result.errors[0].url, url);
    assert.match(result.errors[0].message, message);
    assert.deepEqual(result.summary.widths, []);
  }
});

test('the command takes --mode piece, and gives 2 for a piece with no size', () => {
  const run = (...args) => spawnSync(process.execPath, [script, ...args], { encoding: 'utf8' });
  const bad = run(page(PLAIN, { mode: null, size: null }), '--mode', 'piece');
  assert.equal(bad.status, 2, bad.stderr);
  assert.match(JSON.parse(bad.stdout).errors[0].message, /playstyle:size/);
  const good = run('--mode', 'piece', page(PLAIN, { mode: null }));
  assert.equal(good.status, 0, good.stderr + good.stdout);
  assert.equal(JSON.parse(good.stdout).summary.pieces[0].format, 'post');
});

const only = (id) => [rules.find((r) => r.id === id)];
const found = async (id, body, options) => {
  const result = await check(page(body, options), { widths: [390], rules: only(id) });
  assert.deepEqual(result.errors, []);
  return result.findings.length;
};

test('straggler applies to a piece, and groups the words of a line by their seen size', async () => {
  const id = 'finish/straggler';
  const style = 'h1{font:700 90px/1.2 sans-serif;margin:60px;width:700px}';
  const alone = '<h1>Adopt a friend of<br>yours<br></h1>';
  assert.equal(await found(id, alone, { style }), 1);
  // A width at which a screen is not looked at.
  assert.equal(await found(id, alone, { style, size: '900x900', seen: 'phone' }), 1);
  // The last word sits 8 px lower, on the same line: about 3 px as seen.
  const lowered = '<h1>Adopt a<br>friend <span style="position:relative;top:8px">today</span></h1>';
  assert.equal(await found(id, lowered, { style }), 0);
  assert.equal(await found(id, lowered, { style, mode: null, size: null }), 1);
});

test('straggler reads the lines of a turned heading along the turn', async () => {
  const id = 'finish/straggler';
  const base = 'h1{font:700 90px/1.1 sans-serif;margin:0;position:absolute;left:200px;top:400px;width:800px}';
  const pair = '<h1>Batteries do<br>not go in<br>the <small>bin</small></h1>';
  const alone = '<h1>Batteries do<br>not go in the<br>bin</h1>';
  const turns = ['h1{transform:rotate(-16deg)}', 'h1{rotate:30deg}', 'body{transform:rotate(-8deg)}', 'h1{writing-mode:vertical-rl;height:900px}', 'h1{transform:rotate(180deg)}'];
  for (const turn of turns) {
    assert.equal(await found(id, pair, { style: base + turn }), 0, turn);
    assert.equal(await found(id, alone, { style: base + turn }), 1, turn);
  }
});

const tiles = (side, extra = '') => {
  const tile = (name, more = '') =>
    `<div style="${more}"><svg style="width:${side}px;height:${side}px" viewBox="0 0 8 8"><circle cx="4" cy="4" r="4"/></svg><h3>${name}</h3><p>Every file is kept safe.</p></div>`;
  return `<div style="display:grid;grid-template-columns:repeat(3,300px);gap:20px;margin:60px;align-items:start">${tile('One')}${tile('Two', extra)}${tile('Three')}</div>`;
};

test('no-card-trio takes an icon and a row at their seen size', async () => {
  const id = 'reflex/no-card-trio';
  // 200 px drawn are 72 seen: an icon, and on a screen a picture.
  assert.equal(await found(id, tiles(200)), 1);
  assert.equal(await found(id, tiles(200), { mode: 'landing' }), 0);
  // 8 px of difference between the tops are 3 seen: the same row.
  assert.equal(await found(id, tiles(120, 'margin-top:8px')), 1);
  // 16 px drawn are under 6 seen: no icon.
  assert.equal(await found(id, tiles(16)), 0);
  assert.equal(await found(id, tiles(300)), 0);
});

const grid = (thick, period) =>
  `.ground{width:1080px;height:1350px;background-image:linear-gradient(to right,#ccc ${thick}px,transparent ${thick}px),linear-gradient(to bottom,#ccc ${thick}px,transparent ${thick}px);background-size:${period}px ${period}px}`;

test('no-pattern-ground looks at the whole piece, with no heading, at its seen size', async () => {
  const id = 'reflex/no-pattern-ground';
  const body = '<div class="ground"><p>Adopt a friend</p></div>';
  // 6 px lines every 200 px: thin and close as seen, and not so on a screen.
  assert.equal(await found(id, body, { style: grid(6, 200) }), 1);
  assert.equal(await found(id, `<h1>Adopt</h1>${body}`, { style: grid(6, 200) }), 1);
  assert.equal(await found(id, body, { style: grid(20, 200) }), 0);
  assert.equal(await found(id, body, { style: grid(6, 400) }), 0);
  const dots = (radius) =>
    `.ground{width:1080px;height:1350px;background-image:radial-gradient(circle,#999 ${radius}px,transparent ${radius + 1}px);background-size:100px 100px}`;
  assert.equal(await found(id, body, { style: dots(8) }), 1);
  assert.equal(await found(id, body, { style: dots(30) }), 0);
  // Everything placed by hand: the body has no height of its own.
  const placed = '<div class="ground" style="position:absolute;top:0"></div>';
  assert.equal(await found(id, placed, { style: grid(6, 200) }), 1);
});

test('no-false-steps and heading-rhythm measure a piece as they do a screen', async () => {
  const steps = (tag) => `<${tag}><p>01 Fast</p><p>02 Safe</p><p>03 Open</p></${tag}>`;
  assert.equal(await found('reflex/no-false-steps', steps('div')), 1);
  assert.equal(await found('reflex/no-false-steps', `<h2>How it works</h2>${steps('div')}`), 0);
  const block = (above, below) =>
    `<p style="margin:0">Before</p><h2 style="margin:${above}px 0 ${below}px">Title</h2><p style="margin:0">After</p>`;
  assert.equal(await found('finish/heading-rhythm', block(20, 60)), 1);
  assert.equal(await found('finish/heading-rhythm', block(60, 20)), 0);
});
