# Playstyle

## For AI agents

- Playstyle is a Claude Code plugin that helps an agent design apps, web and mobile (Expo), that look intentional rather than generated and stay consistent across many screens.
- Install: `/plugin marketplace add andresfrei/playstyle`, then `/plugin install playstyle@playstyle`. It needs Claude Code 2.1.339 or later and Node 22 or later.
- First session: a `SessionStart` hook (`plugins/playstyle/scripts/install-deps.js`) installs the npm dependencies (@babel/parser, postcss, Playwright) and Playwright's headless Chromium shell into the plugin's data folder (`${CLAUDE_PLUGIN_DATA}`), about 300 MB on disk (it needs the network that session). Later sessions install nothing unless `plugins/playstyle/package.json` changes. A failed install only prints a warning and is retried at the next session; the check scripts then exit 2 with a JSON error that says what is missing.
- It works on projects that have playbook installed: it reads and writes playbook's wiki instead of keeping a second one.
- The source is `plugins/playstyle/`.

## What it is

Playstyle is built for apps of many screens that share one design system. The code of each app is the source of truth for its design. Planned for 0.1.0:

1. **Context and sync.** `init` writes the product's design context into playbook's `design.md`; `sync` publishes the Design System artifact from the code (`skills/sync`, with `scripts/sync-plan.js` merging the tokens read from the code into what the page already has).
2. **Mockups.** `mock` designs a new screen on a Design canvas that installs the product's Design System, before any code is written.
3. **Critique and audit.** `critique` has a fresh-context agent judge a screen; `audit` runs the rules on the code. Neither changes code.
4. **Gate.** A `Stop` hook runs the Floor rules on the screens changed in the turn and blocks the end of the turn while one is broken.

## Development

```text
npm test
```

## Credits

See [CREDITS.md](CREDITS.md).
