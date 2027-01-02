# Where the design is drawn

A project says it with one line of `docs/playbook/design.md`, which holds one of two values:

```text
Design place: repository
```

or `Design place: claude`.

The line goes on its own, right below the title of `design.md` and before the first `## `. Writing it is the only change to the file: no other line moves. It alone decides: an old `Design canvas:` or `Design System artifact:` line does not choose Claude.

## When the line is missing

Ask once with `AskUserQuestion`, in the owner's language, with `repository` first and recommended. The question says:

- that with Claude a draft can be gone on with only from the claude.ai account that made it, while approved drawings are still saved in the repository;
- that choosing Claude sends the design's values, the drawings, and the logo, images and fonts they use to claude.ai, in private artifacts;
- that this version does not draw or publish there yet, so with Claude nothing new can be drawn for now.

Then write the line. The line is the record: no row in `decisions.md`. With no answer, write nothing and go on as with `repository`.

A line with a value that is neither of the two holds no choice: ask in the same way, showing what the line holds, and put the answer in its place.

## What each value does

- **`repository`:** every step of each skill as written.
- **`claude`:** `design.md`, `tokens.json`, `tokens.css`, the visual page and the approved drawings stay in the repository all the same; only the drafts are on the canvas.
  - Drawing on the canvas and publishing the design system are **not built in this version yet**. Say this plainly to the user, so nobody believes something was published.
  - A drawing needs the claude-artifacts tools in the session. Without them, say so; with them, say that drawing on the canvas is not built yet. In both cases, do not draw in the repository instead.

## Changing the choice

Only when the owner asks. A skill never changes a line that holds one of the two values.
