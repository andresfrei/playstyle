# A landing page

A public page that a stranger reads once, to decide whether to do one thing, also when it is asked as "a screen". Follow the steps of `SKILL.md`: this says only what differs. `<plugin>`, `<scratch>` and the step numbers are those of `SKILL.md`.

## Where

`docs/playbook/design/pages/<page>/`. Wherever the steps say `design/screens/<screen>/`, or `screens/<screen>`, it is this folder.

- `default.html`: the whole page, ONE file that works from 390 to 1280 and wider with media queries.
- `screen.css`: same name as in a screen. The HTML links `../../tokens.css`, `../../components.css` when it exists, then `screen.css`.
- `README.md`, and a file for each state of a part.

## Step 7: settle before drawing

The mode is `Landing` and the device phone and desk: neither is asked. Step 2 asks only for the name and the route. The rest is settled here, with the README already open, so each answer is written down before the next question. From the wiki, or by asking, contradictions first:

- who arrives, and from where. When two kinds of people do, which one the page asks something of: the other only has to understand it;
- the one thing the page asks for, with the words of its button and where it leads;
- what makes that person doubt;
- which proofs exist.

Trace the action as any other. One that a decision gives and nobody built has its source, and is not asked. One that no decision gives, or that leads to what does not exist, such as a store with no app published, is settled with the owner before it is drawn. When all that lacks is a fact, such as the address of a profile, ask for it: with no answer, the link is left out.

**Proofs** are every figure, price, date, testimonial, customer, logo of a customer, rating or award. Each has a source the project can point to: a file, a decision, a query, a public link, or the owner's answer saying where it comes from, which gets its row as step 9 says. An offer that the owner makes, such as a price or a discount, has the owner's decision as its source. Ask about one with no source, with two options: leave it out (recommended), or give its source. It is never drawn "to define", as a value of a screen may be, nor as a sample or a placeholder, since a stranger reads it as true. This holds also when the owner asks to put it anyway. Write it in the README, under "Asked for and not drawn". Say what the visitor needs to believe with what does exist: how it works, what it does, who is behind it.

**What the product does** is a claim too. What is decided and not built may be drawn as it will be, with "decided, to be built" in its Note. Unless a decision says when the page goes public, ask the owner what happens until all of it is built: the page waits and is not published (recommended), it says that the product is on its way, or it leaves that part out. When the page waits, "Still open" names what has to be built first, and the texts speak of the product as built. Say it in the report.

## Step 3

Look in `design/pages/*/README.md` too. A landing the app already has is read as the starting point. When the page's row in `## Screen modes` says `Read`, change nothing there: say in the report that the built page gets the landing rules only when the owner changes that word.

## Step 4

Read the drawings in `design/pages/` too, and every rule that `rules.json` marks with `"modes": ["landing"]`, those of Finish included.

## Step 6: the README

```markdown
# <Page title>

Status: Draft

- Job: <what the page does>
- Visitor: <who arrives, and from where>
- Asks for: <the words of the button, and where it leads>
- Doubts: <what makes the visitor hesitate>
- Weight: <what only this product can show, and the section that holds it>
- Route: <route, or none> - Mode: Landing - Device: phone and desk - Scheme: <light, dark or both>
- Reached from: <each place and link that opens it, or "to define">

## What each section answers

| Section | Question or doubt |
|---------|-------------------|

## States

| State | File | Size |
|-------|------|------|
| The page at a desk | `default.html` | 1280x<H> |
| The page on a phone | `default.html` | 390x<H> |

## Where each value and action comes from

| Value or action | Source | Note |
|-----------------|--------|------|

## Pictures to provide

| Place | What it has to show | Size |
|-------|---------------------|------|

## When the link is shared

- Title: <title>
- Description: <description>
- Picture: <picture>

## Asked for and not drawn

## States not drawn

## Assumed

## Still open
```

The picture of "When the link is shared" can be a graphic piece of format `link`, drawn with `piece.md`.

The two rows of `default.html` go in once the file exists. Proofs go in "Where each value and action comes from". "Pictures to provide" with no row says none.

## Step 8: draw

**The texts first.** After the README, write `default.html` with its real elements and all its texts, in the voice of `## Content` of `design.md` and in the product's language, with no layout yet, so a cut session keeps them. Read them alone: the headings and buttons in order must tell what it is, for whom and what to do. Each section answers a question or a doubt of this visitor; one that answers none goes out. The main action has the same words every time, and any other action is quieter.

