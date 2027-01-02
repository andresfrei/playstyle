# The sections of `design.md`

`SKILL.md` has the procedure and the paths of the scripts and rules. This file says what each section holds.

## Contents

- Shape of the file
- Product: Product, Audience
- Identity: Logo, Icons, Images
- Foundations: Type, Colours, Spacing, Layout, Shape, Layers, Motion
- Components
- Patterns, Content, Accessibility
- Screens: Screens, Screen modes

## Shape of the file

- A new file starts with `# Design`. Every section is a flat `##` heading with the names below, in this order, so an old file and a new one have the same shape and other skills and the gate find them by name.
- Between the title and the first `##` goes the line `Design place: repository` or `Design place: claude`, as `place.md`, beside this file, says.
- Under each section are its **parts**. A file is judged part by part: a part is there when any line says it, under any wording, `Open:` and `Does not apply:` lines included.
- A reason follows its statement as `Why: ...`, or sits in the table's Why column.
- In a monorepo, say what is shared once and what differs as one bullet per app.
- **Tables of values** (Type, Colours, Spacing, Shape, Layers, Motion) have the token name in the first column, so a later run of another skill can update a value from the code. Use the code's name (a CSS variable without `--`, a theme key); where the code has none, propose one. A proposed name is used once in the whole file, has only letters, digits and hyphens, and says its family when it is not a colour or a text style (`space-4`, `radius-md`, `shadow-sm`), because the reader of the code later places a value by its name. Name the source in a line above the table.
- **No `Open` inside a table cell.** What is missing is easier to find, and to answer, on a line of its own. Leave out a row whose value is unknown, write `-` in a cell that is unknown, such as a Why with no source, and add an `Open:` line below the table that names what is missing.

## Product

### `## Product`

Parts: what it is; personality (three or four words, each with what it means on screen); design principles (a few, each one able to settle a disagreement).

Read: `product.md`, the repository's README, the app's landing and copy.
Real choices: the personality and the principles. What it is comes from the sources.

### `## Audience`

Parts: who uses it, in what situation, where, on which device. One entry per app or role when they differ.

Read: `product.md`, the work's specs and decisions, roles and login in the code.
Real choices: the main device or situation when the code serves several and no source says. Ask about each app separately when they differ.

## Identity

### `## Logo`

Parts: versions (full, mark alone, one colour, on dark); clear space; minimum size; wrong uses; files (paths).

Read: logo files in the app and in brand folders, favicon, app icon and splash, headers that show it.
Real choices: clear space, minimum size and wrong uses when a logo exists and nothing states them. A logo that does not exist is `Open:`; this skill does not draw one, `mock` proposes it.

### `## Icons`

Parts: the library or set (one); sizes; stroke or filled; colour; when an icon carries a label.

Read: `package.json` for icon libraries, imports in the components, SVG folders.
Real choices: the library in a project with none; label rules when screens differ.

### `## Images`

Parts: style of photos and illustrations; where they come from (they come from the owner or the users, none is generated); ratios and cropping; alternative text.

Read: asset folders, image components, upload screens.
Real choices: the style, when the product shows images. A product with none says `Does not apply:`.

## Foundations

### `## Type`

Parts: families, for titles and text; the scale, with size, line height, weight and use of each step.

Read: theme and CSS tokens, Tailwind config, font loading, the `Text` components.
Real choices: the families and the scale when the code has none; one question for the whole scale.

| Token | Use | Family | Size | Line height | Weight | Why |
|-------|-----|--------|------|-------------|--------|-----|

### `## Colours`

Parts: the colours by role (ground, surface, text, muted text, primary, text on primary, accent, border, focus, danger, success, as the product has them); light and dark values; the contrast of each pair a person reads or has to find.

Read: theme and CSS tokens, Tailwind config, dark-theme blocks. Say whether a dark theme exists.
Real choices: the palette by role when the code has none (one question for all of it); whether there is a dark theme.

| Token | Role | Light | Dark | Contrast | Why |
|-------|------|-------|------|----------|-----|

- Drop the Dark column when no dark theme is built or decided.
- In a project with no code, a colour that is always the same as another, such as a focus ring in the primary colour, holds that token's name in braces, `{primary}`, and not a copy of its value: a copy stays behind when the other one changes.
- Contrast says the ratio and what it was measured against, per theme, such as `5.2:1 on ground (light), 8.1:1 (dark)`. It is what the contrast script of `SKILL.md` prints, never estimated; give the script a solid background.
- Text needs 4.5, large text and the edge of a control 3. Tell the owner about a pair that misses. For a new palette, correct the draft before asking. For a value the app already has, write the true ratio followed by `(misses 4.5)` or `(misses 3)`, so it never reads as passing.
- A file that already has a colour table without token names or contrast keeps it. This table goes below it, repeating the values, and its Why may say `above`.

### `## Spacing`

Parts: the base unit and the scale; where each step is used.

Read: theme and CSS tokens, Tailwind config, the paddings and gaps that repeat.
Real choices: the scale when the code has none or has no pattern.

| Token | Value | Use | Why |
|-------|-------|-----|-----|

### `## Layout`

Parts: grid (columns, gutters, margins, maximum width); breakpoints; how the main screens are arranged on a phone and on a wide screen.

