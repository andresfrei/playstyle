# Technology

Decided in [playstyle-10](works/playstyle/decisions.md); versions checked on the npm registry on 2026-12-08.

| Need | Choice | Version | Why |
|------|--------|---------|-----|
| Delivery to Claude Code | A plugin with its own marketplace in this repository: skills, two fresh-context agents (`critic`, and `comparer` for mocks-2), and hooks: `Stop` for the gate, `PreToolUse` and `PostToolUse` to record what a turn changes, `SessionStart` to install the dependencies | Claude Code 2.1.339 (tested) | The same form as playbook, its sibling (playstyle-2) |
| Scripts | Plain Node ESM JavaScript, no build step | Node 22.18 or later in the 22 line, or 24.11 or later, as `@babel/parser` asks (audit-2026-12-22-2); tested on 26.13.1 | One runtime, nothing to compile on install |
| Rendering for the gate | Playwright with Chromium | 1.65.2 | Renders the web build at several widths (playstyle-7) |
| Static checks | @babel/parser for TSX, postcss for CSS | 8.1.5, 8.5.34 | Parsers, not regular expressions, so a rule reads code reliably |
| Tailwind classes and themes | A table of utilities of its own, and a reader that parses the theme (`@theme`, `tailwind.config` and its presets) and never executes it | Checked against Tailwind 4.3.5 and the NativeWind 4.2.1 preset | No new dependency, and running a project's Tailwind would run its configuration (tailwind-checker-4) |
| Drawings | Plain HTML and CSS that open from the disk, rendered to PNG and PDF with the same Playwright | — | Any account and agent reaches them, with no server and no claude.ai (local-design-1) |
| claude.ai | The claude-artifacts server's tools, only to read, and only in `import` | — | To bring what was drawn on a canvas (local-design-4) |
| Design place | A line of the project's `design.md`, defined only in `skills/init/references/place.md`; no script reads it | — | One choice per project, beside the design it is about (design-place-3) |
| Tests | `node:test` | built into Node | No test dependency |

Delivery default: one branch and one pull request per unit (playstyle-11).

Security audit: `npm audit --json` (sends the dependencies' names and versions to the npm registry) and `npx -y is-my-node-vulnerable` (checks this machine's Node) (audit-2026-12-22-1; https://docs.npmjs.com/cli/commands/npm-audit, https://github.com/nodejs/is-my-node-vulnerable, 2026-12-22).

Versioning: the version is declared in `plugins/playstyle/.claude-plugin/plugin.json`, in `.claude-plugin/marketplace.json`, and in `package.json`; after the merge of each work, `close` recommends a tag; the first version is 0.1.0 (playstyle-12).

## How the gate and the checker fit together

- The copy of a file before its edit is written by the `PreToolUse` hook and the list of changed files by `PostToolUse`, and subagents edit while a `Stop` hook runs, so whatever `Stop` clears must hold for an edit that is between the two. A lost copy is taken again from `tool_response.originalFile`, the whole content before the edit (checked on Claude Code 2.1.354).
- The gate finds the app of a changed file with its own walk, which stops at the project root, while the theme reader takes the nearest `package.json` however far up. A check of the root also lists the apps nested in it, so the gate keeps only those of the files changed.
- The checker's table of Tailwind utilities is checked by hand, never at run time, against `getClassList()` of the design system that `__unstable__loadDesignSystem` of the installed `tailwindcss` loads.

## How a drawing is rendered and checked

What to know before changing these scripts is in [internals.md](internals.md).

- An artboard of a canvas, which only `import` reads, is rendered with the canvas's own runtime, got from the canvas into a temporary folder and never committed (mocks-8). Its type does not document this use, so it can change without notice; a canvas's version can also change by an update of the runtime alone, so files are compared by the `sha256` that `list_files` gives, not by the version.
- The runtime applies `style-hover`, `style-focus` and the other `style-*` attributes as pseudo-class styles, so whatever reads an artboard's styles reads them too. It logs what a component's `componentDidMount` or `componentDidUpdate` throws with a bare `console.error`, without its `[dc-runtime]` prefix.
- An artboard runs somebody else's script, and Playwright's `route` and `routeWebSocket` are not a security boundary: requests of a SharedWorker and sockets of any worker pass them by. Chromium is confined by launch arguments (`confined` in `scripts/render-artboards.js`).
- `scripts/save-artboard.js` saves what somebody else's page drew, as HTML, for a component its block of `components.css`, and for a logo or icons an SVG of each marked drawing (`mock/identity.js`), so its output is a security boundary: the page is read through a CDP isolated world, written again from lists of what is allowed (`mock/clean.js`, `mock/clean-css.js`), and looked at a second time by a scan that knows nothing of the first (`mock/save-check.js`). The two stay apart on purpose. What cannot be cleaned refuses the artboard; nothing is let through with a warning.
- Google Fonts answers about 1 in 20 of the same requests with other files (`fonts.gstatic.com/l/font?kit=`), whose letters are a little wider: small texts move 1 or 2px (2 of 40 requests, measured on 2026-12-29). `fontSheet` in `mock/render-network.js` asks again, and one run uses one answer.
- Two renders of one page can differ in some dozens of pixels on the edge of a shape that was animated. A comparison of pictures takes them again before it says that something differs.
- `checker/static/lib/shadow.js` drops the spread and the layers it cannot resolve without saying so, so it does not serve to compare a shadow whole.
- `sync-plan.js` says `changed: true` for notes and paths alone: only `added` and `updated` mean that the code is newer than the `tokens.json` it is compared with.
- `${CLAUDE_PLUGIN_ROOT}` is replaced only inside a `SKILL.md`: a reference file of a skill gets the plugin's folder from the skill, under a placeholder such as `<plugin>`.
