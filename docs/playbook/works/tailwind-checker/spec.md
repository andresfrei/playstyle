# Spec: tailwind-checker

Status: closed. Every unit is built and the Check passed on 2026-12-21.

Learned: 2026-12-22

Delivery: one branch and one pull request per unit (playstyle-11).

## What and why

The static checker gives clean results that are not clean, and noise where there is no error. The review of the owner's project wikis on 2026-12-21 found it, and each point was reproduced with the checker of 0.1.1 plus commit cb4c5e0:

- **Tailwind classes are not read.** A file with `min-h-screen`, `bg-green-500`, `text-[#ff0000]` and `outline-none` gives no finding. selfbase's web app, with two `min-h-screen` and one `h-screen`, gives none in 35 files. At least nine of the owner's projects use Tailwind: v4 on the web, v3 through NativeWind in the apps of huellitas-id and torneo-pro.
- **`reflex/no-nested-cards` reports the parts of one card.** `CardHeader`, `CardTitle` and `CardContent` inside `Card` count as cards, and so does any element whose class holds the word card, such as `bg-card` or `text-card-foreground`. In unlink it gives 97 of 159 findings.
- **`reflex/no-emoji-icons` reports the project's own icon components.** An import such as `../../ui/button-icon` counts as a second icon library; huellitas-id waived it in four files.

Reading Tailwind brings many findings that were already there: coopera has at least 357 hand-written text sizes in 108 files, torneo-pro 1477 palette colours in 115. So the gate first learns to block only on what a change adds (tailwind-checker-2).

### False positives

- An element is a part of a card, not a card, when an element above it is a card and its name is that card's name followed by more (`CardHeader` in `Card`, `StatCardTitle` in `StatCard`, `Card.Header` in `Card`), unless its own style makes it a card. When the element above is itself named as a part, because the file does not hold the card (`CardTitle` in `CardHeader`, `Card.Header` in `Card.Root`), the card's name is its name up to the word card. Another card inside (`ProductCard` in `Card`, `Card` in `Card`) is still reported.
- In a class name, only a class that names the element a card counts (`card`, `product-card`); a Tailwind utility that uses a colour called card does not. `finish/one-system` uses the same test and follows it.
- Proposed, not built: an icon whose name ends in Card, such as lucide's `CreditCard`, is not a card. It is the one finding of this rule left in unlink.
- An import of the project's own code (a relative path, or an alias such as `@/`, `~/`, `#` or `src/`) is not an icon library.

### The gate blocks on what is new

- The static checker runs on the changed file as it was before the edit and as it is now, both against the project's tokens as they are now. Two findings are the same when rule and message are the same, whatever their line; when there are more now than before, the extra ones are new. No message of a static rule holds a line number, since lines move: `reflex/no-nested-cards` and `finish/one-primary` lose theirs, and a test checks it for every rule.
- New Floor findings and new unwaived Reflex findings block. The message says how many older findings stay in the files changed, by tier, and that `audit` lists them.
- A file that did not exist before has only new findings. A changed file with no copy, or whose copy does not parse, blocks on all its findings, as today.
- The copies are kept for CSS files too; today they are kept only for scripts. A copy stays while its file is on the list, whatever its extension; today a blocked CSS file alone would lose it and block on its old findings at the next stop. The redesign guard keeps reading scripts only.
- Rendered findings are not compared: they block as today.

### Tailwind classes

- Classes are read from the string literals of `className` and `class`, also inside a condition, a template, or a call to `cn`, `clsx`, `cva`, `twMerge` or `twJoin`, and from `cva` calls outside JSX. A class built from pieces at run time is not read.
- Variants (`dark:`, `md:`, `focus-visible:`), the important mark and the opacity (`/50`) do not hide a class.
- The checker reads the classes itself, with a table of the utilities its rules need. It adds no dependency and does not run the project's Tailwind, which would execute the project's configuration.

| Rule | What it reports in classes |
|------|----------------------------|
| `floor/token-color` | A colour written by hand (`bg-[#ff0000]`) and a colour of Tailwind's palette, black and white included, that the theme does not define (tailwind-checker-3). `transparent`, `current` and `inherit` pass |
| `floor/token-type` | A font size or family written by hand (`text-[13px]`). The named sizes (`text-sm`) are a scale and pass |
| `floor/min-text-size` | The same limits as in CSS, with the size of `text-xs` and the others taken from the theme when it sets them. On native a rem is 14 px, NativeWind's default, so `text-xs` is 10.5 px there, unless the app's Metro configuration sets `inlineRem` |
| `floor/spacing-token`, `reflex/off-scale` | A spacing, radius or size written by hand (`p-[13px]`), under the same tests as in CSS |
| `floor/viewport-height` | `h-screen`, `min-h-screen` and `[100vh]`, on the web, with the same exceptions as in CSS |
| `floor/focus-visible` | `outline-none` or `outline-hidden` on an element that takes focus, with no ring, outline, border or shadow class under `focus:` or `focus-visible:` in the same element, on the web |
| `floor/no-layout-transition` | `transition-all`, and a hand-written transition of width, height, top or left |

