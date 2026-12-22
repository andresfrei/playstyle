# Spec: playstyle

Status: closed. Every unit is built; the pilot passed (unit 12).

Learned: 2026-12-22

Delivery: one branch and one pull request per unit (playstyle-11).

## What and why

Playstyle is a Claude Code plugin that helps an agent design apps, web and mobile (Expo), that look intentional rather than generated, and that stay consistent across many screens (playstyle-1, -4). It is built on three things the owner asked it to be compatible with (playstyle-1):

- **Claude Code**: it ships as a plugin with its own marketplace, as playbook does (playstyle-2, -10).
- **Claude's artifacts**: each product's design system is published as a Design System artifact, and new screens are mocked up on a Design canvas that installs it.
- **Playbook**: it reads and writes playbook's wiki instead of keeping a second one.

The code of each app is the source of truth for its design; the Design System artifact is a mirror published from it (playstyle-5).

The first version is for the owner's own projects, which have playbook installed; sharing it with the community comes later (playstyle-3).

### Capabilities (playstyle-6)

1. **Context and sync.**
   - `init` writes the product's design context. It is playbook's `docs/playbook/design.md` (type, colours, layout, each with its reason), plus the audience and a mode for each kind of screen (Operate for dashboards and forms, Read for content). Where `design.md` exists, it extends it; there is no separate `DESIGN.md` or `PRODUCT.md`.
   - `sync` reads the tokens from the code (CSS custom properties, React Native theme objects) and publishes or updates the Design System artifact, following that type's procedure from code. It keeps notes written on the page and lists the tokens the code no longer defines.
2. **Mockups.** `mock` designs a new screen on a Design canvas that installs the product's Design System, before any code is written. The design decisions the owner takes are recorded in the current work's `decisions.md`, with their words.
3. **Critique and audit**, neither of which changes code.
   - `critique`: a critic agent with no prior context judges hierarchy, usability and states (empty, loading, error) of a screen or a mockup.
   - `audit`: runs the rules on the code and reports the findings in priority order, Floor first.
4. **Gate.** A `Stop` hook runs the Floor rules on the screens changed in the turn and blocks the end of the turn while one is broken. A Reflex rule can be waived with a reason, which is recorded. Finish rules never block.
   - Web apps are rendered in headless Chrome. Expo apps are rendered from their web build at phone width when the app supports web; otherwise only the static checks run, and the gate says so. It never uses the USB phone (playstyle-7).
   - On a redesign, the gate also takes a snapshot of links, fields, handlers and headings before the change, and fails if any goes missing.

### Rules (playstyle-8)

The rules are our own, written for apps. Each rule is data: an id, a tier (Floor, Reflex or Finish), what it requires, why, and how it is checked (static, rendered, or by the critic). The ideas come from Impeccable, Taste Skill, Hallmark and the rules of Claude's artifact types, and `CREDITS.md` names where each one comes from. No code is copied.

## Out of scope

- Landing pages and marketing sites (playstyle-4).
- Checks on the USB phone (playstyle-7).
- Depending on `/design-sync` or claude.ai/design (playstyle-5).
- Polish for projects without playbook (playstyle-3).
- Dealing palettes, fonts or layouts at random, image generation, and photo libraries. Taste and Hallmark use these so that marketing pages differ from one another; an app needs its screens to stay consistent instead.
- Figma and other design tools.

## Technology and skills

See [technology.md](../../technology.md) (playstyle-10, -11, -12).

Skills to build playstyle: `skill-creator`, already available, for writing playstyle's own skills. No new skill for Playwright, @babel/parser or postcss: their current documentation through context7 is enough.

## Check

The pilot is puntoverde (playstyle-9). On it:

1. `init` extends its `docs/playbook/design.md`.
2. `sync` publishes its Design System artifact from the code; a second `sync` changes nothing.
3. `mock` makes a new screen on a Design canvas with that system installed.
4. `critique` and `audit` produce their reports without changing code.
5. A Floor rule broken by hand blocks the gate, and the gate passes once it is fixed:
   - on `apps/panel`, rendered;
   - on `apps/mobile`, static only, saying so.
