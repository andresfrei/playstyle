---
name: init
description: Write or extend the design context of an app in playbook's docs/playbook/design.md - type, colours, layout (each with its reason), the audience, and a screen mode (Operate or Read) for each kind of screen. Use this whenever the user wants to set up, start, define or complete the design of an app or its design system, mentions the audience or the screen modes of a product, or runs playstyle for the first time on a project, even if they do not say "init". Never rewrites what design.md already says.
---

# init

Write the product's design context in `docs/playbook/design.md`. It is the only design context: there is no `DESIGN.md` or `PRODUCT.md`. Where the file exists, extend it and keep every line already there, because the owner decided those lines and later skills (sync, audit, the gate) read them.

## Steps

1. **Require playbook.** If `docs/playbook/` is missing, stop and tell the owner that playbook's `define` or `audit` sets it up first. Do not create it.

2. **Read.** Read `docs/playbook/design.md` if it exists, `docs/playbook/README.md`, and `docs/playbook/product.md` if it exists. Then read the app's screens and routes to infer its kinds of screen: Expo `app/` routes, React Router routes, `pages/` or `routes/` folders, a panel's sidebar entries. In a monorepo, cover every app.

3. **Back up.** Copy `docs/playbook/design.md` to a temp file (skip when it does not exist yet). Step 6 compares against this copy.

4. **List what is missing.** Check `design.md` for each of these sections: `## Type`, `## Colours`, `## Layout`, `## Audience`, `## Screen modes`. A section that exists, under that name or an evident equivalent, is complete: do not ask about it and do not touch it. If nothing is missing, say so and stop; running init twice adds nothing.

5. **Ask, one missing piece at a time.** For each missing piece, draft a proposal from what the code and the wiki show, then ask the owner with `AskUserQuestion`, one question at a time, in the owner's language, with the recommended option first. The owner decides; never invent. What the owner does not answer is written as `Open`. Record each answer as a row in the open work's `decisions.md` (`| ID | Date | Decision | Who decided | Their words |`), with the owner's words verbatim, and cite the ID in `design.md`. What to propose for each piece:
   - **Type**: the fonts and weights in use, for titles and for text, each with its reason.
   - **Colours**: a table `| Role | Colour | Why |` from the theme or CSS tokens, each with its reason. Say whether a dark theme exists.
   - **Layout**: how the main screens are arranged on a phone and on a wide screen, each with its reason.
   - **Audience**: who uses the app, in what situation, on which device. Ask about each app separately when they differ.
   - **Screen modes**: one mode for each kind of screen. Operate is for dashboards, forms and inboxes: dense, scannable, action first. Read is for content: generous measure and spacing. Propose a mode for each route you found and let the owner correct them.

6. **Write.** Append the missing sections to the end of `design.md` in this order: `## Type`, `## Colours`, `## Layout`, `## Audience`, `## Screen modes`. Write in English, whatever the owner's language. Never rewrite, reword or reorder a line that is already there. `## Screen modes` is a table:

   ```markdown
   ## Screen modes

   | Screen | Mode | Why |
   |--------|------|-----|
   | Inbox | Operate | The operator scans many reports and acts on each |
   | Recycling guide | Read | Long text the neighbour reads once, so wide spacing |
   ```

   Create the file with a `# Design` title when it does not exist.

7. **Verify.** Run `node "${CLAUDE_PLUGIN_ROOT}/scripts/keeps-lines.js" <temp copy> docs/playbook/design.md`. Exit 0 means every earlier line is intact. On exit 1 it prints the lines that went missing: put each back where it was, then run it again until it passes.

8. **Report** the sections added, the decisions recorded and what stays `Open`.