A value that points to a variable (`bg-[var(--x)]`, `bg-(--x)`) is a token.

**The project's theme.** The files are parsed, never executed.

- v4: the `--color-*`, `--text-*`, `--spacing-*` and `--radius-*` variables of `@theme` blocks, in the app's CSS and in the CSS files it imports, also from another package of the workspace. Tailwind's own files (`@import "tailwindcss"` and its parts, which hold the whole palette in `@theme default`) are never read as the project's.
- v3: `tailwind.config`, its presets and the local or workspace files they `require` or import.
- A palette colour is the project's own when the theme defines its name (`green`, `green-500`). In a v3 config the colours can be computed, as in torneo-pro; then a name counts as defined when it is a key of an object in the config or in a file it loads.
- `nativewind/preset` defines no colour, so it does not stop the reading. When any other preset or import is not found, palette colours are not reported in that app, and the run's notes say which file was missing.

**No silent pass.** When an app uses Tailwind, the run's notes name the static rules that do not read its classes, and the gate's message says that they were not checked. The gate does not show the notes today.

## Out of scope

- The other static rules on Tailwind classes, contrast and tap targets among them. The notes name them.
- The rendered checker: dark mode, screens behind a login, and old rendered findings that block.
- Styles written in Lit (`css` templates): iris's work `apply-playstyle` asks for them as its unit U2, in this repository.
- `reflex/no-dot-meta` against approved copy, a control moved to another component read as dropped, and `hitSlop` on react-native-web.
- How mocks are made, and rules on the keyboard, focus order, wrapped text and size changes: later works.

## Technology and skills

No new technology or skill. Checked on 2026-12-21: Tailwind 4.3.5's default theme (`theme.css` of the installed package), [theme variables](https://tailwindcss.com/docs/theme), [colours](https://tailwindcss.com/docs/colors), where `--color-*: initial` removes the palette, and the [upgrade guide](https://tailwindcss.com/docs/upgrade-guide), where v3's `outline-none` is v4's `outline-hidden`, and [background colour](https://tailwindcss.com/docs/background-color), where `bg-(--x)` is short for `bg-[var(--x)]`. NativeWind: the preset of the 4.2.1 package, read from npm, and its [rem of 14 px on native](https://www.nativewind.dev/docs/api/with-nativewind). A `tailwind.config` is a module, so running Tailwind runs the project's code (recalled, not checked).

## Check

1. `npm test` passes; each case above has a passing and a failing fixture.
2. The checker runs, reading only, on unlink, coopera, selfbase, lexicon, torneo-pro and huellitas-id. In unlink no finding is on a part of a card. In selfbase the two `min-h-screen` and the `h-screen` appear. In torneo-pro's `apps/mobile` palette colours are reported. Twenty Tailwind findings per project, or all when there are fewer, are read by hand, and none is false.
3. In a copy of coopera's web app, an edit to a file with old findings ends the turn; adding `text-[13px]` to it blocks; removing it passes.

## Units

| # | Unit | Check | Status |
|---|------|-------|--------|
| 1a | False positives: the parts of a card, and classes that use a colour called card | Fixtures for each; unlink has no finding on a part of a card | Done |
| 1b | False positives: local icon components | Fixtures for a relative import and for each alias, and for a real second library | Done |
| 1c | No message of a static rule holds a line number | A test that shifts the lines of every rule's failing fixtures and finds the same messages | Done |
| 2 | The gate blocks on what is new, with copies of CSS files too | Gate tests: old finding passes and is counted, new one blocks, same finding on another line passes, a second equal one blocks, new file, missing copy, a CSS file blocked twice in a row; a file with an old nested card passes after a line is added above it. `product.md` says what the gate blocks on | Done |
| 3a1 | The class reader: the classes of a script, with their variants, marks and hand-written values | Unit tests for each place a class is read from, for what is not a class, and for each form of a class | Done |
| 3a2 | The theme reader: the names and scales an app's Tailwind theme defines, and the files it could not find | Fixture apps for v3 and v4 themes, a computed v3 theme, Tailwind's own `@theme default` and a missing preset; it runs, reading only, on the six projects | Done |
| 3a3a | The rule on colour classes, `floor/token-color`, and what every rule on classes uses: an app's classes and theme, reachable from a rule | Fixtures on v3 and v4 apps, with a missing preset and with no Tailwind; step 2 of the Check for this rule | Done |
| 3a3b | The rules on type classes: `floor/token-type` and `floor/min-text-size` | Fixtures for each rule, on v3 and v4 apps and on NativeWind; step 2 of the Check for these rules | Done |
| 3a3c | The rules on spacing, radius and size classes: `floor/spacing-token` and `reflex/off-scale` | Fixtures for each rule, on v3 and v4 apps; step 2 of the Check for these rules | Done |
| 3a4a | The run's notes: per app that uses Tailwind, the static rules that do not read its classes and the theme files not found; the notes on a missing scale take the theme's scales into account | Tests that the notes name both, that an app without Tailwind gets neither, and that every static rule says whether it reads classes; it runs, reading only, on the six projects | Done |
| 3a4b | The gate's message says the same for the apps of the files changed, Floor and Reflex rules only, since Finish never blocks | Gate tests on a pass and on a block, and that an app without Tailwind gets neither; step 3 of the Check | Done |
| 3b1 | `floor/viewport-height` on classes | Fixtures; step 2 of the Check for this rule | Done |
| 3b2 | `floor/focus-visible` on classes | Fixtures; step 2 of the Check for this rule | Done |
| 3b3 | `floor/no-layout-transition` on classes | Fixtures; step 2 of the Check for this rule | Done |

