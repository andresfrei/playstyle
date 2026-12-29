// The page's own look. It is neutral and takes nothing from the product, so the product's values
// are what stands out. Every variable of its own starts with --ps-.
const light = '--ps-ground:#fafafa;--ps-raised:#ffffff;--ps-ink:#18181b;--ps-muted:#52525b;--ps-line:#d4d4d8;--ps-edge:#8b8b93;';
const dark = '--ps-ground:#131316;--ps-raised:#1f1f23;--ps-ink:#ececef;--ps-muted:#ababb4;--ps-line:#38383f;--ps-edge:#75757e;';

export const STYLE = `
:root { color-scheme: light dark; ${light} }
@media (prefers-color-scheme: dark) { :root { ${dark} } }
/* A panel of a theme keeps that theme's ground, whatever the system says. */
.ps-light { color-scheme: light; ${light} }
.ps-dark { color-scheme: dark; ${dark} }

*, *::before, *::after { box-sizing: border-box; }
html { -webkit-text-size-adjust: 100%; text-size-adjust: 100%; }
body {
  margin: 0; background: var(--ps-ground); color: var(--ps-ink);
  font: 1rem/1.5 system-ui, -apple-system, "Segoe UI", Roboto, sans-serif;
  overflow-wrap: anywhere;
}
.ps-wrap { max-width: 75rem; margin: 0 auto; padding: 0 1rem; }
@media (min-width: 48rem) { .ps-wrap { padding: 0 2.5rem; } }
h1, h2, h3 { line-height: 1.2; margin: 0; text-wrap: balance; }
h1 { font-size: 2rem; }
h2 { font-size: 1.5rem; margin-bottom: 1.5rem; }
h3 { font-size: 1.0625rem; margin: 2.5rem 0 1rem; }
h2 + h3 { margin-top: 0; }
p { margin: 0; max-width: 65ch; }
a { color: inherit; text-underline-offset: 0.2em; }
:focus-visible { outline: 3px solid var(--ps-ink); outline-offset: 2px; }
header { padding-top: 3rem; }
header p { color: var(--ps-muted); margin-top: 0.5rem; }
nav ul { display: flex; flex-wrap: wrap; column-gap: 1.5rem; list-style: none; margin: 1.5rem 0 0; padding: 0; border-bottom: 1px solid var(--ps-line); }
nav a, .ps-open { display: inline-flex; align-items: center; min-width: 2.75rem; min-height: 2.75rem; }
section { padding-top: 4rem; }
footer { margin-top: 5rem; padding: 1.5rem 0 3rem; border-top: 1px solid var(--ps-line); color: var(--ps-muted); font-size: 0.875rem; }
ul.ps-list { list-style: none; margin: 0; padding: 0; }
.ps-name { display: block; font-weight: 600; }
.ps-value, .ps-note { display: block; color: var(--ps-muted); font-size: 0.875rem; }
.ps-value { font-family: ui-monospace, "Cascadia Mono", Menlo, Consolas, monospace; font-size: 0.8125rem; }

.ps-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(min(100%, 16rem), 1fr)); gap: 2.5rem 1.5rem; }
.ps-small { grid-template-columns: repeat(auto-fill, minmax(min(100%, 9rem), 1fr)); }
.ps-themes { display: flex; flex-wrap: wrap; margin-bottom: 0.75rem; border: 1px solid var(--ps-line); border-radius: 8px; overflow: hidden; }
.ps-theme { flex: 1 1 7rem; min-width: 0; padding: 0.75rem; background: var(--ps-ground); color: var(--ps-ink); }
.ps-swatch { display: block; height: 4rem; margin-bottom: 0.5rem; border-radius: 4px; box-shadow: 0 0 0 1px var(--ps-edge); }
.ps-label { display: block; font-size: 0.8125rem; font-weight: 600; }

.ps-rows > li { display: grid; gap: 0.5rem 2rem; padding: 1.25rem 0; border-top: 1px solid var(--ps-line); }
@media (min-width: 48rem) { .ps-rows > li { grid-template-columns: 15rem minmax(0, 1fr); align-items: center; } }
.ps-rows > li > * { min-width: 0; }
.ps-sample { display: block; }
.ps-bar { display: block; height: 1rem; max-width: 100%; min-width: 1px; background: var(--ps-muted); }

.ps-shape { display: block; width: 6rem; height: 6rem; margin-bottom: 0.75rem; background: var(--ps-raised); border: 1px solid var(--ps-edge); }
.ps-themes .ps-theme .ps-shape { border-color: var(--ps-line); margin: 0.5rem 0.5rem 1.25rem; }

.ps-follows { color: var(--ps-muted); margin: -0.75rem 0 2rem; }
.ps-follows + h3 { margin-top: 0; }
.ps-status { color: var(--ps-muted); margin: -0.5rem 0 1rem; font-size: 0.875rem; }
.ps-status .ps-open { margin-left: 0.5rem; }
.ps-frames { display: flex; flex-wrap: wrap; align-items: flex-start; gap: 2rem 1.5rem; }
figure { margin: 0; min-width: 0; }
.ps-full { width: 100%; }
.ps-box { position: relative; overflow: hidden; width: 100%; background: Canvas; outline: 1px solid var(--ps-line); }
.ps-box iframe { display: block; border: 0; color-scheme: light dark; }
.ps-full iframe { width: 100%; height: 480px; }
/* The frame keeps the width it is drawn at and is scaled to its box: tan(atan2(a, b)) is a / b. */
.ps-fit { container-type: inline-size; }
.ps-fit iframe { position: absolute; top: 0; left: 0; transform-origin: 0 0; transform: scale(tan(atan2(100cqw, var(--ps-width)))); }
figcaption { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; column-gap: 1rem; padding-top: 0.25rem; }

.ps-assets { display: grid; grid-template-columns: repeat(auto-fill, minmax(min(100%, 22rem), 1fr)); gap: 2.5rem 1.5rem; }
.ps-grounds { display: flex; flex-wrap: wrap; margin-bottom: 0.5rem; border: 1px solid var(--ps-line); border-radius: 8px; overflow: hidden; }
.ps-grounds span { flex: 1 1 9rem; display: flex; align-items: center; justify-content: center; height: 9rem; padding: 1.25rem; background: var(--ps-ground); }
.ps-grounds img { max-width: 100%; max-height: 100%; }

.ps-missing { margin-top: 2rem; color: var(--ps-muted); font-size: 0.875rem; }
.ps-missing ul { margin: 0.25rem 0 0; padding-left: 1.25rem; }
`;
