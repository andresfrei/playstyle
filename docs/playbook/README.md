# Playstyle wiki

The source of truth for this repository: what the product is, the decisions behind it, and the work in progress. It holds only what the code does not say.

Project owner: Andres Frei.

Every statement is Decided (a row of a work's `decisions.md`, with the decider's words), Proposed (waiting for the owner), or Open.

## The product

Playstyle is a design tool for Claude Code: a plugin that helps an agent design interfaces that look intentional rather than generated, built on Claude Code's own rules, its artifact types (Design System and Design), and playbook's conventions (playstyle-1). It lives in its own repository, a sibling of playbook (playstyle-2).

## Open work

Open work: [playstyle](works/playstyle/spec.md), the first version, accepted (playstyle-13). Unit 1, the plugin skeleton, is merged. Unit 2, the rule set ([rules.md](works/playstyle/rules.md), playstyle-14, -15), is merged. Unit 3, `init`, is merged. Unit 4, the token reader, is merged (playstyle-16, -17). Units 6 and 7, the static and rendered checkers, are merged. Unit 5, `sync`, is merged (playstyle-18, -19); puntoverde's Design System artifact is https://claude.ai/artifact/1r1bNxD2dBuHwCboz81nJA. Next: unit 8, the gate, split into 8a (dependencies), 8b (the static gate, with Reflex waivers) and 8c (the rendered gate) (playstyle-20 to -26); 8a is merged (the install needs about 300 MB: the dependencies and Chromium's headless shell). 8b is merged: the gate checks the whole app and keeps the findings of the changed files, from `CLAUDE_PROJECT_DIR`; known limits: files reached through a symlinked folder are not checked, and tokens kept in another workspace package are not seen. puntoverde's `apps/mobile` already has 11 Floor findings (no token files), so editing those files blocks at once. 8c is merged: the gate renders the routes of `## Screen modes` (Route cells such as `apps/panel /lugares`, playstyle-27) from a running dev server named by a `Dev server:` line, re-renders a route once before trusting `floor/no-load-errors` (Vite reloads after an edit), and keeps within 240 s of the 300 s hook; on puntoverde's panel the `/ingresar` page already has rendered Floor findings (field edge contrast 2.84:1, a 38 px tall button) and `styles.css` 27 static ones, so editing the panel blocks at once; puntoverde's own `design.md` has no `## Screen modes` yet (the pilot used a copy). Known limit: an HTTPS dev server with a local certificate reads as not answering. Unit 9, the redesign guard, is merged (playstyle-29, -30): a `PreToolUse` hook keeps each file before its first edit, and the gate blocks when a link, field, handler or heading is gone from all the files changed; known limits: a `redesign/dropped` waiver holds for its file for good, and two edits at the same moment can lose a copy. Next: unit 10, `critique` and `audit`, on its own branch from `main`. Open: the license (the plugin validator reports none; not decided).

## Pages

| Page | What it holds |
|------|---------------|
| `technology.md` | What playstyle is built on, the delivery default, and the versioning |
| `works/<work>/` | Per work: `spec.md`, its definition and units, and `decisions.md` |
