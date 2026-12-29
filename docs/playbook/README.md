# Playstyle wiki

What the code does not say: the product, its decisions, and the open work.

Project owner: Andres Frei.

Every statement is Decided (a row of a work's `decisions.md`), Proposed (waiting for the owner), or Open.

## The product

Playstyle is a design tool for Claude Code: a plugin that helps an agent design interfaces that look intentional rather than generated, built on Claude Code's own rules, its artifact types (Design System and Design), and playbook's conventions (playstyle-1). It lives in its own repository, a sibling of playbook (playstyle-2).

## Open work

[local-design](works/local-design/spec.md): the design and the screens of a project live in its repository, as plain HTML, and claude.ai is no longer needed (local-design-1). Accepted on 2026-12-29. Units 1 to 4 and 5a are done. Next: units 5b (`init`, the sections of `design.md`) and 6 (the generator of the visual page), then 5c (`init`, the values with no code); read `learned.md` of the work first.

Request from "Novedades de Claude Code" (playbook): the gate does not see files written through Bash. Answered for now with a rule in `~/.claude/CLAUDE.md` (local-design-8); the count that says whether the gate changes too is done before unit 16, see [request.md](works/gate-bash-writes/request.md). Send that session one result then, and remove this line.

Closed: [playstyle](works/playstyle/spec.md), the first version, [tailwind-checker](works/tailwind-checker/spec.md), and [mocks](works/mocks/spec.md), how a mock is checked, saved in the repository and compared with the built screen.

## Pages

| Page | Holds |
|--|--|
| `skills.md` | The skills and tools the agent uses to build this repository |
| `product.md` | What playstyle does, its capabilities, rules and scope |
| `technology.md` | What playstyle is built on, the delivery default, and the versioning |
| `works/<work>/` | Per work: `spec.md`, its definition and units, and `decisions.md` |

Last audit: 2026-12-22, after work mocks. Contradictions: 6, 6 resolved.
