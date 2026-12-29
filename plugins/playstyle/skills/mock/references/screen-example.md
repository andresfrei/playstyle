# A screen drawn: one state

A phone screen of a project with no code, at `docs/playbook/design/screens/shopping-lists/`. Its `components.css` holds the button of the example in `components.md`. Its tokens are that example's, plus the text styles `heading` and `body`. It shows the form: names, values and copy come from the project.

`default.html`:

```html
<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="playstyle:size" content="390x844">
<title>Shopping lists: default</title>
<link rel="stylesheet" href="../../tokens.css">
<link rel="stylesheet" href="../../components.css">
<link rel="stylesheet" href="screen.css">
</head>
<body class="shopping-lists">
<main class="shopping-lists-main">
  <h1 class="shopping-lists-title">Shopping lists</h1>
  <ul class="shopping-lists-list">
    <li class="shopping-lists-item"><span>Weekend market</span><span class="shopping-lists-count">6 items</span></li>
    <li class="shopping-lists-item"><span>Cleaning supplies</span><span class="shopping-lists-count">2 items</span></li>
    <li class="shopping-lists-item"><span>Birthday dinner for Grandma Rosalind and the neighbours</span><span class="shopping-lists-count">14 items</span></li>
  </ul>
</main>
<div class="shopping-lists-bar">
  <button type="button" class="button">New list</button>
</div>
</body>
</html>
```

`screen.css`:

```css
/* The layout the states of this screen share. The button comes from components.css. */
.shopping-lists {
  display: flex;
  flex-direction: column;
  min-height: 100dvh;
  margin: 0;
  background: var(--ground);
  color: var(--text);
  font-family: var(--font-text);
  font-size: var(--font-size-body);
  line-height: var(--line-height-body);
}
.shopping-lists-main { flex: 1; padding: var(--space-6) var(--space-4); }
.shopping-lists-title {
  margin: 0 0 var(--space-4);
  font-size: var(--font-size-heading);
  font-weight: var(--font-weight-heading);
  line-height: var(--line-height-heading);
}
.shopping-lists-list { margin: 0; padding: 0; list-style: none; display: grid; gap: var(--space-2); }
.shopping-lists-item {
  display: grid;
  gap: var(--space-2);
  padding: var(--space-4);
  border: 1px solid var(--border);
  border-radius: var(--radius-md);
}
.shopping-lists-count { color: var(--text-muted); }
.shopping-lists-bar {
  position: sticky;
  bottom: 0;
  display: grid;
  padding: var(--space-4);
  border-top: 1px solid var(--border);
  background: var(--ground);
}
```

`README.md`:

```markdown
# Shopping lists

Status: Draft

- Job: pick a list to shop with, or start a new one.
- Route: none - Mode: Operate - Device: phone, 390x844 - Scheme: light
- Reached from: opening the app

## States

| State | File | Size |
|-------|------|------|
| Some lists, one with a long name | `default.html` | 390x844 |

## Where each value and action comes from

| Value or action | Source | Note |
|-----------------|--------|------|
| List name | the form of "New list", field "Name" | decided, to be built |
| Number of items | counted from the list's items | decided, to be built |
| New list | pantry-3 | decided, to be built |

## Asked for and not drawn

Sharing a list with somebody else: lists stay on one phone (pantry-2).

## States not drawn

Next: empty, loading and failed load.

## Assumed

The lists are shown newest first.

## Still open

Nothing.
```
