# Rule set for playstyle

Status: Decided (playstyle-14).

Sources, read on 2026-12-08:
- Impeccable: https://impeccable.style/slop (detector rules, no tiers)
- Hallmark: https://github.com/Nutlope/hallmark/blob/main/skills/hallmark/references/gates.md (Floor / Reflex / Finish tiers)
- Taste Skill: https://raw.githubusercontent.com/Leonxlnx/taste-skill/HEAD/skills/taste-skill/SKILL.md
- Claude's artifact design rules: the claude-artifacts `guide` topic `design` ("Artifacts" below)

## Tiers

- **Floor**: something broken for a user (cannot read, reach, or use it). The gate blocks the turn. Never waived.
- **Reflex**: a habit of generated interfaces. The gate reports it; it can be waived with a recorded reason.
- **Finish**: craft detail. Reported by `audit`; never blocks.

Constraint: the gate is deterministic (playstyle-6), so a Floor rule is checked `static` or `rendered`, never only by the critic. Rules checked by the critic run in `critique` and `audit`.

Each rule also says the platforms it applies to: `web`, `native` (Expo without web build, static only), or both.

## Floor (15)

| Id | Requires | Check | Platforms | Sources |
|----|----------|-------|-----------|---------|
| floor/token-color | No literal colour outside the token definitions | static | web, native | Hallmark 48; Impeccable design-system-color; Artifacts ("one definition per colour") |
| floor/token-type | No literal font family or font size outside the tokens | static | web, native | Hallmark 48; Impeccable design-system-font, -font-size |
| floor/contrast | Text 4.5:1; large text, icons, field edges and focus rings 3:1 | rendered (static when both colours are tokens) | web, native | Hallmark 40; Impeccable low-contrast; Taste "One system" |
| floor/focus-visible | Every interactive element shows a visible focus ring, at once, not faded in | static + rendered | web | Hallmark 26a, 15; Taste "Keyboard and head" |
| floor/accessible-name | Every control has a name (visible label or accessibilityLabel); images have alt text | static | web, native | Taste "Keyboard and head"; Hallmark 33 |
| floor/tap-target | Touch targets at least 44 px, hit area included (hitSlop or padding) | static (native), rendered at phone width (web) | web, native | Taste "820, 768, 390 and 320"; Artifacts ("44px targets") |
| floor/no-sideways-scroll | No horizontal page scroll at phone, tablet and desktop widths | rendered | web | Hallmark 34; Taste "Equal edges"; Artifacts |
| floor/text-overflow | No text clipped by its container or covered by another element | rendered | web | Impeccable text-overflow, text-occlusion, clipped-overflow-container; Hallmark 73 |
| floor/viewport-height | No `100vh` for full-height layouts: `100dvh`, `100svh` or `100%` | static | web | Hallmark 6a; Artifacts ("height:100%, not 100vh") |
| floor/reduced-motion | Every animation has a reduced-motion fallback | static | web, native | Hallmark 27; Taste "Motion"; Artifacts |
| floor/visible-at-rest | No content left at opacity 0 or off-screen waiting for an animation | rendered | web | Impeccable content-hidden-at-rest; Hallmark 62; Artifacts ("nothing waiting for a scroll") |
| floor/no-layout-transition | No `transition: all`; never animate width, height, top or left | static | web, native | Hallmark 10a |
| floor/no-load-errors | No script errors on load and no broken images | rendered | web | Impeccable script-error, broken-image; Hallmark 76 |
| floor/min-text-size | Running text at least 13 px, functional text at least 11 px | static + rendered | web, native | Hallmark 75; Impeccable tiny-text, undersized-ui-text; Artifacts ("nothing below 13px") |
| floor/spacing-token | No raw spacing value where a spacing token exists | static | web, native | Hallmark 24a |

## Reflex (16)

