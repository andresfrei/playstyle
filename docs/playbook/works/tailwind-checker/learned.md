# Learned: tailwind-checker

- The message of `reflex/no-nested-cards` includes the outer card's line number, so comparing findings by rule and message fails as soon as lines shift.
- `@import "tailwindcss"` resolves to a CSS file with `@theme default` holding the full palette, so a theme reader that follows imports must exclude it or no palette colour is ever reported.
- The NativeWind apps of torneo-pro and huellitas-id all load `nativewind/preset` through `require`, so a rule that gives up on presets never runs on them.
- `gate-stop.js:272` keeps the "before" copies only while a script file stays on the list or a file with a copy failed, so a blocked CSS file alone would lose its copy and its old findings would block at the next stop.
- The checker's CSS model reads rules but not declarations directly inside a top-level at-rule, so `@theme` variables are invisible to `buildProject` and its scales today.
- selfbase's web app has two `min-h-screen` and one `h-screen`, not three `min-h-screen`.
