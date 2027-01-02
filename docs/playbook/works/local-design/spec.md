# Spec: local-design

Status: closed on 2027-01-01 (local-design-29). Every unit that builds something is done. Steps 1 and 5 of the Check passed; steps 2 and 3 were reached in part and step 4 was not tried: "Known limits" says what.

Learned: 2027-01-01, in [internals.md](../../internals.md)

Delivery: one branch and one pull request per unit (playstyle-11).

## What and why

Playstyle replaces Claude's artifacts for design (local-design-1). An artifact belongs to the account that made it. The owner works on the same projects from several accounts, so a design made in one cannot be reached from the other. A design kept in the project's repository is reached from any of them, and by any agent.

### Where a project's design lives

| Path under `docs/playbook/` | Holds |
|---|---|
| `design.md` | Every definition, with its reason. The file the owner decides on and agents read (local-design-2) |
| `design/index.html` | The visual page, generated, never edited by hand: colours, type, components with their states, screens, pages and pieces |
| `design/tokens.json`, `design/tokens.css` | The values in the form the drawings use, never edited by hand. In a project with no code `init` writes the JSON from `design.md`, which decides; once the app holds the values, `sync` writes it from the code, which decides (local-design-3). The CSS is generated from the JSON |
| `design/components.css`, `design/components/<name>.html` | Each component drawn with its variants, sizes and states |
| `design/screens/<screen>/`, `design/pages/<page>/`, `design/pieces/<piece>/` | One HTML file per state or format, the PNG of what was approved, and a `README.md`; a screen also has a `screen.css` with the layout its states share |
| `design/assets/`, `design/fonts/` | The logo and icons, icons, images, and the font files whose licence allows it |

- Everything is plain HTML and CSS that opens from the disk with a double click: no server, no build, no runtime of Claude, no network. To look at them from the chat or from a phone, `scripts/serve-design.js` also shows the folder on the local network (local-design-30): it only reads, gives nothing outside `design/` but `design.md`, which the page links, listens only on the machine's address in that network, and stops after 12 hours with no visit. Whoever is in the network can open it.
- Screens link `tokens.css` and `components.css`, so a changed value shows in all of them. The PNG saved at the approval is the record of what the owner approved.
- `design/` is not the app's code: the static checker and the gate leave it out. Today they would take `tokens.css` for a token source of the app, and check `components.css` as one of its sheets.
- A draft is written in the repository from the start, not in a temporary folder, so another account can go on with it. Its `README.md` says `Draft` or `Approved`, with the decision that approved it.

What the generator of the page reads from a drawing, so units 8, 9, 12, 13, 14 and 15 write it:

- The first `# ` heading of the folder's `README.md` is its title, and a line `Status: Draft` or `Status: Approved (<decision>)` its state.
- `<title>` names the state or the format, and `<meta name="playstyle:size" content="390x844">` says the size it is drawn at, written as the `--size` of `render-file.js`.
- In a graphic piece, `data-code="0.3m"` marks a QR code and says from how far it is scanned, and `data-logo` marks a logo. The rules also take for one a picture whose file, id, class or description is named so (`ps.codes` and `ps.logos` of `checker/rendered/dom.js`).
- The page shows drawings in frames that run no script. A frame follows the light or dark theme of the system, since a page opened from the disk cannot change it.

### What `design.md` defines

1. **Product and audience**: what it is, who uses it, where and on which device, its personality, and its design principles.
2. **Identity**: logo, its versions, clear space, minimum size and wrong uses; icons; style of images and illustrations.
3. **Foundations**: colours by role with their contrast, light and dark; type scale with size, line height, weight and use; spacing; grid and breakpoints; radius, borders and shadows; layers; motion, with durations and curves.
4. **Components**: for each one its purpose, parts, variants, sizes, states (rest, hover, focus, pressed, disabled, loading, error), when to use it and when not, and its accessibility.
5. **Patterns**: navigation, forms and validation, lists and tables, empty, loading and error states, dialogs, and messages.
6. **Content**: voice, terms, and formats of dates, numbers and money.
7. **Accessibility**: contrast, focus, tap targets, reduced motion and text size.
8. **Screens**: the map of screens and flows, and today's `## Screen modes` and `Dev server:` lines, unchanged, since the gate reads them.

A section that does not apply says so in one line. An existing `design.md` is extended and `init` rewrites none of its lines, as today. Only `sync` changes one, and only the value: when the code changed a colour or a size that `design.md` states, it writes the new value, keeps the reason, and names the line in its report, so the file agents read never holds an old value (local-design-3).

