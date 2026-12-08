# Playstyle wiki

The source of truth for this repository: what the product is, the decisions behind it, and the work in progress. It holds only what the code does not say.

Project owner: Andres Frei.

Every statement is Decided (a row of a work's `decisions.md`, with the decider's words), Proposed (waiting for the owner), or Open.

## The product

Playstyle is a design tool for Claude Code: a plugin that helps an agent design interfaces that look intentional rather than generated, built on Claude Code's own rules, its artifact types (Design System and Design), and playbook's conventions (playstyle-1). It lives in its own repository, a sibling of playbook (playstyle-2).

## Open work

No work is open. The first version, [playstyle](works/playstyle/spec.md), is closed; its known limits are in the spec. puntoverde's branch `playstyle-pilot` (a worktree at `../puntoverde-pilot`) is for its owner to merge or drop. Open: the license (the plugin validator reports none; not decided).

## Pages

| Page | What it holds |
|------|---------------|
| `skills.md` | The skills and tools the agent uses to build this repository |
| `product.md` | What playstyle does, its capabilities, rules and scope |
| `technology.md` | What playstyle is built on, the delivery default, and the versioning |
| `works/<work>/` | Per work: `spec.md`, its definition and units, and `decisions.md` |

Last audit: 2026-12-08, after work playstyle. Contradictions: 3, 3 resolved.
