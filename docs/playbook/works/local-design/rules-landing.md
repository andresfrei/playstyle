# Rules for landing pages

Status: Decided (local-design-15).

A landing page is a public page that a stranger reads once, to decide whether to do one thing. The 40 rules of [playstyle](../playstyle/rules.md) were written for apps. This page says which of them hold for a landing, what changes, and the 16 rules to add.

Sources, read on 2026-12-29:

- Hallmark: https://github.com/Nutlope/hallmark/blob/main/skills/hallmark/references/gates.md
- Impeccable: https://impeccable.style/slop (titles only, it gives no thresholds)
- Taste Skill: https://raw.githubusercontent.com/Leonxlnx/taste-skill/HEAD/skills/taste-skill/SKILL.md
- unslop-ui: https://github.com/una/unslop-ui (local-design-10)
- Claude's artifact design rules: the claude-artifacts `guide` topics `design` and `editorial` ("Artifacts" below)
- WCAG 2.2.2, level A: https://www.w3.org/WAI/WCAG22/Understanding/pause-stop-hide.html

The thresholds marked "measured" were compared with four published landings of the owner on the same day: huellitasid.app, neuralmind.lat, playbook.neuralmind.lat and coopera.ar.

## When they apply

`Landing` becomes a third mode, beside Operate and Read, in `## Screen modes` of `design.md`, and in a drawing of `design/pages/<page>/`. A landing gets the rules of a Read screen and the ones below. A page whose row says `Read`, as the landings of the owner's projects do today, changes nothing until the owner changes that word.

## The 40 rules on a landing

All of them hold. Two need a note:

- `reflex/line-length` asks for 45 to 75 characters a line. At phone width the minimum cannot be met: at 390 px the four landings gave 85 findings, all of them lines of 28 to 44 characters and none too long. On every Read screen, landings included, only the maximum counts at phone width.
- `reflex/screen-states` applies only to the parts that load data or send a form.

What the present rules already cover is not repeated below: content hidden until the scroll reveals it (`floor/visible-at-rest`, found today in huellitasid.app and coopera.ar), labels above headings, tracked capitals, glows, gradient text, emoji as icons, buzzwords, and success messages with no request behind them.

## Floor (2)

| Id | Requires | Check | Sources |
|----|----------|-------|---------|
| floor/moving-content | Text, pictures or video that move by themselves for more than 5 seconds have a visible control to pause them, and nothing plays sound by itself | rendered | WCAG 2.2.2; Hallmark 18, 28a |
| floor/live-links | Every link leads somewhere: no empty `href` or `#`, and an address inside the page names a part that exists | rendered | Playstyle's own |

WCAG makes no exception for movement that is only decoration. This rule covers what carries content, since a Floor rule can never be waived; decoration still needs its reduced-motion fallback (`floor/reduced-motion`).

Measured when they were built: `floor/live-links` reports nothing on the four landings. `floor/moving-content` reports one thing, the sample document that floats without end in the first section of coopera.ar, at 820 and 1440 px.

## Reflex (10)

| Id | Requires | Check | Sources |
|----|----------|-------|---------|
| reflex/first-screen | The main heading and the main action are seen whole without scrolling, at 390 x 844 and at 1280 x 800 | rendered | Hallmark 44b; Taste "Public opening" |
| reflex/short-opening | The first section holds one heading, at most two actions and at most 60 words, pictures of the product not counted | rendered | Hallmark 58; Taste "Public opening" |
| reflex/no-card-trio | No row of three or more equal tiles, each with an icon over a heading and a text | rendered | Hallmark 3; Impeccable icon-tile-stack, identical-card-grids; Taste "Finish" |
| reflex/no-false-steps | 01, 02, 03 only beside real steps, done in that order | rendered | unslop-ui 11; Impeccable numbered-section-labels; Artifacts |
| reflex/no-pattern-ground | No grid of lines or dots behind the page or its first section | rendered | unslop-ui 10 |
| reflex/clear-offer | From the first screen alone a stranger can say what it is, for whom, and what to do next, in plain words | critic | Taste "Public opening"; unslop-ui 15, 16 |
| reflex/one-ask | The page asks for one main thing, with the same words each time it appears; every other action is quieter | critic | unslop-ui 25; Hallmark 19 |
| reflex/own-shape | Each section answers a question this visitor has before deciding, and the page would not serve another product by changing its texts | critic | Hallmark 8; Artifacts ("specific to this subject") |
| reflex/sourced-proof | Every figure, price, date, testimonial, customer and logo has a source the project can point to | critic | Hallmark 46a; unslop-ui 20; Taste "Finish"; Artifacts |
| reflex/real-picture | The product is shown as it is, by a capture or its approved drawing; no invented picture stands in for a photo of the product, a person or a place: a marked empty space waits for the owner's | critic | unslop-ui 8; Hallmark 80, 84 |

