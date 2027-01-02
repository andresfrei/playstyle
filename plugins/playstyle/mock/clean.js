// Turns the tree that read-tree.js reads into the text of a page or an SVG with no script and no
// address but the ones `resolve` allows. Allow-lists only: an element or an attribute that is not
// named here is not written. The text is printed here, from plain data, and never taken from the
// page it came from.
import { animationsIn, cleanSheet, cleanStyle, cleanValue, CssError, plain } from './clean-css.js';
import { codeDistance, readMarks } from './marks.js';

export class Refusal extends Error {}

const words = (text) => new Set(text.trim().split(/\s+/));

const HTML = words(`html head body div span p h1 h2 h3 h4 h5 h6 header footer main nav section article
  aside ul ol li dl dt dd a button input textarea select option optgroup label fieldset legend form
  table caption colgroup col thead tbody tfoot tr td th figure figcaption img picture hr br wbr b i
  u s em strong small big mark del ins sub sup code pre kbd samp var q blockquote cite abbr time
  data address dfn bdi bdo ruby rt rp details summary dialog progress meter output menu search
  hgroup center font nobr strike tt x-dc`);
const SVG = words(`svg g path rect circle ellipse line polyline polygon text tspan textPath defs
  linearGradient radialGradient stop clipPath mask pattern symbol use title desc marker image
  switch a filter foreignObject animate animateTransform animateMotion set mpath feBlend
  feColorMatrix feComponentTransfer feComposite feConvolveMatrix feDiffuseLighting
  feDisplacementMap feDistantLight feDropShadow feFlood feFuncA feFuncB feFuncG feFuncR
  feGaussianBlur feImage feMerge feMergeNode feMorphology feOffset fePointLight
  feSpecularLighting feSpotLight feTile feTurbulence`);
const MATH = words(`math mi mo mn mrow mfrac msup msub msubsup msqrt mroot mtext mspace mstyle
  mtable mtr mtd mover munder munderover mpadded mphantom merror menclose`);
const LISTS = { html: HTML, svg: SVG, math: MATH };

// Elements that draw nothing: they go, with all they hold, and are counted.
const UNDRAWN = words('script noscript template style link meta base title param source track datalist metadata');

const EVERY = words('id class style title lang dir role tabindex hidden translate inert');
const HTML_ATTRS = words(`alt width height type value checked selected disabled readonly required
  multiple placeholder name for min max step low high optimum rows cols size maxlength minlength
  wrap autocomplete inputmode label colspan rowspan headers scope span start reversed open datetime
  align valign bgcolor cellpadding cellspacing border color face`);
const SVG_ATTRS = words(`viewBox preserveAspectRatio x y x1 y1 x2 y2 cx cy r rx ry d points width
  height transform transform-origin fill stroke stroke-width stroke-linecap stroke-linejoin
  stroke-dasharray stroke-dashoffset stroke-miterlimit stroke-opacity fill-opacity fill-rule
  clip-rule clip-path mask mask-type filter opacity pathLength vector-effect shape-rendering
  text-rendering image-rendering text-anchor dominant-baseline alignment-baseline baseline-shift
  font-family font-size font-weight font-style font-variant font-stretch letter-spacing
  word-spacing text-decoration textLength lengthAdjust dx dy rotate startOffset method spacing
  offset stop-color stop-opacity gradientUnits gradientTransform spreadMethod fx fy fr
  patternUnits patternContentUnits patternTransform maskUnits maskContentUnits clipPathUnits
  markerWidth markerHeight refX refY orient markerUnits marker marker-start marker-mid marker-end
  color display visibility overflow cursor pointer-events paint-order color-interpolation
  color-interpolation-filters flood-color flood-opacity lighting-color in in2 result stdDeviation
  mode operator k1 k2 k3 k4 values type tableValues slope intercept amplitude exponent radius
  baseFrequency numOctaves seed stitchTiles scale xChannelSelector yChannelSelector surfaceScale
  specularConstant specularExponent diffuseConstant kernelMatrix kernelUnitLength order divisor
  bias targetX targetY edgeMode preserveAlpha azimuth elevation pointsAtX pointsAtY pointsAtZ z
  limitingConeAngle primitiveUnits filterUnits version focusable attributeName attributeType from
  to by dur begin end repeatCount repeatDur keyTimes keySplines keyPoints calcMode additive
  accumulate path restart xml:space`);
