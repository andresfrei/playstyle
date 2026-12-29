# Request: the gate does not see files written through Bash

Received on 2026-12-29 from the session "Novedades de Claude Code" (project playbook), which gets one result when this is done. It is not a spec: nothing here is Decided, and what it measured was not checked again in this repository. The owner decided only to pass it on; how, when, and the second suggestion are Open.

## What is wrong

- `hooks/hooks.json` matches `Edit|Write` in `PreToolUse` (`gate-before.js`) and `PostToolUse` (`gate-record.js`), so a file written with a heredoc, `sed -i` or a Python script never reaches the list that `gate-stop.js` checks.
- The limit is known: playstyle-21 and playstyle-29 say "Files changed through Bash are not seen". What changed is how common it is.

## Evidence it gives (Claude Code 2.1.358)

- In a throwaway repository, the agent `playbook:builder` wrote `src/settings.css` with two colours outside the tokens. With Write, the gate blocked with 2 `floor/token-color` findings; with `cat >`, it said nothing.
- Runs of builder subagents that wrote `.tsx`, `.jsx` or `.css`, tests included: coopera, 468 of 605 through Bash and 25 through Edit or Write; huellitas-id, 214 of 254 and 8. The Bash count comes from a pattern over the commands, so it is approximate.

## What it quotes from https://code.claude.com/docs/en/hooks.md (2026-12-29)

- "Claude Code doesn't run a `PostToolUse` hook matching `Edit|Write` when a `Bash` command or a process outside Claude Code rewrites the same file."
- For a hook that runs after any tool: "Your hook can then find what changed, for example by running `git status --porcelain`."
- A `PostToolUse` hook on Bash can receive `tool_response.bashEditDiff.changedFiles` (2.1.269 or later; by default only in auto and bypassPermissions mode). It is best effort, in public beta: "Use the list to find what to review, not to enforce a policy."
- Not solved: the "before" copy. On a Bash write `PreToolUse` does not know the file, so the comparison that blocks only on what the change adds (tailwind-checker-2) and the redesign guard need another source.

## Done when

A UI file written through Bash, in the main session and in a subagent, is checked by the Stop gate like one written with Write, with older findings still not blocking, and with tests.

## A second suggestion, optional

Declare playbook in `dependencies` of `plugin.json`, since `init` stops without `docs/playbook/` (https://code.claude.com/docs/en/plugins/dependencies.md). Playbook is in another marketplace: without `allowCrossMarketplaceDependenciesOn`, or playbook already enabled at the same scope, playstyle would fail to load.
