import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { launch, run, fixtureUrl } from './browser.js';
import { checkUrls, rules } from '../../plugins/playstyle/checker/rendered/index.js';
import { installHelpers } from '../../plugins/playstyle/checker/rendered/dom.js';

const ALL = [390, 820, 1440];
let browser;
before(async () => {
  browser = await launch();
});
after(async () => {
  await browser.close();
});

const MOVING = 'floor/moving-content';
const PHONE = 'finish/same-on-phone';
const selectors = (findings) => findings.map((f) => f.selector);
const messageOf = (findings, selector) => findings.find((f) => f.selector === selector)?.message;

// Side by side, since most of their time is the wait of floor/moving-content for a late stop.
describe('the movement of a landing and its phone', { concurrency: 4 }, () => {

test('floor/moving-content passes short, still, decorative and progress movement, and quiet media', async () => {
  assert.deepEqual(await run(browser, MOVING, 'pass', { widths: ALL }), []);
});

test('floor/moving-content fails each thing that moves for more than 5 s with no control', async () => {
  const findings = await run(browser, MOVING, 'fail');
  assert.deepEqual(selectors(findings).sort(), [
    '#bounce', '#chart', '#endless', '#grow', '#inset', '#long', '#looping', '#margin',
    '#photo', '#scripted', '#six', '#spin', '#ticker', '#track', '#turn', '#twice',
  ]);
  assert.match(messageOf(findings, '#long'), /^Content moves for 5\.1 s by itself, more than 5 s, /);
  assert.match(messageOf(findings, '#long'), /no visible button to pause it \(pausing under the pointer does not count\)/);
  assert.match(messageOf(findings, '#twice'), /for 5\.2 s/);
  assert.match(messageOf(findings, '#endless'), /^Content moves without end by itself/);
  assert.match(messageOf(findings, '#ticker'), /^A marquee/);
  assert.match(messageOf(findings, '#looping'), /^A video with no controls plays by itself in a loop/);
  assert.match(messageOf(findings, '#six'), /by itself for 6 s/);
  assert.equal(findings[0].tier, 'floor');
});

test('floor/moving-content runs at every width', async () => {
  const findings = await run(browser, MOVING, 'no-control', { widths: ALL });
  assert.deepEqual(findings.map((f) => [f.width, f.selector]), ALL.map((w) => [w, '#offers']));
});

test('floor/moving-content takes a button named pause or stop as the control', async () => {
  assert.deepEqual(await run(browser, MOVING, 'control'), []);
  assert.deepEqual(await run(browser, MOVING, 'control-label'), []);
});

test('floor/moving-content fails sound that starts by itself, with a pause button too', async () => {
  const findings = await run(browser, MOVING, 'sound');
  assert.deepEqual(selectors(findings), ['#jingle', '#shown', '#talk']);
  assert.match(findings[0].message, /^The audio plays sound by itself/);
  assert.match(findings[2].message, /^The video plays sound by itself/);
});

test('floor/moving-content runs only on a landing', async () => {
  assert.deepEqual(await run(browser, MOVING, 'fail', { mode: 'read' }), []);
});

test('finish/same-on-phone passes menus, pictures, text the reader can open, and text cut or reworded', async () => {
  assert.deepEqual(await run(browser, PHONE, 'pass', { widths: [1440] }), []);
});

// A page of the given HTML (or a fixture) with the helpers, to call one rule on it.
async function open({ html, fixture }, width = 390) {
  const context = await browser.newContext({ viewport: { width, height: 900 } });
  const page = await context.newPage();
  await page.addInitScript(installHelpers);
  if (fixture) await page.goto(fixtureUrl(...fixture));
  else {
    await page.setContent(html);
    await page.evaluate(installHelpers);
  }
  const rule = (id) => rules.find((r) => r.id === id);
  return { page, check: (id) => rule(id).check(page), close: () => context.close() };
}

const MOVER = `<style>@keyframes s { to { transform: translateX(-50%); } }</style>
  <div id="mover" style="animation: s 30s infinite">Offers of the day</div>`;

async function movingWith(html) {
  const { check, close } = await open({ html: MOVER + html });
  const found = await check(MOVING);
  await close();
  return selectors(found);
}

test('floor/moving-content names a control by its text, label, title, value and what it holds', async () => {
  const controls = [
    '<button title="Pause">II</button>',
    '<input type="button" value="Stop">',
    '<span id="name" hidden>Pause the offers</span><button aria-labelledby="name">II</button>',
    '<button><img alt="Pause" src="x.png" width="20" height="20"></button>',
    '<button><svg aria-label="Pause" width="20" height="20"></svg></button>',
    '<button><svg width="20" height="20"><title>Pause</title></svg></button>',
    '<button><span title="Pause">II</span></button>',
    '<label><input type="checkbox"> Pause the offers</label>',
    '<input type="checkbox" id="c" style="position:absolute;width:1px;height:1px"><label for="c">Detener</label>',
    '<div role="switch" tabindex="0" aria-label="Pausar">on</div>',
    '<div role="button">Arrêter</div>',
    '<div id="host"></div><script>host.attachShadow({ mode: "open" }).innerHTML = "<button>Pause</button>"</script>',
    ...['Pausá', 'Detén', 'Detené', 'Pará', 'Frenar', 'Parar', 'Arrêtez', 'Anhalten', 'Stoppen', 'Pausieren', 'Ferma', 'Metti in pausa'].map(
      (word) => `<button>${word}</button>`,
    ),
    ...['Stop', 'Detener animación', 'Pause animations', 'Stop scrolling', 'Pause the offers of this week'].map(
      (name) => `<button>${name}</button>`,
    ),
    '<input type="checkbox" id="h" style="opacity:0;position:absolute"><label for="h">Pause</label>',
  ];
  for (const control of controls) assert.deepEqual(await movingWith(control), [], control);
});

test('floor/moving-content does not take "para", a summary or an unrelated button as the control', async () => {
  const others = `<button>Sumate para recibir ofertas</button>
    <details><summary role="button">Pause</summary></details>
    <button>Continue</button>`;
  assert.deepEqual(await movingWith(others), ['#mover']);
});

test('floor/moving-content does not take calls to action, hidden controls or style text as the control', async () => {
  const names = [
    'Devis pare-brise', 'Entregas no Pará', 'Pare de perder tempo', 'Vender sin parar', 'Get non-stop support',
    'Stop wasting time', 'Offerta ferma', 'Ventas sin pausa', 'Start now and never stop', 'Para empresas',
    'Full-stop', 'Take a little pause before you decide today',
  ];
  const others = `${names.map((name) => `<button>${name}</button>`).join('')}
    <div style="opacity: 0"><button>Pause</button></div>
    <button><style>/* Pause */</style>Go</button>
    <div id="host" role="button">Go</div>
    <script>host.attachShadow({ mode: 'open' }).innerHTML = '<style>/* Pause */</style><slot></slot>'</script>`;
  assert.deepEqual(await movingWith(others), ['#mover']);
});

test('floor/moving-content moves the pointer out without looking like a reader who leaves', async () => {
  const { page, check, close } = await open({
    html: `<button>Pause</button>
      <script>document.documentElement.addEventListener('mouseleave', (e) => { if (e.clientY <= 0) window.left = true; });</script>`,
  });
  // Without a move of its own, the browser has no pointer to take out.
  await page.mouse.move(50, 50);
  await check(MOVING);
  assert.equal(await page.evaluate(() => window.left ?? false), false);
  await close();
});

test('floor/moving-content finds what took the place of a moving thing', async () => {
  assert.deepEqual(selectors(await run(browser, MOVING, 'remount')).sort(), ['#second', '#ticker']);
});

test('floor/moving-content leaves nothing of its probe in the page', async () => {
  const { page, check, close } = await open({ fixture: [MOVING, 'fail'] });
  const count = () =>
    page.evaluate(() => [document.querySelectorAll('*').length, document.getAnimations().length, '__psMoving' in window]);
  const before = await count();
  assert.ok((await check(MOVING)).length > 0);
  assert.deepEqual(await count(), before);
  await close();
});

test('floor/moving-content looks before the other rules move the pointer or finish the animations', async () => {
  const all = async (kind) => {
    const { findings, errors } = await checkUrls([fixtureUrl(MOVING, kind)], { widths: [390], settleMs: 20, browser });
    assert.deepEqual(errors, []);
    return selectors(findings.filter((f) => f.rule === MOVING)).sort();
  };
  assert.deepEqual(await all('order'), ['#bar-track', '#once']);
  assert.deepEqual(await all('hover'), []);
});

test('floor/moving-content measures the movement, not the animation, and leaves closed overlays', async () => {
  assert.deepEqual(await run(browser, MOVING, 'still'), []);
});

test('floor/moving-content reports a late stop, a named picture, a marquee of logos, var() and one of two nested', async () => {
  const findings = await run(browser, MOVING, 'more');
  assert.deepEqual(selectors(findings).sort(), [
    '#creep', '#hops', '#logos', '#outer', '#picture', '#slow', '#stops', '#variable',
  ]);
  // The rests of more than 1 s are left out, and the short ones count.
  assert.match(messageOf(findings, '#hops'), /^Content moves for 7\.[56] s by itself/);
  assert.match(messageOf(findings, '#stops'), /^Content moves for (7|7\.1|6\.9) s by itself/);
  assert.match(messageOf(findings, '#creep'), /^Content moves for (29\.\d|30) s by itself/);
  assert.match(messageOf(findings, '#slow'), /^Content moves for 6 s by itself/);
});

test('floor/moving-content passes what a script stops within 5 s, and waits once', async () => {
  const started = Date.now();
  assert.deepEqual(selectors(await run(browser, MOVING, 'stops')), ['#goes-on']);
  assert.ok(Date.now() - started < 10000);
});

test('floor/moving-content reports unmuted autoplay unless the video has no audio track', async () => {
  assert.deepEqual(await run(browser, MOVING, 'no-track'), []);
  assert.deepEqual(selectors(await run(browser, MOVING, 'with-track')), ['#voice']);
});

test('finish/same-on-phone counts testimonials, headers that are content, collapsed boxes and split text', async () => {
  const cases = { testimonial: 45, opening: 46, story: 45, shut: 45, margins: 45, split: 45, flex: 45 };
  for (const [name, words] of Object.entries(cases)) {
    const { page, check, close } = await open({ fixture: [PHONE, 'lost'] }, 1440);
    await page.evaluate((keep) => {
      for (const el of [...document.body.children]) if (el.id !== keep && el.localName !== 'script') el.remove();
    }, name);
    const found = await check(PHONE);
    assert.equal(found.length, 1, name);
    assert.match(found[0].message, new RegExp(` ${words} words`), name);
    await close();
  }
});

test('finish/same-on-phone takes what a control opens as said, and a figure with a picture as a picture', async () => {
  assert.deepEqual(await run(browser, PHONE, 'opened', { widths: [1440] }), []);
});

test('finish/same-on-phone counts a closed answer on neither side', async () => {
  assert.deepEqual(await run(browser, PHONE, 'faq', { widths: [1440] }), []);
});

test('finish/same-on-phone allows 40 words, a text shown twice counting once', async () => {
  assert.deepEqual(await run(browser, PHONE, 'limit', { widths: [1440] }), []);
});

test('finish/same-on-phone fails 41 words, once, on the largest block', async () => {
  const findings = await run(browser, PHONE, 'fail', { widths: ALL });
  assert.equal(findings.length, 1);
  assert.equal(findings[0].width, 1440);
  assert.equal(findings[0].selector, '#lost');
  assert.match(findings[0].message, /At 390 px 41 words of the desktop text are missing \(at most 40\)/);
  assert.match(findings[0].message, /starting "alfa1 alfa2 alfa3 alfa4 alfa5 alfa6 alfa7 alfa8"/);
});

test('finish/same-on-phone does not take words found elsewhere, out of their order, as said', async () => {
  const findings = await run(browser, PHONE, 'scattered', { widths: [1440] });
  assert.deepEqual(selectors(findings), ['#lost']);
  assert.match(findings[0].message, /45 words/);
});

test('finish/same-on-phone runs at the widest width only, from 1024 px', async () => {
  assert.equal((await run(browser, PHONE, 'fail', { widths: [1024] })).length, 1);
  assert.deepEqual(await run(browser, PHONE, 'fail', { widths: [1023] }), []);
  assert.deepEqual(await run(browser, PHONE, 'fail', { widths: [390, 820] }), []);
  const both = await run(browser, PHONE, 'fail', { widths: [1440, 1024] });
  assert.deepEqual(both.map((f) => f.width), [1440]);
});

test('finish/same-on-phone runs only on a landing', async () => {
  assert.deepEqual(await run(browser, PHONE, 'fail', { widths: [1440], mode: 'read' }), []);
});

});
