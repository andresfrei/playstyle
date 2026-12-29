# Learned: local-design

- `critique` also depends on claude.ai (canvas render and `read_artifact`), not only `sync` and `mock`.
- The theme of a drawing is `data-theme="<id>"` on the root element: `tokens-css.js` writes one block per theme for it, and `render-file.js --theme` sets it. Without the attribute, light and dark follow the system.
- `tokens.css` names variables that are not token names (`--font-size-<style>`, `--line-height-<style>`, `--font-weight-<style>`, `--letter-spacing-<style>`, `--font-<family>`), so `check-artboard.js` resolves them only when it reads the sheet that defines them. A sheet a page links is read beside the page's other sheets; `components.css` given alone, with no page, is not.
- `readTokens` does not give a generated `tokens.css` back whole: `--letter-spacing-*` is read as spacing, a name that does not say its family (`sm`) is not placed, and `light` always comes first. The JSON is the source; do not read the CSS back.
- `tokens-css.js` ignores `type.fonts`: no `@font-face` is written yet for the files of `design/fonts/`.
- The check of drawn values reports a bad colour only where its variable is defined, not where it is used, so every sheet a page reads must also be checked as a file of its own.
- `check-artboard.js --before` compares by base name, so with many `empty.html` in different folders each is listed whole, and the folder must hold the published version of every sheet the pages link, unchanged ones too: what depends on a missing one is listed as added. Unit 9 decides how a draft is compared.
- A custom property that is not a colour is judged only where a `var()` uses it, so a shared sheet is read once for each page, in that page's own context: joining the pages hides what one of them draws.
- In a comparison with an earlier version, what could not be read counts as unknown, never as equal: a current file standing in for a missing one hides what the change adds.
- The three silent misses of unit 2 passed its tests and the main session's review; the `reviewer` found them. A new check gets a reviewer asked for values that pass in silence.
- `mock/stale.js` reads artboards and sheets through `readDrawing` and `inspect`: a change to the readers of the check keeps both interfaces.
- On `file://`, Chromium blocks `mask-image` and an SVG `<use href="other.svg#id">` from another file, so the icons of `design/` are inline SVG, `<img>` or a data URL (units 6, 8 and 12).
- `page.pdf` shrinks content wider than the page even with `pageRanges: '1'`; `contain: strict` on the root at the page's size stops it, and then the body's background and overflow have to be carried to the root by hand.
- Playwright's `animations: 'disabled'` starts the endless animations again after the screenshot, so a PDF taken next differs unless they are cancelled first.
- The gate decides on absolute paths (`isGated`), so a project checked out inside some `docs/playbook/design/` is not gated: accepted as a limit.
- The redesign guard reads every key of the "before" copies, not only the changed files: leaving a path out of the gate needs a filter on the copies as well as on the list.
- `tokens/read.js` has its own directory walk and ignored list, apart from `walkDir` in `checker/static/lib/files.js`: a new exclusion goes in both.
