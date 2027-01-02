# The approval of a screen

The approval of a drawing in `docs/playbook/design/screens/<screen>/`, in `docs/playbook/design/pages/<page>/` for a landing, where `landing.md` says what differs, or in `docs/playbook/design/pieces/<piece>/` for a graphic piece, where `piece.md` does, is saved beside it: `Status: Approved`, a picture of each approved state and a README from which another agent builds the screen. A session that knows only the repository can do all of this. `<plugin>`, `<scratch>` and the step numbers are those of `SKILL.md`.

## 1. Find what is approved

It is the drawing this session made, or the folder whose README has the title and the route that the owner's words mean, in `design/screens/*/`, `design/pages/*/` or `design/pieces/*/`. Ask which when it is not clear. Read its README whole.

- **`Status: Approved` already:** see whether its pictures still show it, as "When a shared sheet changes an approved screen" says. When they do, say so with the decision's id and stop. When the screen now looks different, or the owner means states marked "not approved", this is a new approval.
- **A cut approval:** a row of a `decisions.md` approves this folder, is not replaced, and its id is neither in `Status` nor in `Approved before:`. Once the owner has confirmed the pictures, go on with that row and write no other.

## 2. Check it before asking

The owner is asked once, about the final drawing. Unless this session checked these files and nothing changed since, run the checks of step 8 of `SKILL.md` on every file of the screen, with the copy of step 5 (take it now when this run has none), and correct what stops there. The owner may have edited a file by hand: a value of theirs is not changed in silence, it is one of the questions of 3.

Render every state at its `playstyle:size`, in each theme that step 8 says, and look at each. These are the pictures that will be saved.

```text
node "<plugin>/scripts/render-file.js" --size <W>x<H> --theme <theme> --out <scratch>/<state>-<theme>.png docs/playbook/design/screens/<screen>/<state>.html
```

**A Floor finding that comes from a shared sheet,** such as text that a new value of the code left below the contrast minimum, cannot be corrected in this screen. Put it first in the question of 4, with the numbers and where it is corrected, and there recommend to correct it before approving. When the owner approves all the same, it goes as one more line under "How to build from it".

An error leaves no picture: correct what it names. If this machine can make none, stop: nothing is approved.

## 3. Settle what it promises

What is approved gets built as drawn. When this session settled it in step 7 of `SKILL.md`, use those answers. In another session, check what the README holds and do not redo it. Look for a value, an action or a text that states a fact ("No bookings yet."), drawn with no row in the source table; a row with no source; what is under "Still open"; a state marked "next"; `Reached from: to define`; and a decision recorded after the drawing that contradicts it.

Ask about each with `AskUserQuestion`, in the owner's language, one question at a time, contradictions first. For a contradiction or a missing source, the options are:

- correct the drawing (recommended: who builds the screen and who compares it both look at the picture);
- save it as drawn, with the part listed as not to be built;
- change the decision, or keep the value as work to define.

For a state marked "next": draw it before approving (recommended), or approve without it. For something under "Still open", or `Reached from: to define`: define it now, or keep it as work to define, which is recommended when the drawing holds with any answer.

Write each answer down when it is given, as step 9 of `SKILL.md` says. What is left to define, or corrected to what was already decided, gets no row: the README holds it. An answer that changes the drawing goes through steps 7 and 8 of `SKILL.md`, and back to 2. When the text corrected came from the drawing of a component, name that drawing in the report, since the next screen would copy it.

## 4. Ask for the approval

Only the owner approves, having seen the drawing. Silence, or "looks good" about one part, is not approval of all of it.

Ask with `AskUserQuestion`: approve (recommended, once 2 and 3 are clean), or change something. The owner may see only the dialog, so the links go in the chat just before, as step 10 of `SKILL.md` says, and the question holds them too, of the page and of each state's file, what the README lists under "Assumed" that no picture shows, and what would be saved as not to be built. When their message already approved, ask only if something changed since they looked or is assumed and they were never told, naming only that; a session that did not draw the screen cannot know what they were told, so it names those assumptions. To look later, stop: a later "I approve <screen>" picks up here.

**Only a part approved.** Only the approved states get a picture. The others stay in the folder, with "not approved" in the Picture column and their rows and notes in the README as they were: they are not turned down, only not to be built until the owner approves them, and a later session goes on from them. When the owner leaves out an action and not a state, every state that shows it is left out whole. Say in the question which states that leaves out.

**On a screen approved before,** the question names only the states that are new or look different from their picture.

After the last answer, render again into `<scratch>/again/` and `cmp` with the pictures of 2. When they differ, a file changed while the owner was answering: go back to 2.

## 5. Record the approval

One row, as step 9 of `SKILL.md` says, naming the screen, the states and the folder, with the owner's words verbatim. It goes in the work that holds this screen's decisions, else in the one in "Open work"; ask when it is not clear. An answer of 3 that keeps an earlier decision gets no row of its own: this row cites it, "<id> stands".

With a part approved, the row says "not approved yet" of the rest, never that it is not built: that would be a decision nobody took.

When the screen had an earlier approval (the id in `Status` or in `Approved before:`, or a mock of the same screen in `works/*/mocks/`, whose folder stays as it is), this row names every state now approved and says "Replaces <id>", and that one gets "Replaced by <id>". Read the earlier row first: one that decides something else too, or a mock of a whole page of which this drawing is only a piece, still holds and is not replaced.