const MATH_ATTRS = words(`display mathvariant mathsize mathcolor mathbackground displaystyle
  scriptlevel stretchy symmetric largeop movablelimits lspace rspace minsize maxsize accent
  accentunder linethickness columnalign rowalign columnspan rowspan width height depth voffset
  form fence separator notation`);
const PLAIN = words('d points id class viewBox transform');

// What a `set` or an `animate` may move.
const ANIMATED = words(`x y x1 y1 x2 y2 cx cy r rx ry d points width height transform fill stroke
  stroke-width stroke-dasharray stroke-dashoffset stroke-opacity fill-opacity opacity offset
  stop-color stop-opacity visibility display startOffset color`);
const ANIMATIONS = words('animate animateTransform animateMotion set');
const LOCAL_HREF = words('textPath linearGradient radialGradient pattern mpath filter');
const VOID = words('img input br hr wbr col');
const RUNTIME_DATA = /^data-(dc|sc)-/;
const LOCAL = /^#[^\s"'()<>\\]*$/;

// The characters a parser would not read back as they are.
const sound = (text) => text.replace(/[\0-\x08\x0b\x0e-\x1f\ufffe\uffff]/g, '').toWellFormed();
const escapeText = (text) =>
  sound(text).replace(/[&<>\r]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '\r': '&#13;' })[c]);
