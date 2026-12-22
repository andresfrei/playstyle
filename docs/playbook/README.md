# Playstyle wiki

What the code does not say: the product, its decisions, and the open work.

Project owner: Andres Frei.

Every statement is Decided (a row of a work's `decisions.md`), Proposed (waiting for the owner), or Open.

## The product

Playstyle is a design tool for Claude Code: a plugin that helps an agent design interfaces that look intentional rather than generated, built on Claude Code's own rules, its artifact types (Design System and Design), and playbook's conventions (playstyle-1). It lives in its own repository, a sibling of playbook (playstyle-2).

## Open work

[mocks](works/mocks/spec.md): how a mock is checked, saved in the repository and compared with the built screen. Units 1 to 7 are done, except 6b. Next: unit 6b, `compare`, the skill and its agent, on a branch from `main`; it reads what `plugins/playstyle/skills/mock/references/approve.md` saves, above all the README's lists of what is drawn and is not to be built. Read [learned](works/mocks/learned.md) first.

Closed: [playstyle](works/playstyle/spec.md), the first version, and [tailwind-checker](works/tailwind-checker/spec.md).

## Pages

| Page | Holds |
|--|--|
| `skills.md` | The skills and tools the agent uses to build this repository |
| `product.md` | What playstyle does, its capabilities, rules and scope |
| `technology.md` | What playstyle is built on, the delivery default, and the versioning |
| `works/<work>/` | Per work: `spec.md`, its definition and units, and `decisions.md` |

Last audit: 2026-12-08, after work playstyle. Contradictions: 3, 3 resolved.
