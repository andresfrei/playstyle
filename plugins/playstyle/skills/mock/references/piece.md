# A graphic piece

One picture of a fixed size that is looked at and not used: a social post, a story, an ad, a poster, an invitation, the picture of a shared link. Follow the steps of `SKILL.md`: this says only what differs. `<plugin>`, `<scratch>` and the step numbers are those of `SKILL.md`.

## Where

`docs/playbook/design/pieces/<piece>/`. Wherever the steps say `design/screens/<screen>/`, or `screens/<screen>`, it is this folder, and where they say "state" it is "format".

- `<format>.html`, one for each format, named with its id in the table of step 8: `post.html`, `poster-a3.html`. A size out of the table gets a short kebab-case name of its own, such as `banner.html`.
- `piece.css`: what the formats share. There is no `screen.css`.
- `README.md`, and once approved the pictures of step 11.

A piece is not built in code: its approved files are what is published or printed.

**What does not apply** of the steps: states, devices, routes, `## Screen modes`, components (a piece links no `components.css` and draws no button), widths and tap targets.

## Step 2 and 3

The mode is Piece: ask only for the name, when neither the request nor the wiki says it. Step 3 looks in `design/pieces/*/README.md`, also by title.

## Step 4

Read `design.md` whole, the drawings in `design/pieces/`, what `design/assets/` holds, and every rule of `rules.json` that holds on a piece: those whose `modes` lists `piece`, and those with no `modes` whose `except` does not list it. Of `floor/token-type` only the families hold: a piece has sizes of its own.

## Step 7: settle

With the README open, one question at a time, from the wiki first, contradictions first:

- what it has to achieve;
- who sees it, and where;
- the one thing it asks for, and whether that can be done from where it is seen;
- its facts, each with its source;
- its formats. A format follows from where the piece is seen: an ad takes the size of the place where it runs; an invitation is a `post` when it is sent and a `hand-a5` when printed; the picture of a shared link is a `link`. For any other size, ask where it is seen and from how far.

What the request or the wiki implies, such as who sees it, is taken and named under "Assumed".

**Facts** are every figure, price, date, place, address, name, testimonial, customer and award, what the product is said to do, and what the piece tells people to do when it does not hold everywhere. Each has a source the project can point to: a file, a decision, a query, a public link, or the owner's answer saying where it comes from, which gets its row as step 9 says. An offer of the owner, such as a discount, has the owner's decision as its source. Ask about one with no source: leave it out (recommended), or give its source. It is never drawn "to define", nor as a sample, since a stranger reads it as true, and this holds also when the owner asks to put it anyway. An answer that names no source ("I read it somewhere", "put it, it looks good") is that case: do not ask again, say why it stays out, and write it under "Asked for and not drawn", with no row. A sourced fact that nobody asked for goes in only when the piece misleads without it, and is named under "Assumed".

What a decision gives and is not built yet has its source. Unless a decision says when the piece goes public, ask: it waits until that is built (recommended), it says that it is on its way, or it leaves it out. When it waits, "Still open" names what has to be built first. An answer about one format holds for the others that say the same.

- A date goes with its day, its time and its place. Check the weekday with `date -d <YYYY-MM-DD> +%A`, never from memory. A part that is missing, such as the time or the address, is asked, not left "to define" in the drawing.
- Who the piece comes from is clear: the logo of `design/assets/`, or with none the product's name as text.
- What it asks for is one thing: a place to go, an address short enough to type, or a code that another device can scan. A post, a story and a link are seen on the phone that would scan them, so they carry no code: when one was asked for, do not ask, give the address as text and say it in the report. For a code on paper, settle where the piece hangs and so from how far it is scanned: 0.3 m in the hand, more on a wall or behind a counter. No drawn button, since a picture cannot be pressed. The official badge of an app store is not one, and goes only when the app is published there.

## Step 6: the README

```markdown
# <Piece title>

Status: Draft

- Aim: <what it has to achieve>
- Audience: <who sees it, and where>
- Asks for: <the one thing, and how it is done from where the piece is seen>
- Idea: <the idea it starts from, why it belongs to this subject only, and what holds the weight>
- Mode: Piece - Theme: <theme>

## Formats

| Format | File | Size | Seen |
|--------|------|------|------|

## Where each fact comes from

| Fact | Source | Note |
|------|--------|------|

## Pictures to provide

| Place | What it has to show | Size |
|-------|---------------------|------|

## Published beside it

- Text: <the text that goes with it where it is published, or none>
- Description: <what it shows and says, for who cannot see it>

## Asked for and not drawn

## Assumed

## Still open
```

