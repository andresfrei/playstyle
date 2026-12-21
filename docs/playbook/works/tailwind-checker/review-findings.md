# Findings of the wiki review, 2026-12-21

What the wikis of the owner's projects (18, on two machines) record as design errors, read by subagents that searched by topic and not every page whole. It is evidence for later works, not decisions: each remedy is Open. The static checker's part is this work's [spec](spec.md). This repository is public, so projects and quotes are left out.

## Mocks (the next work, tailwind-checker-1)

- Screens are built without the mock being seen, or never compared with it (3 projects). An agent that builds cannot open the canvas on claude.ai; one project counted 212 differences. `mock` ends at a link and leaves no copy in the repository.
- A `.dc.html` artboard opened locally is reported to be an unrendered template, so `critique`'s capture of a mockup may not show the real mock (not checked here).
- States left out (4 projects): open menus, confirmations, a failed save, roles and permissions, singular texts. `mock` asks for empty, loading and error only.
- Data or features the server does not have (4 projects). `mock` does not ask where each value comes from.
- Values outside the tokens (2 projects), and an old palette on the canvas (1): `mock` installs the system once and no step refreshes it. Nothing checks a finished artboard.
- Mocks that contradict an earlier mock, a decision or the app's own patterns (4 projects).
- `mock` looks for one line `Design canvas: <url>`; a project with `Design canvases:` and two links may get a third canvas (not tried).
- A project with no token code cannot use `mock`: it needs `sync`, and `sync` needs the tokens.

## Web and mobile

- Labels and buttons cut or broken onto two lines (4 projects). `floor/text-overflow` is web and rendered only. One project measures its labels in a test and found 41 that do not fit.
- Buttons, dialogs, rows or panels that change size with their state (5 projects).
- The phone keyboard covers fields and buttons, or takes the first tap (3 projects).
- Focus lost or sent to the wrong place, mostly with panels and dialogs (3 projects).
- A failed read that looks empty (4 projects).

## Gate and rendered checker

- Dark mode is never rendered: no script sets the colour scheme.
- Screens behind a login are never rendered; in several products that is nearly all of them.
- Lit styles are not read, so a Lit app gives zero findings.
- A control moved to another component reads as dropped, and `reflex/no-dot-meta` stops on approved copy.
- A project without `Dev server:` or `## Screen modes` gets static checks only, with no word that the setup is missing.