| Id | Requires | Check | Platforms | Sources |
|----|----------|-------|-----------|---------|
| reflex/no-eyebrow | No short label above a heading that only names what follows | static | web, native | Impeccable kicker-above-heading; Hallmark 54; Artifacts |
| reflex/no-tracked-caps | No tracked-capital labels at 15 px or under | static | web, native | Hallmark 67; Artifacts |
| reflex/no-nested-cards | No card inside a card; boxes nest two deep at most | static | web, native | Impeccable nested-cards; Hallmark 4; Taste "One system" |
| reflex/no-side-stripe | No thick coloured stripe on one side of a card | static | web, native | Impeccable side-tab, border-accent-on-rounded; Hallmark 3; Artifacts |
| reflex/no-gradient-text | No gradient-filled text | static | web, native | Impeccable gradient-text; Hallmark 2a, 2b |
| reflex/no-glow | No glow or blurred blobs behind content, no neon-on-dark accents | static | web, native | Impeccable dark-glow; Hallmark 29; Artifacts |
| reflex/no-soft-shadow | No hairline border with a wide soft shadow; no big soft shadows | static | web, native | Impeccable gpt-thin-border-wide-shadow; Artifacts |
| reflex/no-bounce | No bounce or elastic easing on state changes | static | web, native | Impeccable bounce-easing; Hallmark 12 |
| reflex/no-emoji-icons | No emoji standing in for an icon; one icon library | static | web, native | Hallmark 30a, 30b; Artifacts |
| reflex/no-dot-meta | No middle-dot meta strings, decorative status dots or pulsing dots | static | web, native | Hallmark 63; Impeccable pulsing-dot; Artifacts |
| reflex/off-scale | No spacing, radius or size off the token scale | static | web, native | Hallmark 24b; Impeccable design-system-radius |
| reflex/heading-order | Heading levels step one at a time | static | web | Impeccable skipped-heading; Taste "Keyboard and head" |
| reflex/line-length | Prose on Read screens within 45 to 75 characters a line | rendered | web | Hallmark 25; Impeccable line-length |
| reflex/screen-states | Every screen that loads data has empty, loading and error states | critic | web, native | Spec of playstyle (critique); Artifacts ("empty and error states") |
| reflex/honest-feedback | No success message without a real request; toasts only for failures or effects not on screen | critic | web, native | Hallmark 70, 16; Taste "Copy and links" |
| reflex/copy-tells | No placeholder names, buzzwords or em-dash asides in UI copy | critic | web, native | Hallmark 19; Artifacts |

## Finish (9)

| Id | Requires | Check | Platforms | Sources |
|----|----------|-------|-----------|---------|
| finish/tabular-numbers | Numeric columns and figures use tabular numerals | static | web, native | Hallmark F6; Artifacts |
| finish/one-primary | One filled primary button per screen region | static | web, native | Hallmark F4; Taste "Copy and links" |
| finish/one-system | One button style, one card style, one radius per nesting level | static | web, native | Hallmark F15; Taste "One system" |
| finish/font-weights | At most three font weights in running use | static | web, native | Hallmark F19 |
| finish/heading-rhythm | A heading sits closer to its content than to what precedes it | rendered | web | Impeccable heading-rhythm; Hallmark 71 |
| finish/straggler | No heading ending in a one-word last line at phone or desktop width | rendered | web | Impeccable unbalanced-heading, straggler; Hallmark F26 |
| finish/reserved-helper | Field helper and error text reserve their space, so the layout does not jump | rendered | web | Hallmark F14; Taste ("each form error sits under its own field") |
| finish/button-labels | Buttons read as a verb plus an object | critic | web, native | Taste "Copy and links" |
| finish/hierarchy | A clear type hierarchy: body clearly smaller than headings, weights contrasted | critic | web, native | Impeccable flat-type-hierarchy; Artifacts ("contrast weights as well as sizes") |

## Left out on purpose

Landing and marketing rules (hero, fold, logo walls, section-per-screen), the "overused font" and "cream palette" bans (they judge taste, not breakage, and the product's `design.md` decides type and colour), and the 80-words-per-window budget.