**Then the composition,** before `screen.css`. A page of equal sections, each a heading over a text beside an empty half, passes every check and would serve any other product by changing its words.

- One place has the most weight: the line `Weight` of the README. It holds what only this product can show, made with what exists today, such as its real steps, prices, words or a picture of it, larger than anything else on the page. It never rests on a marked space, which stays empty until the photo arrives.
- Each section takes the shape of what it holds: steps read as a path, a comparison as two sides, a price as a figure, a promise as one large line. Two sections in a row share a shape only when they hold the same kind of thing.
- At 1280 the content fills the width or stands in its middle. When nothing goes beside a text, the text goes larger or wider, or joins another section: a half is never left empty.
- The colours and the type of `design.md` work on whole sections too, when it gives them such a role, and not only on the buttons. A size that the composition needs and no token has is "A value with no token" of step 8 of `SKILL.md`.
- No row of equal cards with an icon. No 01, 02, 03 unless they are real steps in order, then in an `<ol>`. No grid of lines or dots behind.

**Then `screen.css`.** In a project with no code and no button drawn yet, draw the product's `button` first, as step 8 of `SKILL.md` says of components, since its other screens will use it. In an app, the button is the one it builds, or the page's own style when the landing needs another.

- **Opening.** A `<section>` or `<header>` of its own with one `h1`, no other heading, at most two actions and at most 60 words. Heading and main action are whole at 390x844 and at 1280x800. A site's bar, when the page has one, is a `<header>` with a `<nav>`. The labels of buttons and of the bar's links stay on one line.
- **Pictures.** Show the product with the approved picture of a screen (`../../screens/<screen>/<state>-<theme>.png`, never one of a draft), or with a capture of the running app with made-up data, never a real person's, kept in `design/assets/`. An `<img>` has `alt`, `width` and `height`, and none in the first screen has `loading="lazy"`. With neither, and a screen that matters to the page, say in the report that drawing and approving that screen first gives the picture. A picture the project lacks is a marked space: a box of the size the picture will have, with `role="img"`, an `aria-label` and a short visible text that says what it has to show, and a row under "Pictures to provide". No invented picture takes its place, drawn as SVG either. The logo is the one in `design/assets/`; with none, the product's name as text, and the report says that `mock` can propose one.
- **Links.** A link to a part names an id that exists. One to another page has its real route or address: a link is not a remote file, nothing is loaded from it. With no known target, settle it as any action. What opens something is a `button`.
- **Movement.** The drawing is still. What should move is a line under "Assumed". Draw a pause control for content that would move by itself for more than 5 seconds.
- **States.** Only of the parts that load data or send a form, and the menu open on a phone when there is one. Each is a file with that section alone, at `1280x<its height>`, and its README row says which part it is. The menu is the first screen at `390x844`, checked only at 390. The whole page and the main action are never left as "next" when the owner is asked to look.
- **Sizes.** The `playstyle:size` of `default.html` is `1280x<height of the content>`. It is approved at 390 too, each with its row in the table of states.

**Check.** `check-artboard.js` as in step 8 of `SKILL.md`. Then `default.html` in the first command and each file of a part in the second, since the landing rules judge a whole page:

```text
node "<plugin>/scripts/check-rendered.js" --mode landing --widths 390,820,1280 --theme <theme> file://<absolute path>
node "<plugin>/scripts/check-rendered.js" --mode read --widths 390,820,1280 --theme <theme> file://<absolute path>...
node "<plugin>/scripts/render-file.js" --size <W>x<H> --theme <theme> --out <scratch>/<state>-<W>-<theme>.png docs/playbook/design/pages/<page>/<state>.html
```

Render first what the visitor sees first, at 1280x800, 820x1180 and 390x844: the warning that the content is larger is expected, and gives the height of the page at that width. Then render the whole page at those heights, under other names, and each file of a part at its size and at 390. Look at every picture. At 1280 say of each section what a stranger would remember from it, and compose again one that has no answer, one that leaves a half empty, or one that looks like its neighbour. `finish/page-identity` leaves drawings alone, so its texts go in the README.

## Step 10