Read: layout components, media queries, the screens themselves.
Real choices: an arrangement for a width the code does not handle yet. An app that is only on phones says so for the wide layout.

### `## Shape`

Parts: radius; borders; shadows (or that there are none).

Read: theme and CSS tokens, cards, fields and buttons.
Real choices: the radius and depth style when the code has none. One question for the three.
The table holds the radius and the shadows. A border width is a line below it, since no script reads one.

| Token | Value | Use | Why |
|-------|-------|-----|-----|

### `## Layers`

Parts: the stacking order (page, sticky bars, menus, sheets, dialogs, messages), each with its value where the code sets one.

Read: `z-index` and `elevation` values, portals, overlay libraries.
Real choices: seldom one; the order usually follows from the components.

| Token | Value | Holds |
|-------|-------|-------|

### `## Motion`

Parts: durations; curves; what moves and when; the reduced-motion fallback.

Read: transitions and animations, animation libraries, theme tokens.
Real choices: the character of motion (none beyond state changes, or expressive moments). No bounce on state changes, and every animation has a reduced-motion fallback, so neither is asked.

| Token | Value | Use | Why |
|-------|-------|-----|-----|

## Components

### `## Components`

One `### <Name>` per component. A component that the file lacks is a missing part.

Each one has: purpose; parts; variants; sizes; states (rest, hover, focus, pressed, disabled, loading, error, leaving out those it cannot have, such as hover on a phone app); when to use it and when not; accessibility. Leave out a bullet that would only say there is none ("Variants: none"), but name a state the component needs and the code lacks, such as a button with no pressed state.

When to use it comes from where the screens use it today, from a decision or from a rule; with none of them, leave that bullet out. It reads as a rule of the owner's, so one you made up would be followed.

```markdown
### Button

- Purpose: ...
- Parts: ...
- Variants: ...
- Sizes: ...
- States: rest ...; focus ...; pressed ...; disabled ...; loading ...
- Use when: ... Do not use for: ...
- Accessibility: ...
```

Read: the shared UI folders (`components/ui`, a UI package, and their likes). Define what the code builds, naming each file.
Real choices: in a project with no components, which few its screens need and their variants (one question for the set). Define them in words; drawing them is not this skill's job.

## Patterns, content and accessibility

### `## Patterns`

Parts: navigation; forms and validation; lists and tables; empty, loading and error states; dialogs; messages (toasts, banners, inline).

Read: routers and navigators, form libraries and submit handlers, list screens.
Real choices: a pattern that the code does two ways, or a state it does not handle.

### `## Content`

Parts: voice (with an example of a button and of an error); terms (the word used for each thing, and the ones avoided); formats of dates, numbers and money, with the locale.

Read: UI strings, translation files, `Intl` and date library calls, `product.md`.
Real choices: the voice and form of address; a term the screens call two things; formats the code leaves to chance.

### `## Accessibility`

Parts: contrast; focus; tap targets; reduced motion; text size.

Read: `rules.json`, whose Floor already fixes these (4.5 and 3 for contrast, a visible focus ring at once, targets of at least 44 px, a reduced-motion fallback, running text of 13 px or more and functional text of 11 or more). Write each naming its rule id.
Real choices: only a stricter target than the Floor, when the audience calls for one.

## Screens

### `## Screens`

Parts: the map of screens per app; the main flows, step by step.

Read: Expo `app/` routes, React Router routes, `pages/` or `routes/` folders, a panel's sidebar, the flow documents of the works (cite them instead of copying).
Real choices: seldom one; screens not built yet are written only when a decision or a spec names them.

### `## Screen modes`

Parts: one row per kind of screen that the code of each app has; one `Dev server:` line per web app. A screen decided and not built yet is in Screens, and gets its row here once it exists.

Operate is for dashboards, forms and inboxes: dense, scannable, action first. Read is for content: generous measure and spacing. Landing is for a public page that a stranger reads once to decide whether to do one thing: it gets the rules of Read and those of a landing. An existing row that says `Read` is not changed: the report may say that the page looks like a landing, and the owner decides. Propose a mode for each route found, in one question, and let the owner correct them. The gate reads this section, so keep this exact shape:

```markdown
## Screen modes

| Screen | Route | Mode | Why |
|--------|-------|------|-----|
| Inbox | apps/panel / | Operate | The operator scans many reports and acts on each |
| Recycling guide | apps/panel /guia | Read | Long text the neighbour reads once, so wide spacing |
| Map | | Operate | A mobile screen: not rendered by the gate |

Dev server: apps/panel http://localhost:5173
```

- The Route cell names the app folder and a concrete path the gate can open without signing in (no `$id` or `:id` parameters); with a single `Dev server:` line the path alone is enough. Leave it empty for a screen of a non-web app or one behind a login. The Mode cell is `Operate`, `Read` or `Landing`, nothing else.
- Write `Dev server: <app folder> <url>` under the table, read from each web app's `package.json` scripts and its Vite, Next or Astro config. When neither sets a port, use the framework's default and say in the report that nothing in the project declares it.
- In an existing section, new rows go after the last row of its table. A second table would be read with the first one's columns.
- A bare path such as `/guia` works only while there is one `Dev server:` line. When a file has bare paths, adding a second line would make the gate ignore them: do not add it, write an `Open:` line saying so, and put it in the report.