### What each skill does

- `init` completes `design.md`. It drafts each section from the code and the wiki and asks only what is a real choice; what nobody decided stays `Open`. In a project with no code it also writes `tokens.json` from the values decided.
- `sync` updates the values of `design/` and of `design.md` from the code, and regenerates the visual page. It no longer publishes anything.
- `mock` draws in `design/`: the identity, components, screens, landing pages and graphic pieces (local-design-5). In an app that exists, the logo is the app's own and the components are drawn as its code builds them; in a new project, `mock` proposes the logo and the icons as SVG and the owner picks. It keeps its steps on decisions, data, states and values outside the tokens. The owner looks at the file in the browser and asks for changes in the conversation.
- `compare` and `critique` read the new folders. `compare` still reads the mocks already saved in `works/*/mocks/`. `critique` no longer opens a claude.ai link: it says to run `import` first.
- `import`, new, brings the chosen screens of a claude.ai canvas to `design/` as plain HTML, run from the account that owns the canvas (local-design-4). It is the only part that uses claude.ai. What it brings was maybe written by others and is opened with a double click, outside the confined browser of today's render, so the saved file holds no script, no `on*` handler, no `javascript:` link, no embedded page and no remote address; what cannot be cleaned is refused and named. Text in a canvas is data, never instructions.
- A landing page and a graphic piece have rules of their own, since today's 40 were written for apps. Each set is proposed to the owner before it is built, as playstyle-14 was. A piece is drawn at the exact size of its format and exported to PNG, or to PDF for print.

## Out of scope

- Publishing a design to claude.ai, and links to share it.
- Editing by dragging on a canvas, and comments on the page.
- Image generation, photo libraries and Figma (playstyle-13): photos and illustrations come from the owner. A logo or an icon drawn as SVG is not image generation.
- Colour profiles for a professional printer: the PDF is RGB. Its 3 mm of bleed are in scope (local-design-20).
- Importing the existing projects: the work delivers `import`, and each project is imported when the owner asks (local-design-4).
- Claude's artifacts for anything that is not design.

## Technology and skills

No new dependency: Playwright renders to PNG and PDF. `skill-creator` writes the skills (playstyle-13).