Report also the proofs left out and why, and the pictures to provide. Recommend `/playstyle:critique` on the draft before the approval: no script checks `reflex/clear-offer`, `reflex/one-ask`, `reflex/own-shape`, `reflex/sourced-proof` or `reflex/real-picture`.

## Step 11: the approval

Follow `approve.md`, with these differences:

- Both sizes are approved and each has its picture: `default-<theme>.png` at 1280 and `default-390-<theme>.png`, saved under those names. The question names both, and each of their rows in the table of states has its Picture.
- When nothing says that `/playstyle:critique` judged this draft, say so in the question.
- A marked space still empty goes in "Drawn, but still to define, so ask before building it", and what has to be built before the page goes public in "How to build from it". Neither is asked again.
- The lines and sections that the README of step 6 adds stay in the approved README, in its order, with the added sections between the "Drawn, but" lines and the end.
- One more line under "How to build from it": the title, description and picture of "When the link is shared" go in the page's `<head>`, and the photos keep the size of their space.
- A proof drawn with no source is corrected out, never saved as drawn nor kept to define.

## Example

The opening and one more section of the landing of an invented bicycle repair service, with no code yet. Its `components.css` holds the button of the example in `components.md`. The layout is this product's, not a template: another product has another shape.

`default.html`:

```html
<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="playstyle:size" content="1280x880">
<title>Home: default</title>
<link rel="stylesheet" href="../../tokens.css">
<link rel="stylesheet" href="../../components.css">
<link rel="stylesheet" href="screen.css">
</head>
<body class="home">
<main>
<section class="home-opening">
  <div class="home-offer">
    <h1 class="home-title">Your bike fixed while you are at work</h1>
    <p class="home-lead">We collect it from your office in the morning and bring it back before you go home. For people in Northgate who ride to work.</p>
    <div class="home-actions">
      <a class="button home-action" href="/book">Book a collection</a>
      <a class="home-link" href="#how">How a collection goes</a>
    </div>
  </div>
  <div class="home-photo" role="img" aria-label="Photo to provide: our cargo bike taking a bicycle from an office rack">
    <span>Photo: our cargo bike taking a bicycle from an office rack</span>
  </div>
</section>
<section class="home-how" id="how">
  <h2 class="home-subtitle">How a collection goes</h2>
  <ol class="home-steps">
    <li>You pick the day and say what is wrong.</li>
    <li>We take the bike from your office rack.</li>
    <li>You get the price by message. No work starts until you say yes.</li>
    <li>It is back in the rack before you leave.</li>
  </ol>
  <a class="button home-action" href="/book">Book a collection</a>
</section>
</main>
</body>
</html>
```

`screen.css`:

```css
.home {
  margin: 0;
  background: var(--ground);
  color: var(--text);
  font-family: var(--font-text);
  font-size: var(--font-size-body);
  line-height: var(--line-height-body);
}
.home-opening, .home-how { display: grid; gap: var(--space-6); padding: var(--space-6) var(--space-4); }
.home-offer { display: grid; gap: var(--space-4); align-content: center; }
.home-title, .home-subtitle, .home-lead { margin: 0; }
.home-title {
  text-wrap: balance;
  font-size: var(--font-size-display);
  font-weight: var(--font-weight-display);
  line-height: var(--line-height-display);
}
.home-subtitle {
  font-size: var(--font-size-heading);
  font-weight: var(--font-weight-heading);
  line-height: var(--line-height-heading);
}
.home-lead { max-width: 60ch; color: var(--text-muted); }
.home-actions { display: flex; flex-wrap: wrap; gap: var(--space-4); align-items: center; }
/* A link that looks as a button: a button counts its padding in its height, a link does not. */
.home-action { display: inline-flex; box-sizing: border-box; align-items: center; justify-self: start; text-decoration: none; }
.home-link { display: inline-flex; align-items: center; min-height: 44px; color: var(--text); }
.home-photo {
  display: grid;
  place-items: center;
  aspect-ratio: 4 / 3;
  padding: var(--space-4);
  border: 1px dashed var(--border);
  border-radius: var(--radius-md);
  color: var(--text-muted);
  text-align: center;
}
.home-steps { max-width: 60ch; margin: 0; padding-left: var(--space-6); display: grid; gap: var(--space-2); }
@media (min-width: 900px) {
  .home-opening, .home-how { padding: var(--space-8); }
  .home-opening { grid-template-columns: 1fr 1fr; align-items: center; }
}
```
