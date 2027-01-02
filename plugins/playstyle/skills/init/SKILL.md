---
name: init
description: Write or complete the design of a product in playbook's docs/playbook/design.md - product and audience, identity (logo, icons, images), foundations (type, colours with their contrast, spacing, layout, shape, layers, motion), components with their states, patterns, content, accessibility, and screens with a mode (Operate, Read or Landing) for each kind. It drafts from the code and the wiki, asks only the real choices and leaves the rest Open. It also writes the decided values that no code holds yet as design/tokens.json and tokens.css, for the drawings. Use this whenever the user wants to set up, start, define, document or complete the design of an app, its design system, brand or style guide, mentions the audience, colours, components or screen modes of a product, or runs playstyle for the first time on a project, even if they do not say "init". Never rewrites what design.md already says.
---

# init

Write the product's design in `docs/playbook/design.md`. It is the only design context: there is no `DESIGN.md` or `PRODUCT.md`. Where the file exists, extend it and keep every line already there, because the owner decided those lines and later skills and the gate read them.

The file is in English, whatever the owner's language. In a monorepo, cover every app.

**Read `${CLAUDE_PLUGIN_ROOT}/skills/init/references/sections.md` before step 4.** It gives the headings and their order, the parts of each section, what to read to draft them, what counts as a real choice and the shape of the tables.

## Steps

1. **Require playbook.** If `docs/playbook/` is missing, stop and tell the owner that playbook's `define` or `audit` sets it up first. Do not create it.

2. **Read.** `docs/playbook/design.md` if it exists, `docs/playbook/README.md`, `docs/playbook/product.md` if it exists, every `docs/playbook/works/*/decisions.md`, the sketches and mocks the owner accepted (`docs/playbook/works/*/mocks/` and any that `design.md` names), and the app's screens, routes, theme and shared components. When an accepted prototype lives only on a claude.ai canvas and `docs/playbook/design.md` already exists, as `import` needs, say so before drafting and recommend `import` first, since what you propose may contradict it. Name in the report an accepted design you could not open, such as one on a claude.ai canvas: what you write may contradict it.

3. **Back up.** Copy `docs/playbook/design.md` to a temp file (skip when it does not exist yet). Step 7 compares against this copy.

4. **List what is missing**, part by part and not by heading. The `Design place:` line counts too: without it, or with neither of its two values, something is missing (`${CLAUDE_PLUGIN_ROOT}/skills/init/references/place.md`). A section that exists under its name or an evident equivalent (`Typography` for `Type`) may still lack parts. When nothing is missing and no `Open:` line can now be answered from the code or the wiki, go to step 8, which checks the values, and say that `design.md` had nothing to add: a second run adds nothing.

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
   - When the place is missing, it is the first question, asked and written as `${CLAUDE_PLUGIN_ROOT}/skills/init/references/place.md` says: its line goes right below the title, not at the end of a section, with no row in `decisions.md` and no `Open:` line. A line it replaces because it held neither value is also allowed in step 7, and with `claude` tell the owner what that file says is not built.
   - Since they can stop, ask first what most of the drawing rests on: colours, type, spacing and shape, then personality and principles, components, logo and icons, and last content, images, motion and the rest.
   - Ask with `AskUserQuestion`, one question at a time, in the owner's language, the recommended option first. One question covers a coherent set (a whole type scale, a palette by role), never one value each, and shows the full draft of the set in the question, so the owner decides on what will be written.
   - Nobody judges a palette or a typeface by its codes and names. Before asking for the colours or the type, draw a sample with the options in a plain HTML file outside the repository, on something of the product and not on squares, turn it into a picture with `node "${CLAUDE_PLUGIN_ROOT}/scripts/render-file.js" --size 1280x800 --out <picture.png> <sample.html>`, look at it, and give its full path in the question. A family that is not installed shows as another one: load its file from beside the sample, or say so.
   - Do not ask what a `decisions.md` already answers: use it and cite its id.
   - Record each answer as a row in the open work's `decisions.md` (`| ID | Date | Decision | Who decided | Their words |`) and cite the id in `design.md`. Who decided is `Owner`, their words are verbatim, the label when they picked an option, and the Decision says what that option meant. When the answer settles only part of an `Open:` line, a narrower one stays.

   Then write. In an existing file:
   - No existing line is changed, reworded, moved or removed.
   - A part that a section lacks is added at the end of that section, before the next `## ` heading (for a table that exists, new rows after its last row; what a component lacks, at the end of its own `###` block).
   - A section that is missing goes at the end of the file, in the order of sections.md.
   - Two exceptions, once the owner, the code or the wiki gives the answer: a line that is only an `Open: ...` (a list marker before it is fine) is replaced with the answer, since keeping it would leave the file saying both that it is open and what it is; and a table cell that holds only `-` is filled, with the rest of its row as it was.
   - An older line that an answer, a decision or a fact of the code now makes false stays as it is while you write. Once everything is written, show the owner those lines in one question, each with its present words and the ones that would take their place, and change only what they accept: left alone, the file says two things.

   Give each `Open:` line words that tell it apart from the others, such as `Open: minimum size of the logo`, so the check below can follow them.

