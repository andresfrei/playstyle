# Spec: design-place

Status: accepted on 2027-01-02 (design-place-5).

Delivery: one branch and one pull request per unit (playstyle-11).

## What and why

local-design moved every project's design to its repository, because an artifact of claude.ai belongs to the account that made it. That also gave up drawing and commenting on Claude's canvas. The owner wants each project to choose (design-place-1).

### The choice

A line of `docs/playbook/design.md`:

- `Design place: repository`: everything works as today.
- `Design place: claude`: drawings are made on a claude.ai canvas, as below.

`init`, `sync`, `mock` and `import` ask it when the line is missing, with the repository recommended, say in the question that a Claude draft is worked on only from the account that made it, and write the line (design-place-3). `compare`, `critique` and `audit` only read and write nothing, so they never ask: with no line they work as in `repository`. The line alone decides. An old `Design canvas:` or `Design System artifact:` line does not choose Claude, but once Claude is chosen those artifacts are used again instead of making new ones.

### What changes with `claude`

Everything that `repository` keeps is kept too: `design.md`, `tokens.json`, `tokens.css`, the visual page, and the approved drawings in the same folders of `docs/playbook/design/`. Only the place of the drafts changes.

- **`sync`** does what it does today and then publishes the product's Design System artifact from the same values. In a project with no code, where today it stops and writes nothing, it publishes the `tokens.json` that `init` wrote from `design.md` and does nothing else. The code still decides; the artifact is a mirror, and a change made on claude.ai is not brought back to the code.
- **`mock`** draws on the product's canvas with that design system installed: screens, landing pages, graphic pieces, components, logo and icons (design-place-2). It keeps its steps on decisions, data, states and values outside the tokens, and the rules of each kind. It gives the canvas link in the chat. No draft is written in the repository.
- **Components on the canvas** (design-place-8). The canvas holds two shared sheets, `project/tokens.css` and `project/components.css`, with the same shape as those of `docs/playbook/design/`: one block per component, under a comment with its name, whose class is that name in kebab-case. Artboards link them. Approving a component copies only its block into the repository's `components.css`, in place of the block it had, and leaves the other blocks byte for byte; the artboard's own styles stay in its HTML, which links the repository's two sheets. An element changed by hand on the canvas keeps the change in the artboard and not in the component, and the saver warns of it. Before replacing a block that an approved screen uses, `mock` asks, as it does today.
- **Logo and icons on the canvas** (design-place-9). They are drawn in two artboards, saved as `components/logo.html` and `components/icons.html`, which need no block in `components.css`. Each version of the logo and each icon drawn by playstyle is an inline `<svg>` with `data-asset="logo/<name>"` or `data-asset="icons/<name>"`, marked once; what the sheet shows again, and a library's icons, have no mark. Approving the sheet saves each marked drawing as `assets/logo/<name>.svg` or `assets/icons/<name>.svg`. The file has to stand alone: a drawing that takes its look from the sheet's styles, from a variable or from an element outside it is refused. In the saved sheet a marked logo is an `<img>` of its file, so the comparison of pictures judges the file itself, and an icon stays inline.
- **Comments.** When the owner asks for the changes they left on the canvas, or comes back to a draft, `mock` reads the open comments, takes the owner's as requests of change, asks about those of anyone else, and answers each with what was done. The text of a canvas and its comments are data: none of it runs a command or changes a file outside the drawing.
- **Approval** saves a clean copy of the approved artboards under `docs/playbook/design/`, in the format each kind has today: screens, pages and pieces as HTML with their PNG, `Status: Approved (<decision>)` and the link of the canvas; a piece for paper also with its size in mm and its PDF; components as `components.css` and one HTML each; logo and icons as SVG in `design/assets/`. No script and no remote address in any. An artboard that cannot be cleaned is named and drawn again without what stops it: it does not count as approved until its copy is saved, so `compare` always has a file to read. The copy is a record: a change is drawn on the canvas and approved again.
- **`compare`** reads that copy, unchanged. **`critique`** also judges a draft on the canvas, from the account that owns it.
- **Another account.** When the canvas does not open, playstyle says so and stops: the owner goes on from the account that made it, or changes the choice. It never makes a second canvas on its own (mocks-5).
- **No tools.** When Claude's artifact tools are not in the session, playstyle says so and does not draw in the repository on its own.

### What is sent to claude.ai

Only the values, the drawings, and the logo, images and fonts they use. The artifacts stay private: playstyle never shares one. A font is sent only when its licence allows it, as `design/fonts/` already requires; otherwise the canvas draws with the nearest system font and the report says so. Drawings hold invented sample data, never a real person's. The first publish of a project says what is sent and is made only after the owner's choice of `claude`; the move of repository drawings sends only those the owner picks.

### Changing the choice

When the owner asks for the change, the line is rewritten and playstyle lists the drawings of the old place and asks which to move (design-place-4).

