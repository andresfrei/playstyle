# Playstyle wiki

What the code does not say: the product, its decisions, and the open work.

Project owner: Andres Frei.

Every statement is Decided (a row of a work's `decisions.md`), Proposed (waiting for the owner), or Open.

## The product

Playstyle is a design tool for Claude Code: a plugin that helps an agent design interfaces that look intentional rather than generated, built on Claude Code's own rules, its artifact types (Design System and Design), and playbook's conventions (playstyle-1). It lives in its own repository, a sibling of playbook (playstyle-2).

## Open work

[design-place](works/design-place/spec.md): each project chooses whether its design is drawn in its repository or on Claude's canvas. Units 1 and 2a are built. Next: unit 2b, the saver takes components, then 2c, logo and icons, one after the other since both change `mock/clean.js`, `mock/save.js` and `scripts/save-artboard.js` (design-place-7). Before the brief of 2b, settle how an artboard says which of its styles are the component's, for `components.css`, and which are the sheet's own, and what happens to a block that `components.css` already has.

Open, for the owner: whether `plugin.json` declares playbook in `dependencies`, a suggestion of the closed request [gate-bash-writes](works/gate-bash-writes/request.md), whose result waits there for the session "Novedades de Claude Code" (playbook), which was not open on 2026-12-30.

After it (local-design-10): rules from [unslop-ui](https://github.com/una/unslop-ui) (MIT, 50 checks from the videos of https://x.com/gkurttech, read on 2026-12-29; the videos were not seen). `define` starts from its points that no rule of playstyle covers: 34 and 39 measured in the browser, 4, 9, 10 and 49 read in the code, 6, 14, 20, 22, 23, 24 and 26 for the critic, 35 and 37 across the screens of one app; and from its "leave it when" for each check, which our rules lack. Ideas only, credited in `CREDITS.md`; the skill is not installed, since it overlaps `critique` and `audit` and changes the screens.

Closed: [playstyle](works/playstyle/spec.md), the first version, [tailwind-checker](works/tailwind-checker/spec.md), [mocks](works/mocks/spec.md), how a mock is checked, saved in the repository and compared with the built screen, and [local-design](works/local-design/spec.md), the design and the screens of a project in its own repository, as plain HTML, with no claude.ai. What local-design did not try is in its "Known limits"; its trial on puntoverde, with the screen Lugares as a draft, stays in the worktree `../puntoverde-local-design`.

## Pages

| Page | Holds |
|--|--|
| `skills.md` | The skills and tools the agent uses to build this repository |
| `product.md` | What playstyle does, its capabilities, rules and scope |
| `technology.md` | What playstyle is built on, the delivery default, and the versioning |
| `internals.md` | What to know before changing the scripts: tokens, the checkers, Chromium, the cleaning of a saved page |
| `works/<work>/` | Per work: `spec.md`, its definition and units, and `decisions.md` |

Last audit: 2026-12-22, after work mocks. Contradictions: 6, 6 resolved.
