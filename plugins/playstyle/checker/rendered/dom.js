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
  // On a piece, a box around the text counts only when it hides what is in it: a wrapper of
  // 0 x 0 whose children are placed by hand hides nothing.
  const hides = (e) => {
    const cs = getComputedStyle(e);
    return cs.overflowX !== 'visible' || cs.overflowY !== 'visible' || cs.clip !== 'auto' || cs.clipPath !== 'none';
  };
  ps.isSrOnly = (el) => {
    for (let e = el; e && e !== document.body; e = e.parentElement) {
      if (isContents(e)) continue;
      const r = e.getBoundingClientRect();
      if (r.width <= 1 && r.height <= 1 && (!ps.onPiece || e === el || hides(e))) return true;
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

  // The opening of a landing: its first section, the one with the main heading.

  const BOXLESS = /^(script|style|link|meta|template|noscript)$/;
  const PICTURE = 'figure, [role="img"], svg, canvas, [aria-hidden="true"]';
  const CONTROLS = 'a[href], button, input, select, textarea';

  // The first h1 that can be seen. Null when there is none.
  ps.mainHeading = () =>
    [...document.querySelectorAll('h1')].find(
      (h) => ps.isRendered(h) && !ps.isInert(h) && !ps.isSrOnly(h),
    ) ?? null;

  // Inside the site's own bar: a nav, a banner, a header with a nav, or a short fixed or
  // sticky box at the top. A box that holds the main heading is never the bar.
  ps.inSiteBar = (el) => {
    const h1 = ps.mainHeading();
    for (let e = el; e && e !== document.body && e !== document.documentElement; e = e.parentElement) {
      if (h1 && e.contains(h1)) return false;
      if (e.matches('nav, [role="navigation"], [role="banner"]')) return true;
      if (e.localName === 'header' && e.querySelector('nav')) return true;
      const cs = getComputedStyle(e);
      if (cs.position === 'fixed' || cs.position === 'sticky') {
        const r = e.getBoundingClientRect();
        if (r.top <= 10 && r.height > 0 && r.height <= 150) return true;
      }
    }
    return false;
  };

  // Null when it cannot be told where the first section ends.
  ps.opening = () => {
    const h1 = ps.mainHeading();
    if (!h1) return null;
    const tooTall = (e) => e.getBoundingClientRect().height > 3 * innerHeight;
    const inFlow = (e) => !['absolute', 'fixed'].includes(getComputedStyle(e).position);
    const follows = (a, b) => !!(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);
    const below = (e, ref) =>
      e.getBoundingClientRect().top >= ref.getBoundingClientRect().bottom - 2;
    const siblings = (e) =>
      [...(e.parentElement?.children ?? [])].filter(
        (s) => s !== e && !BOXLESS.test(s.localName) && ps.isRendered(s) && inFlow(s) && !ps.inSiteBar(s),
      );
    const holdsMore = (e) =>
      ps.textNodes(e).some(({ el }) => !h1.contains(el)) ||
      !!e.querySelector('img, picture, video, canvas, svg, [role="img"], input, button');
    const nextSection = (s, cur) =>
      follows(cur, s) &&
      below(s, cur) &&
      (s.matches('section, footer, article') ? ps.textNodes(s).length > 0 : !!s.querySelector('h2'));

    // A section or a header that holds the heading says it itself.
    let named = null;
    let cut = false;
    for (let a = h1.parentElement, path = h1; a && a !== document.body; path = a, a = a.parentElement) {
      // A later block with its own h2 below the heading: the box holds more than the opening.
      if (siblings(path).some((s) => follows(path, s) && below(s, path) && s.querySelector('h2'))) cut = true;
      if (!a.matches('section, header, [role="region"], article')) continue;
      if (cut || tooTall(a) || a.querySelector('footer, main') || ps.inSiteBar(a)) break;
      const later = [...a.querySelectorAll('section')].some(
        (s) => !s.contains(h1) && below(s, h1) && s.querySelector('h2, h3, h4, h5, h6'),
      );
      if (later) break;
      if (holdsMore(a)) named = a;
    }
    if (named) return named;

    // Boxes only: climb while nothing beside the box is the next section.
    let cur = h1;
    for (;;) {
      const parent = cur.parentElement;
      if (!parent || parent === document.documentElement) return null;
      const after = siblings(cur);
      const next = after.findIndex((s) => nextSection(s, cur));
      if (next !== -1) {
        // Loose text or actions between the box and the next section: it is not all here.
        const loose = after
          .slice(0, next)
          .some((s) => follows(cur, s) && (ps.textNodes(s).length > 0 || s.matches(CONTROLS)));
        if (loose || cur === h1 || cur.localName === 'main' || cur === document.body) return null;
        return holdsMore(cur) && !tooTall(cur) ? cur : null;
      }
      if (parent === document.body) return null;
      cur = parent;
    }
  };

  // The drawn mocks of the product that are not marked as a picture: a framed box of some
  // size, beside or around no part of the heading, with no control of its own.
  ps.drawnMocks = (opening) => {
    const h1 = ps.mainHeading();
    const framed = (e) => {
      const cs = getComputedStyle(e);
      const drawn = (side) =>
        parseFloat(cs[`border${side}Width`]) > 0 && ps.parseColor(cs[`border${side}Color`])[3] > 0;
      return (
        cs.boxShadow !== 'none' ||
        cs.backgroundImage !== 'none' ||
        ps.parseColor(cs.backgroundColor)[3] > 0 ||
        ['Top', 'Right', 'Bottom', 'Left'].every(drawn)
      );
    };
    const mocks = [];
    for (let e = h1; e && e !== opening; e = e.parentElement) {
      for (const s of e.parentElement.children) {
        if (s === e || s.matches(CONTROLS) || s.querySelector(CONTROLS)) continue;
        const r = s.getBoundingClientRect();
        if (r.width < 200 || r.height < 150) continue;
        if (framed(s) || (s.children.length === 1 && framed(s.children[0]))) mocks.push(s);
      }
    }
    return mocks;
  };

  // Part of a picture of the product, inside the opening.
  ps.isPictured = (el, mocks) => !!el.closest(PICTURE) || mocks.some((m) => m.contains(el));

  ps.labelOf = (el) => (el.localName === 'input' ? el.value : el.innerText || '').trim();

  // The actions inside `root`: buttons and links drawn as buttons, with words on them,
  // outside the site's bar, pictures, carousels, tabs and accordions.
  ps.actionsIn = (root, mocks = []) =>
    [...root.querySelectorAll('button, [role="button"], input[type="submit"], input[type="button"], a[href]')].filter(
      (el) =>
        ps.isButton(el) &&
        ps.isRendered(el) &&
        !ps.isInert(el) &&
        !ps.isSrOnly(el) &&
        /\p{L}/u.test(ps.labelOf(el)) &&
        !el.hasAttribute('aria-expanded') &&
        !el.closest(
          'figure, [role="img"], [role="tablist"], summary, [aria-roledescription*="carousel" i], [aria-roledescription*="slide" i]',
        ) &&
        !mocks.some((m) => m.contains(el)) &&
        !ps.inSiteBar(el),
    );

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
  // background as part of what is behind. On a piece (`ps.onPiece`), the text of an SVG is
  // read through its drawing (on a screen it is unknown), and a ground that is faded together
  // with the text, altered by an effect, or painted by <html> or <body> where their box is not,
  // is unknown too.
  // Known limit: a box-shadow or a drop-shadow spread behind the text is not seen.
  ps.backgroundBehind = (el, x, y, includeSelf) => {
    const host = ps.boxHost(el);
    if (!host || x < 0 || y < 0 || x > innerWidth || y > innerHeight) return null;
    if (ps.onPiece && host instanceof SVGElement && host.closest('text')) return behindSvgText(host, x, y);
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
      if (ps.onPiece && cs.backdropFilter !== 'none') return null;
    }
    const layers = [];
    const groups = new Set();
    let opaque = false;
    for (const e of stack.slice(includeSelf ? at : at + 1)) {
      const cs = getComputedStyle(e);
      if (paintsPseudo(e)) return null;
      if ((e !== host && MEDIA.test(e.localName)) || cs.backgroundImage !== 'none') return null;
      if (cs.mixBlendMode !== 'normal') return null;
      const c = ps.parseColor(cs.backgroundColor);
      let fade = e.contains(host) ? 1 : Number(cs.opacity);
      if (ps.onPiece && c[3] > 0) {
        fade = groundFade(e, host, groups);
        if (fade === null) return null;
      }
      const alpha = c[3] * fade;
      if (alpha > 0) {
        layers.push([c, alpha]);
        if (alpha >= 1) {
          opaque = true;
          break;
        }
      }
    }
    if (ps.onPiece && !opaque) {
      // <html> and <body> paint the whole canvas, whatever the size of their box.
      for (const root of [document.documentElement, document.body]) {
        if (getComputedStyle(root).backgroundImage !== 'none' || paintsPseudo(root)) return null;
      }
      // A blur reaches past the box that is hit at the point.
      for (const { e, reach } of blurred()) {
        const r = e.getBoundingClientRect();
        if (e.contains(host) || r.width === 0 || r.height === 0) continue;
        if (x >= r.left - reach && x <= r.right + reach && y >= r.top - reach && y <= r.bottom + reach) return null;
      }
    }
    let result = ps.canvasColor();
    for (let i = layers.length - 1; i >= 0; i--) result = ps.blend(layers[i][0], result, layers[i][1]);
    return result;
  };

  // Lists read once for each run of a rule, and dropped after it.
  const once = (read) => {
    let value = null;
    return () => {
      if (value === null) {
        value = read();
        queueMicrotask(() => (value = null));
      }
      return value;
    };
  };

  const blurred = once(() =>
    [...document.querySelectorAll('body *')].flatMap((e) => {
      const blur = /blur\(([\d.]+)px\)/.exec(getComputedStyle(e).filter);
      return blur && ps.isRendered(e) ? [{ e, reach: 2 * Number(blur[1]) }] : [];
    }),
  );

  const opacityAt = (e) => Number(getComputedStyle(e).opacity);

  // Whether a group of opacity holds both, and so fades the text with what is behind it.
  const fadedTogether = (text, ground) => {
    for (let e = text; e; e = parentOf(e)) if (e.contains(ground) && opacityAt(e) < 1) return true;
    return false;
  };

  // The opacity of a ground of a piece against the text, or null when it cannot be told.
  // `groups` holds the translucent groups met so far: two grounds in one do not add up.
  const groundFade = (ground, host, groups) => {
    if (fadedTogether(host, ground)) return null;
    let fade = 1;
    for (let e = ground; e && !e.contains(host); e = parentOf(e)) {
      const cs = getComputedStyle(e);
      if (cs.filter !== 'none' || cs.clipPath !== 'none' || cs.maskImage !== 'none' || cs.backdropFilter !== 'none') {
        return null;
      }
      if (Number(cs.opacity) < 1) {
        if (groups.has(e)) return null;
        groups.add(e);
        fade *= Number(cs.opacity);
      }
    }
    return fade;
  };

  // How far the markers of a shape reach from it, in px of the window.
  const markerReach = (cs, matrix) =>
    Math.max(
      0,
      ...[cs.markerStart, cs.markerMid, cs.markerEnd].map((value) => {
        const marker = document.getElementById(/#([^"')]+)/.exec(value)?.[1] ?? '');
        if (!(marker instanceof SVGMarkerElement)) return 0;
        const unit = marker.markerUnits.baseVal === 1 ? 1 : parseFloat(cs.strokeWidth);
        return 1.5 * Math.max(marker.markerWidth.baseVal.value, marker.markerHeight.baseVal.value) * unit * scaleOf(matrix);
      }),
    );

  // Whether something changes what an element paints beyond a plain colour.
  const altered = (e) => {
    const cs = getComputedStyle(e);
    return (
      cs.filter !== 'none' ||
      cs.clipPath !== 'none' ||
      cs.maskImage !== 'none' ||
      e.hasAttribute('mask') ||
      cs.mixBlendMode !== 'normal'
    );
  };

  // The colour behind the text of an SVG: the plain boxes behind the <svg>, then its shapes drawn
  // before the text that hold the point, each of one solid fill or stroke. Null for anything else:
  // a gradient, a pattern, a picture, a <use>, an effect, a shape in front, a shape of a nested
  // <svg> (which may cut it), markers near the point, or opacities that do not add up.
  // Known limit: other <text> behind the letters is not counted.
  const behindSvgText = (el, x, y) => {
    let svg = el.ownerSVGElement;
    while (svg.ownerSVGElement) svg = svg.ownerSVGElement;
    const text = el.closest('text');
    for (let e = el; e && e !== svg.parentElement; e = e.parentElement) if (altered(e)) return null;
    const own = getComputedStyle(el);
    if (own.stroke !== 'none' && parseFloat(own.strokeWidth) > 0) return null; // a halo

    const layers = []; // in the order they are painted
    const groups = new Set();
    const drawn = 'path, rect, circle, ellipse, line, polyline, polygon, image, use, foreignObject';
    for (const shape of svg.querySelectorAll(drawn)) {
      if (shape.closest('defs, clipPath, mask, pattern, symbol, marker') || !ps.isRendered(shape)) continue;
      if (!(shape instanceof SVGGeometryElement)) {
        const r = shape.getBoundingClientRect();
        if (x >= r.left && x <= r.right && y >= r.top && y <= r.bottom) return null;
        continue;
      }
      const matrix = shape.getScreenCTM();
      if (!matrix) continue;
      const local = new DOMPoint(x, y).matrixTransform(matrix.inverse());
      const cs = getComputedStyle(shape);
      const reach = markerReach(cs, matrix);
      if (reach > 0) {
        const r = shape.getBoundingClientRect();
        if (x >= r.left - reach && x <= r.right + reach && y >= r.top - reach && y <= r.bottom + reach) return null;
      }
      const paints = [];
      if (cs.fill !== 'none' && shape.isPointInFill(local)) paints.push([cs.fill, Number(cs.fillOpacity)]);
      if (cs.stroke !== 'none' && parseFloat(cs.strokeWidth) > 0 && shape.isPointInStroke(local)) {
        paints.push([cs.stroke, Number(cs.strokeOpacity)]);
      }
      if (paints.length === 0) continue;
      // The opacity of a group that holds the text too does not change what is between them.
      let opacity = 1;
      for (let e = shape; e && e !== svg && !e.contains(text); e = e.parentElement) {
        opacity *= Number(getComputedStyle(e).opacity);
      }
      if (opacity === 0) continue;
      if (text.compareDocumentPosition(shape) & Node.DOCUMENT_POSITION_FOLLOWING) return null;
      for (let e = shape; e && e !== svg; e = e.parentElement) if (altered(e)) return null;
      if (shape.ownerSVGElement !== svg || fadedTogether(el, shape)) return null;
      if (paints.length > 1 && opacityAt(shape) < 1) return null;
      for (let e = shape; e && !e.contains(text); e = e.parentElement) {
        if (opacityAt(e) === 1) continue;
        if (groups.has(e)) return null;
        groups.add(e);
      }
      for (const [paint, alpha] of paints) {
        if (paint.includes('url(')) return null;
        const c = ps.parseColor(paint);
        layers.push([c, c[3] * alpha * opacity]);
      }
    }
    let result = ps.backgroundBehind(svg, x, y, true);
    if (!result) return null;
    for (const [color, alpha] of layers) result = ps.blend(color, result, alpha);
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

  // What the rules of a graphic piece share.

  const scaleOf = (m) => Math.sqrt(Math.abs(m.a * m.d - m.b * m.c));

  // How many px of the window one px of the element's own CSS takes: what `transform`, `scale`,
  // `zoom` and the viewBox of an SVG do to it. 1 for a plain element.
  ps.drawnScale = (el) => {
    let scale = 1;
    let e = el;
    for (; e && !(e instanceof SVGGraphicsElement); e = parentOf(e)) {
      const cs = getComputedStyle(e);
      // No transform applies to an inline box, unless it is a picture of its own.
      const boxed = e.matches('img, canvas, video, iframe, object, embed');
      if ((cs.display === 'inline' && !boxed) || cs.display === 'contents') continue;
      if (cs.transform !== 'none') scale *= scaleOf(new DOMMatrix(cs.transform));
      if (cs.scale !== 'none') {
        const [x, y = x] = cs.scale.split(' ').map(Number);
        scale *= Math.sqrt(Math.abs(x * y));
      }
    }
    const zoom = (n) => n?.currentCSSZoom ?? 1;
    // The matrix of an SVG element already holds everything around it, its zoom too.
    const around = e?.getScreenCTM();
    return around ? scale * scaleOf(around) * (zoom(el) / zoom(e)) : scale * zoom(el);
  };

  // The size of the text of an element as drawn, in px of the window. A rule about size gives it
  // to `seenSize` of pieces/formats.js.
  ps.drawnTextSize = (el) => parseFloat(getComputedStyle(el).fontSize) * ps.drawnScale(el);

  // How far the text of an element is turned, in radians.
  ps.textAngle = (el) => {
    const cs = getComputedStyle(el);
    let angle = 0;
    if (/^(vertical|sideways-rl)/.test(cs.writingMode)) angle += Math.PI / 2;
    if (cs.writingMode === 'sideways-lr') angle -= Math.PI / 2;
    let e = el;
    for (; e && !(e instanceof SVGGraphicsElement); e = parentOf(e)) {
      const s = getComputedStyle(e);
      if (s.display === 'inline' || s.display === 'contents') continue;
      if (s.transform !== 'none') {
        const m = new DOMMatrix(s.transform);
        angle += Math.atan2(m.b, m.a);
      }
      if (s.rotate !== 'none') angle += (parseFloat(s.rotate.split(' ').at(-1)) * Math.PI) / 180;
    }
    const m = e?.getScreenCTM();
    return m ? angle + Math.atan2(m.b, m.a) : angle;
  };

  // The colour of the letters of an element, [r, g, b, a], without the opacity around it. Null
  // when it is not one colour (a gradient or a pattern in an SVG) or the letters have no fill.
  ps.textColor = (el) => {
    const cs = getComputedStyle(el);
    if (!(el instanceof SVGElement)) return ps.parseColor(cs.webkitTextFillColor || cs.color);
    if (cs.fill === 'none' || cs.fill.includes('url(')) return null;
    const [r, g, b, a] = ps.parseColor(cs.fill);
    return [r, g, b, a * Number(cs.fillOpacity)];
  };

  // What a piece says, and what of it is only an ornament.

  const plain = (text) => text.replace(/\u00ad/g, '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
  const wordsOf = (text) => plain(text).match(/[\p{L}\p{N}]+/gu) ?? [];

  // Letters that name a ligature of an icon font, such as "pets", say nothing.
  const isIcon = (el, text) =>
    /^[\w-]*$/.test(text.trim()) && /icon|symbol|awesome|glyph/i.test(getComputedStyle(el).fontFamily.split(',')[0]);

  // The block a text is read in: its <text> in an SVG, else the nearest box that is not inline.
  const readIn = (el) => {
    if (el instanceof SVGElement) return el.closest('text') ?? el;
    for (let e = el; e && e !== document.body; e = parentOf(e)) {
      const display = getComputedStyle(e).display;
      if (display !== 'inline' && display !== 'contents') return e;
    }
    return document.body;
  };

  // What is said outside `aria-hidden`: the words, and each block with no spaces or tags, where a
  // word split by them is found again.
  const said = once(() => {
    const blocks = new Map();
    for (const { node, el } of ps.textNodes(document.body)) {
      if (ps.isInert(el) || ps.opacityOf(el) === 0 || isIcon(el, node.nodeValue)) continue;
      const block = readIn(el);
      blocks.set(block, (blocks.get(block) ?? '') + node.nodeValue);
    }
    const texts = [...blocks.values()];
    for (const el of document.querySelectorAll('[alt], [aria-label], svg title')) {
      const shown = el.localName === 'title' ? el.parentElement : el;
      if (ps.isInert(shown) || !ps.isRendered(shown) || ps.isSrOnly(shown)) continue;
      if (el.localName === 'title') texts.push(el.textContent);
      else texts.push(el.getAttribute('alt') ?? '', el.getAttribute('aria-label') ?? '');
    }
    return { words: new Set(texts.flatMap(wordsOf)), joined: texts.map((t) => plain(t).replace(/\s+/g, '')) };
  });

  // The words a decoration (`aria-hidden`) has that the rest of the piece does not say. It is read
  // block by block, inline tags joined, so that letters set one by one make their word.
  // Known limit: letters each in a box of its own are read one by one.
  ps.unsaidWords = (el) => {
    const root = el.closest('[aria-hidden="true"]');
    if (!root) return [];
    const block = readIn(el);
    const text = ps
      .textNodes(root)
      .filter((t) => readIn(t.el) === block && !isIcon(t.el, t.node.nodeValue))
      .map((t) => t.node.nodeValue)
      .join('');
    const { words, joined } = said();
    return wordsOf(text).filter((word) => !words.has(word) && !joined.some((t) => t.includes(word)));
  };

  // Decoration that says nothing of its own. One that says something new is text for every rule:
  // so is the text of a screen drawn in HTML as a mock (use a picture of the screen instead).
  ps.isOrnament = (el) => !!el.closest('[aria-hidden="true"]') && ps.unsaidWords(el).length === 0;

  // The text nodes that say something: not the ornaments, nor what is hidden or inert.
  ps.spokenText = (root = document.body) =>
    ps
      .textNodes(root)
      .filter(({ node, el }) => !el.closest('[hidden], [inert]') && !isIcon(el, node.nodeValue) && !ps.isOrnament(el));

  // The pictures marked with an attribute, and those whose file, id, class or description has a
  // name for it, so that one nobody marked does not pass in silence. A description only names the
  // thing when it starts with the name or has four words or fewer: "a tag with its QR code
  // engraved" describes a photo.
  const names = (description, name) => {
    const text = description?.trim() ?? '';
    if (!name.test(text)) return false;
    return text.split(/\s+/).length <= 4 || text.replace(/^c[oó]digo\s+(?=qr)/i, '').search(name) === 0;
  };
  const pictures = (attribute, name) =>
    [...document.querySelectorAll(`[${attribute}], img, svg, canvas, object, embed, image`)].filter((el) => {
      if (!ps.isRendered(el) || ps.isSrOnly(el)) return false;
      if (el.hasAttribute(attribute)) return true;
      if (el.closest(`[${attribute}]`)) return false;
      const link = el.getAttribute('src') ?? el.getAttribute('data') ?? el.getAttribute('href') ?? '';
      const file = link.startsWith('data:') ? '' : link.split(/[?#]/)[0].split('/').pop();
      const title = el.localName === 'svg' ? el.querySelector(':scope > title')?.textContent : '';
      return (
        [file, el.id, el.getAttribute('class')].some((text) => text && name.test(text)) ||
        [el.getAttribute('alt'), el.getAttribute('aria-label'), title].some((text) => names(text, name))
      );
    });

  // The QR codes of a piece: [{ el, distance }]. `data-code="0.3m"` marks one and says from how
  // far it is scanned, in metres; `distance` is null when that is not said or cannot be read.
  // One marked as decoration counts too, since a phone scans it all the same.
  ps.codes = () =>
    pictures('data-code', /(^|[^a-z])qr(-?codes?)?([^a-z]|$)/i).map((el) => {
      const found = /^\s*(\d+(?:\.\d+)?)m\s*$/.exec(el.getAttribute('data-code') ?? '');
      return { el, distance: Number(found?.[1]) || null };
    });

  // The logos of a piece: `data-logo`, or a name for one. A logo marked `aria-hidden` is an ornament.
  ps.logos = () =>
    pictures('data-logo', /(^|[^a-z])(logo(type|tipo|mark)?s?|wordmark|isotipo|isologo)([^a-z]|$)/i).filter(
      (el) => !ps.isInert(el),
    );

  // The centre of the first line box of a node, scrolled into the middle of the
  // viewport when it is outside it. Null when it has no box in the viewport. A piece is not
  // scrolled: what is outside it is not seen.
  ps.pointOf = (node, el) => {
    const range = document.createRange();
    range.selectNodeContents(node);
    const first = () => [...range.getClientRects()].find((r) => r.width > 0 && r.height > 0);
    let r = first();
    if (!r) return null;
    if (!ps.onPiece && (r.bottom < 0 || r.top > innerHeight || r.right < 0 || r.left > innerWidth)) {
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