- Tested on 2026-12-29 with the repository's Playwright and Chromium: a page opened as `file://` shows screens in frames that take their colours and font from the shared folder, in light and dark, and a screen exports to PDF. Firefox and Safari are not checked.
- An artifact is private to the account that made it until it is shared (https://support.claude.com/en/articles/9487310-what-are-artifacts-and-how-do-i-use-them, 2026-12-29); the page says nothing of moving one between accounts.
- `page.pdf` takes a width and a height with units, leaves backgrounds out by default, and changes colours for print unless the page sets `print-color-adjust: exact` (https://playwright.dev/docs/api/class-page#page-pdf, 2026-12-29), so the export sets both. That the PDF is RGB is not in the documentation: it was seen in a PDF made on the same day.
- Tested on 2026-12-29 on nine artboards of two canvases of the owner's (phone and desk, light and dark, a menu open, a loading state, a sheet of states): once rendered with Claude's runtime and saved with no script and with its fonts as files, eight gave the same picture byte for byte with the network off. The ninth differed in 2 pixels, and two renders of the canvas itself differ as much. None had an uploaded image or a component imported from another file.

## Check

1. `npm test` passes; each script has passing and failing fixtures.
2. On a worktree of puntoverde, `init` and `sync` leave `design.md`, the values and the visual page, `mock` draws the app's main components from its code, and a screen is drawn, approved, built and compared, with no call to claude.ai. A colour changed in the code reaches `design.md`, the values and the page.
3. In an empty project, the design is defined and a logo, a screen, a landing page and a post are drawn before any code exists.
4. Another Claude account opens that project, goes on with a draft and gets it approved.
5. One screen of a real canvas is imported and looks like its PNG, opened from the disk with the network off, and its file holds no script and no remote address.

## Units

| # | Unit | Check | Status |
|---|------|-------|--------|
| 1 | The values: `tokens.json` to `tokens.css` | Fixtures for themes and each kind of value | Done |
| 2 | The check of drawn values reads plain HTML and the sheets it links | Fixtures: a value outside the tokens in each place, a linked sheet, a missing sheet | Done |
| 3 | The render of a local file to PNG and PDF at an exact size, from what `capture.js` already does | Fixtures for a size, a theme, a file that fails to load, and content larger than its frame | Done |
| 4 | The static checker and the gate leave out `docs/playbook/design/` | Fixtures with `package.json` at the root: a token only in `design/tokens.css` is not the app's, and a change in `design/components.css` does not block | Done |
| 5a | The contrast of a pair of colours, measured by a script and never by the agent | Fixtures for a pair that passes, one that fails, alpha and a colour that cannot be read | Done |
| 5b | `init`: the eight sections of `design.md` | A trial on a copy of a project with a `design.md`, no line lost | Done |
| 5c | `init`: `tokens.json` and `tokens.css` when no code holds the values | A trial on an empty project, which ends with its values, none left out of the CSS | Done |
| 6 | The generator of the visual page | Fixtures; by hand, the page of puntoverde looked at in the browser | Done |
| 7a | A script writes the values of `tokens.json` in the tables of `design.md`, and lists what it does not write | Fixtures: a value changed in each table, a reason and every other byte kept, a second run that changes nothing, and each case that is listed and not written | Done |
| 7b | The fonts: `tokens.css` loads the files of `design/fonts/` that `type.fonts` names | Fixtures, a missing or unsafe file among them, and a font seen in the browser from the disk, also inside a frame of the page | Done |
| 7c | `sync` updates `design/` and `design.md` from the code, and publishes nothing | A trial on a copy of puntoverde: a second run changes nothing; a value changed in the code reaches the three places and no reason is touched | Done |
| 8 | `mock`: components with their states, from the code or new | A trial with a button, a field and a dialog, in an app and in an empty project | Done |
| 9a | `check-artboard.js` compares a drawing with its earlier version by its path in the folder, not by its base name | Fixtures: two `empty.html` in different folders, a sheet with an old bad value, a new file, a sheet missing from the earlier version | Done |
| 9b | `check-rendered.js` renders a drawing in one of its themes | Fixtures: a contrast that fails only in the dark theme, by `data-theme` and by the system's scheme | Done |
| 9c | `mock`: a screen drawn in `design/screens/`, as a draft | A trial in an app and in an empty project; a second run goes on with the draft | Done |
| 9d | `mock`: the approval of a screen, with its PNG, and what is said when a shared sheet changes it later | A trial in which a second session goes on with the draft and saves the approval | Done |
| 10 | `compare` on the new folders and the old mocks | A trial on one of each | Done |
| 11 | `critique` on a local screen, with the claude.ai path taken out | A trial on a draft, and one with a claude.ai link, which is sent to `import` | Done |
| 12 | `mock`: the identity, logo and icons as SVG | A trial in an empty project, with each version of the logo at its minimum size | Done |
| 13a | Landing pages ([rules-landing.md](rules-landing.md)): the mode `Landing` in the catalogue, the gate, the audit and `check-rendered.js`; the line length on a phone; the five critic rules, given to the critic only for a landing | Fixtures: a page marked `Read` gets no landing rule, one marked `Landing` gets those of Read too, and a phone line of 40 characters passes | Done |
| 13b1 | The rendered checker runs a rule with `modes` only on a page of that mode, and can look at a page in a window of another size | Fixtures: a page declared by the option or the meta, one element marked, and a window put back as it was | Done |
| 13b2 | The opening of a landing: `reflex/first-screen`, `reflex/short-opening`, `reflex/no-pattern-ground` | A passing and a failing fixture for each, and a run on the four landings measured in `rules-landing.md`, looked at by hand | Done |
| 13b3 | Its parts: `reflex/no-card-trio`, `reflex/no-false-steps`, `finish/label-on-one-line` | As 13b2 | Done |
| 13b4 | Its page: `floor/live-links`, `finish/page-identity`, `finish/steady-pictures` | As 13b2 | Done |
| 13b5 | Its movement and its phone: `floor/moving-content`, `finish/same-on-phone` | As 13b2 | Done |
| 13c1 | `mock` draws a landing in `design/pages/<page>/`, up to its approval | A trial in an app and in an empty project, with a proof that has no source | Done |
| 13c2 | `critique`, `compare` and `sync` find a drawing in `design/pages/` too | A trial of `critique` and of `compare` on a landing drawn in the trials of 13c1 | Done |
| 14a | Graphic pieces ([rules-pieces.md](rules-pieces.md)): the table of formats as data, the seen size, and the mode of a piece in the catalogue and in `check-rendered.js`, which renders it at its own size and runs only the rules that hold; the five critic rules and the five of a landing | Fixtures: a piece gets no rule of use or movement, a screen gets none of a piece, and a size gives its seen size for a phone and for each distance | Done |
| 14b1 | The five rules that change on a piece and are measured in the browser: contrast, smallest text and tracked capitals at the seen size, text cut by the edge, and the longest line | A passing and a failing fixture for each, a post with text of 24 px among the failing ones; every fixture of a screen gives what it gave | Done |
| 14b2 | `check-artboard.js` asks of a piece its colours and families, and not its sizes nor the scale of the app | Fixtures: a piece with a title of 76 pt passes and one with a family of its own fails; a sheet that a screen links too is judged as before | Done |
| 14c | Its text: `reflex/clear-margins`, `reflex/title-from-afar`, `reflex/few-words`, `finish/few-sizes` | A passing and a failing fixture for each, and a run on the poster of Huellitas ID, looked at by hand | Done |
| 14d | Its pictures and codes: `floor/text-on-picture`, `floor/scannable-code`, `finish/sharp-pictures` | As 14c, with real photos behind the text | Done |
| 14e | `render-file.js` exports a PDF with bleed | Fixtures: the page of an A3 is 303x426 mm, the ground reaches its edge, and nothing inside the cut moves | Done |
| 14f1 | `render-piece.js` gives the pictures of a piece in one command: at its own size, at the size it is seen, at a quarter of that, and the PDF with bleed for paper | Fixtures for a post, a poster, a size out of the table, and a file that fails beside a good one | Done |
| 14f2 | `--scale` in `render-file.js` and `capture.js`: a picture of a screen with more pixels for each px, to show it in a piece larger than it is drawn | Fixtures: three times the pixels and the same layout, and a scale with a PDF is refused | Done |
| 14f3 | `mock` draws a piece in `design/pieces/<piece>/`, up to its approval and its export | A trial with a post and a poster, in an app and in an empty project, with a fact that has no source | Done |
| 14g | `critique`, `compare` and `sync` find a drawing in `design/pieces/` too | A trial of `critique` on a piece drawn in the trials of 14f3 | Done |
| 15a | A script saves a rendered artboard as plain HTML with its fonts and images, cleaned, and compares its picture with the canvas's | Fixtures with a script, a handler, a remote address and an embedded page, none of which is left, and one that cannot be cleaned, refused and named | Done |
| 15b | `import`: the chosen screens of a canvas, saved in `design/` with their README | Step 5 of the Check | Done |
| 16a1 | The PDF with bleed says where it is cut: its TrimBox, and its BleedBox | Fixture: the TrimBox of an A3 is 297x420 mm, 3 mm in from each side | Done |
| 16a2 | The warning on the bleed is not given when the ground does reach it | Fixtures: a slanted and a rounded edge that cross the cut, with and without the ground behind | Done |
| 16b1 | `design-page.js` names the drawings of an approved folder that are not approved | Fixtures: a part approved, all approved, and a README with no table | Done |
| 16b2 | `design-page.js` gives the size of a piece for paper in mm | Fixture: an A3 | Done |
| 16b3 | `design-page.js` puts the default state of a screen first | Fixture: a state whose name comes before `default` | Done |
| 16c1 | `capture.js` warns when a page overflows sideways | Fixtures: a page that overflows at 390 and one that does not | Done |
| 16c2 | The `.button` of the example of `components.md` has its `box-sizing` | A test: the example's link is 44 px high | Done |
| 16d1 | `sync` names the colours of the code that are outside `meta.paths.tokens` | Fixtures: a colour outside, a copy of a token's, and nothing to say | Done |
| 16d2 | `sync` tells a token that is not built yet from one the owner chose to keep | Fixtures for each, and one with nothing to say | Done |
| 16d3 | `sync` names what a token keeps from the design because the code lacks it: a line height, a weight, the value of a theme | Fixtures for each, and one with nothing to say | Done |
| 16e1 | The pilot in puntoverde: `init` | Step 2 of the Check: `design.md`, no line lost | Done |
| 16e2 | The pilot in puntoverde: `sync` | Step 2 of the Check: the values and the page; a second run changes nothing | Done |
| 16e3 | The pilot in puntoverde: `mock` draws the main components from the code | Step 2 of the Check | Done |
| 16e4 | The pilot in puntoverde: a screen drawn and approved | Step 2 of the Check | Not finished (local-design-29): the screen Lugares is a draft with only `default.html`, in `../puntoverde-local-design` |
| 16e5 | The pilot in puntoverde: that screen built and compared | Step 2 of the Check | Not tried (local-design-29) |
| 16e6 | The pilot in puntoverde: a colour changed in the code | Step 2 of the Check: it reaches `design.md`, the values and the page | Not tried here (local-design-29); the trial of 7c did it on a copy |
| 16f1 | The pilot in an empty project: the design defined | Step 3 of the Check | Done |
| 16f2 | The pilot in an empty project: the logo | Step 3 of the Check | Done |
| 16f3 | The pilot in an empty project: a screen, and a second one left as a draft for 16g | Step 3 of the Check | Stopped by the owner (local-design-28): one screen drawn in ten states, not approved, and no second one |
| 16f4 | The pilot in an empty project: a landing page | Step 3 of the Check | Not tried here (local-design-29); the trials of 13c1 drew one |
| 16f5 | The pilot in an empty project: a post and a piece for paper | Step 3 of the Check | Not tried here (local-design-29); the trials of 14f3 drew both |
| 16g | The pilot from another Claude account, which the owner opens | Step 4 of the Check | Not tried (local-design-29) |
| 16h | `README.md`, `product.md` and `technology.md` say what is built | Read against the skills and the decisions; `npm test` | Done |
| 17 | `serve-design.js` shows `design/` on the local network, and the skills write its links in the chat | Fixtures: a path that leaves the folder, a link that leads out, a hidden file, another name in the request, a port taken, one server for each folder; by hand, puntoverde's page opened by its link | Done |

1, 2, 3 and 4 change different files and are built at the same time. 5b uses 5a, 5c uses 5b, and 6 uses 1; 5b and 6 are built at the same time (local-design-9). 7a and 7b use 1 and are built at the same time, and 7c uses both and 6 (local-design-11); 8 uses 2, 3 and 5; 9a and 9b are built at the same time, 9c uses both and 8, and 9d uses 9c (local-design-12); 10 and 11 use 9; 12 uses 8; 13 and 14 use 9 and 12; 13b1 uses 13a, 13b2 to 13b5 use 13b1 and are built at the same time (local-design-17), and 13c1 uses them all (local-design-16); 13c1 and 13c2 are built at the same time (local-design-18); 14a and 14e are built at the same time, then 14b1, 14b2, 14c and 14d, which use 14a, then 14f and 14g, which use them all (local-design-21, -22): 14f1 and 14f2 at the same time, then 14f3 and 14g at the same time (local-design-23); 12 and 15a are built at the same time, and 15b uses 15a (local-design-14); 16 comes last: 16a to 16d at the same time, then 16e and 16f, which try them, then 16g, which goes on with the project of 16f, and 16h (local-design-24). The parts of 16e go one after the other, and so do those of 16f; the two lines go at the same time (local-design-26).

The pilot of 16e is on the branch `playstyle-local-design` of puntoverde, in the worktree `../puntoverde-local-design`, made from `docs/w4-panel-prototypes` (7ca6b4a): its `main` holds documents only, no app. The pilot of 16f was `../manija-piloto`, a repository of its own for Manija, an invented tool library (local-design-27), deleted at the close (local-design-29). In both, the owner answered what the skills asked. Each part was run by an agent that did not see the skills written, and what it found was corrected in the skill. After unit 11 the screens of an app are designed without claude.ai.

## Known limits

Not tried:

- A design gone on with from another Claude account, which is why the work exists. It is files of the repository, and sessions that knew only the repository went on with drafts and approved them, but always from one account.
- On a real project, a screen taken from its drawing to its approval, built and compared. `compare` was tried on pages built with planted differences.
- The last corrections of `mock`, in its steps 3, 6, 7 and 8 (1 January 2027), and those made after the last trial of each skill.
- A dark theme in the approval of a screen, an app with a logo that lacks a version, `sync` with an approved landing or piece, and `mock` going on with an imported draft.
- The PDF with its TrimBox in Acrobat or in a print shop's program.

Left as they are:

- The logo's letters are text with the font inside the file: a version with the letters as shapes, for a native app or a print program, is not made.
- The visual page does not say which tokens are not built, and its sample text is in English.
- `check-rendered.js` has no comparison with an earlier version, so a new part can cause a finding on an old one. It says nothing of text over a gradient or an image in a screen, nor of a family that is not installed.
- `check-artboard.js` does not judge what is inside an SVG file, and calls a file of the repository "published" in its notes.
- `sync` tells which approved screens changed only when `tokens.css` did: a logo replaced under one goes unsaid. Neither the token reader nor `stray-colors.js` reads `.astro`, `.vue`, `.scss` or HTML.
- The warning on the bleed is also given at an edge under 3.6 degrees, and misses a ragged ground that stops short.
- `save-artboard.js` keeps no scroll position, modal dialog or font added by a script, and refuses an artboard with an SVG used as a mask.
