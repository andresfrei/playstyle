# Spec: mocks

Status: closed. Every unit is built and the Check passed on 2026-12-22.

Learned: 2026-12-22

Delivery: one branch and one pull request per unit (playstyle-11).

## What and why

A mock approved on claude.ai is lost on the way to the code: the agent that builds cannot open the canvas, and nobody compares the screen with the mock. One project counted 212 differences. Mocks also come out with holes. The evidence is in the [wiki review](../tailwind-checker/review-findings.md#mocks-the-next-work-tailwind-checker-1); this work covers all of it except projects with no tokens in their code (mocks-3).

The canvas stays the place where a mock is drawn and approved; the repository gets a copy of what was approved (mocks-7).

### Before drawing (`mock`)

- **The canvas.** `design.md` holds one line per canvas: `Design canvas: <url>`, followed by ` - <what it covers>` when there is more than one. `mock` picks by the screen, asks when it is not clear, and never creates another without permission (mocks-5). It also understands a `Design canvases:` line with several links, and offers to rewrite it.
- **The system.** The `tokens.json` installed on the canvas is compared with the one of the Design System artifact, and copied again when it differs. The artboards that still use an old value are listed; none is redrawn without the owner's yes. When the code is newer than the artifact, `mock` says that `sync` comes first.
- **What was decided.** `mock` reads the decisions and the saved mocks that touch the screen, and the app's nearest screens. A contradiction is told and asked before drawing.
- **The data.** Each value and action on the screen is traced to where the code or the server gives it. One with no source is asked: take it out, or keep it as work to define.
- **The states.** Besides empty, loading and error: open menus and dialogs, the confirmation of what cannot be undone, a failed save, each role or permission that changes the screen, and one item against many, with long text. A state that does not apply is not drawn; one left out is named in the report.

### Checking the drawing

A script reads the artboards before they are published and stops on a value outside the tokens: colour, font size and family, spacing, radius and shadow (mocks-4). It reads inline styles, `<style>` and the literal values in the artboard's script. The value is changed for the token that fits, or proposed to the owner as a new token, which goes into the code first (playstyle-5).

- These pass: 0, `auto`, percentages and fractions, hairline borders, full rounding, and the sizes of the frame and of layout boxes.
- When the system has no scale of a kind, that kind is not checked and the script says so. puntoverde's system, for one, has no spacing scale.
- A value the script cannot read is reported as not checked, never as clean.
- A style sheet of the canvas that an artboard links is read with it: its variables resolve in the artboard, and its own values are checked.
- An artboard already on the canvas is compared with its published version, and only what the change adds stops it. What was there is told grouped by value, and is changed only when the owner asks (mocks-12).

### Approval and the copy

The drafts are rendered before they are published, so a layout that breaks is seen before the approval. The owner approves a mock seen on the canvas, in the same session or a later one. In a later one, what the mock shows is compared again with the decisions and traced to its data before anything is saved. Then `mock`:

1. gets the approved artboards, what they import, their uploaded files and the canvas's runtime into a temporary folder;
2. renders each artboard at its frame's size, from a local server that serves only that folder;
3. saves in `docs/playbook/works/<work>/mocks/<screen>/` each artboard's file, the files it imports, and its PNG, and a `README.md` with the canvas link, the version, the decision that approved it, the states, where each value comes from, and what is drawn and is not to be built.

The runtime is never committed: it is not ours (playstyle-8). A render with a template left unresolved, a blank page or a file that did not load is a failure, not a PNG; then the owner is asked for the exported PNG (mocks-8).

The first time in a project, `mock` offers one line for its `CLAUDE.md`: a brief for a screen names its mock's folder, and the screen is done only after `compare`. That is how `playbook:builder` learns of the mock without depending on playstyle.

### `compare`

A new skill, run when a screen is finished (mocks-2). An agent with fresh context, read-only, gets the saved mock, the screen's code and a screenshot of the screen at the mock's width, and lists the differences: missing or extra parts, copy, order, sizes and spacing, colour, and states not built. Different data is not a difference. What the mock's README or a later decision corrects replaces the drawing: a part that was to be left out and got built is a difference.

- Web: the screenshot comes from the dev server already running.
- Expo: from the web build when there is one, otherwise from the phone with the owner's permission, otherwise by code alone, and the report says so.
- For each difference the owner says whether it is fixed or accepted. An accepted one is a row of the work's `decisions.md`, and later runs do not report it again.
- It changes no code by itself.

### `critique`

A mockup is captured with the same render as the copy, so the critic no longer judges an unresolved template.

## Out of scope

- Mocks for a project with no tokens in its code.
- Comparing in the gate, or by pixels.
- The findings of the review outside mocks: keyboard, wrapped labels, dark mode, screens behind a login, Lit.
- Bringing the mocks approved before this work into each project's repository.

## Technology and skills

No new dependency: Playwright renders, and Node's own `http` serves the folder. `skill-creator` writes `compare` (playstyle-13).

Checked on 2026-12-21, on the owner's canvases:

- `read_file` with `paths` serves the runtime, `artifact-type/dc-runtime.js` (227 KB), saved to disk. An artboard loads it as `./support.js`.
- With it and a local server, an artboard with holes, lists and an imported component renders whole. Opened as a `file://` it comes out blank, and without the runtime it shows its `{{holes}}`.
- An artboard with no template renders with no runtime.
- The type's instructions do not document this use of the runtime, so it can change without notice.
- `read_asset` serves the uploaded files (`/_blob/<id>`), saved to disk; `list_assets` lists them.
- A hole with no value is not left as `{{x}}`: the runtime draws nothing. It warns in the console when the hole is in a text, and says nothing when it is in an attribute, an `sc-if` or the list of an `sc-for`, so the render does not tell those.

## Check

1. `npm test` passes; each script has passing and failing fixtures.
2. On a worktree of puntoverde (as playstyle-36), a new screen of the panel is mocked, approved, saved, built by `builder` from the copy alone, and compared. A difference put in by hand is found, and one accepted is not reported again.
3. An artboard with a gap of 14 against a scale that lacks it is stopped.
4. An old artboard with a template is captured by `critique` with nothing unresolved.
5. On a copy of huellitas-id's `design.md`, `mock` picks the right one of the two canvases and creates none.

## Units

| # | Unit | Check | Status |
|---|------|-------|--------|
| 1 | The script that checks an artboard's values against `tokens.json` | Fixtures for each kind of value, for what passes, for a missing scale and for a value not read; step 3 of the Check | Done |
| 2 | The script that renders artboards to PNG with the canvas's runtime and uploaded files | Tests with a small runtime of our own as the fixture: a hole left, a blank page, a file that fails, a frame's size; by hand, one real artboard with a template and one with an uploaded image | Done |
| 3 | `mock`: which canvas | Step 5 of the Check | Done |
| 3b | `mock`: the system up to date, with the script that lists the artboards that use an old value | Fixtures for each kind of value, a removed token and a reused value; a canvas with an old palette is refreshed and its old artboards are listed | Done |
| 4 | The check compares an artboard with its published version, groups what was already there by value, and reads the canvas's own sheets | Fixtures for a value added, one that was there, one more use of it, a new artboard, and a sheet given and not given; by hand, the Selfbase canvas with its `theme.css` | Done |
| 4b | `mock`: decisions, data and states before drawing, and the check of unit 1 before publishing | A trial with a value the server lacks and a decision that contradicts the request: both are asked before drawing | Done |
| 5 | `mock`: approval, the copy in the repository, and the line for the project's `CLAUDE.md` | A trial leaves the files, PNGs and README, and no runtime | Done |
| 6 | `capture.js` waits for the page's data, and takes a height and a colour scheme, so a built screen is seen as its mock was drawn | Tests with a page whose data comes late, one that redirects, one whose requests never end, and both schemes | Done |
| 6b | `compare`, the skill and its agent | A trial on a screen with three differences put in by hand and one accepted | Done |
| 7 | `critique` captures a mockup with the render of unit 2 | Step 4 of the Check | Done |
| 8 | The pilot on puntoverde, and the README and `product.md` | Step 2 of the Check | Done |

1 and 2 change different files and are built at the same time (mocks-10). 3, 3b, 4b and 5 change the same skill and go in that order; 3b and 4 use 1, 4b uses 4 (mocks-13), and 5 uses 2. 7 uses 2 and changes another skill, so it is built with 3, and so is the script of 3b (mocks-11). 6b reads what 5 saves and uses 6 (mocks-14). 8 comes last.

## The pilot

Unit 8 mocked, approved, built and compared the page of a place in puntoverde's panel, with nine states, on the branch `playstyle-pilot` of a worktree (its mvp-86 to mvp-91). The branch is local: puntoverde's owner decides whether it is merged. The first comparison found the difference put in by hand and four real ones; the second did not report the accepted one again and named two small ones, which were fixed. The panel is behind a login, so its states were captured with a made-up session and answers given in the browser.

## Known limits of the built units

- 1: a shadow line with no blur is compared only by its colour, so a change of its size is invisible to the check and to `stale-artboards.js`.
- 1: a `color-mix()` of tokens is reported as not checked.
- 1: a kind of value with no scale in the system is not checked, and a small system stops many new screens: puntoverde needed four new colours for one page.
- 2: a content larger than its frame is a warning, not an error, and the picture is cut.
- 3b: the canvas's old `tokens.json` is the only record of the old values. Once `mock` copies the new one, no later run finds the artboards drawn with them, so the owner is asked before the copy.
- 3b: a token published under another name counts as one added and one removed.
- 4: `check-artboard.js` and `stale-artboards.js` read a style sheet of the canvas only when it is passed beside the artboards. The `--before` folder needs every published file, sheets and imported components included: where it lacks a sheet the current one stands in, and a length changed in it passes as already there.
- 4: `--before` looks for each file by its base name, so two given files with the same name are not compared, and `notes` says so.
- 6b: two runs of `compare` group the differences in different ways, and the second can name a small one that the first did not.
- 6b: a state that no URL shows is compared by code alone, unless the owner accepts made-up answers in the browser.
