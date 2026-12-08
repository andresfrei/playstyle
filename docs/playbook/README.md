# Playstyle wiki

The source of truth for this repository: what the product is, the decisions behind it, and the work in progress. It holds only what the code does not say.

Project owner: Andres Frei.

Every statement is Decided (a row of a work's `decisions.md`, with the decider's words), Proposed (waiting for the owner), or Open.

## The product

Playstyle is a design tool for Claude Code: a plugin that helps an agent design interfaces that look intentional rather than generated, built on Claude Code's own rules, its artifact types (Design System and Design), and playbook's conventions (playstyle-1). It lives in its own repository, a sibling of playbook (playstyle-2).

## Open work

Open work: [playstyle](works/playstyle/spec.md), the first version, accepted (playstyle-13). Unit 1, the plugin skeleton, is merged. Unit 2, the rule set ([rules.md](works/playstyle/rules.md), playstyle-14, -15), is merged. Unit 3, `init`, is merged. Unit 4, the token reader, is merged (playstyle-16, -17). Units 6 and 7, the static and rendered checkers, are merged. Unit 5, `sync`, is merged (playstyle-18, -19); puntoverde's Design System artifact is https://claude.ai/artifact/1r1bNxD2dBuHwCboz81nJA. Next: unit 8, the gate, on its own branch from `main`. Open: the license (the plugin validator reports none; not decided). Open, for unit 8: how the installed plugin gets its dependencies (the marketplace installs `plugins/playstyle`, which has no `node_modules`; the scripts exit 2 with a JSON error when one is missing); how the gate passes a screen's mode to `reflex/line-length` (today `--mode read`, a `playstyle-mode` meta tag, or `data-mode`); and mapping the checkers' exit codes (1 for a Floor finding) to a `Stop` hook, where only exit 2 blocks.

## Pages

| Page | What it holds |
|------|---------------|
| `technology.md` | What playstyle is built on, the delivery default, and the versioning |
| `works/<work>/` | Per work: `spec.md`, its definition and units, and `decisions.md` |
