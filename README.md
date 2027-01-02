# Playstyle

## For AI agents

- Playstyle is a Claude Code plugin that helps an agent design apps, web and mobile (Expo), with their identity, landing pages and graphic pieces, that look intentional rather than generated and stay consistent across many screens.
- Install: `/plugin marketplace add andresfrei/playstyle`, then `/plugin install playstyle@playstyle`. It needs Claude Code 2.1.339 or later and Node 22.18 or later in the 22 line, or 24.11 or later.
- First session: a `SessionStart` hook (`plugins/playstyle/scripts/install-deps.js`) installs the npm dependencies (@babel/parser, postcss, Playwright) and Playwright's headless Chromium shell into the plugin's data folder (`${CLAUDE_PLUGIN_DATA}`), about 300 MB on disk (it needs the network that session). Later sessions install nothing unless `plugins/playstyle/package.json` changes. A failed install only prints a warning and is retried at the next session; the check scripts then exit 2 with a JSON error that says what is missing.
- Gate: a `PostToolUse` hook (`scripts/gate-record.js`) records each .css, .tsx, .jsx, .ts or .js file that Edit or Write changes, and a `Stop` hook (`scripts/gate-stop.js`) runs the static checker on those files, grouped by app (the nearest folder with a `package.json`), so the app's token files are seen. A static Floor finding, or a static Reflex finding without a waiver, blocks the end of the turn only when the change added it: a `PreToolUse` hook (`scripts/gate-before.js`) keeps a copy of the file before it is edited, and the checker also runs on that copy, against the tokens as they are now. Findings are the same when rule and message are, whatever their line, and extra equal ones are new. A new file, or one with no copy or whose copy does not parse, blocks on all its findings. Older findings are counted by tier in the gate's message and do not block; `/playstyle:audit` lists them. Finish never blocks. For an app of a changed file that uses Tailwind, the message also says which Floor and Reflex rules did not read its classes and which files of its theme were not found. When the checker cannot run (a missing dependency, a file that does not parse, a rule that crashes), the turn ends with a warning and no block. Files changed through Bash are not seen. For a web app, the gate also renders the routes in the `## Screen modes` table of `docs/playbook/design.md` (Route and Mode columns, such as `apps/panel /lugares`) in headless Chromium at phone, tablet and desktop widths, from the dev server named by a `Dev server: apps/panel http://localhost:5173` line, when that server is already running and the app has a changed file; when it does not answer, the gate runs the static checks only and says so, and it never starts a server. A rendered Floor finding blocks, and a rendered Reflex finding blocks unless waived. A Reflex finding is waived, only with the owner's agreement, by a row in `docs/playbook/design-waivers.md`; Floor cannot be waived:

  ```text
  | Rule | File | Reason | Date | Decided by |
  | --- | --- | --- | --- | --- |
  | reflex/no-eyebrow | apps/web/src/Hero.tsx | The brand uses an eyebrow label (owner: "keep it") | 2026-12-08 | Owner |
  ```

  File is relative to the project root, or for a rendered finding the route as written in `## Screen modes` (such as `apps/panel /lugares`). A waiver holds for that rule in that file only; a row with an empty reason does not count.
- It works on projects that have playbook installed: it reads and writes playbook's wiki instead of keeping a second one.
- The source is `plugins/playstyle/`.

## What it is

Playstyle designs apps of many screens that share one design system, their logo and icons, landing pages, and graphic pieces such as a post or a poster. The design lives in the project's own repository, in `docs/playbook/design.md` and `docs/playbook/design/`, as plain HTML that opens from the disk, with no claude.ai, so any account and any agent reaches it. To look at it from the chat or a phone, `scripts/serve-design.js` shows that folder and `design.md`, and nothing else, on the local network, with no password; it stops after 12 hours with no visit, or with `--stop`. The code of each app is the source of truth for its values; with no code yet, `design.md` is.

A `Design place: repository` or `Design place: claude` line of `design.md` says where a project's design is drawn; `init`, `sync`, `mock` and `import` ask it once when it is missing and recommend the repository (design-place-1, -3). Drawing on a claude.ai canvas and publishing the design system are not built yet: with `claude`, `mock` says so and draws nothing, and `sync` publishes nothing. What follows on drawing is for `repository`.

It holds:

1. **Context and sync.** `init` writes the product's design context into playbook's `design.md`, and the decided values that no code holds yet as `design/tokens.json` and `tokens.css`; `sync` updates the project's own design folder from the code and publishes nothing: `docs/playbook/design/` with its values, fonts, logos and visual page, and the values that `design.md` states (`skills/sync`, with `scripts/sync-plan.js` merging the tokens read from the code into the ones there are, and `scripts/design-values.js` writing them in `design.md`).
2. **Drawings.** `mock` (`skills/mock`) draws in `docs/playbook/design/`, before or beside the code: components with their states, a logo and icons as SVG, screens with their states (`screens/`), landing pages (`pages/`) and graphic pieces at the exact size of their format (`pieces/`), exported to PNG or, for paper, to PDF. It asks first about what contradicts a decision or has no data behind it, and `scripts/check-artboard.js` and `scripts/check-rendered.js` stop a value outside the tokens or a broken rule in what it adds. A draft stays in the repository, so another session goes on with it. When the owner approves it, its pictures (`scripts/render-file.js`) and a README that says where each value comes from are saved beside it, and the agent that builds the screen works from them.
   `import` (`skills/import`, with `scripts/save-artboard.js`) brings what was drawn on a claude.ai canvas to the same folder, as HTML with no script and no remote address. It is the only part that reads claude.ai, and it runs from the account that owns the canvas.
3. **Compare.** `compare` (`skills/compare`) has a fresh-context agent (`agents/comparer.md`) list what differs between a finished screen and its approved drawing, from the code of both and, when the screen can be seen, screenshots. The owner says which differences are fixed and which are accepted; an accepted one is recorded as a decision and not reported again.
4. **Critique and audit.** `critique` has a fresh-context agent (`agents/critic.md`, with screenshots from `scripts/capture.js`, or from `scripts/render-file.js` for a drawing) judge a screen, a landing page or a graphic piece, built or drawn; `audit` (`skills/audit`, with `scripts/audit.js`) runs the static, rendered and critic rules on an app or a route and reports the findings Floor first, with the waived ones apart. Neither changes code.
5. **Gate.** A `Stop` hook checks the screens changed in the turn and blocks the end of the turn while the change adds a break of a Floor rule, or of a Reflex rule without a waiver, or while a rendered screen breaks a Floor rule, added by the change or not; a redesign guard also blocks when an edit drops a link, field, handler or heading. The static rules read CSS, style objects and, for eight of them, Tailwind classes (v3, v4 and NativeWind) against the theme of the app.

## Development

```text
npm test
```

## Credits

See [CREDITS.md](CREDITS.md).
