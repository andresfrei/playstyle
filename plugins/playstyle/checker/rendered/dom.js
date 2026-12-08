// Helpers that run inside the page. `installHelpers` is added as an init script, so
// every rule can read them from `window.__playstyle` inside `page.evaluate`.
// It must stay self-contained: Playwright serializes it as text.

export function installHelpers() {
  if (window.__playstyle) return;
  const ps = {};

  // A short CSS-like path that points at an element in a finding.
  ps.selectorOf = (el) => {
    const parts = [];
    for (let e = el; e && e.nodeType === 1 && parts.length < 5; e = e.parentElement) {
      if (e.id) {
        parts.unshift('#' + CSS.escape(e.id));
        break;
      }
      let part = e.localName;
      if (e === document.documentElement || e === document.body) {
        parts.unshift(part);
        break;
      }
      const classes = [...e.classList].slice(0, 2).map((c) => '.' + CSS.escape(c));
      part += classes.join('');
      const same = e.parentElement
        ? [...e.parentElement.children].filter((c) => c.localName === e.localName)
        : [];
      if (same.length > 1) part += `:nth-of-type(${same.indexOf(e) + 1})`;
      parts.unshift(part);
    }
    return parts.join(' > ');
  };

  ps.isRendered = (el) => el.checkVisibility({ checkVisibilityCSS: true });

  // The "visually hidden" idiom: a box of 1 px or less, kept for screen readers.
  ps.isSrOnly = (el) => {
    for (let e = el; e && e !== document.body; e = e.parentElement) {
      const r = e.getBoundingClientRect();
      if (r.width <= 1 && r.height <= 1) return true;
    }
    return false;
  };

  ps.isInert = (el) =>
    !!el.closest('[aria-hidden="true"], [hidden], [inert], template, noscript');

  // Text nodes with something to read, in elements that are rendered and not
  // visually hidden.
  ps.textNodes = (root) => {
    const found = [];
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      if (!/\S/.test(node.nodeValue)) continue;
      const el = node.parentElement;
      if (!el || el.closest('script, style, noscript, template, title')) continue;
      if (!ps.isRendered(el) || ps.isSrOnly(el)) continue;
      found.push({ node, el });
    }
    return found;
  };

  const colorCache = new Map();
  let ctx2d = null;
  // Any CSS colour (rgb, hsl, oklch, color-mix ...) to [r, g, b, a], through a canvas.
  ps.parseColor = (value) => {
    if (colorCache.has(value)) return colorCache.get(value);
    if (!ctx2d) {
      const canvas = document.createElement('canvas');
      canvas.width = canvas.height = 1;
      ctx2d = canvas.getContext('2d', { willReadFrequently: true });
    }
    ctx2d.clearRect(0, 0, 1, 1);
    ctx2d.fillStyle = '#000000';
    ctx2d.fillStyle = value;
    ctx2d.fillRect(0, 0, 1, 1);
    const [r, g, b, a] = ctx2d.getImageData(0, 0, 1, 1).data;
    const color = [r, g, b, a / 255];
    colorCache.set(value, color);
    return color;
  };

  ps.blend = (fg, bg, alpha) => [
    fg[0] * alpha + bg[0] * (1 - alpha),
    fg[1] * alpha + bg[1] * (1 - alpha),
    fg[2] * alpha + bg[2] * (1 - alpha),
  ];

  // The colour behind an element, or null when a gradient or image makes it unknown.
  ps.backgroundAt = (el) => {
    const layers = [];
    for (let e = el; e; e = e.parentElement) {
      const cs = getComputedStyle(e);
      if (cs.backgroundImage !== 'none') return null;
      const c = ps.parseColor(cs.backgroundColor);
      if (c[3] > 0) layers.push(c);
      if (c[3] >= 1) break;
    }
    let result = [255, 255, 255];
    for (let i = layers.length - 1; i >= 0; i--) {
      result = ps.blend(layers[i], result, layers[i][3]);
    }
    return result;
  };

  const channel = (v) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  ps.luminance = (c) => 0.2126 * channel(c[0]) + 0.7152 * channel(c[1]) + 0.0722 * channel(c[2]);
  ps.contrast = (a, b) => {
    const [hi, lo] = [ps.luminance(a), ps.luminance(b)].sort((x, y) => y - x);
    return (hi + 0.05) / (lo + 0.05);
  };

  ps.opacityOf = (el) => {
    let opacity = 1;
    for (let e = el; e; e = e.parentElement) opacity *= Number(getComputedStyle(e).opacity);
    return opacity;
  };

  window.__playstyle = ps;
}
