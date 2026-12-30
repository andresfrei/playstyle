// The HTML of the visual page: plain HTML and CSS, no script and no remote address. Every text
// that comes from a token, a file or a folder is escaped here, and every path is encoded.
import { STYLE } from './style.js';

const ESCAPES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const esc = (text) => String(text).replace(/[&<>"']/g, (c) => ESCAPES[c]);
const href = (rel) => esc(rel.split('/').map(encodeURIComponent).join('/'));

const SAMPLE = 'The quick brown fox jumps over the lazy dog. 0123456789';
// Width x height of a drawing with no size of its own; a component then fills the page instead.
const DEFAULTS = { screens: { width: 1280, height: 800 }, pages: { width: 1280, height: 800 }, pieces: { width: 1080, height: 1080 } };
// The largest a thumbnail is shown, so a tall or a very large drawing does not take the page.
const THUMB = { width: 560, height: 640, component: 1120 };

const note = (text) => (text ? `<span class="ps-note">${esc(text)}</span>` : '');
const value = (text) => `<span class="ps-value">${esc(text)}</span>`;
const named = (item, ...lines) => `<span class="ps-name">${esc(item.name)}</span>${lines.join('')}${note(item.usage)}`;

const themeBox = (theme, scheme, content) =>
  `<div class="ps-theme${scheme ? ` ps-${scheme}` : ''}"${theme.id === null ? '' : ` data-theme="${esc(theme.id)}"`}>${content}</div>`;

function missing(skipped) {
  if (skipped.length === 0) return '';
  const rows = skipped.map((s) => `<li><strong>${esc(s.name || '(no name)')}</strong>: ${esc(s.reason)}</li>`);
  return `<div class="ps-missing"><p>Not written to tokens.css, so not drawn:</p><ul>${rows.join('')}</ul></div>`;
}

const grid = (items, kind = '') =>
  items.length ? `<ul class="ps-list ps-grid${kind}">${items.map((i) => `<li>${i}</li>`).join('\n')}</ul>` : '';
const rows = (items) => (items.length ? `<ul class="ps-list ps-rows">${items.map((i) => `<li>${i}</li>`).join('\n')}</ul>` : '');

function colors(items) {
  return grid(
    items.map((item) => {
      const boxes = item.themes.map(({ theme, text }) => {
        const swatch = text === null ? '' : `<span class="ps-swatch" style="background: var(--${item.variable})"></span>`;
        return themeBox(theme, theme.scheme, `${swatch}<span class="ps-label">${esc(theme.label)}</span>${value(text ?? 'not written')}`);
      });
      return `<div class="ps-themes">${boxes.join('')}</div>${named(item, value(`--${item.variable}`))}`;
    }),
  );
}

function type({ families, uncovered, groups }) {
  const listed = rows(
    families.map(
      (f) => `<div><span class="ps-name">${esc(f.name)}</span>${value(f.text)}</div>` +
        `<span class="ps-sample" style="font-family: var(--${f.variable}); font-size: 1.5rem">${SAMPLE}</span>`,
    ),
  );
  const styles = groups.map((group) => {
    const list = group.styles.map((style) => {
      const css = [
        ...(style.family ? [`font-family: var(--${style.family})`] : []),
        ...style.props.map((p) => `${p.css}: var(--${p.variable})`),
      ];
      const numbers = style.props.map((p) => value(`${p.label} ${p.text}`));
      if (style.familyName) numbers.push(value(`Family ${style.familyName}`));
      return `<div>${named(style, ...numbers)}</div><span class="ps-sample" style="${css.join('; ')}">${SAMPLE}</span>`;
    });
    return `<h3>${esc(group.name || 'Styles')}</h3>${rows(list)}`;
  });
  // The page cannot tell which font the browser took, so it says that it may be another one.
  const installed = uncovered.length
    ? `<p class="ps-follows">A family that is not installed on this computer is shown in another font. With no font file in this folder: ${esc(uncovered.join(', '))}.</p>`
    : '';
  return (listed ? `${installed}<h3>Families</h3>${listed}` : '') + styles.join('\n');
}

const spacing = (items) =>
  rows(
    items.map(
      (item) => `<div>${named(item, value(item.text))}</div><span class="ps-bar" style="width: var(--${item.variable})"></span>`,
    ),
  );

const radius = (items) =>
  grid(
    items.map((item) => `<span class="ps-shape" style="border-radius: var(--${item.variable})"></span>${named(item, value(item.text))}`),
    ' ps-small',
  );

function shadows(items) {
  return grid(
    items.map((item) => {
      const shown = item.themed ? item.themes : item.themes.slice(0, 1);
      const boxes = shown.map(({ theme, text }) => {
        const shape = text === null ? '' : `<span class="ps-shape" style="box-shadow: var(--${item.variable})"></span>`;
        const label = item.themed ? `<span class="ps-label">${esc(theme.label)}</span>` : '';
        return themeBox(theme, theme.scheme ?? 'light', `${shape}${label}${value(text ?? 'not written')}`);
      });
      return `<div class="ps-themes">${boxes.join('')}</div>${named(item)}`;
    }),
  );
}

function frame(drawing, size, maxWidth) {
  const title = esc(drawing.title);
  // The Tab key skips a frame: the focus would go into its document, where the page can show no
  // ring. The link below opens the drawing, and there the keyboard reaches all of it.
  const iframe = (style) =>
    `<iframe sandbox="allow-same-origin" tabindex="-1" loading="lazy" title="${title}" src="${href(drawing.rel)}"${style}></iframe>`;
  const caption = (dimensions) =>
    `<figcaption><span><span class="ps-name">${title}</span>${dimensions ? value(dimensions) : ''}</span>` +
    `<a class="ps-open" href="${href(drawing.rel)}">Open ${esc(drawing.file)}</a></figcaption>`;
  if (!size) return `<figure class="ps-full"><div class="ps-box">${iframe('')}</div>${caption('')}</figure>`;
  const { width, height } = size;
  const shown = Math.max(1, Math.round(Math.min(width, maxWidth, (THUMB.height * width) / height)));
  return (
    `<figure style="width: min(100%, ${shown}px)">` +
    `<div class="ps-box ps-fit" style="aspect-ratio: ${width} / ${height}; --ps-width: ${width}px">` +
    `${iframe(` style="width: ${width}px; height: ${height}px"`)}</div>${caption(drawing.measure ?? `${width} x ${height}`)}</figure>`
  );
}

const themeLine = '<p class="ps-follows">A drawing follows the light or dark theme of the system, unless its own is fixed; this page cannot change it.</p>';

const components = (drawings) =>
  drawings.length ? `<div class="ps-frames">${drawings.map((d) => frame(d, d.size, THUMB.component)).join('\n')}</div>` : '';

function group(kind, folders) {
  return folders
    .map((folder) => {
      const pictures = folder.pictures.map((p) => ` <a class="ps-open" href="${href(p.rel)}">${esc(p.name)}</a>`);
      const approved = pictures.length ? ` Approved as:${pictures.join(' ')}` : '';
      const rest = folder.unapproved.length ? ` Not approved yet: ${esc(folder.unapproved.join(', '))}.` : '';
      const frames = folder.drawings.map((d) => frame(d, d.size ?? DEFAULTS[kind], THUMB.width));
      return (
        `<h3>${esc(folder.title)}</h3><p class="ps-status">${esc(folder.status ?? 'No status')}.${approved}${rest}</p>` +
        `<div class="ps-frames">${frames.join('\n')}</div>`
      );
    })
    .join('\n');
}

function assets(items) {
  if (items.length === 0) return '';
  const list = items.map(({ rel }) => {
    const image = (alt) => `<img src="${href(rel)}" alt="${alt}">`;
    return (
      `<li><div class="ps-grounds"><span class="ps-light">${image(esc(rel))}</span>` +
      `<span class="ps-dark">${image('')}</span></div>${value(rel)}</li>`
    );
  });
  return `<ul class="ps-list ps-assets">${list.join('\n')}</ul>`;
}

// `values` is what readValues gives, or null with no tokens.json.
export function renderPage({ values, linkTokens, assetList, componentList, groups }) {
  const name = values?.name ?? 'Design';
  const section = (id, title, body, extra = '') => (body || extra ? { id, title, body: body + extra } : null);
  const valueSection = (id, title, key, draw) =>
    values && section(id, title, draw(values[key].items ?? values[key]), missing(values[key].skipped));

  const sections = [
    valueSection('colours', 'Colours', 'color', colors),
    valueSection('type', 'Type', 'type', type),
    valueSection('spacing', 'Spacing', 'spacing', spacing),
    valueSection('radius', 'Radius', 'radius', radius),
    valueSection('shadows', 'Shadows', 'shadow', shadows),
    section('assets', 'Logo and assets', assets(assetList)),
    section('components', 'Components', components(componentList)),
    ...groups.map(({ kind, folders }) =>
      section(kind, kind[0].toUpperCase() + kind.slice(1), group(kind, folders)),
    ),
  ].filter(Boolean);

  // The line about themes goes once, above the first drawings.
  const drawn = sections.find((s) => ['components', 'screens', 'pages', 'pieces'].includes(s.id));
  if (drawn) drawn.body = themeLine + drawn.body;

  const nav = sections.length
    ? `<nav aria-label="Sections"><ul>${sections.map((s) => `<li><a href="#${s.id}">${s.title}</a></li>`).join('')}</ul></nav>`
    : '';
  const main = sections.length
    ? sections.map((s) => `<section id="${s.id}"><h2>${s.title}</h2>\n${s.body}\n</section>`).join('\n')
    : '<section><p>Nothing is drawn yet. Run <code>/playstyle:init</code> to define the design of this project.</p></section>';

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(name)}</title>
${linkTokens ? '<link rel="stylesheet" href="tokens.css">\n' : ''}<style>${STYLE}</style>
</head>
<body>
<div class="ps-wrap">
<header>
<h1>${esc(name)}</h1>
<p>The definitions and their reasons are in <a href="../design.md">design.md</a>.</p>
${nav}
</header>
<main>
${main}
</main>
<footer>Generated by playstyle (scripts/design-page.js) from this folder. Do not edit this file: change what it reads and run the script again.</footer>
</div>
</body>
</html>
`;
}
