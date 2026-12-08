# Technology

Decided in [playstyle-10](works/playstyle/decisions.md); versions checked on the npm registry on 2026-12-08.

| Need | Choice | Version | Why |
|------|--------|---------|-----|
| Delivery to Claude Code | A plugin with its own marketplace in this repository: skills, a fresh-context critic agent, a `Stop` hook for the gate | Claude Code 2.1.339 (tested) | The same form as playbook, its sibling (playstyle-2) |
| Scripts | Plain Node ESM JavaScript, no build step | Node 22 or later; tested on 26.13.1 | One runtime, nothing to compile on install |
| Rendering for the gate | Playwright with Chromium | 1.65.2 | Renders the web build at several widths (playstyle-7) |
| Static checks | @babel/parser for TSX, postcss for CSS | 8.1.5, 8.5.34 | Parsers, not regular expressions, so a rule reads code reliably |
| Artifacts | The claude-artifacts server's tools, on the Design System and Design types | — | Compatible with Claude's artifacts (playstyle-1, -5) |
| Tests | `node:test` | built into Node | No test dependency |

Delivery default: one branch and one pull request per unit (playstyle-11).

Versioning: the version is declared in `plugins/playstyle/.claude-plugin/plugin.json`, in `.claude-plugin/marketplace.json`, and in `package.json`; after the merge of each work, `close` recommends a tag; the first version is 0.1.0 (playstyle-12).
