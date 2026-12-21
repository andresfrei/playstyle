# Learned: tailwind-checker

- The message of `reflex/no-nested-cards` includes the outer card's line number, so comparing findings by rule and message fails as soon as lines shift.
- `@import "tailwindcss"` resolves to a CSS file with `@theme default` holding the full palette, so a theme reader that follows imports must exclude it or no palette colour is ever reported.
- The NativeWind apps of torneo-pro and huellitas-id all load `nativewind/preset` through `require`, so a rule that gives up on presets never runs on them.
- Before unit 2, `gate-stop.js` kept the "before" copies only while a script file stays on the list or a file with a copy failed, so a blocked CSS file alone would have lost its copy.
- The checker's CSS model reads rules but not declarations directly inside a top-level at-rule, so `@theme` variables are invisible to `buildProject` and its scales today.
- selfbase's web app has two `min-h-screen` and one `h-screen`, not three `min-h-screen`.
- `model.elements` lists parents before children, so a fact inherited from the elements above can be built in one pass.
- In coopera all 10 findings of `reflex/no-nested-cards` were buttons, inputs and bars with `bg-card`, not nested cards.
- `iconNames` in `lib/jsx.js` still counts a local import whose path holds "icon": there it means "this element is an icon", not "this is a library".
- `floor/reduced-motion` is the only static rule with a `prepare` step, which reads facts across files, so a before-and-after comparison prepares it with the old source of every file that has a copy, deleted ones included.
- The redesign guard walks every key of the copies map, which now holds CSS too, so what means only scripts filters by `JSX_EXTENSIONS`.
- A stop can run for up to 240 s while a subagent edits, so `gate-stop.js` reads the list again before writing it.