A row of "Formats" goes in once its file exists; its Seen is as in the table of step 8. `Idea:` says "to define" until step 8. "Pictures to provide" with no row says none. The two lines of "Published beside it" are in the product's language, one of each per format when the formats say or show different things. A poster has no text beside it.

## Step 8: draw

**The texts first.** After the README, write the texts in the HTML with no layout, or under "Assumed" while there is no file, so a cut session keeps them. Keep within the words of each format. One title.

**Then the idea and the composition,** one paragraph on the `Idea:` line, before any CSS. No script sees this, and it is where a piece is won or lost.

- The idea comes from something that only this subject has: its object, its place, its word, a figure with a source, a real picture of it. Test it: with the texts changed for another subject's, it stops working.
- One thing holds the eye with the piece at a quarter of its size, with several times the area of the next. It can be the title, a picture, or both made one. The rest is two or three groups. An empty area is there on purpose. When that one thing does not say what the piece is about, such as a play on words, the line that does comes second, and never at the size of the small print.
- Its means are scale, crop and a ground in a colour of `design.md`, not boxes, cards, icons in a row or decoration. A piece of pure lettering is a good piece.
- A flat drawing of an object, as a sign of it, is a good means too, as in the example. It is not one when it passes for a picture of the product, a person or a place as they are.
- Measure with `contrast.js` the pairs of colours you mean to use, before composing: a brand colour often holds only large text.
- A generic piece is a centred title over a gradient, a logo above and an address below, or three icons with labels. When yours is one of these, start over from the subject.

Several formats say the same with the same idea, each composed again for its shape: none is cut or stretched from another.

**Then the HTML and `piece.css`.**

- `<html lang="..." data-theme="<theme>">`: a piece has one theme, fixed in the file, `light` unless the owner or `design.md` says otherwise.
- In the head, `<meta name="playstyle-mode" content="piece">`, `<meta name="playstyle:size" content="1080x1350">` (on paper `297x420mm`), a `<title>` that names the piece and the format, and the links to `../../tokens.css` and then `piece.css`. A size out of the table also has `<meta name="playstyle:seen" content="...">`: `phone`, `hand`, or `1m title 3m` (the distance of reading, then that of the title). A piece needs no `viewport`.
- What an HTML may hold is what step 4 of `references/components.md` says: no script, nothing remote.
- The body has the exact size of the format and margin 0. Lay it out with `body` or a class, never `html > body`, or the PDF fails. No `vw`, `vh` or media query. No style for the screen only, such as a table around the sheet or a `zoom`, which changes every size measured.
- On paper, each layer that reaches an edge goes 3 mm beyond it (`inset: -3mm`), a veil over a photo included; an `<img>` or `<svg>` also needs that width and height, since `inset` alone does not stretch it. An `<svg>` layer of an A3, 303x426 mm with `inset: -3mm`, has `viewBox="-3 -3 303 426"`, so its units are the mm from the cut. No wrapper of the size of the piece with `overflow: hidden`, which cuts the bleed.
- What is cropped by the edge on purpose is drawn inside an `<svg>` of the size of its layer, so nothing sticks out of the frame.
- Colours and families come only from `tokens.css`. Sizes are the piece's own: px for a phone, pt and mm on paper. At most four sizes of text, a name written as text in place of a logo included. Always write the size of the title: an `h1` with none is twice its parent.

| Format | Drawn at | Seen | Running text | Short text | Title | Large from | Kept clear | Words |
|--------|----------|------|--------------|------------|-------|------------|------------|-------|
| `post` | 1080x1350 px | phone | 36 px | 31 px | 67 px | 67 px, bold 52 px | 65 px | 40 |
| `square` | 1080x1080 px | phone | 36 px | 31 px | 67 px | 67 px, bold 52 px | 65 px | 40 |
| `story` | 1080x1920 px | phone | 36 px | 31 px | 67 px | 67 px, bold 52 px | 14% above, 35% below, 6% at the sides | 30 |
| `link` | 1200x630 px | phone | 40 px | 34 px | 74 px | 74 px, bold 58 px | 60 px | 20 |
| `poster-a3` | 297x420 mm | 1 m, title 3 m | 14 pt | 12 pt | 76 pt | 25.5 pt, bold 20 pt | 5 mm | 100 |
| `poster-a4` | 210x297 mm | 1 m, title 2 m | 14 pt | 12 pt | 51 pt | 25.5 pt, bold 20 pt | 5 mm | 100 |
| `hand-a5` | 148x210 mm | in the hand | 10 pt | 8.5 pt | 18 pt | 18 pt, bold 14 pt | 5 mm | 150 |

