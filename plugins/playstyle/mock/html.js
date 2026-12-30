// A small tokenizer for artboards: no HTML parser is installed and none may be added. It only
// gives what the check needs (tags, attributes, the raw text of <style> and <script>), and keeps
// for every character where it sits in the file, so that a finding can name line and column.

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: '\u00a0' };
const RAW = new Set(['style', 'script', 'textarea', 'title']);
const VOID = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'source', 'track', 'wbr']);

// A piece of the file as it is read: `text`, and `at(i)`, the file offset of its i-th character.
export const piece = (text, start) => ({ text, at: (i) => start + i });

function decode(raw, start) {
  if (!raw.includes('&')) return piece(raw, start);
  let text = '';
  const offsets = [];
  for (let i = 0; i < raw.length; ) {
    const m = raw[i] === '&' ? /^&(#x[0-9a-f]+|#\d+|[a-z]+);/i.exec(raw.slice(i, i + 12)) : null;
    let char = null;
    if (m) {
      const name = m[1];
      if (name[0] !== '#') char = ENTITIES[name] ?? null;
      else {
        const code = name[1] === 'x' || name[1] === 'X' ? parseInt(name.slice(2), 16) : Number(name.slice(1));
        if (code <= 0x10ffff) char = String.fromCodePoint(code);
      }
    }
    for (let k = 0; k < (char ?? raw[i]).length; k += 1) offsets.push(start + i);
    text += char ?? raw[i];
    i += char === null ? 1 : m[0].length;
  }
  return { text, at: (i) => offsets[i] ?? start + raw.length };
}

// Offset to { line, column }, both from 1.
export function positions(source) {
  const starts = [0];
  for (let i = source.indexOf('\n'); i !== -1; i = source.indexOf('\n', i + 1)) starts.push(i + 1);
  const position = (offset) => {
    let lo = 0;
    let hi = starts.length - 1;
    while (lo < hi) {
      const mid = Math.ceil((lo + hi) / 2);
      if (starts[mid] <= offset) lo = mid;
      else hi = mid - 1;
    }
    return { line: lo + 1, column: offset - starts[lo] + 1 };
  };
  position.lineStart = (line) => starts[line - 1];
  return position;
}

// What a browser with scripts does not take as elements of the page.
const INERT = new Set(['template', 'noscript', 'iframe', 'noembed', 'noframes', 'xmp', 'plaintext']);

// { elements: [{ name, attrs: Map name -> piece, offset, inSvg, inert, body: piece|null }], broken: [{ offset, what }] }
export function tokenize(source) {
  const elements = [];
  const broken = [];
  let svg = 0;
  let inert = 0;
  let i = 0;
  const skipTo = (mark, from, what) => {
    const end = source.indexOf(mark, from);
    if (end === -1) broken.push({ offset: from, what });
    return end === -1 ? source.length : end + mark.length;
  };
  while ((i = source.indexOf('<', i)) !== -1) {
    if (source.startsWith('<!--', i)) i = skipTo('-->', i + 4, 'a comment that does not end');
    else if (source[i + 1] === '!' || source[i + 1] === '?') i = skipTo('>', i, 'a declaration that does not end');
    else if (source[i + 1] === '/') {
      if (/^<\/svg[\s>]/i.test(source.slice(i, i + 6)) && svg > 0) svg -= 1;
      const closed = /^<\/([a-z]+)[\s/>]/i.exec(source.slice(i, i + 12))?.[1].toLowerCase();
      if (INERT.has(closed) && inert > 0) inert -= 1;
      i = skipTo('>', i, 'a tag that does not end');
    } else if (!/[a-z]/i.test(source[i + 1] ?? '')) i += 1;
    else i = startTag(i);
  }

  function startTag(from) {
    const sticky = (re, at) => {
      re.lastIndex = at;
      return re.exec(source);
    };
    const tag = sticky(/[^\s/>]+/y, from + 1);
    const name = tag[0].toLowerCase();
    const attrs = new Map();
    let at = from + 1 + tag[0].length;
    let selfClosing = false;
    for (;;) {
      at += sticky(/\s*/y, at)[0].length;
      if (at >= source.length) {
        broken.push({ offset: from, what: `a <${name}> tag that does not end` });
        break;
      }
      if (source[at] === '>') {
        at += 1;
        break;
      }
      if (source[at] === '/') {
        selfClosing = source[at + 1] === '>';
        at += 1;
        continue;
      }
      const attr = sticky(/[^\s/>][^\s/>=]*/y, at)[0];
      at += attr.length;
      const eq = sticky(/\s*=\s*/y, at);
      let value = piece('', at);
      if (eq) {
        at += eq[0].length;
        const quote = source[at];
        if (quote === '"' || quote === "'") {
          let end = source.indexOf(quote, at + 1);
          if (end === -1) {
            broken.push({ offset: at, what: `an attribute of <${name}> whose quote does not close` });
            end = source.length;
          }
          value = decode(source.slice(at + 1, end), at + 1);
          at = end + 1;
        } else {
          const word = sticky(/[^\s>]*/y, at)[0];
          value = decode(word, at);
          at += word.length;
        }
      }
      // The browser keeps the first of two attributes with one name.
      if (!attrs.has(attr.toLowerCase())) attrs.set(attr.toLowerCase(), value);
    }
    if (name === 'svg' && !selfClosing) svg += 1;
    const element = { name, attrs, offset: from, inSvg: svg > 0 || name === 'svg', inert: inert > 0, body: null };
    if (INERT.has(name)) inert += 1;
    elements.push(element);
    if (RAW.has(name) && !VOID.has(name)) {
      const close = new RegExp(`</${name}(?=[\\s/>])`, 'ig');
      close.lastIndex = at;
      const end = close.exec(source);
      if (!end) broken.push({ offset: from, what: `a <${name}> that does not close` });
      element.body = piece(source.slice(at, end ? end.index : source.length), at);
      at = end ? end.index : source.length;
    }
    return at;
  }

  return { elements, broken };
}
