// A second look at a saved text, written apart from the cleaner on purpose, and crude: it reads no
// CSS. It takes out the addresses that are allowed, and refuses whatever still looks like one
// anywhere but in the text a reader sees.

// Sent to a browser as its own source. A sheet saved on its own, as written and as the browser
// reads it.
export function collectSheet(css) {
  const sheet = new CSSStyleSheet();
  sheet.replaceSync(css);
  const read = [...sheet.cssRules].map((rule) => rule.cssText).join('\n');
  return { findings: [], addresses: [], values: [], css: [css, read] };
}

// Sent to a browser as its own source. Every address of `doc`, every value of an attribute and
// every text that holds CSS, as written and as the browser reads it. `sheets` are the hrefs that
// a <link> of the <head> may have, each once and with no other attribute than rel="stylesheet".
export function collect(doc, sheets = []) {
  const wanted = [...sheets];
  const found = { findings: [], addresses: [], values: [], css: [] };
  const readBy = (css) => {
    const sheet = new CSSStyleSheet();
    sheet.replaceSync(css);
    return [...sheet.cssRules].map((rule) => rule.cssText).join('\n');
  };
  const walk = (node) => {
    if (node.nodeType === 8) found.findings.push('a comment');
    if (node.nodeType === 7) found.findings.push('a processing instruction');
    if (node.nodeType === 1) {
      const name = node.localName.toLowerCase();
      if (
        name === 'link' && node.namespaceURI === 'http://www.w3.org/1999/xhtml' && node.parentNode.localName === 'head' &&
        node.attributes.length === 2 && node.getAttribute('rel') === 'stylesheet' && wanted.includes(node.getAttribute('href'))
      ) {
        wanted.splice(wanted.indexOf(node.getAttribute('href')), 1);
        return;
      }
      if (/^(script|iframe|frame|frameset|object|embed|applet|base|link|noscript|template|portal)$/.test(name)) {
        found.findings.push(`<${name}>`);
      }
      for (const attribute of node.attributes) {
        const key = attribute.localName.toLowerCase();
        if (/^on|^(srcdoc|action|formaction|ping|srcset|background|poster|data|http-equiv)$/.test(key)) {
          found.findings.push(`the attribute ${key} on <${name}>`);
        }
        // A class is matched by a selector and never loaded.
        if (attribute.name === 'xmlns' || attribute.prefix === 'xmlns' || key === 'class') continue;
        // What a browser only ever shows or reads aloud: `https://your-site.com` in a field is copy.
        const html = node.namespaceURI === 'http://www.w3.org/1999/xhtml';
        if (html && (/^(title|alt|placeholder|value|label)$/.test(key) || key.startsWith('aria-'))) continue;
        found.values.push([`${key} of <${name}>`, attribute.value]);
        if (key === 'href' || key === 'src') found.addresses.push([`${key} of <${name}>`, attribute.value]);
        else if (key === 'style') found.css.push(attribute.value, node.style?.cssText ?? '');
        else if (node.namespaceURI === 'http://www.w3.org/2000/svg') found.css.push(attribute.value);
        if (key === 'attributename' && /href/i.test(attribute.value)) {
          found.findings.push('an animation of an address');
        }
      }
      if (name === 'style') found.css.push(node.textContent, readBy(node.textContent));
    }
    for (const child of node.childNodes) walk(child);
  };
  walk(doc);
  return found;
}

// In one pass, so a backslash that an escape stands for is not taken for another escape.
const decoded = (css) =>
  css.replace(/\\(?:([0-9a-f]{1,6})[ \t\n\r\f]?|([^\n]))/gi, (_, hex, char) =>
    hex ? String.fromCodePoint(Math.min(parseInt(hex, 16), 0x10ffff)) : char,
  );

const RASTER = /data:image\/(png|jpeg|gif|webp|avif);base64,[A-Za-z0-9+/=]*/gi;
// A scheme counts with or without slashes: `https:host` loads. Not after a letter or a dot, so
// that `.file:hover` is a selector, and only with something right after it: `"Data: "` is copy,
// and so is `"// "`.
const SCHEME = /(?<![-\w.#])(https?|ftps?|wss?|file|blob|data|javascript|vbscript):(?=[^\s"'])/i;
// In a sheet, Tailwind's `file:` variant follows the colon of another (`.hover:file:mr-4`).
const CSS_SCHEME = /(?<![-\w.#])(https?|ftps?|wss?|(?<![:!])file|blob|data|javascript|vbscript):(?=[^\s"'])/i;
// Two slashes of either kind: a host with no scheme, or a UNC path.
const HOST = /[\\/]{2}(?=[^\s"'])/;
// In CSS as written two backslashes are one, so only the decoded text shows a path.
const WRITTEN_HOST = /(\/\/|\\\\)(?=[^\s"'])/;

// `allowed` are the addresses of the files saved with the text.
export function findingsIn({ findings, addresses, values = [], css }, allowed) {
  const fine = (address) =>
    address.startsWith('#') ||
    allowed.has(address) ||
    allowed.has(address.replace(/#[\w.-]*$/, '')) ||
    /^data:image\/(png|jpeg|gif|webp|avif);base64,[A-Za-z0-9+/=\s]*$/i.test(address);
  const out = [...findings];
  for (const [where, address] of addresses) {
    if (!fine(address)) out.push(`${where}: ${address.slice(0, 80)}`);
  }

  const longest = [...allowed].sort((a, b) => b.length - a.length);
  // Looks for what is left once the allowed addresses are out, also with the tabs and line
  // breaks a browser drops from an address taken out.
  const left = (where, text, host, scheme = CSS_SCHEME) => {
    let rest = text.replace(RASTER, ' ');
    for (const address of longest) rest = rest.split(address).join(' ');
    for (const one of [rest, rest.replace(/[\t\n\r]/g, '')]) {
      const found = scheme.exec(one) ?? host.exec(one);
      if (found) {
        const near = one.slice(Math.max(0, found.index - 30), found.index + 50);
        out.push(`an address is left ${where}, near ${JSON.stringify(near)} (a text of the design with an address in it is refused there too)`);
        return;
      }
    }
  };
  for (const [where, value] of values) left(`in the ${where}`, value, HOST, SCHEME);
  for (const text of css) {
    const plain = decoded(text);
    if (/@import/i.test(plain)) out.push('@import');
    for (const [, quoted, bare] of plain.matchAll(/(?<![-\w])(?:url|src)\(\s*(?:["']([^"']*)["']|([^)]*))/gi)) {
      const address = (quoted ?? bare).trim();
      if (!fine(address)) out.push(`url(${address.slice(0, 80)})`);
    }
    if (/image-set\(\s*["']/i.test(plain)) out.push('a string in image-set()');
    left('in the CSS', text, WRITTEN_HOST);
    left('in the CSS', plain, HOST);
  }
  return [...new Set(out)];
}