7. **Verify.** For a new file there is no copy: only read it through, as the end of this step says. Otherwise run `node "${CLAUDE_PLUGIN_ROOT}/scripts/keeps-lines.js" <temp copy> docs/playbook/design.md`. Exit 0 means every earlier line is intact. On exit 1 it prints the lines that went missing. The only ones allowed there are the `Open:` lines and the rows with a `-` that you replaced on purpose in step 6, and the false lines whose change the owner accepted, exactly those. The script says nothing about what was added, so read the new file once from top to bottom for a part that sections.md asks for and is still missing (go through each component's list, where one bullet is easily left out), a part in the wrong section, a value stated twice with two numbers, and an `Open:` line that something else in the file answers. Put any other line back where it was, then run it again until the list holds nothing else.

8. **Write the values that no code holds.** Screens are drawn with `docs/playbook/design/tokens.css`, so a value that is only in `design.md` reaches no drawing. While no app holds a value, `design.md` decides it and this step writes it; once one does, the code decides it and `sync` writes it. Look at which case it is, passing the folder of each app and of the shared packages they take values from, or the repository root while no app folder exists, even if a spec already names one:

   ```text
   node "${CLAUDE_PLUGIN_ROOT}/scripts/read-tokens.js" <app folder>...
   ```

   - **`design.md` decides no colour, type, spacing, radius or shadow yet:** there is nothing to write.
   - **No value read, but `skipped` names** a colour, a type, a spacing, a radius or a shadow value: the code holds values that the reader cannot read. Write nothing and name them in the report.
   - **`docs/playbook/design/tokens.json` exists** with a `meta.source` other than `design`: it came from the code. Add with `Edit` only the tokens that `design.md` decides and that neither that file nor the code has, in the shape of `${CLAUDE_PLUGIN_ROOT}/skills/init/references/tokens.md`, and list them in `meta.unbuilt`, as it says. Change no value that is there: `sync` does. With nothing to add, write nothing.
   - **The code holds every token that `design.md` decides,** and no `tokens.json` exists: write nothing. `sync` writes it.
   - **Otherwise,** also when the code holds some of the values and not the rest, write `docs/playbook/design/tokens.json` from the tables of `design.md`, as `${CLAUDE_PLUGIN_ROOT}/skills/init/references/tokens.md` says (read it first). When the file is already there, `design.md` is right: change in the JSON only the values that differ from it, where `white` and `#ffffff` do not. Then:

   ```text
   node "${CLAUDE_PLUGIN_ROOT}/scripts/tokens-css.js" docs/playbook/design/tokens.json
   ```

   It writes `tokens.css` beside the JSON. `skipped` has to end empty, since a value listed there is missing from every drawing. When only the way it is written is wrong, such as a colour given by its name, correct it in the JSON and run it again. When the value itself would change, ask the owner. Never edit the CSS by hand.

   Last, read each row of the tables beside the JSON: the script cannot see a value that was copied wrong or left out. When the code holds some of the values, tell the owner to run `sync` next: it puts the code's own over these and records the rest as decided and not built.

   When `design.md` already had its colours before this run, the owner may have changed one by hand and left old what the file says around it. On every such run, not only when the JSON changed, measure all the pairs of the Contrast column in one call and look for rows said to be the same as another. Those lines are not changed, as in step 6. Name in the report each ratio that is not true, with the true one, each pair that misses, and each row that says it equals another and does not, and offer to correct them: the owner's yes is what lets those lines change.

9. **Point the wiki to it.** A next session starts at `docs/playbook/README.md`. When that file still gives defining the design as the next step, say there what comes now, and when its table of pages lacks `design.md`, add its row. Change nothing else in it.

10. **Report** the sections and parts added, the decisions recorded, the `Open:` lines replaced, what stays `Open`, the pairs that miss their contrast, each contradiction between `design.md` and the code, and whether the values of step 8 were written or why not, with what that step and `tokens.md` say to name.