## 6. Save the pictures

`cp` the pictures that were looked at from `<scratch>` into the folder, as `<state>-<theme>.png`. A web screen saves only its `playstyle:size`: its file shows the other widths. On a new approval, remove the PNGs that this one does not have; git keeps them.

## 7. Bring README.md to its approved form

Change the draft's README only where needed; an `Imported from:` line stays. Write `Status` last, so a cut session never leaves an approval with nothing behind it, and as plain text: the page prints it. `Approved before:` goes. What was under "Still open" moves to the two "Drawn, but" lines, and what is about no part of the drawing goes as one more line under "How to build from it".

```markdown
# <Screen title>

Status: Approved (<decision id>)

Approved by [<decision id>](../../../works/<work>/decisions.md) on <date>.

- Job: <what a person does here>
- Route: <route, or none> - Mode: <Operate, Read or Landing> - Device: <device and size> - Scheme: <light, dark or both>
- Reached from: <each screen and the link or button in it that opens this one, or "to define">

Drawn, but not to be built: <each part, what is built in its place, and the id of the decision that says so, or none>

Drawn, but still to define, so ask before building it: <each part, or none>

## States

| State | File | Size | Picture |
|-------|------|------|---------|
| <state> | `<state>.html` | <W>x<H> | `<state>-light.png` |

## Where each value and action comes from

| Value or action | Source | Note |
|-----------------|--------|------|

## Asked for and not drawn

<each part of the request left out, and the id of the decision that says so, or none>

## States not drawn

<the states that apply and have no file, and why not, or none>

## Assumed

## Values outside the tokens

<grouped by value: those of this screen and of the components it uses, and what the check could not read, or none>

## How to build from it

- The pictures are what was approved. Each HTML opens in a browser and holds the structure, the copy and the other widths.
- The HTML links the shared sheets, which may have changed since. Then the sheets hold the present values and the picture the approved arrangement.
- The code uses the app's tokens and components, not the drawing's classes.
- Sample data is only sample.
- A font family with no file in `design/fonts/` shows in the pictures as another typeface.
```

What is drawn, decided and not built yet, such as a new radius of a button, is no exception: it stays in the source table with the Note "decided, to be built". A Note can also say "not to be built", with the decision's id. Where the repository is not enough to fill a line, say so in it.

## 8. Close

```text
node "<plugin>/scripts/design-page.js"
```

Report its `warnings`. Verify that every file and picture the README names exists, that the link to the decision resolves from the folder, and that `git status` shows nothing new from the approval beyond the folder, `index.html`, `decisions.md` and what the line below adds.

**The line for CLAUDE.md.** The agent that builds sees only its brief, so the brief has to name the drawing. When neither the project's `CLAUDE.md` nor `.claude/rules/` says so yet, and no decision turned it down, offer with `AskUserQuestion` to add this line, shown in the question, and say why:

```text
- A brief for a screen or a landing page with an approved drawing in `docs/playbook/design/screens/` or `docs/playbook/design/pages/` names that folder, and it is done only after `/playstyle:compare`.
```

A project that has this line for fewer places, such as only `docs/playbook/works/*/mocks/` or only `design/screens/`, is offered, on one yes, a single line that names them all in its stead. On a yes, write it in `CLAUDE.md`, creating it when missing; on a no, record a decision.

**Report,** briefly, in the owner's language: the folder, the decision's id, the states not approved or not drawn, and what is left to define. Do not commit unless the project's own instructions say so; with nothing committed, say that another account does not see the approval until it is. A unit or a page of the wiki that waits for this approval is named and left to the owner: the screen may be only a part of it.

## When a shared sheet changes an approved screen

Every screen links `tokens.css` and `components.css`, so a change there reaches approved ones.

**Which screens:** those whose README says `Status: Approved` and whose HTML uses the class whose block changed; for a changed value, all of them. The landing pages in `design/pages/` count too: for each, compare each picture that its README lists, rendered at the Size of its row, so `screens/<screen>` below is `pages/<page>`. So do the graphic pieces in `design/pieces/`, which link `tokens.css` alone, so only a changed value reaches them: for each, render its approved formats with `render-piece.js`, as `piece.md` says, and compare each `<format>.png`, as below; the PDF is not compared byte by byte.

**Compare.** Render each approved state now, at the size of its `playstyle:size` and in the theme of its picture:

```text
node "<plugin>/scripts/render-file.js" --size <W>x<H> --theme <theme> --out <scratch>/<screen>/<state>-<theme>.png docs/playbook/design/screens/<screen>/<state>.html
```

- With a copy of `design/` that this run took before changing anything, render the same state from the copy too and `cmp` the two. One machine makes both, so different bytes mean that this run changed the look.
- With no copy (a later session), `cmp` with the saved PNG. Equal bytes mean the same look. Different ones can also come from another machine's fonts, so look at both pictures.

**Say in the report,** for each screen that looks different: first whether something is now cut, overlaps or stops being readable, then what changed and in which states, and that its `Status` and its pictures stay as the record of what was approved. Write nothing in the screen's folder. Only the owner approves the new look: "I approve <screen>" starts this file at 1.
