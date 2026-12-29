# Playstyle

## For AI agents

- Playstyle is a Claude Code plugin that helps an agent design apps, web and mobile (Expo), that look intentional rather than generated and stay consistent across many screens.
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

Playstyle is built for apps of many screens that share one design system. The code of each app is the source of truth for its design. It holds:

1. **Context and sync.** `init` writes the product's design context into playbook's `design.md`; `sync` updates the project's own design folder from the code and publishes nothing: `docs/playbook/design/` with its values, fonts, logos and visual page, and the values that `design.md` states (`skills/sync`, with `scripts/sync-plan.js` merging the tokens read from the code into the ones there are, and `scripts/design-values.js` writing them in `design.md`).
2. **Mocks.** `mock` (`skills/mock`) designs a new screen, with its states, on a Design canvas that installs the product's Design System, before any code is written. It asks first about what contradicts a decision or has no data behind it, and `scripts/check-artboard.js` stops a value outside the tokens before it is published. When the owner approves the mock, its artboards, their pictures (`scripts/render-artboards.js`) and a README that says where each value comes from are saved in the project, in `docs/playbook/works/<work>/mocks/<screen>/`, so the agent that builds the screen works from them without opening the canvas.
3. **Compare.** `compare` (`skills/compare`) has a fresh-context agent (`agents/comparer.md`) list what differs between a finished screen and its saved mock, from the code of both and, when the screen can be seen, screenshots. The owner says which differences are fixed and which are accepted; an accepted one is recorded as a decision and not reported again.
4. **Critique and audit.** `critique` has a fresh-context agent (`agents/critic.md`, with screenshots from `scripts/capture.js`, or from `scripts/render-artboards.js` for a mockup on a canvas) judge a screen or a mockup; `audit` (`skills/audit`, with `scripts/audit.js`) runs the static, rendered and critic rules on an app or a route and reports the findings Floor first, with the waived ones apart. Neither changes code.
5. **Gate.** A `Stop` hook checks the screens changed in the turn and blocks the end of the turn while the change adds a break of a Floor rule, or of a Reflex rule without a waiver, or while a rendered screen breaks a Floor rule, added by the change or not; a redesign guard also blocks when an edit drops a link, field, handler or heading. The static rules read CSS, style objects and, for eight of them, Tailwind classes (v3, v4 and NativeWind) against the theme of the app.

## Development

```text
npm test
```

## Credits

See [CREDITS.md](CREDITS.md).
