---
name: init
description: Write or complete the design of a product in playbook's docs/playbook/design.md - product and audience, identity (logo, icons, images), foundations (type, colours with their contrast, spacing, layout, shape, layers, motion), components with their states, patterns, content, accessibility, and screens with a mode (Operate or Read) for each kind. It drafts from the code and the wiki, asks only the real choices and leaves the rest Open. Use this whenever the user wants to set up, start, define, document or complete the design of an app, its design system, brand or style guide, mentions the audience, colours, components or screen modes of a product, or runs playstyle for the first time on a project, even if they do not say "init". Never rewrites what design.md already says.
---

# init

Write the product's design in `docs/playbook/design.md`. It is the only design context: there is no `DESIGN.md` or `PRODUCT.md`. Where the file exists, extend it and keep every line already there, because the owner decided those lines and later skills and the gate read them.

The file is in English, whatever the owner's language. In a monorepo, cover every app.

**Read `${CLAUDE_PLUGIN_ROOT}/skills/init/references/sections.md` before step 4.** It gives the headings and their order, the parts of each section, what to read to draft them, what counts as a real choice and the shape of the tables.

## Steps

1. **Require playbook.** If `docs/playbook/` is missing, stop and tell the owner that playbook's `define` or `audit` sets it up first. Do not create it.

2. **Read.** `docs/playbook/design.md` if it exists, `docs/playbook/README.md`, `docs/playbook/product.md` if it exists, every `docs/playbook/works/*/decisions.md`, the sketches and mocks the owner accepted (`docs/playbook/works/*/mocks/` and any that `design.md` names), and the app's screens, routes, theme and shared components. Name in the report an accepted design you could not open, such as one on a claude.ai canvas: what you write may contradict it.

3. **Back up.** Copy `docs/playbook/design.md` to a temp file (skip when it does not exist yet). Step 7 compares against this copy.

4. **List what is missing**, part by part and not by heading. A section that exists under its name or an evident equivalent (`Typography` for `Type`) may still lack parts. When nothing is missing and no `Open:` line can now be answered from the code or the wiki, say so and stop: a second run adds nothing.

   An `Open:` part is asked again only when the owner asks for it, or when the code or the wiki now answers it.

5. **Draft everything first.** Each missing part ends in one of these ways:
   - **A fact** the code or the wiki shows: write it with its source (a path or a decision id). No question.
   - **A consequence** of something already decided, or of playstyle's rules in `${CLAUDE_PLUGIN_ROOT}/rules/rules.json` (contrast, tap targets, focus, reduced motion, minimum text size): write it, naming what it follows from. No question.
   - **A real choice**, where two answers are reasonable and it changes what gets drawn: ask it.
   - **Nobody decided** it, and it is not asked or was not answered: `Open: <what is missing>`. An invented value would later be drawn and built as if the owner had chosen it. The same holds for a reason: when no source gives the why of a fact, the why is `Open`, never made up.

   A section that does not apply to the product is one line, `Does not apply: <why>`.

   For colours, measure each pair before writing or proposing it, and report as sections.md says:

   ```text
   node "${CLAUDE_PLUGIN_ROOT}/scripts/contrast.js" <foreground> <background> [<foreground> <background> ...]
   ```

   Values loose in the code are not a scale. When sizes, gaps or corners are written one by one, with no tokens and no pattern, that set is a real choice: propose a scale close to what is there, and say in the question what would change.

   When the code differs from a line of `design.md`, first see whether a decision settles it:
   - **Decided and not built yet:** the code is behind, not in conflict. Write what was decided, followed by `not built yet`.
   - **A contradiction**, with nothing that says which is right: do not write over the line and do not pick. Name both, with the path, in the report. Where a new table or list would have to state one of the two, leave that item out and write an `Open:` line with both values. An answer of the owner that covers it settles it: write the answer.

6. **Ask and write.**
   - Start by telling the owner roughly how many questions there are, and that they can stop at any point: what is left is written `Open`.
   - Since they can stop, ask first what most of the drawing rests on: colours, type, spacing and shape, then personality and principles, components, logo and icons, and last content, images, motion and the rest.
   - Ask with `AskUserQuestion`, one question at a time, in the owner's language, the recommended option first. One question covers a coherent set (a whole type scale, a palette by role), never one value each, and shows the full draft of the set in the question, so the owner decides on what will be written.
   - Do not ask what a `decisions.md` already answers: use it and cite its id.
   - Record each answer as a row in the open work's `decisions.md` (`| ID | Date | Decision | Who decided | Their words |`), with the owner's words verbatim, and cite the id in `design.md`.

   Then write. In an existing file:
   - No existing line is changed, reworded, moved or removed.
   - A part that a section lacks is added at the end of that section, before the next `## ` heading (for a table that exists, new rows after its last row).
   - A section that is missing goes at the end of the file, in the order of sections.md.
   - Two exceptions, once the owner, the code or the wiki gives the answer: a line that is only an `Open: ...` (a list marker before it is fine) is replaced with the answer, since keeping it would leave the file saying both that it is open and what it is; and a table cell that holds only `-` is filled, with the rest of its row as it was.

   Give each `Open:` line words that tell it apart from the others, such as `Open: minimum size of the logo`, so the check below can follow them.

7. **Verify.** Run `node "${CLAUDE_PLUGIN_ROOT}/scripts/keeps-lines.js" <temp copy> docs/playbook/design.md`. Exit 0 means every earlier line is intact. On exit 1 it prints the lines that went missing. The only ones allowed there are the `Open:` lines and the rows with a `-` that you replaced on purpose in step 6, exactly those. The script says nothing about what was added, so read the new file once from top to bottom for a part in the wrong section, a value stated twice with two numbers, and an `Open:` line that something else in the file answers. Put any other line back where it was, then run it again until the list holds nothing else.

8. **Report** the sections and parts added, the decisions recorded, the `Open:` lines replaced, what stays `Open`, the pairs that miss their contrast, and each contradiction between `design.md` and the code.