1a and 1b change different files and are built at the same time (tailwind-checker-6). 1c takes the line out of the two messages, one of them in a file of 1a, so it comes after 1a; unit 2 compares the messages, so it comes after 1c. 3a1 to 3a4b come after 2, so their findings never block on old code. 3a1 and 3a2 change different files and are built at the same time (tailwind-checker-8); 3a3a uses both; 3a3b and 3a3c use what 3a3a builds, change different files and are built at the same time (tailwind-checker-9, tailwind-checker-10). 3a4a comes after them. 3a4b and 3b1 to 3b3 come after 3a4a, change different files and are built at the same time (tailwind-checker-11, tailwind-checker-12); each of 3b1 to 3b3 takes its rule out of the rules that do not read classes.

## Known limits of the built units

- 2: all the copies stay while any file is on the list, since the redesign guard needs them together. So a file that passed keeps its first copy while another file blocks: a finding removed and put back in that time counts as older, and one the owner adds outside Claude Code counts as new at the next edit.
- 2: some messages hold a measured value, such as a tap target's size, so an old finding whose value changes counts as new.
- 3a1: these classes are not read: those of other attributes (`contentContainerClassName`, `titleClassName`), of a string kept in a variable or joined with `+`, and of a helper that is not in the list above.
- 3a2: the app of a file is the nearest folder with a `package.json`, so a package of components with neither a Tailwind stylesheet nor the dependency counts as an app without Tailwind. None of the six projects has one with classes.
- 3a2: Tailwind's own files are never read, so a v3 config that spreads `tailwindcss/colors` into its colours does not define the palette.
- 3a3a: a class in a token file (a component under a folder called `theme/`, say) is not read, since the rule skips those files whole, and neither are the classes of an `@apply` in CSS.
- 3a3b: a file of a NativeWind app that imports nothing native counts as web, so its rem is 16 px; and `inlineRem` is read only from the Metro configuration of the file's own app.
- 3a3b: a v3 `fontSize` set outside `extend` replaces Tailwind's sizes, and this is not modelled: a name it leaves out still has Tailwind's size.
- 3a3b: a sentence is counted by the words written in the element, so one completed by a value (`no container for {name}`) can fall short of six and is left to the rendered check.
- 3a3c: a theme that only sets spacing never makes a value off scale, since `--spacing-*` adds to Tailwind's own scale; a value of the theme is still reported by `floor/spacing-token`.
- 3a3c: on native a rem in a class is not compared, and the theme's rem values count as 16 px. The logical sizes `inline-*` and `block-*` of v4 are not read.
- 3a4a: the notes do not say it when a theme's colours are computed or its text sizes cannot be read with no file missing, when `inlineRem` is not a number, or that the classes of token files are skipped.
- 3a4a: what is missing is not always a file: a preset list or a config that cannot be followed reads as `not found: presets (from tailwind.config.js)`.
- 3b1: a fallback to a dynamic unit is seen only when it is not conditional and in the same element: `h-screen h-dvh` inside one condition or one `cva` option is reported. `size-[100vh]` and a `screen` height that the project redefines are not modelled.
- 3b3: a transition a v3 theme defines itself (`transitionProperty: { width: 'width' }`, used as `transition-width`) is not read, and a class with several layout properties names the first one only.
- 3b2: only an element known to take focus is judged: a host control, a link with an href, or a host with a tabIndex or contentEditable. A component (`<Input>`, `<Link>`, a Radix part) and a `cva` call outside JSX are not, since the ring may be in the component; the rendered check covers them.
- 3b2: a ring shown elsewhere also excuses the class, or the finding would be false: an element above with `focus-within:` or `has-[:focus]:`, a `peer-focus` or `group-focus` class, a class of the project named for focus (`focus-ring`), and a skip link that is `sr-only` until focused.
- 3b2: in v4 a global `:focus-visible` rule outside any `@layer` beats `outline-none`, and this is not modelled: such an app would get false findings. None of the six projects has one in an app that removes outlines in classes.
- 3b2: a ring that a transition class fades in is not read.
- 3b2: an element whose class has a part that is not read (a variable, a `className` passed in, a call to another helper) is not judged, since the ring may be there; the rendered check covers it. An unread class on an element above does not excuse the one below.
- 3a4b: an app is named also when its changed file holds no class, such as a CSS file.
