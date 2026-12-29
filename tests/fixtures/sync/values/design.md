# Design

## Type

| Token | Use | Family | Size | Line height | Weight | Letter spacing | Why |
|-------|-----|--------|------|-------------|--------|----------------|-----|
| heading | Titles | Barlow | 28px | 34px | 700 | -0.5px | One per screen |
| `text-body` | Running text | text | 1rem | 1.5 | 400 | - | 16px is readable |

## Colours

| Token | Role | Light | Dark | Contrast | Why |
|-------|------|-------|------|----------|-----|
| ground | Behind | white | #10140F | - | Kept from the logo |
| primary | Action | `#1f6b3a` | #6fcf8f | 6:1 | The old green #1f6b3a matched the sign |
| focus | Ring | {primary} | #6fcf8f | - | Same as primary |

## Spacing

Token | Value | Use | Why
---|---|---|---
space-2 |   8px   | Label and field | 8px keeps space-2 tight
--space-4 | 16 | Cards | -

## Shape

| Token | Value | Use | Why |
|-------|-------|-----|-----|
| radius-md | 12px | Cards | - |
| shadow-sm | 0 1px 3px rgba(0, 0, 0, 0.2) | Cards | - |
| border-1 | 1px | Fields | - |

## Layers

| Token | Value | Holds |
|-------|-------|-------|
| z-menu | 10 | Menus |
