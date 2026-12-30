# Product

What playstyle does and for whom, as decided in the works [playstyle](works/playstyle/decisions.md), [tailwind-checker](works/tailwind-checker/decisions.md) and [mocks](works/mocks/decisions.md).

## Who and what

- Playstyle is a Claude Code plugin that helps an agent design apps that look intentional rather than generated, compatible with Claude Code's rules, Claude's artifacts, and playbook (playstyle-1). It lives in its own repository, a sibling of playbook (playstyle-2).
- It is made only for Claude Code. A mock is drawn as plain HTML and CSS in the project's repository and approved there, with no claude.ai, so any account and agent reaches it; the screen is built and compared from what was approved (mocks-1, [local-design](works/local-design/decisions.md)-1, which replaced mocks-7).
- It designs apps, web and mobile (Expo): products of many screens that share one design system. Landing pages and marketing sites are out of the first version (playstyle-4).
- The first version is for the owner's projects, which have playbook installed; it is not polished for projects without playbook (playstyle-3). The repository is public, so others can install it (audit-2026-12-08-4).
- The code of each app is the source of truth for its design; `docs/playbook/design/` and the values of `design.md` are updated from it (playstyle-5, local-design-3). In a project with no code yet, `design.md` decides them.

## Capabilities (playstyle-6)

| Skill or hook | What it does | Decisions |
|---------------|--------------|-----------|
| `init` | Writes or completes playbook's `docs/playbook/design.md`, the only design context: product and audience, identity, foundations with measured contrast, components, patterns, content, accessibility, and screens with a mode for each kind. It drafts from the code and the wiki, asks only the real choices, and leaves the rest `Open`. While no code holds the values, it also writes them as `design/tokens.json` and `design/tokens.css` | playstyle-13, -24, -27, local-design-2, -3 |
| `sync` | Updates the project's `docs/playbook/design/` and `design.md` from the code, and publishes nothing: the values in `tokens.json` and `tokens.css`, the values that `design.md` states and never a reason, the logos and the font files whose licence allows it, and the visual page `design/index.html`. What the code no longer has is removed only with the owner's yes | local-design-1, -2, -3 |
| `mock` | Draws the components with their variants, sizes and states as plain HTML and CSS in `design/`, from the app's code or new, and draws a screen, with its states, in `design/screens/<screen>/` as a draft that another session goes on with, both with no claude.ai (local-design-1, -5). In a product with no logo it proposes three, and saves the one the owner picks as SVG in its versions, with its clear space and minimum size; its icons come from a library or are drawn as a set of the product's own. An app's own logo is never redrawn. Before drawing a screen it asks about what contradicts a decision and about data with no source; it draws the states that apply, and stops on a value outside the tokens or a rule broken in what it adds. The owner's approval is saved beside the drawing, with a PNG of each approved state and a README to build from, and a later change in a shared sheet that alters an approved screen is reported | local-design-1, -5, mocks-1, mocks-3, mocks-4, mocks-8, mocks-12 |
| `import` | Brings the screens the owner chooses from a claude.ai Design canvas to `design/` as plain HTML, run from the account that owns the canvas, which it only reads. A script draws each one, saves it with no script and no remote address, and compares its picture with the canvas's; what cannot be cleaned stays out and is named, and a font of unknown licence is saved only with the owner's yes. Each screen enters as a draft: `mock` goes on with it and records its approval | local-design-4, -14 |
| `critique` | A fresh-context critic judges one screen, built or drawn: a built one from its code, `design.md` and, when the dev server answers, screenshots; a draft or an approved drawing of `design/screens/` from its files and pictures made of them; an old saved mock from its files and PNGs. It opens no claude.ai link: it sends the owner to `import`, unless that mock is saved in the repository. It changes no file | playstyle-31, -32, local-design-1 |
| `compare` | A fresh-context agent compares a finished screen with its approved drawing, in `design/screens/<screen>/` or in an old saved mock, from the code of both and, when the screen can be seen, screenshots, and lists what differs; a state not approved yet is left out; the owner says which differences are fixed and which are accepted, and an accepted one is a decision that is not reported again; it changes no code | mocks-2 |
| `audit` | Runs the static, rendered and critic rules on an app or a route and reports Floor first, with waived findings apart; it changes no file | playstyle-31, -33, -34 |
| Gate | A `Stop` hook checks the files Edit and Write changed in the turn: the static Floor and unwaived Reflex findings that the change added block, compared with the copy of the file kept before the edit; older ones are counted and do not block, and Finish never does; it warns without blocking when it cannot run; for a Tailwind app it says what was not checked in its classes | playstyle-21, -22, -25, tailwind-checker-2 |
| Rendered gate | For a web app, renders the routes of `## Screen modes` from a dev server already running, and falls back to static checks when it does not answer. Expo apps get static checks only unless they build for web; the USB phone is never used | playstyle-7, -24, -27 |
| Redesign guard | Compares the links, fields, handlers and headings of a file before its first edit with the file now, and blocks on a drop unless waived | playstyle-29, -30 |

Reflex findings and wanted drops are waived by rows of `docs/playbook/design-waivers.md`, per rule and file or route (playstyle-23, -28, -30).

## Rules

The rules are playstyle's own, written for apps, with ideas from Impeccable, Taste Skill, Hallmark, unslop-ui and Claude's artifact types; `CREDITS.md` names each source and no code is copied (playstyle-8). They are data in one `rules.json` with its own schema validator: the 40 of the first version (15 Floor, 16 Reflex, 9 Finish), and 16 that run only on a page whose mode is `Landing` (2 Floor, 10 Reflex, 4 Finish): 11 measured in the browser and five judged by the critic (local-design-15). A graphic piece, such as a post or a poster, has the mode `Piece`: 17 of the 40 do not apply to it, five of the landing's do, and it has rules of its own (local-design-19). A Floor rule is never checked by the critic alone (playstyle-14, -15).

Eight static rules also read Tailwind classes, v3, v4 and NativeWind: colour, type, text size, spacing, off scale, viewport height, focus and layout transitions. A colour of Tailwind's own palette breaks `floor/token-color` unless the project's theme defines it (tailwind-checker-3). The rules that do not read classes are named in the run's notes, and the Floor and Reflex ones also in the gate's message, so a clean result never hides what was not checked (tailwind-checker-4, audit-2026-12-22-3).

## Out of scope

Dealing palettes, fonts or layouts at random, image generation, photo libraries, and Figma (playstyle-13); checks on the USB phone in the gate (playstyle-7), while `compare` may look at a screen on it with the owner's permission (mocks-2); polish for projects without playbook (playstyle-3); screens behind a login in the rendered gate (playstyle-24); comparing a screen with its mock in the gate or by pixels (mocks-2).

The known limits are in the specs of [playstyle](works/playstyle/spec.md#known-limits-of-the-built-units), [tailwind-checker](works/tailwind-checker/spec.md#known-limits-of-the-built-units) and [mocks](works/mocks/spec.md#known-limits-of-the-built-units).
