# Playstyle wiki

What the code does not say: the product, its decisions, and the open work.

Project owner: Andres Frei.

Every statement is Decided (a row of a work's `decisions.md`), Proposed (waiting for the owner), or Open.

## The product

Playstyle is a design tool for Claude Code: a plugin that helps an agent design interfaces that look intentional rather than generated, built on Claude Code's own rules, its artifact types (Design System and Design), and playbook's conventions (playstyle-1). It lives in its own repository, a sibling of playbook (playstyle-2).

## Open work

[design-place](works/design-place/spec.md): each project chooses whether its design is drawn in its repository or on Claude's canvas. Units 1, 2a and 2b are built. Next: unit 2c, the saver takes logo and icons. Before its brief, settle how an SVG gets out of an artboard: which element is which file of `design/assets/`, and how the sheets `components/logo.html` and `components/icons.html` are saved, since a component with no block in `components.css` is refused today. `saveSvg` in `mock/save.js` already cleans an SVG.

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
