// Says where a PDF printed by Chromium is cut. It reads only what that PDF is made of (a classic
// xref table, plain objects) and refuses the rest: a wrong box sends a wrong print to paper.
//
// Not detected: whether the drawing is really laid out from the left and the top of the page, and
// whether `bleed`, `width` and `height` are the ones it was printed with, when they add up to the
// size of the page.

const PT = 72 / 96;
// Chromium rounds the page's size: an A3 with 3 mm of bleed comes out 0.36 pt too tall.
const ROUNDING = 1.5;

const fail = (what) => {
  throw new Error(`cannot say where this PDF is cut: ${what}`);
};

const SPACE = /(?:[\0\t\n\f\r ]|%[^\r\n]*)*/y;
const TOKEN = /<<|>>|\[|\]|\/[^\0\t\n\f\r ()<>[\]{}/%]*|[^\0\t\n\f\r ()<>[\]{}/%]+/y;
const REF = /[\0\t\n\f\r ]+(\d+)[\0\t\n\f\r ]+R(?![^\0\t\n\f\r ()<>[\]{}/%])/y;

const sticky = (pattern, text, at) => {
  pattern.lastIndex = at;
  return pattern.exec(text);
};

const skip = (text, at) => at + sticky(SPACE, text, at)[0].length;

// The value that starts at or after `at`, with where it starts and ends.
function parse(text, at) {
  const start = skip(text, at);
  const done = (type, value, end) => ({ type, value, start, end });
  if (text[start] === '(') {
    let depth = 0;
    for (let i = start; i < text.length; i++) {
      if (text[i] === '\\') i++;
      else if (text[i] === '(') depth++;
      else if (text[i] === ')' && --depth === 0) return done('string', null, i + 1);
    }
    fail('a string has no end');
  }
  if (text[start] === '<' && text[start + 1] !== '<') {
    const end = text.indexOf('>', start);
    if (end < 0) fail('a string has no end');
    return done('string', null, end + 1);
  }
  const token = sticky(TOKEN, text, start)?.[0] ?? fail(`no value at byte ${start}`);
  let end = start + token.length;
  if (token === '<<' || token === '[') {
    const close = token === '<<' ? '>>' : ']';
    const items = [];
    while (!text.startsWith(close, skip(text, end))) {
      const item = parse(text, end);
      items.push(item);
      end = item.end;
    }
    end = skip(text, end) + close.length;
    if (token === '[') return done('array', items, end);
    const entries = new Map();
    for (let i = 0; i < items.length; i += 2) {
      const [key, value] = [items[i], items[i + 1]];
      if (key.type !== 'name' || !value || entries.has(key.value)) fail(`a broken dictionary at byte ${start}`);
      entries.set(key.value, value);
    }
    return done('dict', entries, end);
  }
  if (token === '>>' || token === ']') fail(`a stray ${token} at byte ${start}`);
  if (token[0] === '/') return done('name', token.slice(1), end);
  if (/^\d+$/.test(token)) {
    const ref = sticky(REF, text, end);
    if (ref) return done('ref', { num: Number(token), gen: Number(ref[1]) }, end + ref[0].length);
  }
  if (/^[+-]?(\d+\.?\d*|\.\d+)$/.test(token)) return done('number', Number(token), end);
  return done('word', token, end);
}

// The offsets of the objects in use and the trailer, from the last startxref.
function readXref(text) {
  const last = /startxref[\r\n ]+(\d+)[\r\n ]+%%EOF[\r\n ]*$/.exec(text.slice(-1024));
  if (!last) fail('no startxref and %%EOF at its end');
  const xref = Number(last[1]);
  if (!text.startsWith('xref', xref)) {
    if (sticky(/\d+ \d+ obj/y, text, xref)) fail('it has an xref stream, not an xref table');
    fail('startxref does not point at an xref table');
  }
  const offsets = new Map();
  let at = skip(text, xref + 4);
  while (!text.startsWith('trailer', at)) {
    const head = sticky(/(\d+) +(\d+)/y, text, at) ?? fail('a broken xref table');
    at += head[0].length;
    for (let i = 0; i < Number(head[2]); i++) {
      at = skip(text, at);
      const entry = sticky(/(\d{10}) (\d{5}) ([nf])/y, text, at) ?? fail('a broken xref table');
      at += entry[0].length;
      if (entry[3] === 'n') offsets.set(Number(head[1]) + i, { at: Number(entry[1]), gen: Number(entry[2]) });
    }
    at = skip(text, at);
  }
  const trailer = parse(text, at + 'trailer'.length);
  if (trailer.type !== 'dict') fail('no trailer dictionary');
  for (const key of ['Prev', 'XRefStm']) {
    if (trailer.value.has(key)) fail('it was already updated after it was written (/Prev or /XRefStm)');
  }
  if (trailer.value.has('Encrypt')) fail('it is encrypted');
  return { xref, offsets, trailer: trailer.value };
}