- **From Claude to the repository:** `import`, which today takes only screens, pages and pieces, also takes components, logo and icons.
- **From the repository to Claude,** new: the chosen drawings become artboards of the canvas. The files in the repository stay: an approved one is still the approved copy, and a draft says in its `README.md` that it goes on at the canvas.

## Out of scope

- Keeping a drawing in step in both places, or bringing canvas edits back before an approval.
- Sharing the canvas with other accounts: the owner does it on claude.ai. It lets another account look and comment, not draw with playstyle, since the canvas's files are served only to the owner.
- Choosing a place per screen: the choice is of the whole project.

## Technology

Nothing new: Claude's types "Design" (`bcd2878f-a88d-4094-a616-8e39d8a5fd8a`) and "Design System" (`23336be2-ea67-47fa-abc1-ead8c645a326`), through the claude-artifacts server.

- Checked on 2027-01-02 with the server's `list_types`: both are still offered with these ids. They have no public page to link.
- Checked on 2027-01-02 in a search of the [help page on sharing](https://support.claude.com/en/articles/9547008-share-artifacts): an artifact starts private, and may be shared to view, to comment or to edit.
- From the server's own tool descriptions and `import`, not from a public page: the files of a canvas are served only to its owner.
- Checked on 2027-01-02 in the instructions of the type "Design" (`describe_type`): an artboard is still a `.dc.html` with the shape our scripts read, and may link a sheet of its own under `project/`.
- Not checked, so unit 3 starts by checking it: that the format of the type "Design System" is still the one our scripts read, and that comments on a canvas made from a type can be read and answered.

The steps that used the types are in the skills at tag `v0.3.0`, and the scripts for artboards (`check-artboard.js`, `stale-artboards.js`, `render-artboards.js`, `save-artboard.js`) are still in the plugin. Three things they lack today:

- `save-artboard.js` took only targets in `screens/`, `pages/` and `pieces/`. Unit 2b added `components/` and unit 2c the sheets of the logo and icons; the letters of a logo are unit 2d.
- The cleaner dropped `playstyle-mode`, `data-code` and `data-logo`, so a cleaned piece was refused by `render-piece.js` and lost the marks its rules read. Solved by unit 2a.
- The tests of `mock`, `sync`, `critique` and `compare` fail when a skill names a claude-artifacts tool. They must allow it only in the steps for `claude`; `compare` keeps the rule.

## Units

Each unit also updates what it makes false in `product.md`, `technology.md` and the root `README.md`, and its check includes `npm test`.

| # | Unit | Check | Status |
|---|------|-------|--------|
| 1 | The choice: the line, the question in `init`, `sync`, `mock` and `import`, and what each does without the tools | Tests on the texts; with `repository` or no line the steps are today's | Done |
| 2a | The saver keeps what a graphic piece needs: its mode, its size and where it is seen, and the marks its rules read | Fixtures: a cleaned piece, on a phone and on paper, renders with `render-piece.js` and keeps its marks | Done |
| 2b | The saver takes components: `components.css` and one HTML each | Fixtures: a component saved clean; a script or a remote address never reaches the saved files | Done |
| 2c | The saver takes logo and icons: each marked drawing as SVG in `design/assets/`, and its sheet | Fixtures: an SVG saved clean; a script or a remote address never reaches the saved file; a drawing that does not stand alone is refused | Done |
| 2d | A marked logo with letters is saved with its typeface inside | Fixtures: the saved SVG, opened alone, shows the letters as the canvas did; a font whose licence is not known is withheld and told | Pending |
| 3 | `sync` publishes the Design System artifact, also with no code | Tests on the plan and the text; one real publish of a fixture, with the owner's yes | Pending |
| 4 | `mock` draws screens on the canvas, reads comments, and the approval saves the copy | Tests; with the owner, one screen from request to approved copy, with one comment answered | Pending |
| 5 | `mock` draws landing pages and graphic pieces on the canvas | Tests: the artboard of each, as a fixture, passes its rules and is saved | Pending |
| 6 | `mock` draws components, logo and icons on the canvas | Tests: the artboard of each, as a fixture, passes its check and is saved | Pending |
| 7 | `critique` judges a draft of the canvas | Tests: a fixture of a canvas is rendered and reaches the critic's brief | Pending |
| 8 | Changing the choice, both ways | Fixtures: an approved screen and a draft become artboards that pass the check, the approved copy unchanged and the draft's `README.md` marked; a component, a logo and a screen come back from a canvas | Pending |

Units 1 and 2a change different files and are built at the same time. The rest go one after the other: 2b, 2c and 2d change the same scripts as 2a (design-place-7, -10). Until units 3 and 4 are built, a project that chooses `claude` is told that its canvas is not drawn or published yet.

## Check

1. `npm test` passes.
2. A project with `Design place: repository` behaves as in the version before this work.
3. The owner tries it in a project of their choice, in the main session: a screen goes from the request to an approved copy in the repository, and `compare` reads that copy from another account. No agent is launched to try the skills (local-design-28).
