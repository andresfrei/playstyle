# The values that no code holds yet

`SKILL.md` step 8 says when to write them, in a project with no code or in an app whose code lacks some of them. This file says how `docs/playbook/design.md` becomes `docs/playbook/design/tokens.json`. The drawings use these values through `tokens.css`, which a script writes from the JSON.

## Shape

```json
{
  "version": 1,
  "name": "Verde Market",
  "color": {
    "themes": [{ "id": "light", "name": "Light" }, { "id": "dark", "name": "Dark" }],
    "tokens": [
      { "name": "ground", "value": { "light": "#ffffff", "dark": "#10140f" }, "usage": "Behind every screen." },
      { "name": "primary", "value": { "light": "#1f6b3a", "dark": "#6fcf8f" }, "usage": "The main action." },
      { "name": "focus", "value": "{primary}", "usage": "The focus ring." }
    ]
  },
  "type": {
    "fonts": [],
    "families": { "title": "Barlow, sans-serif", "text": "system-ui, sans-serif" },
    "groups": [
      {
        "name": "Text",
        "family": "text",
        "styles": [
          { "name": "heading", "family": "title", "fontSize": "28px", "lineHeight": "34px", "fontWeight": 700, "letterSpacing": "-0.5px", "usage": "One per screen." },
          { "name": "body", "fontSize": "16px", "lineHeight": 1.5, "fontWeight": 400, "usage": "Running text." }
        ]
      }
    ]
  },
  "spacing": { "tokens": [{ "name": "space-2", "value": "8px", "usage": "Between a label and its field." }] },
  "radius": { "tokens": [{ "name": "radius-md", "value": "12px", "usage": "Cards and fields." }] },
  "shadow": { "tokens": [{ "name": "shadow-sm", "value": "0 1px 3px rgba(0, 0, 0, 0.2)", "usage": "Cards." }] },
  "meta": { "source": "design" }
}
```

## From each table

| Section of `design.md` | Goes to | Notes |
|---|---|---|
| Colours | `color.tokens` | One value as text when there is a single theme, and then `themes` holds only that one. A row with `-` in Dark is text too. `{name}` points to another colour |
| Type | `type.families`, and one style per row | A style names its family by the key in `families`; with none it takes its group's |
| Spacing | `spacing.tokens` | |
| Shape | `radius.tokens` and `shadow.tokens` | Leave `shadow` out when there is none. A border width has no place here |
| Layout, Layers, Motion | Nothing | The file has no place for them: they stay in `design.md` |

- The name is the Token cell exactly as it is written, since `sync` later matches a value by its name. The `usage` is the Role or Use cell, never one made up.
- Write only what `design.md` decides. What is `Open` or `-` is left out, and never filled with a likely value. A colour with no dark value is drawn with its light one, so name it in the report.
- **A line height is a length with its unit (`"24px"`) or a ratio (`1.5`).** The number `24` means 24 times the size of the text, and no script reports it.
- Leave `fonts` as you find it, empty in a new file: `sync`, or `mock` when it draws a logo, fills it with the files of `design/fonts/`. A family that is not installed on the machine is drawn with the next one of its list, so name it in the report. End each list with a generic family.
- Name in the report the values of Shape that have no place here, such as a border width: the drawings do not get them from `tokens.css`.
- Sizes, spacing and radius carry their unit. Colours are hex, `rgb()`, `hsl()` or `oklch()`, not a name such as `white`.
- With a single family, `families` has one key, `text`.
- `"source": "design"` says that `design.md` decides these values. `"code"` says that the app does.
- In a file whose source is `code`, each token added goes in `meta.unbuilt` too, a list of names, or `sync` asks the owner whether to remove it: `"unbuilt": ["surface", "space-1", "type:Text/body", "type:family/title"]`. A colour, a spacing, a radius and a shadow go by their name, a text style as `type:<group>/<style>`, a family as `type:family/<key>`. In a file whose source is `design` there is no list: `sync` writes it.
