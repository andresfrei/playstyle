---
name: audit
description: Check an app or a route against playstyle's rules and report every finding in priority order - Floor, Reflex, Finish - with the waived ones apart. Use this when the user asks for a design audit of an app's screens, to "check the whole app against the design rules", "what rules does this screen break", "what is wrong with this app's design", or wants the design rule findings for an app folder or a route. Not for an audit of the wiki, the setup or the tools: that is playbook's `audit`. It runs the static rules on the code, the rendered rules on the screens when the dev server answers, and a fresh-context critic per screen. It changes no file and records nothing.
---

# audit

Report what an app or a route breaks, across the static rules, the rendered rules and the critic's judged rules, with Floor first (playstyle-33). Reflex findings the owner waived are shown apart, with the waiver's reason (playstyle-34). Nothing in the repository changes and nothing is recorded: screenshots go to a scratch folder outside it.

## Steps

1. **Require the context.** If `docs/playbook/design.md` is missing, stop and tell the owner to run playstyle's `init` first.

2. **Resolve the target.** The owner gives one of:
   - an **app folder**, such as `apps/panel`: every screen of that app is in scope;
   - a **route** as in `## Screen modes`: `apps/panel /lugares`, or `/lugares` when `design.md` has a single `Dev server:` line (playstyle-27): that one screen is in scope.

   If it is neither, or it is unclear which app or screen, ask the owner, in the owner's language.

3. **Find the code of a route.** For a route, find the screen's code files as `critique` does: the route's page or screen file, and the components, styles and copy files it imports that give the screen its look and its states, staying in the app the route names. List their paths. For an app folder this step is skipped: the script keeps all the findings.

4. **Run the script:**

   ```text
   node "${CLAUDE_PLUGIN_ROOT}/scripts/audit.js" --cwd <project root> <app folder | route> [--files <f1,f2,...>]
   ```

   `--files` takes the paths from step 3, for a route. It prints `{ scope, findings, waived, screens, notes, errors }`: static findings with file and line, rendered findings with url, widths and selector, each screen with `rendered` set to `checked`, `no dev server`, `not answering` or `error`. Exit 2 is a usage error or a run that could not happen (the JSON has `error`): relay it and stop. An unknown route is exit 2: ask the owner which screen.

5. **Take the screenshots** for each screen in scope whose `rendered` is `checked` (its dev server answered), into a scratch folder outside the repository (the session's temp dir; never inside the project), one folder per screen:

   ```text
   node "${CLAUDE_PLUGIN_ROOT}/scripts/capture.js" --out <scratch>/<screen>/shots <url>
   ```

   It prints `{ shots, errors }` (phone 390, tablet 820, desktop 1440). A width that failed is in `errors`: keep it for the critic. Keep too a shot's `warnings`, and a `url` or `status` that shows another page than the one asked, such as a login. A screen with no answering server gets no screenshots, and the critic reads its code alone.

6. **Run one `critic` agent per screen in scope** (playstyle's `critic`), all in one message so they run in parallel (playstyle-33). Each prompt holds only paths and facts: the screen's name; its code file paths (for an app folder, the screen's page and what it imports; keep it to the files that matter); the path of `docs/playbook/design.md`; the screen's mode as its row says it (Operate, Read or Landing), or that there is none; the screenshot paths with their widths, or "none" and why (no dev server, not answering, a width that failed); the path of `${CLAUDE_PLUGIN_ROOT}/rules/rules.json`. Add no opinion, no summary of the screen and no hint of what to find, and do not hand it the script's findings.

7. **Report to the owner**, in the owner's language, in this order:
   - **Findings**, in priority order: Floor, Reflex, Finish. The script's findings and the critics' together, each with its rule id, its evidence (file and line, or screen, width and selector, or the critic's evidence) and what to change. Do not soften or add findings of your own.
   - **Waived**: each waived finding with the waiver's reason. They do not count in the priority order.
   - **Not checked**: screens not rendered and why (`no dev server`, `not answering`, `error`), screens with no code found, the script's `notes` and `errors`, and what the critics could not see.

   Offer no edit unless the owner asks for one.

## Gotchas

- When the `critic` agent is not listed in the session, run a general-purpose agent with the content of `agents/critic.md` as its instructions, and say so in the report.