6. A redesign that drops a link is caught by the before-and-after guard.

Besides the pilot, `node:test` covers each rule with one fixture that passes and one that fails.

## Units

Each unit has its own branch and pull request (playstyle-11).

| # | Unit | Check | Status |
|---|------|-------|--------|
| 1 | Plugin skeleton: marketplace, `plugin.json` at 0.1.0, `CREDITS.md`, README, a `node:test` setup. | The plugin installs from the local marketplace and its skills are listed. `npm test` runs. | Done |
| 2 | Rule set: the Floor, Reflex and Finish rules for apps as data, with a schema. | A test validates every rule against the schema; each rule names its source in `CREDITS.md`. | Done |
| 3 | `init`: writes or extends playbook's `design.md` with the audience and screen modes. | On a copy of puntoverde it extends `design.md` and keeps every line already there. | Done |
| 4 | Token reader: extracts tokens from CSS custom properties and React Native theme objects into the Design System `tokens.json` shape. | Fixtures for CSS and RN pass. On puntoverde it reads every colour that `design.md` lists and the code defines as a token; the others are reported as missing (playstyle-16). | Done |
| 5 | `sync`: publishes or updates the Design System artifact from the token reader, keeping page notes and listing removed tokens. | puntoverde's artifact is published; a second run changes nothing. | Done |
| 6 | Static checker: runs the static rules with @babel/parser and postcss and reports JSON, with exit codes. | Each static rule has a passing and a failing fixture. It runs on puntoverde's `apps/mobile`. | Done |
| 7 | Rendered checker: runs the rendered rules in Playwright at phone, tablet and desktop widths. | Each rendered rule has a passing and a failing fixture. It runs on puntoverde's `apps/panel`. | Done |
| 8a | Dependencies: a `SessionStart` hook installs the plugin's npm dependencies and Chromium into `${CLAUDE_PLUGIN_DATA}` when `package.json` differs, and the scripts load them from there (playstyle-20). | From a copy of the plugin with no `node_modules` and an empty data folder, the hook installs and both checkers run; a second run installs nothing. | Done |
| 8b | Static gate: a `PostToolUse` hook records the files Edit and Write change; a `Stop` hook runs the static checker on them, blocks on Floor and on unwaived Reflex findings, reads waivers from `docs/playbook/design-waivers.md`, and warns without blocking when it cannot run (playstyle-21, -22, -23, -25). | A static Floor violation blocks the end of a turn and a fix lets it pass; a Reflex finding blocks until waived; a broken checker warns without blocking. On puntoverde's `apps/mobile`, static only, saying so. | Done |
| 8c | Rendered gate: for a web app, the gate renders the routes of `design.md`'s `## Screen modes` with each mode, from the app's running dev server, and falls back to static when it does not answer (playstyle-24, -27, -28). | On puntoverde's `apps/panel` with its dev server running, a rendered Floor violation blocks and a fix passes; with it stopped, static only, saying so. | Done |
| 9 | Redesign guard: a before-and-after snapshot of links, fields, handlers and headings, taken from the code (playstyle-29, -30). | A redesign that drops a link fails; one that keeps them passes. | Done |
| 10a | `critique`: a fresh-context critic agent that judges hierarchy, usability, states and the critic rules of a screen or a mockup (playstyle-31). | It runs on a puntoverde screen and changes no file. | Done |
| 10b | `audit`: runs the static, rendered and critic rules on an app or a route and reports the findings in priority order, Floor first, with waived findings apart (playstyle-31, -33, -34). | It runs on a puntoverde screen and changes no file. | Done |
| 11 | `mock`: a new screen on a Design canvas that installs the product's Design System, with decisions recorded in playbook (playstyle-35). | A puntoverde screen is mocked up on a canvas with its system installed. | Done |
| 12 | Pilot: the whole check above, run end to end on puntoverde. | Every step of the Check passes. | Done |

## Known limits of the built units

