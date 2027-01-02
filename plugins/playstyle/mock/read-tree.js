// Reads a document as plain data. It is sent to a browser as its own source, so it uses nothing
// from outside itself. `live` is the rendered artboard: what lives in properties and not in
// attributes is read too, with the style sheets as the browser holds them.
export function readTree(doc, live) {
  const SPACES = { 'http://www.w3.org/1999/xhtml': 'html', 'http://www.w3.org/2000/svg': 'svg', 'http://www.w3.org/1998/Math/MathML': 'math' };
  const XLINK = 'http://www.w3.org/1999/xlink';
  const BLOCKS = /^(block|flex|grid|list-item|table|none|flow-root)$/;
  const TEXTUAL = ['', 'text', 'search', 'email', 'url', 'tel', 'password', 'number', 'range', 'color', 'date', 'time', 'datetime-local', 'month', 'week', 'hidden'];

  // Whether a line break between this element's children would draw nothing.
  const breaks = (element, ns) => {
    if (ns === 'svg') return ['svg', 'g', 'defs', 'symbol', 'mask', 'clipPath', 'pattern', 'marker', 'linearGradient', 'radialGradient', 'filter'].includes(element.localName);
    if (ns !== 'html' || element.children.length === 0) return false;
    const style = doc.defaultView.getComputedStyle(element);
    if (style.whiteSpaceCollapse !== 'collapse') return false;
    if (/^(inline-)?(flex|grid)$/.test(style.display)) return true;
    return BLOCKS.test(style.display) && [...element.children].every((child) => BLOCKS.test(doc.defaultView.getComputedStyle(child).display));
  };

  const node = (from) => {
    if (from.nodeType === 3 || from.nodeType === 4) return { k: 'text', v: from.data };
    if (from.nodeType === 8) return { k: 'comment' };
    if (from.nodeType !== 1) return { k: 'other' };
    const ns = SPACES[from.namespaceURI] ?? 'other';
    const attrs = new Map();
    for (const a of from.attributes) {
      attrs.set(a.namespaceURI === XLINK ? `xlink:${a.localName}` : a.name, a.value);
    }
    if (attrs.has('style')) attrs.set('style', from.style?.cssText ?? '');
    const out = { k: 'el', n: from.localName, ns };
    let children = [...from.childNodes];
    if (live && ns === 'html') {
      const name = from.localName;
      if (name === 'input') {
        const type = from.type;
        if (TEXTUAL.includes(type) && from.value !== (from.getAttribute('value') ?? '')) attrs.set('value', from.value);
        if (type === 'checkbox' || type === 'radio') {
          if (from.checked) attrs.set('checked', '');
          else attrs.delete('checked');
          if (from.indeterminate) out.lost = 'indeterminate';
        }
      } else if (name === 'option') {
        if (from.selected) attrs.set('selected', '');
        else attrs.delete('selected');
      } else if (name === 'textarea') {
        children = [doc.createTextNode(from.value)];
      } else if (name === 'img' && from.currentSrc) {
        attrs.set('src', from.currentSrc);
      }
    }
    out.a = [...attrs];
    out.c = from.localName === 'template' || from.localName === 'noscript' ? [] : children.map(node);
    if (live && breaks(from, ns)) out.breaks = true;
    return out;
  };

  const sheets = [];
  const links = [];
  if (live) {
    // One segment per run of rules that share a base address and the conditions of an @import.
    // `from` is the address of the linked sheet that brought it, null for a <style>.
    const walk = (sheet, wraps, from) => {
      const base = sheet.href ?? doc.baseURI;
      let rules;
      try {
        rules = [...sheet.cssRules];
      } catch {
        sheets.push({ href: sheet.href, wraps, from });
        return;
      }
      let text = [];
      const flush = () => {
        if (text.length > 0) sheets.push({ css: text.join('\n'), base, wraps, from });
        text = [];
      };
      for (const rule of rules) {
        if (rule.constructor.name !== 'CSSImportRule') {
          text.push(rule.cssText);
          continue;
        }
        flush();
        const inner = [...wraps];
        if (rule.media.mediaText) inner.push(`media ${rule.media.mediaText}`);
        // The text comes without the parentheses an @supports needs.
        if (rule.supportsText) inner.push(`supports (${rule.supportsText})`);
        if (rule.layerName !== null && rule.layerName !== undefined) inner.push(`layer ${rule.layerName}`);
        if (rule.styleSheet) walk(rule.styleSheet, inner, from);
        else sheets.push({ href: new URL(rule.href, base).href, wraps: inner, from });
      }
      flush();
    };
    for (const sheet of [...doc.styleSheets, ...(doc.adoptedStyleSheets ?? [])]) {
      if (sheet.disabled) continue;
      const media = sheet.media?.mediaText;
      if (sheet.href) links.push(sheet.href);
      walk(sheet, media && media !== 'all' ? [`media ${media}`] : [], sheet.href);
    }
  }

  return {
    quirks: doc.compatMode === 'BackCompat',
    base: doc.baseURI,
    title: doc.querySelector('head > title')?.textContent ?? '',
    root: node(doc.documentElement),
    sheets,
    links,
  };
}
