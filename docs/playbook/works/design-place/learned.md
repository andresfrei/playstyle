# Learned: design-place

- `save-artboard.js` accepts only targets in `screens/`, `pages/` and `pieces/`, so components, logos and icons drawn on a canvas have no way into the repository.
- The cleaner (`mock/clean.js`) drops `playstyle-mode`, `data-code` and `data-logo`, so a cleaned graphic piece fails in `render-piece.js` and loses the marks its rules read.
- `sync` stops when the code holds no values; in a project with no code only `init` writes `tokens.json`, so a step added to the end of `sync` never runs there.
- The tests of `mock`, `sync`, `critique` and `compare` fail if their `SKILL.md` names a claude-artifacts tool.
