# Learned: design-place

- `save-artboard.js` accepts only targets in `screens/`, `pages/` and `pieces/`, so components, logos and icons drawn on a canvas have no way into the repository.
- The cleaner (`mock/clean.js`) drops `playstyle-mode`, `data-code` and `data-logo`, so a cleaned graphic piece fails in `render-piece.js` and loses the marks its rules read.
- `sync` stops when the code holds no values; in a project with no code only `init` writes `tokens.json`, so a step added to the end of `sync` never runs there.
- The tests of `mock`, `sync`, `critique` and `compare` fail if their `SKILL.md` names a claude-artifacts tool.
- `mock`'s `references/components.md` and `identity.md` reach step 1 of `SKILL.md` through "as step 1 of `SKILL.md` says", so a gate added to step 1 covers components, logo and icons; `tests/design/place.test.js` asserts that sentence (unit 1).
- A line added above the first `## ` of `design.md` moves the line numbers that `design-values.js` reports, so a comparison of before and after ignores them (unit 1).
- For unit 4: with `claude`, nothing says whether `mock` may edit a draft already in the repository when the owner asks for a change while approving it. As built, a new run stops at step 1.
