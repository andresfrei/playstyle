# Rules for graphic pieces

Status: Decided (local-design-19).

A graphic piece is one picture of a fixed size that is looked at and not used: a social post, a story, an ad, a poster, an invitation, the picture of a shared link. Nobody scrolls it, presses it or resizes it. This page says which of the 40 rules of [playstyle](../playstyle/rules.md) and of the 16 of [landing pages](rules-landing.md) hold for a piece, what changes, and the 12 rules to add.

Sources, read on 2026-12-30:

- Meta, Stories ads: https://www.facebook.com/business/ads-guide/update/image/instagram-story
- Meta, publishing to Instagram: https://developers.facebook.com/docs/instagram-platform/instagram-graph-api/reference/ig-user/media
- Meta, pictures of shared links: https://developers.facebook.com/docs/sharing/webmasters/images/
- QR codes, by their inventor: https://www.qrcode.com/en/howto/code.html
- CSS reference pixel: https://www.w3.org/TR/css-values-4/#reference-pixel (read through a summary, not word for word)
- WCAG 1.4.3, level AA: https://www.w3.org/WAI/WCAG22/Understanding/contrast-minimum.html
- Sightsavers, posters: https://sightsavers.org/brand-book/accessibility-pack/research-posters
- Hallmark, Impeccable, Taste Skill and unslop-ui: the addresses of `rules-landing.md`
- Anthropic's `canvas-design` skill: https://raw.githubusercontent.com/anthropics/skills/main/skills/canvas-design/SKILL.md
- The A3 poster of Huellitas ID, approved by the owner, and its decisions ("Poster" below): `marcas/huellitas/afiche-revendedores/afiche-v8.html` and work `afiche-revendedores`, in the repository `neuralmind-social-huellitas`

The thresholds marked "measured" were compared with that poster. The pictures of the shared links of huellitasid.app, neuralmind.lat, playbook.neuralmind.lat and coopera.ar were looked at too, and their sizes estimated by eye.

## The size at which it is seen

Today's rules measure CSS pixels, which on a screen are the size a person sees. In a piece they are not: a post is drawn 1080 px wide and a phone shows it about 390 wide, so text of 24 px is seen at 9. The present checker would pass it, and would also ask it for the lower contrast of large text.

Every rule about size therefore measures a piece at its **seen size**:

- On a phone: the size drawn, times 390 divided by the width of the piece.
- On paper: the size drawn, times 0.71 m divided by the distance of reading, never more than the size drawn. It is the definition of the CSS pixel, whose reference distance is 71 cm.

## Formats

| Format | Drawn at | Seen | Running text, at least | Short text, at least | Title, at least | Kept clear of text, logos and codes |
|--------|----------|------|------|------|------|------|
| Post | 1080x1350 px | Phone | 36 px | 31 px | 67 px | 65 px on each side |
| Square | 1080x1080 px | Phone | 36 px | 31 px | 67 px | 65 px on each side |
| Story | 1080x1920 px | Phone | 36 px | 31 px | 67 px | 14% above, 35% below, 6% at the sides |
| Link | 1200x630 px | Phone | 40 px | 34 px | 74 px | 60 px on each side |
| Poster A3 | 297x420 mm | Details at 1 m, title at 3 m | 14 pt | 12 pt | 76 pt | 5 mm inside the cut |
| Poster A4 | 210x297 mm | Details at 1 m, title at 2 m | 14 pt | 12 pt | 51 pt | 5 mm inside the cut |
| Hand A5 | 148x210 mm | In the hand | 10 pt | 8.5 pt | 18 pt | 5 mm inside the cut |