- Pilot: the install needs about 300 MB (the dependencies and Chromium's headless shell).
- 8b: the gate checks the whole app and keeps the findings of the changed files, from `CLAUDE_PROJECT_DIR`. Files reached through a symlinked folder are not checked, and tokens kept in another workspace package are not seen. puntoverde's `apps/mobile` already has 11 Floor findings (no token files), so editing those files blocks at once.
- 8c: the gate renders the routes of `## Screen modes` (playstyle-27) from a running dev server named by a `Dev server:` line, re-renders a route once before trusting `floor/no-load-errors` (Vite reloads after an edit), and keeps within 240 s of the 300 s hook. An HTTPS dev server with a local certificate reads as not answering. puntoverde's panel already has rendered Floor findings on `/ingresar` (field edge contrast 2.84:1, a 38 px tall button) and 27 static ones in `styles.css`, so editing the panel blocks at once; its own `design.md` has no `## Screen modes` yet (the pilot used a copy).
- 10a: the skill resolves routes and probes the dev server by its own instructions, not through `gate-rendered.js`'s exports. Its check ran on puntoverde's `/ingresar` with code only (no `Dev server:` line there), so the screenshot path was tested by `capture.js`'s tests, not on the pilot.
- 10b: its check ran on a copy of puntoverde with a `## Screen modes` row for `apps/panel /ingresar` and the dev server stopped, so the rendered path was tested by `audit.js`'s tests (with an injected renderer), not on the pilot. The installed plugin did not list the `critic` agent in that session, so the critic ran as a general-purpose agent following `agents/critic.md`. Rendered findings are merged across widths, and `floor/no-load-errors` is not re-rendered as the gate does.
- 9: a `redesign/dropped` waiver holds for its file for good, and two edits at the same moment can lose a copy.
- 11: its check mocked puntoverde's app Home (with no home set, loading and offline states) on https://claude.ai/artifact/FvcZqLJNems4pq6vWDaLDE, with the system's `tokens.json` installed; no design choice came up, so no decision was recorded. puntoverde's system has only 8 colours, so the surface, border, muted and light-green values came from its accepted sketches (`design/screens/index.html`), not from tokens. The `Design canvas:` line in puntoverde's `design.md` is not committed there.
- 12: the pilot ran on a worktree of puntoverde, on its branch `playstyle-pilot` (playstyle-36), which holds `init`'s Audience and Screen modes (mvp-69, mvp-70) and the fix of two Floor findings on the panel's sign-in (mvp-71), unmerged there. Every step passed:
  1. `init` added `## Audience` and `## Screen modes` with a `Dev server:` line, and `keeps-lines.js` exited 0.
  2. The re-sync planned `changed: false` with the logos' sha256 unchanged, so nothing was published. A re-sync keeps the artifact's README, so the Audience and Screen modes added after the first sync do not reach it.
  3. `mock` added three artboards (Reportar un problema, its loading and no-connection states) to the existing canvas, and kept the four Home artboards.
  4. `audit` on `apps/panel /ingresar` (rendered, 30 findings, mostly `floor/token-color` in `styles.css` with no token files named) and `critique` on the Reportar mockup ran, and the worktree had no change. The critic ran as a general-purpose agent following `agents/critic.md`, as in 10b. `critique` reads a mockup with `read_artifact`, which does not serve a Design canvas; the artboard's local `.dc.html` was captured instead, outside the canvas runtime.
  5. The panel's gate already blocked before any change (field edge 2.84:1, a 38 px button), so both were fixed first, in `styles.css` through Bash, since its 27 static findings would block any edit recorded on it. Then a 30 px button in `SignIn.tsx` blocked (rendered) and its fix passed. A 9 px `Text` in the mobile `app/index.tsx` blocked with "Static checks only." and its removal passed.
  6. Dropping the `/municipio` link from `PanelLayout.tsx` blocked as `redesign/dropped`, and putting it back passed.

  The hooks were driven by their JSON on stdin with `CLAUDE_PLUGIN_DATA` and `CLAUDE_PROJECT_DIR` set, not from a session in puntoverde with the plugin installed. The static checker did not flag the inline `height: 30` of a web button; the rendered check did.
- 5: puntoverde's Design System artifact is https://claude.ai/artifact/1r1bNxD2dBuHwCboz81nJA.

Units 4, 6 and 7 change different files, and none of them uses what another builds, so they can be built at the same time.
