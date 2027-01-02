# Learned: design-place

- For unit 2c: `save-artboard.js` takes `components/<name>.html` only when the canvas's `components.css` has a block of that name, so the sheets `components/logo.html` and `components/icons.html`, which have none, are still refused, and no target takes an SVG of `assets/` (unit 2b).
- A component's block is read from the raw bytes of the canvas's sheet, while a page's sheets come already normalised by the browser, so a difference between postcss and a browser matters more there. postcss reads `({)` and `([)` as closed and strips a comment out of a value: `closed` in `mock/clean-css.js` checks the brackets (unit 2b).
- An address the browser never fetched, such as the image of a `:hover`, is dropped from a block, and the save warns of it (unit 2b).
- `cpSync` keeps a link as a link, so a write into the copy can land in the real folder: the staged copy of `design/` follows links instead (unit 2b).
- A test that wants the cleaner to see a remote address uses a selector that matches nothing or answers the request with `onPage`: a blocked address refuses the artboard before any cleaning (unit 2b).
- For units 4 and 6: every rule of a canvas block needs a class of its component, the artboard links `components.css` relatively in its `<head>`, and where the real runtime leaves that `<link>` is not tried. Check it with a real canvas, and that the refusals hold there (unit 2b).
- `verify` in `mock/save.js` runs `cleanPage` on its own output, so what the cleaner derives from a page must derive the same from the saved text: dropping the source that wins while keeping one it hid gives "changes meaning when parsed again". A test of `cleanPage` alone does not see it; passing its output to `verify` does (unit 2a).
- The mode of a page is read in three places that must agree: `ps.pageMode` (`checker/rendered/dom.js`), `declaresPiece` (`mock/plain.js`) and `readMarks` (`mock/marks.js`); one test compares them (unit 2a).
- An attribute that a sheet reads is kept as written (`state.data` in `mock/clean.js`), so a mark also written elsewhere has two sources in the saved file (unit 2a).
- `settle()` in `mock/render.js` sets `loading="eager"` on every image, so a saved artboard counts one `removed.attribute` for each image (unit 2a).
- `reflex/line-length` also reads `data-mode="read"` and `"landing"` on any element, and the cleaner keeps those only when a sheet reads them (unit 2a).
- For units 3 to 5: the stand-in `tests/fixtures/mock/render/dc-runtime.js` does nothing with `<helmet>`, so where the real runtime puts a `<meta>` written there is not known. Check it with a real canvas (unit 2a).
- `sync` stops when the code holds no values; in a project with no code only `init` writes `tokens.json`, so a step added to the end of `sync` never runs there.
- The tests of `mock`, `sync`, `critique` and `compare` fail if their `SKILL.md` names a claude-artifacts tool.
- `mock`'s `references/components.md` and `identity.md` reach step 1 of `SKILL.md` through "as step 1 of `SKILL.md` says", so a gate added to step 1 covers components, logo and icons; `tests/design/place.test.js` asserts that sentence (unit 1).
- A line added above the first `## ` of `design.md` moves the line numbers that `design-values.js` reports, so a comparison of before and after ignores them (unit 1).
- For unit 4: with `claude`, nothing says whether `mock` may edit a draft already in the repository when the owner asks for a change while approving it. As built, a new run stops at step 1.