- An ad uses the size of the place where it runs: a post, a square or a story. An invitation is a post when it is sent and a Hand A5 when it is printed.
- The owner can give any other size, saying where it is seen and from how far. The table then gives the rest.
- The minimums are those of `floor/min-text-size`, 13 and 11 px, at the seen size. The title is 24 px at the seen size, what WCAG calls large text. For a poster at 3 m that gives 76 pt; Sightsavers asks for 72.
- Verified: the shape of the post (Meta takes from 4:5 to 1.91:1), the 9:16 of the story, its margins (published for ads only; no official number was found for an ordinary story), and the size of the link. Meta recommends 1440x2560 for a story ad and asks for at least 500 px of width; 1080x1920 has the same shape.
- Not verified, since only blogs say it: that Instagram's profile shows posts cut to 3:4, which takes 34 px from each side of a Post, within its margin, and 135 from each side of a Square.
- The 5 mm are the owner's decision for the poster (afiche-revendedores-10).

## The 40 rules on a piece

- **17 hold as they are**: `floor/token-color`, `floor/no-load-errors`; `reflex/no-eyebrow`, `no-nested-cards`, `no-side-stripe`, `no-gradient-text`, `no-glow`, `no-soft-shadow`, `no-emoji-icons`, `no-dot-meta`, `copy-tells`; `finish/tabular-numbers`, `one-system`, `font-weights`, `heading-rhythm`, `straggler`, `hierarchy`.
- **6 hold with a change**:
  - `floor/contrast`, `floor/min-text-size` and `reflex/no-tracked-caps` measure at the seen size, text inside an SVG included.
  - `floor/text-overflow` also reports text cut by the edge of the piece. Lettering cut on purpose is decoration, is marked `aria-hidden`, and says nothing that is not said elsewhere in the piece. This holds for every rule: decoration that says something new is judged as text, and real decoration is left out, of the contrast too, as WCAG does with it and with a logo.
  - `floor/token-type` asks for the project's families only: sizes belong to the piece, since no app has a title of 76 pt.
  - `reflex/line-length` counts only its maximum of 75.
- **17 do not apply**, since they are about use, movement or the scale of an app: `floor/focus-visible`, `accessible-name`, `tap-target`, `no-sideways-scroll`, `viewport-height`, `reduced-motion`, `visible-at-rest`, `no-layout-transition`, `spacing-token`; `reflex/no-bounce`, `off-scale`, `heading-order`, `screen-states`, `honest-feedback`; `finish/one-primary`, `reserved-helper`, `button-labels`. The text that replaces the picture for who cannot see it goes in the `README.md`.

Five of the landing rules hold too: `reflex/sourced-proof`, `real-picture`, `no-card-trio`, `no-false-steps` and `no-pattern-ground`.

## Floor (2)

| Id | Requires | Check | Sources |
|----|----------|-------|---------|
| floor/text-on-picture | Text over a photo, a drawing or a gradient has its contrast against what is really painted behind it: 4.5:1, or 3:1 when it is large at its seen size | rendered | WCAG 1.4.3; Impeccable "Text covered by another element" |
| floor/scannable-code | A QR code has a clear margin of four modules, is dark on light, and measures at least a tenth of the distance it is scanned from and never under 20 mm | rendered | qrcode.com (the margin); the sizes are a rule of thumb of the trade |

- `floor/contrast` skips any text with a picture behind it. On a screen that is rare; on a piece it is the usual case, and `floor/text-on-picture` takes it.
- `floor/text-on-picture`, measured: 70% of the pixels close around the letters have to reach the contrast, in the worst stretch of each line. In 21 cases on photos and drawings of Huellitas, text that is read had 74% or more, and text that is lost 53% or less; between them only doubtful cases. A text whose contrast is enough over a busy place, such as a group of faces, passes: that is for the critic.
- A script measures a code and cannot read it without a new dependency. The code comes from a file made by a generator and never from the agent's hand, and the owner scans it before approving.
- `floor/scannable-code`, measured: the code of the poster is 30 mm without its margin, which has the four modules: enough for 30 cm. At 1 m it would need 100 mm. The distance of scanning is therefore said for each piece and is not the distance of reading.

## Reflex (7)

