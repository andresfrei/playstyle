# Playstyle wiki

The source of truth for this repository: what the product is, the decisions behind it, and the work in progress. It holds only what the code does not say.

Project owner: Andres Frei.

Every statement is Decided (a row of a work's `decisions.md`, with the decider's words), Proposed (waiting for the owner), or Open.

## The product

Playstyle is a design tool for Claude Code: a plugin that helps an agent design interfaces that look intentional rather than generated, built on Claude Code's own rules, its artifact types (Design System and Design), and playbook's conventions (playstyle-1). It lives in its own repository, a sibling of playbook (playstyle-2).

## Open work

Open work: [playstyle](works/playstyle/spec.md), the first version, accepted (playstyle-13). Unit 1, the plugin skeleton, is merged. Unit 2, the rule set ([rules.md](works/playstyle/rules.md), playstyle-14, -15), is merged. Unit 3, `init`, is built on `unit/3-init`, waiting for its pull request. Next unit: 4, the token reader, on its own branch from `main` after unit 3 merges; units 4, 6 and 7 can be proposed to build at the same time. Open: the license (the plugin validator reports none; not decided).

## Pages

| Page | What it holds |
|------|---------------|
| `technology.md` | What playstyle is built on, the delivery default, and the versioning |
| `works/<work>/` | Per work: `spec.md`, its definition and units, and `decisions.md` |