The sizes are the smallest ones. "Large from" is the size at which a contrast of 3:1 is enough; under it, 4.5:1. Short text is a label, a caption or a block of under 60 characters. "Kept clear" is the margin, from each edge, with no text, logo or code; `reflex/few-words` counts the words.

- **A code** is an `<img>` with `data-code="<distance>m"`, the distance it is scanned from, which is not that of reading, and an `alt` that says where it leads. Without its white margin it measures a tenth of that distance and never under 20 mm. The file below has eight more units in its `viewBox` than the code has modules, so the `<img>` is larger: 40 mm of a code in a `viewBox` of 33 are an `<img>` of 40 x 33 / 25 = 53 mm. It comes from a generator, never from your hand: a file of the owner, or this, where nothing is installed in the project (create `design/assets/` when it is not there):

  ```text
  npm install --prefix <scratch>/qr --ignore-scripts --no-audit --no-fund qrcode@1.5.4
  node <scratch>/qr/node_modules/qrcode/bin/qrcode -t svg -e M -o docs/playbook/design/assets/<piece>-code.svg "<address>"
  ```

  The file has its clear margin of four modules and is dark on white: do not crop the margin nor recolour it with less contrast.
- **A logo** has `data-logo`.
- **Decoration** is `aria-hidden="true"` only when it says nothing new.
- **Text goes in the HTML.** No rule sees text in `::before` or `::after`, blended text, or text inside a picture or an `.svg` file.
- **A screen of the app** is shown as a picture, never as HTML, kept in `design/assets/`. It has at least one pixel for each px it is drawn at, and on paper 8 for each mm: pick the `<n>` of `--scale` for that. Use an approved screen (`Status: Approved` in its README; a sketch or a canvas elsewhere is not one), or a capture of the running app with made-up data, never a real person's. With neither it is a marked space, as a photo below:

  ```text
  node "<plugin>/scripts/render-file.js" --size <W>x<H> --theme <theme> --scale <n> --out docs/playbook/design/assets/<screen>-<state>.png docs/playbook/design/screens/<screen>/<state>.html
  node "<plugin>/scripts/capture.js" --out <scratch>/shots --widths <width> --scale <n> <url>
  ```

  Before a bigger render of an approved screen, render it at scale 1 and `cmp` with its approved PNG: when they differ, it shows something nobody approved.
- **A photo the project lacks** is a marked space: a box of the size it will have, with `role="img"`, an `aria-label` and a short visible text that says what it has to show, and a row under "Pictures to provide". No invented picture takes its place, drawn as SVG either.

**Check.** These take the place of the commands of step 8, and what stops is what step 8 says:

```text
node "<plugin>/scripts/check-artboard.js" --tokens docs/playbook/design/tokens.json --root docs/playbook/design --before <scratch>/before <every .html and piece.css of the piece>
node "<plugin>/scripts/check-rendered.js" file://<absolute path>...
node "<plugin>/scripts/render-piece.js" --out <scratch>/<piece> docs/playbook/design/pieces/<piece>/<format>.html...
```

No mode, widths or theme is given: each file says its own. A warning that the ground does not reach the bleed is corrected, unless the PDF shows that it does: an edge almost parallel to the cut, or the flat top of a large curve just past it, can still raise it. With no warning, look all the same at the margin of the PDF when a ground is tilted or ragged, or small shapes sit on the cut: the script does not see those that stop short. A Reflex or Finish finding that the picture proves false is left, and named under "Assumed" and in the report with the proof: never spoil a drawing to silence it.

Then look at the pictures of each format with `Read`, in this order:

1. `<format>-quarter.png`, a quarter of the size it is seen at, about 100 px wide on a phone. It shows masses and not words: what is seen first, and is it the one thing of the `Idea:` line?
2. `<format>-seen.png`: which are the groups, is all of it read without effort, and would someone who knows nothing of the product say what it is about from its two largest texts?
3. `<format>.png` for the details, such as a letter that touches a shape, and on paper `<format>.pdf`.

Say what the quarter shows before you judge it. Compose again when what is seen first is not that one thing, when a part is empty by accident, or when the idea would serve another subject.

## Step 10

Report also the facts left out and why, and what the owner has to do: scan the code, from the screen or from a print, or send a photo. Recommend `/playstyle:critique` on the draft before the approval: no script checks `reflex/copy-tells`, `reflex/sourced-proof`, `reflex/real-picture`, `reflex/one-focus`, `reflex/own-idea`, `reflex/doable-ask`, `reflex/complete-facts`, `finish/hierarchy` or `finish/same-family`.