| Id | Requires | Check | Sources |
|----|----------|-------|---------|
| reflex/clear-margins | Text, logos and codes stay out of the margins of the format | rendered | Meta (story); Poster (paper); canvas-design "proper margins" |
| reflex/title-from-afar | The title has at least the size its format asks for | rendered | Sightsavers; CSS reference pixel |
| reflex/few-words | At most 20 words in a link, 30 in a story, 40 in a post or a square, 100 in a poster, 150 in the hand | rendered | canvas-design ("90% visual design, 10% essential text"); the numbers are Playstyle's own |
| reflex/one-focus | With the piece seen at a quarter of its size, one thing is seen first, and the rest is read as two or three groups, with no part left empty by accident | critic | Taste "Public opening", "Finish"; Hallmark H; unslop-ui 31 |
| reflex/own-idea | It starts from one idea that belongs to this subject, and would not serve another by changing its texts | critic | Hallmark 8, S; unslop-ui 12, 13 |
| reflex/doable-ask | It asks for one thing, which can be done from where it is seen: an address short enough to type, a code to scan, a place to go. No drawn button, since a picture cannot be pressed | critic | Playstyle's own |
| reflex/complete-facts | Who it comes from is clear, and what has a date says the day, the time and the place, with the weekday that belongs to that date | critic | Playstyle's own |

- `reflex/title-from-afar`, measured: the title of the poster has 67 pt, 9 under the 76 of an A3. It is read from 2.6 m.
- `reflex/few-words`, measured: the poster has 84, a loose "·" being no word, the four links between 12 and 17.
- `reflex/clear-margins`, measured: the nearest text of the poster is 13 mm inside the cut.
- `reflex/doable-ask`: the official badges of the app stores are not drawn buttons.
- On a phone nobody can scan the code shown on that same phone: a code in a post, a story or a link breaks `reflex/doable-ask`.

## Finish (3)

| Id | Requires | Check | Sources |
|----|----------|-------|---------|
| finish/few-sizes | At most four sizes of text | rendered | unslop-ui 27; Poster |
| finish/sharp-pictures | A picture has at least one pixel of its own for each pixel drawn, and at least 200 for each inch on paper | rendered | Poster (afiche-revendedores-15) |
| finish/same-family | The formats of one piece say the same thing with the same idea, each composed for its shape and not a cut or a stretch of another | critic | Playstyle's own |

- `finish/few-sizes`, measured: the poster has four, its seal included.
- By eye, the smallest text of the links of neuralmind.lat and playbook.neuralmind.lat is seen at about 7 px, and `floor/min-text-size` would report it.

## Left out on purpose

- Forbidden typefaces and palettes, as in playstyle-14.
- "90% picture": a piece of pure lettering is a good piece.
- Movement: a story here is a still picture. Video belongs to other tools.
- LinkedIn, X and other networks as formats of their own: they are drawn at the size the owner gives.

## How a piece is drawn

`mock` draws it in `design/pieces/<piece>/`, with the steps of a screen: a draft, its checks, and an approval with its pictures. What differs:

- Before drawing it settles, from the wiki or by asking: what it has to achieve, who sees it and where, the one thing it asks for, its facts with their source, and its formats.
- It writes the texts first, then the idea and the composition in one paragraph, and only then the HTML: the first two landings passed every check and were generic.
- One HTML file for each format, drawn at its exact size, with a `piece.css` that holds what they share. Colours and families come from `tokens.css`.
- It is exported to PNG, or to PDF for paper, with `render-file.js`, and the critic sees it at its seen size and at a quarter of it.
- The `README.md` keeps the text to publish beside it and the text that describes it for who cannot see it.
- A photo the project lacks is a marked space, as in a landing. A piece with one is not approved.

## Bleed

Decided (local-design-20). The PDF of a piece for paper is 3 mm larger than the cut on each side, with the ground carried to its edge, so an A3 is 303x426 mm. Every size and margin of this page is measured from the cut. It stays in RGB: a printer that asks for CMYK gets a conversion made apart, as for the poster of Huellitas ID (afiche-revendedores-10).