const escapeAttr = (text) =>
  sound(text).replace(/[&"<>\r]/g, (c) => ({ '&': '&amp;', '"': '&quot;', '<': '&lt;', '>': '&gt;', '\r': '&#13;' })[c]);

const attribute = (node, name) => node.a.find(([key]) => key === name)?.[1];

// Adjacent texts are one for a parser.
function merged(children) {
  const out = [];
  for (const child of children) {
    if (child.k === 'text' && out.at(-1)?.k === 'text') out.at(-1).v += child.v;
    else out.push(child);
  }
  return out;
}

// What the selectors of a sheet can match, as the page was read.
function facts(root) {
  const classes = new Set();
  const elements = new Set();
  const attributes = new Set();
  const animations = new Set();
  const visit = (node) => {
    if (node.k !== 'el') return;
    elements.add(node.n);
    for (const [name, value] of node.a) {
      attributes.add(name);
      if (name === 'class') for (const one of value.split(/\s+/)) classes.add(one);
      if (name === 'style') for (const [one] of value.matchAll(/sc-[-\w]+/g)) animations.add(one);
    }
    node.c.forEach(visit);
  };
  visit(root);
  return { classes, elements, attributes, animations };
}

// The state of one cleaning. `ref` turns an address as written into what `resolve` gives for it.
function cleaning({ resolve, base, pageUrl }) {
  const removed = {};
  const drop = (kind) => {
    removed[kind] = (removed[kind] ?? 0) + 1;
  };
  const from = (at) => (raw, kind, ...font) => {
    const url = raw.trim();
    if (url.startsWith('#')) return LOCAL.test(url) ? url : null;
    let absolute = url;
    if (at) {
      try {
        absolute = new URL(url, at).href;
      } catch {
        return null;
      }
    }
    if (pageUrl && absolute.startsWith(`${pageUrl}#`)) {
      const local = absolute.slice(pageUrl.length);
      return LOCAL.test(local) ? local : null;
    }
    return resolve(absolute, kind, ...font);
  };
  return { removed, drop, from, ref: from(base), data: new Set() };
}

function cleanAttributes(node, state) {
  const { drop, ref } = state;
  const { n: name, ns } = node;
  const out = [];
  const css = { ref, facts: state.facts, drop };
  let linked = false;
  for (const [key, value] of node.a) {
    if (/^on/i.test(key)) drop('handler');
    else if (key === 'href' || key === 'xlink:href') {
      if (linked) continue;
      let to = null;
      if (name === 'a' && ns !== 'math') {
        to = '#';
        if (value !== '#') drop('address');
      } else if (ns === 'svg' && name === 'use') {
        to = ref(value, 'use');
        if (to === null || !to.startsWith('#')) {
          throw new Refusal('<use> draws from another file and cannot be kept');
        }
      } else if (ns === 'svg' && (name === 'image' || name === 'feImage')) {
        to = ref(value, 'img');
        if (to === null) throw new Refusal(`<${name}> draws an address that cannot be kept`);
      } else if (ns === 'svg' && LOCAL_HREF.has(name)) {
        const local = ref(value, 'local');
        if (local?.startsWith('#')) to = local;
        else drop('address');
      } else drop('address');
      if (to !== null) {
        out.push(['href', to]);
        linked = true;
      }
    } else if (key === 'src' && ns === 'html' && (name === 'img' || (name === 'input' && attribute(node, 'type') === 'image'))) {
      if (value === '') continue;
      const to = ref(value, 'img');
      if (to === null) throw new Refusal(`<${name}> draws an image that cannot be kept`);
      out.push([key, to]);
    } else if (key === 'style') {
      const style = cleanStyle(value, css);
      if (style === null) drop('css');
      else if (style !== '') out.push([key, style]);
    } else if (/^data-[a-z0-9_.-]+$/.test(key)) {
      // Kept for a selector or an attr() that reads it, and for the marks of the checker's rules.
      if (state.data.has(key)) out.push([key, value]);
      else if (key === 'data-logo' && state.inBody) out.push([key, '']);
      else if (key === 'data-code' && state.inBody && codeDistance(value) !== null) out.push([key, codeDistance(value)]);
      // A mode that the head says again is not lost.
      else if (key === 'data-mode' && (name === 'html' || name === 'body') && value === state.mode) continue;
      else if (!RUNTIME_DATA.test(key)) {
        // The checker no longer sees the code, so it is told.
        if (key === 'data-code' && state.inBody) state.badCodes.add(value);
        drop('attribute');
      }
    } else if (
      EVERY.has(key) || /^aria-[a-z]+$/.test(key) ||
      (ns === 'html' && HTML_ATTRS.has(key)) || (ns === 'svg' && SVG_ATTRS.has(key)) ||
      (ns === 'math' && MATH_ATTRS.has(key))
    ) {
      if (ns === 'svg' && !PLAIN.has(key) && /[(\\]/.test(value)) {
        const clean = cleanValue(value, (url) => ref(url, key === 'mask' ? 'mask' : 'css'));
        if (clean === null) drop('css');
        else out.push([key, clean]);
      } else out.push([key, value]);
    } else if (!/^(xmlns(:xlink)?|data-.*)$/.test(key)) drop('attribute');
  }
  return out;
}

// The clean copy of a node, or null when it is not written.
function cleanNode(node, state) {
  const { drop } = state;
  if (node.k === 'text') return { k: 'text', v: node.v };
  if (node.k !== 'el') {
    drop('comment');
    return null;
  }
  const { n: name, ns } = node;
  // An SVG file keeps its sheets; those of a page are read apart.
  if (state.keepSheets && ns === 'svg' && name === 'style') {
    const css = node.c.map((child) => child.v ?? '').join('');
    const text = cleanSheet(css, { ref: state.ref, facts: state.facts, drop });
    const media = attribute(node, 'media');
    return { k: 'el', n: name, ns, a: media ? [['media', plain(media)]] : [], c: [{ k: 'text', v: `\n${text.trim()}\n` }] };
  }
  // What an editor writes of its own in an SVG file draws nothing.
  if (state.keepSheets && ns === 'other') {
    drop('element');
    return null;
  }
  if (!LISTS[ns]?.has(name) || (UNDRAWN.has(name) && !(ns === 'svg' && name === 'title'))) {
    if (UNDRAWN.has(name)) {
      // A sheet is read apart, and so is not lost.
      const sheet = name === 'style' || (name === 'link' && /stylesheet/i.test(attribute(node, 'rel') ?? ''));
      if (!sheet && !state.used?.has(node)) drop(name === 'script' ? 'script' : 'element');
      return null;
    }
    throw new Refusal(`<${name}> draws and cannot be kept`);
  }
  // No browser draws one that asks for an extension. Kept without the attribute, which is not on
  // the list, a <switch> would pick this empty one over the drawing (Illustrator's files).
  if (ns === 'svg' && name === 'foreignObject' && attribute(node, 'requiredExtensions') !== undefined) {
    drop('element');
    return null;
  }
  if (ns === 'svg' && ANIMATIONS.has(name)) {
    const moved = attribute(node, 'attributeName');
    if (name !== 'animateMotion' && !ANIMATED.has(moved)) {
      drop('animation');
      return null;
    }
  }
  if (node.lost) drop('state');
  const children = merged(node.c.map((child) => cleanNode(child, state)).filter(Boolean));
  return { k: 'el', n: name, ns, a: cleanAttributes(node, state), c: children, breaks: node.breaks };
}

function write(node, depth, xml) {
  if (node.k === 'text') return escapeText(node.v);
  // An XML parser reads a line break or a tab in a value as a space, unless it is a reference.
  const escaped = (value) =>
    xml ? escapeAttr(value).replace(/[\n\t]/g, (c) => `&#${c.charCodeAt(0)};`) : escapeAttr(value);
  const attrs = node.a.map(([name, value]) => ` ${name}="${escaped(value)}"`).join('');
  const open = `<${node.n}${attrs}>`;
  if (!xml && node.ns === 'html' && VOID.has(node.n)) return open;
  const parts = node.c.map((child) => write(child, depth + 1, xml));
  let inner = parts.join('');
  // A parser drops the line break that opens one of these.
  if (!xml && node.ns === 'html' && (node.n === 'pre' || node.n === 'textarea') && node.c[0]?.v?.startsWith('\n')) {
    inner = `\n${inner}`;
  }
  if (node.breaks && parts.length > 0 && node.c.every((child) => child.k === 'el')) {
    const pad = `\n${'  '.repeat(Math.min(depth + 1, 12))}`;
    inner = node.n === 'body' ? parts.join(pad) : `${pad}${parts.join(pad)}${pad.slice(0, -2)}`;
  }
  return `${open}${inner}</${node.n}>`;
}

const oneText = (text) => sound(text).replace(/\s+/g, ' ').trim();

// A block of a sheet of components: { css, removed }. It is read with no page beside it, so that
// its own text, cleaned again, gives the same. `base` is where its addresses are relative to.
export function cleanBlock(css, { resolve, base }) {
  const state = cleaning({ resolve, base, pageUrl: null });
  const facts = { classes: new Set(), elements: new Set(), attributes: new Set(), animations: new Set() };
  try {
    animationsIn(css, facts);
    return { css: cleanSheet(css, { ref: state.ref, facts, drop: state.drop }), removed: state.removed };
  } catch (error) {
    throw error instanceof CssError ? new Refusal(error.message) : error;
  }
}

// { html, removed, warnings }. `page` is what readTree gives; `sheets` are { css, base, wraps } in
// order; `size` is the frame in px. `links` are the hrefs of the sheets the file links, and
// `linked` their texts, which are not written here.
export function cleanPage(page, { sheets, resolve, size, title, pageUrl, links = [], linked = [] }) {
  const state = cleaning({ resolve, base: page.base && pageUrl ? page.base : null, pageUrl });
  const { root } = page;
  if (root.n !== 'html' || root.ns !== 'html') throw new Refusal('the document is not an HTML page');
  const parts = {};
  for (const child of root.c) {
    if (child.k !== 'el') {
      if (child.k !== 'text') state.drop('comment');
    } else if (child.ns === 'html' && (child.n === 'head' || child.n === 'body') && !parts[child.n]) {
      parts[child.n] = child;
    } else throw new Refusal(`<${child.n}> is outside <body>, where a saved file cannot hold it`);
  }
  if (!parts.body) throw new Refusal('the page has no <body>');
  state.facts = facts(root);

  let css = '';
  try {
    for (const sheet of sheets) animationsIn(sheet.css, state.facts);
    for (const sheet of sheets) {
      const ref = state.from(pageUrl ? sheet.base : null);
      css += cleanSheet(sheet.css, { ref, facts: state.facts, drop: state.drop }, sheet.wraps);
    }
  } catch (error) {
    throw error instanceof CssError ? new Refusal(error.message) : error;
  }
  for (const text of [css, ...linked.map((sheet) => sheet.replace(/\/\*[\s\S]*?\*\//g, ' '))]) {
    for (const [name] of text.matchAll(/data-[a-z0-9_.-]+/g)) state.data.add(name);
  }
  const marks = readMarks(root, size);
  // With the <meta> gone, the data-mode the sheet keeps would count, and the file would say another
  // mode than the page.
  if (marks.shadowing !== null && state.data.has('data-mode')) {
    throw new Refusal(
      `<meta name="playstyle-mode"> says ${JSON.stringify(marks.shadowing.slice(0, 40))}, which is no mode: write operate, read, landing or piece`,
    );
  }
  state.mode = marks.mode;
  state.used = marks.used;
  state.badCodes = new Set();

  for (const node of parts.head.c) {
    if (node.k === 'comment') state.drop('comment');
    if (node.k !== 'el' || node.n === 'title' || node.n === 'style') continue;
    if (node.n === 'link' && /stylesheet/i.test(attribute(node, 'rel') ?? '')) continue;
    const own = node.n === 'meta' && (attribute(node, 'charset') !== undefined ||
      /^(viewport|playstyle:size)$/i.test(attribute(node, 'name') ?? '') || marks.used.has(node));
    if (!own) state.drop(node.n === 'script' ? 'script' : 'element');
  }

  state.inBody = true;
  const body = cleanNode(parts.body, state);
  state.inBody = false;
  // A parser moves into <body> the space that follows it, so none is left at either end of it.
  while (body.c[0]?.k === 'text' && !body.c[0].v.trim()) body.c.shift();
  while (body.c.at(-1)?.k === 'text' && !body.c.at(-1).v.trim()) body.c.pop();
  const attrs = cleanAttributes(root, state).map(([name, value]) => ` ${name}="${escapeAttr(value)}"`).join('');

  const html = [
    ...(page.quirks ? [] : ['<!doctype html>']),
    `<html${attrs}>`,
    '<head>',
    '<meta charset="utf-8">',
    '<meta name="viewport" content="width=device-width, initial-scale=1">',
    `<title>${escapeText(oneText(title))}</title>`,
    ...(marks.mode ? [`<meta name="playstyle-mode" content="${marks.mode}">`] : []),
    `<meta name="playstyle:size" content="${marks.size}">`,
    ...(marks.seen ? [`<meta name="playstyle:seen" content="${marks.seen}">`] : []),
    ...links.map((href) => `<link rel="stylesheet" href="${escapeAttr(href)}">`),
    '<style>',
    `${css}</style>`,
    '</head>',
    `${write(body, 0, false)}</html>`,
    '',
  ].join('\n');
  const codes = [...state.badCodes].map(
    (value) => `data-code ${JSON.stringify(value.slice(0, 40))} is not a distance such as 0.3m: the saved file does not mark the code`,
  );
  return { html, removed: state.removed, warnings: [...marks.warnings, ...codes] };
}

// { svg, removed }. An SVG file opened alone is a page that runs script.
export function cleanSvg(root, { resolve }) {
  if (root.ns !== 'svg' || root.n !== 'svg') throw new Refusal('an image says it is SVG and is not');
  const state = cleaning({ resolve, base: null, pageUrl: null });
  state.facts = facts(root);
  state.keepSheets = true;
  const readBy = (node) => {
    if (node.k !== 'el') return;
    if (node.n === 'style') {
      const css = node.c.map((child) => child.v ?? '').join('');
      for (const [name] of css.matchAll(/data-[a-z0-9_.-]+/g)) state.data.add(name);
      animationsIn(css, state.facts);
    }
    node.c.forEach(readBy);
  };
  let out;
  try {
    readBy(root);
    out = cleanNode(root, state);
  } catch (error) {
    throw error instanceof CssError ? new Refusal(error.message) : error;
  }
  out.a = [['xmlns', 'http://www.w3.org/2000/svg'], ...out.a];
  return { svg: `${write(out, 0, true)}\n`, removed: state.removed };
}
