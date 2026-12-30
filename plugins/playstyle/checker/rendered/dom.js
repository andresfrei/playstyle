// Helpers that run inside the page. `installHelpers` is added as an init script, so
// every rule can read them from `window.__playstyle` inside `page.evaluate`.
// It must stay self-contained: Playwright serializes it as text.
//
// The checker backs a blocking hook, so a helper that cannot decide returns null or
// false and the rule does not flag. A false positive costs more than a miss.

export function installHelpers() {
  if (window.__playstyle) return;
  const ps = {};

  const parentOf = (e) => {
    if (e.parentElement) return e.parentElement;
    const root = e.getRootNode();
    return root instanceof ShadowRoot ? root.host : null;
  };
  ps.parentOf = parentOf;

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

  const isContents = (e) => getComputedStyle(e).display === 'contents';

  // The nearest element that has a box: an element with `display: contents` has none.
  ps.boxHost = (el) => {
    let host = el;
    while (host && isContents(host)) host = host.parentElement;
    return host;
  };

  ps.isRendered = (el) => {
    const host = ps.boxHost(el);
    if (!host) return true;
    if (!host.checkVisibility({ checkVisibilityCSS: true })) return false;
    const visibility = getComputedStyle(el).visibility;
    return visibility !== 'hidden' && visibility !== 'collapse';
  };

  // The "visually hidden" idiom: a box of 1 px or less, kept for screen readers.
  // An element with `display: contents` has no box, so it never counts.
  ps.isSrOnly = (el) => {
    for (let e = el; e && e !== document.body; e = e.parentElement) {
      if (isContents(e)) continue;
      const r = e.getBoundingClientRect();
      if (r.width <= 1 && r.height <= 1) return true;
    }
    return false;
  };

  ps.isInert = (el) =>
    !!el.closest('[aria-hidden="true"], [hidden], [inert], template, noscript');

  // The mode the whole page declares: the one forced by the command line, the meta, or
  // data-mode on <html> or <body>. Undefined when it declares none.
  ps.pageMode = (forced) =>
    forced ||
    document.querySelector('meta[name="playstyle-mode"]')?.content ||
    document.documentElement.dataset.mode ||
    document.body?.dataset.mode ||
    undefined;

  // A button, or a link drawn as one: padded, with a background or a border of its own.
  // A link that wraps a heading, a paragraph or a list is a card, not a button.
  ps.isButton = (el) => {
    if (el.matches('button, [role="button"], input[type="submit"], input[type="button"]')) return true;
    if (!el.matches('a[href]') || el.querySelector('h1, h2, h3, h4, h5, h6, p, ul, ol')) return false;
    const cs = getComputedStyle(el);
    if (parseFloat(cs.paddingLeft) < 8 || parseFloat(cs.paddingRight) < 8) return false;
    const drawn = (side) =>
      parseFloat(cs[`border${side}Width`]) > 0 && ps.parseColor(cs[`border${side}Color`])[3] > 0;
    return (
      cs.backgroundImage !== 'none' ||
      ps.parseColor(cs.backgroundColor)[3] > 0 ||
      ['Top', 'Right', 'Bottom', 'Left'].every(drawn)
    );
  };

  // The focused element, following shadow roots down to the innermost one.
  ps.activeElement = () => {
    let el = document.activeElement;
    while (el && el.shadowRoot && el.shadowRoot.activeElement) el = el.shadowRoot.activeElement;
    return el;
  };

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

  // What the page paints when nothing sets a background: white, or the dark canvas
  // when the page asks for color-scheme: dark (and not light).
  ps.canvasColor = () => {
    const scheme = getComputedStyle(document.documentElement).colorScheme;
    const dark =
      /\bdark\b/.test(scheme) &&
      (!/\blight\b/.test(scheme) || matchMedia('(prefers-color-scheme: dark)').matches);
    const base = dark ? [18, 18, 18] : [255, 255, 255];
    // The canvas takes the background of <html>, or of <body> when <html> has none.
    const html = ps.parseColor(getComputedStyle(document.documentElement).backgroundColor);
    const body = ps.parseColor(getComputedStyle(document.body).backgroundColor);
    const source = html[3] > 0 ? html : body[3] > 0 ? body : null;
    return source ? ps.blend(source, base, source[3]) : base;
  };

  const MEDIA = /^(img|video|canvas|iframe|picture|svg|object|embed)$/;

  // A ::before or ::after with a background paints somewhere we cannot measure.
  const paintsPseudo = (e) =>
    ['::before', '::after'].some((pseudo) => {
      const cs = getComputedStyle(e, pseudo);
      if (cs.content === 'none' || cs.content === 'normal') return false;
      return cs.backgroundImage !== 'none' || ps.parseColor(cs.backgroundColor)[3] > 0;
    });

  // The colour painted behind the point (x, y) of an element, read from what the
  // browser stacks at that point. Returns null (unknown) when an image, video, canvas,
  // gradient or blend mode is behind it, when something else paints in front of it,
  // or when the point is not in the viewport. `includeSelf` counts the element's own
  // background as part of what is behind.
  ps.backgroundBehind = (el, x, y, includeSelf) => {
    const host = ps.boxHost(el);
    if (!host || x < 0 || y < 0 || x > innerWidth || y > innerHeight) return null;
    const stack = document.elementsFromPoint(x, y);
    const at = stack.indexOf(host);
    if (at === -1) return null;
    for (let k = 0; k < at; k++) {
      const front = stack[k];
      if (host.contains(front)) continue;
      const cs = getComputedStyle(front);
      if (paintsPseudo(front)) return null;
      if (MEDIA.test(front.localName) || cs.backgroundImage !== 'none') return null;
      if (ps.parseColor(cs.backgroundColor)[3] > 0) return null;
    }
    const layers = [];
    for (const e of stack.slice(includeSelf ? at : at + 1)) {
      const cs = getComputedStyle(e);
      if (paintsPseudo(e)) return null;
      if ((e !== host && MEDIA.test(e.localName)) || cs.backgroundImage !== 'none') return null;
      if (cs.mixBlendMode !== 'normal') return null;
      const c = ps.parseColor(cs.backgroundColor);
      const alpha = c[3] * (e.contains(host) ? 1 : Number(cs.opacity));
      if (alpha > 0) {
        layers.push([c, alpha]);
        if (alpha >= 1) break;
      }
    }
    let result = ps.canvasColor();
    for (let i = layers.length - 1; i >= 0; i--) result = ps.blend(layers[i][0], result, layers[i][1]);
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

  // The centre of the first line box of a node, scrolled into the middle of the
  // viewport when it is outside it. Null when it has no box in the viewport.
  ps.pointOf = (node, el) => {
    const range = document.createRange();
    range.selectNodeContents(node);
    const first = () => [...range.getClientRects()].find((r) => r.width > 0 && r.height > 0);
    let r = first();
    if (!r) return null;
    if (r.bottom < 0 || r.top > innerHeight || r.right < 0 || r.left > innerWidth) {
      el.scrollIntoView({ block: 'center', inline: 'center' });
      r = first();
      if (!r) return null;
    }
    const x = r.left + r.width / 2;
    const y = r.top + r.height / 2;
    return x < 0 || y < 0 || x > innerWidth || y > innerHeight ? null : { x, y };
  };

  window.__playstyle = ps;
}