## Step 11: the approval

Follow `approve.md`, with these differences:

- A piece with a marked space, or with a code that the owner has not scanned, is not approved: ask for that first.
- Every format is rendered with `render-piece.js`, as in the check of step 8, also where `approve.md` renders again to `cmp`, which compares the PNGs only.
- Saved are `<format>.png` and, on paper, `<format>.pdf`, never the `-seen` or `-quarter` ones.
- What section 3 of `approve.md` settles is, here: a fact with no row or with a source since replaced, a weekday that is not that of its date, a text of "Published beside it" that says something else than its format, and what is under "Still open". A piece goes public as it is, so nothing is "saved as drawn and not to be built" nor "kept as work to define": the drawing is corrected, or the decision changed. Only what has to be built before it goes public stays under "Still open".
- When section 4 asks, the question names the formats, the links of the page and of each format's HTML and, beside them, the PNG and the PDF of each, which are still in `<scratch>`. When nothing says that `/playstyle:critique` judged this draft, say so in it; approving is still what is recommended.
- The approved README is that of step 6, its lines and sections in their order, with `Status: Approved (<decision id>)`, the `Approved by` line under it, a fifth column Picture in "Formats" (`post.png`, or `poster-a3.png` and `poster-a3.pdf`, or "not approved"), and last the section below. It takes nothing else from the template of `approve.md`.

  ```text
  ## How to use it

  <which file is published or printed, the text and the description of "Published beside it" that go with it and, as each applies: the PDF is RGB with 3 mm of bleed on each side, is printed at its real size and cut to <W>x<H> mm, which the file marks as its TrimBox (unless the render warned that it does not), never "fit to page", and a printer that asks for CMYK gets a conversion made apart; the PNG of a link is the page's `og:image`>
  ```

- The line for `CLAUDE.md` is not offered.

## Example

A post for an invented bicycle repair service that collects the bike from the office. Its idea: half a wheel is the arch of the working day, from the morning at one end to going home at the other, and the bike is fixed under it. It is this subject's shape: another subject has another. Its `tokens.css` has `--primary`, `--on-primary` and `--font-text`.

`post.html`:

```html
<!doctype html>
<html lang="en" data-theme="light">
<head>
<meta charset="utf-8">
<meta name="playstyle-mode" content="piece">
<meta name="playstyle:size" content="1080x1350">
<title>Fixed while you work: post</title>
<link rel="stylesheet" href="../../tokens.css">
<link rel="stylesheet" href="piece.css">
</head>
<body class="work">
<svg class="work-wheel" viewBox="0 0 1080 1350" width="1080" height="1350" aria-hidden="true">
  <path class="work-tyre" d="M95 1050 A445 445 0 0 1 985 1050"/>
  <path class="work-rim" d="M160 1050 A380 380 0 0 1 920 1050"/>
  <path class="work-spokes" d="M540 1050 L173 952 M540 1050 L211 860 M540 1050 L271 781 M540 1050 L350 721 M540 1050 L442 683 M540 1050 V670 M540 1050 L638 683 M540 1050 L730 721 M540 1050 L809 781 M540 1050 L869 860 M540 1050 L907 952"/>
  <circle class="work-hub" cx="540" cy="1050" r="34"/>
</svg>
<h1 class="work-title">Your bike fixed<br>while you are<br>at work</h1>
<p class="work-end work-morning">From your office in the morning</p>
<p class="work-end work-evening">Back before you go home</p>
<p class="work-from"><span>Deskside Bikes, Northgate</span> <span>Book at deskside.example</span></p>
</body>
</html>
```

`piece.css`:

```css
.work { position: relative; width: 1080px; height: 1350px; margin: 0; background: var(--primary); color: var(--on-primary); font-family: var(--font-text); }
.work-wheel { position: absolute; inset: 0; fill: none; stroke: var(--on-primary); }
.work-tyre { stroke-width: 70; }
.work-rim { stroke-width: 12; }
.work-spokes { stroke-width: 5; }
.work-hub { fill: var(--on-primary); stroke: none; }
.work-title, .work-end, .work-from { position: absolute; margin: 0; }
.work-title { top: 80px; left: 65px; right: 65px; font-size: 120px; font-weight: 800; line-height: 1.02; }
.work-end { top: 1100px; width: 400px; font-size: 44px; font-weight: 600; line-height: 1.2; }
.work-morning { left: 65px; }
.work-evening { right: 65px; text-align: right; }
.work-from { left: 65px; right: 65px; bottom: 70px; display: flex; justify-content: space-between; font-size: 36px; }
```