- `reflex/first-screen`, measured: all four pass on the phone. At 1280 x 800, huellitasid.app passes, neuralmind.lat touches the edge, and on playbook.neuralmind.lat and coopera.ar the action ends 31 to 56 px below it.
- `reflex/short-opening`, measured: 46, 49, 51 and 56 words, with two actions each.
- `reflex/no-false-steps` would report the numbered sections of the two NeuralMind landings, which are a decision of that project. A Reflex rule is waived with a reason, so they stay. When it was built it also reported the sections 01 to 05 of huellitasid.app.
- `reflex/sourced-proof` cannot be a Floor rule, since only the critic can judge it (playstyle-14). `mock` stops before that: a proof with no source is asked to the owner and is not drawn, as it already does with the data of a screen.
- `reflex/no-pattern-ground`, measured when it was built: none of the four has one. coopera.ar draws a faint hatch, lines in one direction behind its first section; a grid takes two directions, so it is not reported.
- `reflex/no-card-trio`, measured when it was built: none of the four has one.

## Finish (4)

| Id | Requires | Check | Sources |
|----|----------|-------|---------|
| finish/label-on-one-line | The text of a button and of a link of the main navigation does not wrap | rendered | Hallmark 49a |
| finish/page-identity | The page has its language, a title, a description and a picture for when its link is shared | rendered | Hallmark F23 |
| finish/same-on-phone | What the desktop says the phone says too: at most 40 words are missing, menus and pictures of the product not counted | rendered | Hallmark F25 |
| finish/steady-pictures | Pictures keep their place while they load, and the ones of the first screen do not load late | rendered | unslop-ui 46; Hallmark 28a |

- `finish/label-on-one-line`, measured when it was built: a button of coopera.ar wraps at 390 and 1440 px, and two labels of playbook.neuralmind.lat at 820.
- `finish/page-identity`, `finish/steady-pictures` and `finish/same-on-phone`, measured when they were built: nothing on the four.

In a drawing, `<title>` names the state, so the texts of `finish/page-identity` are written in the `README.md` of the page and the rule runs on the built page.

## Left out on purpose

- A budget of 80 words for each screen (Hallmark 58): at 1440 x 900 the two NeuralMind landings reach 156 and 256, and explain a product that needs them.
- A minimum number of sections (Taste asks for eight), a fixed gap between sections and a minimum size of headings: they judge taste, and `design.md` decides them.
- Forbidden typefaces and palettes, as in playstyle-14.
- A form for a mailing list at the end (Hallmark 85) and the usual footer of columns (Hallmark 42): `reflex/one-ask` and `reflex/own-shape` cover the harm.
- The arrow after the words of a button (unslop-ui 9): it serves every screen, so it waits for the work after this one (local-design-10).

## How a landing is drawn

`mock` draws it in `design/pages/<page>/`, with the steps of a screen: a draft, its checks, and an approval with its pictures. What differs:

- Before drawing it settles, from the wiki or by asking: who arrives and from where, the one thing the page asks for, what makes that person doubt, and which proofs exist.
- It writes the texts first, in the voice of `design.md`, since a landing is judged by what it says.
- It is drawn at 390 and at 1280, and both are approved.
- A photo the project lacks is a marked space with what it has to show, and is listed in the `README.md`.
