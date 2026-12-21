# Playstyle wiki

What the code does not say: the product, its decisions, and the open work.

Project owner: Andres Frei.

Every statement is Decided (a row of a work's `decisions.md`), Proposed (waiting for the owner), or Open.

## The product

Playstyle is a design tool for Claude Code: a plugin that helps an agent design interfaces that look intentional rather than generated, built on Claude Code's own rules, its artifact types (Design System and Design), and playbook's conventions (playstyle-1). It lives in its own repository, a sibling of playbook (playstyle-2).

## Open work

[tailwind-checker](works/tailwind-checker/spec.md): the static checker reads Tailwind classes, loses its known false positives, and the gate blocks only on what a change adds. Accepted. Next: the first pending unit of its table.

The branch `fix/button-label-and-worktree-waivers` is pushed with no pull request, and this work's branches start from it. The owner stopped its pull request on 2026-12-21: ask before opening it. It merges before this work's.

After it: how mocks are made, from [the wiki review](works/tailwind-checker/review-findings.md); not defined yet.

The first version, [playstyle](works/playstyle/spec.md), is closed. puntoverde's branch `playstyle-pilot` (worktree `../puntoverde-pilot`) is for its owner to merge or drop.

## Pages

| Page | Holds |
|--|--|
| `skills.md` | The skills and tools the agent uses to build this repository |
| `product.md` | What playstyle does, its capabilities, rules and scope |
| `technology.md` | What playstyle is built on, the delivery default, and the versioning |
| `works/<work>/` | Per work: `spec.md`, its definition and units, and `decisions.md` |

Last audit: 2026-12-08, after work playstyle. Contradictions: 3, 3 resolved.
