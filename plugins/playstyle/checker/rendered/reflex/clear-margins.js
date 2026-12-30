// reflex/clear-margins: the text, the logos and the codes of a piece stay out of its margins.
//
// Judges the pixels and not the boxes, since a line box is taller than its letters and a picture
// may have clear space of its own: what may reach a margin is screenshot with and without it, and
// the pixels that change are what is seen of it. This holds for rotated text and SVG text too.
//
// One finding for each block of text (its inline children with it), logo and code.
//
// Known limits: less than 1 px into a margin passes, as does ink that differs little from what is
// behind it, a text shadow, a colour emoji, CSS-generated content, and a border or a box around a
// text (only its letters are judged).
import { installSeenText } from '../seen-text.js';

export const id = 'reflex/clear-margins';

const SIDES = ['top', 'right', 'bottom', 'left'];

// Lists what may reach a margin, as [{ selector, box }], and keeps the elements in the page.
function candidates(margins) {
  const ps = window.__playstyle;
  scrollTo(0, 0);
  const pictures = [...new Set([...ps.logos(), ...ps.codes().map((code) => code.el)])].filter(
    (el) => ps.opacityOf(el) > 0.05,
  );
  const blockOf = (el) => {
    if (el instanceof SVGElement) return el.closest('text') ?? el;
    let e = el;
    while (e.parentElement && ['inline', 'contents'].includes(getComputedStyle(e).display)) e = e.parentElement;
    return e;
  };
  const blocks = new Map();
  for (const item of ps.seenText()) {
    if (pictures.some((p) => p.contains(item.el))) continue;
    const block = blockOf(item.el);
    if (!blocks.has(block)) blocks.set(block, []);
    blocks.get(block).push(item);
  }

  const all = [];
  const add = (el, rects, slack, texts) => {
    const real = rects.filter((r) => r.width > 0 && r.height > 0);
    if (real.length === 0) return;
    const x = Math.max(0, Math.floor(Math.min(...real.map((r) => r.left)) - slack));
    const y = Math.max(0, Math.floor(Math.min(...real.map((r) => r.top)) - slack));
    const right = Math.min(innerWidth, Math.ceil(Math.max(...real.map((r) => r.right)) + slack));
    const bottom = Math.min(innerHeight, Math.ceil(Math.max(...real.map((r) => r.bottom)) + slack));
    if (right <= x || bottom <= y) return;
    const clear =
      x >= margins.left && y >= margins.top &&
      right <= innerWidth - margins.right && bottom <= innerHeight - margins.bottom;
    if (!clear) all.push({ el, texts, box: { x, y, width: right - x, height: bottom - y } });
  };
  for (const [block, items] of blocks) {
    const rects = items.flatMap(({ node, el }) => {
      if (el instanceof SVGElement) return [el.getBoundingClientRect()];
      const range = document.createRange();
      range.selectNodeContents(node);
      return [...range.getClientRects()];
    });
    // Letters may go past their box: italics, tight lines.
    const slack = 0.35 * Math.max(...items.map(({ el }) => ps.drawnTextSize(el)));
    add(block, rects, slack, [...new Set(items.map(({ el }) => el))]);
  }
  for (const el of pictures) add(el, [el.getBoundingClientRect()], 1, null);
  window.__playstyleMargins = all;
  return all.map(({ el, box }) => ({ selector: ps.selectorOf(el), box }));
}

