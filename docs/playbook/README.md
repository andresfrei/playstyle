# Playstyle wiki

What the code does not say: the product, its decisions, and the open work.

Project owner: Andres Frei.

Every statement is Decided (a row of a work's `decisions.md`), Proposed (waiting for the owner), or Open.

## The product

Playstyle is a design tool for Claude Code: a plugin that helps an agent design interfaces that look intentional rather than generated, built on Claude Code's own rules, its artifact types (Design System and Design), and playbook's conventions (playstyle-1). It lives in its own repository, a sibling of playbook (playstyle-2).

## Open work

[local-design](works/local-design/spec.md): the design and the screens of a project live in its repository, as plain HTML, and claude.ai is no longer needed (local-design-1). Accepted on 2026-12-29. Units 1 to 13, 14a to 14e and 15 are done. Unit 14 is graphic pieces (posts, posters, ads, invitations): its rules are accepted, in [rules-pieces.md](works/local-design/rules-pieces.md) (local-design-19, -20), and it is split in ten (local-design-21 to -23). All its rules are built. Its pictures come from `render-piece.js`. Next: 14f3, `mock` draws a piece, and 14g, `critique`, `compare` and `sync` find it: they change different skills and are built at the same time, each in its own worktree, and the trial of 14g uses a piece drawn in the trials of 14f3. The section "How a piece is drawn" of `rules-pieces.md` is what 14f3 writes in the skill. Then 16, the pilot. Read `learned.md` of the work first.

Request from "Novedades de Claude Code" (playbook): the gate does not see files written through Bash. Answered for now with a rule in `~/.claude/CLAUDE.md` (local-design-8); the count that says whether the gate changes too is done before unit 16, see [request.md](works/gate-bash-writes/request.md). Send that session one result then, and remove this line.

Next work, after local-design closes (local-design-10): rules from [unslop-ui](https://github.com/una/unslop-ui) (MIT, 50 checks from the videos of https://x.com/gkurttech, read on 2026-12-29; the videos were not seen). `define` starts from its points that no rule of playstyle covers: 34 and 39 measured in the browser, 4, 9, 10 and 49 read in the code, 6, 14, 20, 22, 23, 24 and 26 for the critic, 35 and 37 across the screens of one app; and from its "leave it when" for each check, which our rules lack. Ideas only, credited in `CREDITS.md`; the skill is not installed, since it overlaps `critique` and `audit` and changes the screens.

Closed: [playstyle](works/playstyle/spec.md), the first version, [tailwind-checker](works/tailwind-checker/spec.md), and [mocks](works/mocks/spec.md), how a mock is checked, saved in the repository and compared with the built screen.

## Pages

| Page | Holds |
|--|--|
| `skills.md` | The skills and tools the agent uses to build this repository |
| `product.md` | What playstyle does, its capabilities, rules and scope |
| `technology.md` | What playstyle is built on, the delivery default, and the versioning |
| `works/<work>/` | Per work: `spec.md`, its definition and units, and `decisions.md` |

Last audit: 2026-12-22, after work mocks. Contradictions: 6, 6 resolved.
