# Request: the gate does not see files written through Bash

Received on 2026-12-29 from the session "Novedades de Claude Code" (project playbook), which gets one result when this is done. It is not a spec. Closed on 2026-12-30: the rule of local-design-8 is enough by the second count, so the gate does not change. The second suggestion is Open. The result below was not delivered: no open session had that name.

## Result for the session that asked (2026-12-30)

UI files are no longer written through Bash, so the gate was not changed.

- Done: the line of `~/.claude/CLAUDE.md` that asks for Edit and Write, also in subagents. Writes of `.tsx`, `.jsx` and `.css` on 2026-12-30, in the transcripts of every project of the owner: 534 with Edit or Write and none through Bash. The pattern matched 8 Bash commands, read one by one: 7 wrote documentation that names a `.tsx`, and 1 appended an empty text to a test. The same pattern from 2026-12-26 to 2026-12-29: 189 and 1333.
- Not done: the gate still does not see what Bash writes; only the instruction prevents it. The option to propose if it comes back is in "Where it stands".
- Not checked: it is one day, and a pattern over the commands. The main session wrote 44 of those files in `auto` and 4 in `bypassPermissions`; the transcripts of the subagents do not say their mode.
- The optional suggestion, playbook in `dependencies`, was not taken and is Open for the owner.

## Where it stands (2026-12-29)

- Cause: the owner's sessions run in `bypassPermissions`, and in that mode Claude Code's own instructions tell the model it can write files through Bash ("make small, mechanical file changes with sed, heredocs"). No documented setting turns that off (hooks, settings and permission-modes pages, 2026-12-29).
- Count over the transcripts of coopera, huellitas-id, puntoverde, playstyle and viba, writes of `.tsx`, `.jsx` and `.css`, Bash by a pattern over the commands and so approximate: main session in `acceptEdits`, 22 with Edit or Write and 0 through Bash; in `auto`, 0 and 165; in `bypassPermissions`, 28 and 355; subagents, 346 and 2988.
- Answer: the line of `~/.claude/CLAUDE.md` that asks for Edit and Write (local-design-8). Trial with `playbook:builder`, headless, on a throwaway repository with two files to create and two to change: without the line, both runs wrote files through Bash; with it, three runs made their 12 writes with Edit or Write and none through Bash.
- If files escape again, ask the owner about the gate: a comparison of the git state before and after each Bash command, feeding the same list and the same copies, was the option proposed; `git status` took 0 to 70 ms in four of the owner's repositories.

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