export function withTrimBox(data, { bleed, width, height }) {
  if (![bleed, width, height].every(Number.isFinite) || bleed < 0 || width <= 0 || height <= 0) {
    fail(`bleed ${bleed}, width ${width} and height ${height} are not sizes`);
  }
  const text = data.toString('latin1');
  if (!text.startsWith('%PDF-')) fail('it is not a PDF');
  const { xref, offsets, trailer } = readXref(text);

  const object = (ref, what) => {
    if (ref?.type !== 'ref') fail(`${what} is not a reference to an object`);
    const { num, gen } = ref.value;
    const entry = offsets.get(num);
    const head = entry?.gen === gen && sticky(new RegExp(`${num} ${gen} obj`, 'y'), text, entry.at);
    if (!head) fail(`object ${num} ${gen} (${what}) is not where the xref table says`);
    return parse(text, entry.at + head[0].length);
  };
  const resolve = (value, what) => (value?.type === 'ref' ? object(value, what) : value);
  const dict = (ref, what) => {
    const found = object(ref, what);
    if (found.type !== 'dict') fail(`${what} is not a dictionary`);
    return found;
  };

  const catalog = dict(trailer.get('Root'), 'the /Root');
  const pages = [];
  const seen = new Set();
  const walk = (ref, inherited) => {
    const node = dict(ref, 'a node of the page tree');
    if (seen.has(ref.value.num)) fail('the page tree goes in circles');
    seen.add(ref.value.num);
    const own = { ...inherited };
    for (const key of ['MediaBox', 'Rotate', 'CropBox']) {
      if (node.value.has(key)) own[key] = node.value.get(key);
    }
    const type = node.value.get('Type')?.value;
    if (type === 'Page') pages.push({ ref: ref.value, node, ...own });
    else if (type === 'Pages') {
      const kids = resolve(node.value.get('Kids'), '/Kids');
      if (kids?.type !== 'array') fail('a /Pages without /Kids');
      for (const kid of kids.value) walk(kid, own);
    } else fail('a node of the page tree is neither /Page nor /Pages');
  };
  walk(catalog.value.get('Pages'), {});
  if (pages.length !== 1) fail(`it has ${pages.length} pages, not one`);

  const [page] = pages;
  for (const key of ['TrimBox', 'BleedBox', 'UserUnit']) {
    if (page.node.value.has(key)) fail(`its page already has a /${key}`);
  }
  if (page.CropBox) fail('its page has a /CropBox');
  if (page.Rotate && resolve(page.Rotate, '/Rotate').value !== 0) fail('its page is rotated');
  const media = resolve(page.MediaBox, '/MediaBox');
  if (!media) fail('its page has no /MediaBox');
  if (media.type !== 'array' || media.value.length !== 4 || media.value.some((n) => n.type !== 'number')) {
    fail('its /MediaBox is not four numbers');
  }

  const [ax, ay, bx, by] = media.value.map((n) => n.value);
  const [x0, x1, y1] = [Math.min(ax, bx), Math.max(ax, bx), Math.max(ay, by)];
  const [b, w, h] = [bleed * PT, width * PT, height * PT];
  const [wide, tall] = [x1 - x0, Math.abs(by - ay)];
  if (Math.abs(wide - w - 2 * b) > ROUNDING || Math.abs(tall - h - 2 * b) > ROUNDING) {
    fail(`its page is ${wide}x${tall} pt, not the ${w + 2 * b}x${h + 2 * b} pt of the cut and the bleed`);
  }
  const trim = [x0 + b, y1 - b - h, x0 + b + w, y1 - b].map((n) => Number(n.toFixed(3)));

  const { num, gen } = page.ref;
  const start = text.endsWith('\n') ? '' : '\n';
  const body =
    `${num} ${gen} obj\n${text.slice(page.node.start, page.node.end - 2)}\n` +
    `/BleedBox ${text.slice(media.start, media.end)}\n/TrimBox [${trim.join(' ')}]>>\nendobj\n`;
  const at = data.length + start.length;
  const kept = ['Size', 'Root', 'Info', 'ID']
    .filter((key) => trailer.has(key))
    .map((key) => `/${key} ${text.slice(trailer.get(key).start, trailer.get(key).end)}\n`);
  const update =
    `${start}${body}xref\n${num} 1\n` +
    `${String(at).padStart(10, '0')} ${String(gen).padStart(5, '0')} n \n` +
    `trailer\n<<${kept.join('')}/Prev ${xref}>>\nstartxref\n${at + body.length}\n%%EOF\n`;
  return Buffer.concat([data, Buffer.from(update, 'latin1')]);
}