// Puts candidate `i` as it is, or with what is judged of it taken away. `restore` undoes both.
function show({ i, hidden }) {
  const { el, texts } = window.__playstyleMargins[i];
  const saved = (window.__playstyleSaved ??= new Map());
  const set = (e, props) => {
    if (!saved.has(e)) saved.set(e, e.getAttribute('style'));
    for (const [name, value] of Object.entries(props)) e.style.setProperty(name, value, 'important');
  };
  if (!texts) {
    set(el, { transition: 'none', ...(hidden ? { opacity: '0' } : {}) });
    return;
  }
  const paint = ['-webkit-text-fill-color', '-webkit-text-stroke-color', 'text-decoration-color', 'text-emphasis-color', 'fill', 'stroke'];
  const around = [el, ...el.querySelectorAll('*')];
  // Read before anything changes: the paint of a text is inherited by its children.
  const own = around.map((e) => {
    const cs = getComputedStyle(e);
    const svg = e instanceof SVGElement;
    return {
      clipped: cs.backgroundClip.includes('text'),
      props: Object.fromEntries(
        paint.filter((n) => svg === (n === 'fill' || n === 'stroke')).map((n) => [n, cs.getPropertyValue(n)]),
      ),
    };
  });
  around.forEach((e, k) => {
    const { props, clipped } = own[k];
    const gone = hidden && texts.includes(e);
    set(e, {
      transition: 'none',
      'text-shadow': 'none',
      ...(gone ? Object.fromEntries(Object.keys(props).map((n) => [n, 'transparent'])) : props),
      // Letters painted by their own background.
      ...(gone && clipped ? { 'background-image': 'none', 'background-color': 'transparent' } : {}),
    });
  });
}

function restore() {
  for (const [e, style] of window.__playstyleSaved ?? []) {
    if (style === null) e.removeAttribute('style');
    else e.setAttribute('style', style);
  }
  window.__playstyleSaved = new Map();
}

// The box of the pixels that `without` changes, or null. `again` is a second shot of the page as
// it is: a pixel that moves by itself is not counted.
async function inkOf([withIt, without, again]) {
  const read = async (base64) => {
    const bytes = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
    const bitmap = await createImageBitmap(new Blob([bytes], { type: 'image/png' }));
    const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
    const g = canvas.getContext('2d', { willReadFrequently: true });
    g.drawImage(bitmap, 0, 0);
    return g.getImageData(0, 0, bitmap.width, bitmap.height);
  };
  const [a, b, c] = await Promise.all([withIt, without, again].map(read));
  const differs = (p, q, k) => [0, 1, 2].some((n) => Math.abs(p.data[k + n] - q.data[k + n]) > 16);
  let [left, top, right, bottom] = [Infinity, Infinity, -Infinity, -Infinity];
  for (let y = 0; y < a.height; y++) {
    for (let x = 0; x < a.width; x++) {
      const k = (y * a.width + x) * 4;
      if (!differs(a, b, k) || differs(a, c, k)) continue;
      left = Math.min(left, x);
      right = Math.max(right, x + 1);
      top = Math.min(top, y);
      bottom = Math.max(bottom, y + 1);
    }
  }
  return right === -Infinity ? null : { left, top, right, bottom };
}

export async function check(page, ctx) {
  const { margins, width, height, seen } = ctx.piece;
  await page.evaluate(installSeenText);
  const list = await page.evaluate(candidates, margins);
  const shot = async (clip) =>
    (await page.screenshot({ clip, animations: 'disabled', scale: 'css' })).toString('base64');
  const tenth = (n) => Math.round(n * 10) / 10;
  const say = (px) => (seen.on === 'paper' ? `${tenth((px * 25.4) / 96)} mm` : `${tenth(px)} px`);

  const found = [];
  for (const [i, { selector, box }] of list.entries()) {
    const shots = [];
    try {
      for (const hidden of [false, true, false]) {
        await page.evaluate(restore);
        await page.evaluate(show, { i, hidden });
        shots.push(await shot(box));
      }
    } finally {
      await page.evaluate(restore);
    }
    const ink = await page.evaluate(inkOf, shots);
    if (!ink) continue;
    const gap = {
      top: box.y + ink.top,
      right: width - (box.x + ink.right),
      bottom: height - (box.y + ink.bottom),
      left: box.x + ink.left,
    };
    const out = SIDES.filter((side) => gap[side] < margins[side] - 1);
    if (out.length === 0) continue;
    const sides = out.map((side) => `${say(Math.max(0, gap[side]))} from the ${side} edge, and has to be ${say(margins[side])}`);
    found.push({
      selector,
      message: `It enters the ${out.join(' and ')} margin${out.length > 1 ? 's' : ''}: it is ${sides.join('; ')}`,
    });
  }
  return found;
}
