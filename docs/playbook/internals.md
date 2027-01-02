# Internals

What the work [local-design](works/local-design/spec.md) learned of the scripts and of the browser, for who changes `plugins/playstyle/`. It holds what cost time and the code does not show at once. The notes as they were taken, longer, are in git: `git show 7f328ec:docs/playbook/works/local-design/learned.md`.

## Tokens and `sync`

- `tokens.json` is the source of a drawing's values and `tokens.css` is written from it: `readTokens` does not give that CSS back whole. `describeTokens` in `tokens/to-css.js` says the variable of each value: use it, never work out the name again.
- `meta.source` is `design` until `sync` first finds the values in the code. Afterwards only `meta.unbuilt` says that a token came from the design.
- A theme's value that is missing means "not known there", never "the same as light": the reader cannot tell a dark value the code lacks from one it inherits.
- A numeric `lineHeight` such as `24` means 24 times the size: it is written as `"24px"` or a ratio.
- A script that reports what it did not do has a test that changes every value and asks for it in some list. The review of `design-values.js` found seven silent misses without one.
- Names are compared through `normalizeName` and `familyOf` of `tokens/merge.js`: `design.md` keeps the code's own.
- `tokens/read.js` has its own directory walk, apart from `walkDir` in `checker/static/lib/files.js`: a new exclusion goes in both. The redesign guard reads every "before" copy, so it needs the filter too.

## The check of drawn values

- A draft is compared with a copy of the whole `design/` by path (`--root`, `--before`). What could not be read in the earlier copy counts as unknown, never as equal.
- Each sheet is judged once for each page that links it, and only then merged: merged first, the old value of one page excuses the same value newly drawn by another.
- What changes how a view is judged, such as its mode, goes in its signature, or the view is skipped as already seen.
- No script sees inside an SVG or an `<img>`, an overlay cut by its box, a family that is not installed, or a layout that is generic or wrong: only the picture shows them.

## The rendered checker

- Only the rendered checker and the critic read `modes` and `except` of `rules.json`. The static checker runs every rule and leaves `design/` out.
- A rule that judges the page as it arrives goes first in `modules` of `checker/rendered/index.js`: others scroll, move the pointer and finish animations. What one rule does to the page of the next shows only in a test with all of them.
- `ps.opening()` and `ps.mainHeading()` can be null, above all on a piece. `ps.isRendered` looks neither at opacity nor at what an ancestor cuts. `ps.isSrOnly` takes a lazy image not loaded yet as hidden.
- The box of a turned word is larger than the word: a rule that groups words into lines reads `ps.textAngle` first.
- A new Floor rule gets a `reviewer` asked for the good page it reports and for the bad one it passes: every review of these rules found both with the tests in green. A test of a fault is run against the code before the fix.
- With the machine loaded, three tests can fail and pass alone: the "120 links" one, "the PNG has the frame's size from canvas.json" and "floor/moving-content fails sound that starts by itself".

## Chromium

- On `file://` it blocks `mask-image` and an SVG `<use>` of another file, and loads an `@font-face`. An SVG shown by `<img>` ignores a linked font without saying so: it carries the font inside.
- In a frame on `file://`, `sandbox=""` blocks the linked sheets; `allow-same-origin` alone loads them and runs no script.
- A full-page screenshot leaves the frames below the fold blank: the viewport takes the height of the page first. `deviceScaleFactor` under 1 bunches the letters: a small picture is made by reducing the finished one.
- `page.pdf` shrinks a page with any overflow to the right, takes `vw`, `vh` and the media queries from the paper, and paints nothing in the margin of an `@page`. What changes the page to print it compares its picture with the one from before.
- A strict `style-src` blocks `setAttribute('style', ...)` and not `el.style.cssText`.
- Headless, `:hover` applies at (0, 0) before any mouse move.

## Saving somebody else's page

- postcss lets a quoted string cross a line break and a browser ends it there, so text that it gives as a selector can hold live rules: what is printed from postcss is tokenised first. CSS escapes are undone in one pass.
- Known functions are allowed instead of refusing the known bad ones: `if()` and `first-valid()` put a string where an address goes.
- No comparison of pictures shows a remote address inside a saved SVG: only its text does.
- To show that a test guards a defence, `node --import` with `module.registerHooks({ load })` takes the defence out in memory, and the test has to fail.

## The server of the drawings

- It keeps no record: it is found by asking the folder's ten ports on the machine's addresses. So it stops by itself when its address or its folder is gone, or nobody would find it.
- The address the system leaves by is not always the local network: with a VPN or a public interface it is another one. `chooseAddress` takes only a private range and leaves VPNs and containers out.
- `createReadStream().pipe(response)` leaves the file open when the visitor leaves halfway; `stream.pipeline` closes it. `throwIfNoEntry: false` silences only a missing file, and another error in a request ends the process.
- A path with `\` proves nothing in a test on Linux unless a file of that name exists.

## Skills

- A trial by an agent that did not see the text written finds what no test of a script does. It gives each question to the owner and plays no part of theirs. On an invented product, its data is decided by the trial and never asked of the owner, to whom it reads as an app being built.
- `references/components.md` and `references/identity.md` of `mock` name steps of `SKILL.md` and of `init` by number: a step that moves changes them too.
- A general-purpose agent in the place of `critic` or `comparer` does not get the limits of their `tools:` line.
- Runtime modules load npm packages only through `lib/deps.js`: a bare import passes the tests of the repository and fails in an installed plugin.
