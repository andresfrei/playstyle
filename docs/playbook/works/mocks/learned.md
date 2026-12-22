# Learned: mocks

- The canvas runtime applies `style-hover`, `style-focus` and the other `style-*` attributes as pseudo-class styles, so whatever reads an artboard's styles reads them too.
- `checker/static/lib/shadow.js` drops the spread and the layers it cannot resolve without saying so: it does not serve to compare a shadow whole.
- An old canvas gives hundreds of findings (460 on three artboards of huellitas-id's web landing), mostly spacing and font sizes: unit 4 needs a way to go through them, such as by value.
- Playwright's `route` and `routeWebSocket` are not a security boundary: requests of a SharedWorker and sockets of any worker pass them by. A page that runs somebody else's script needs Chromium confined by launch arguments (`confined` in `scripts/render-artboards.js`).
- The runtime logs what `componentDidMount` or `componentDidUpdate` throws with a bare `console.error`, without its `[dc-runtime]` prefix.
- Our fixture runtime must not be stricter than the real one, or a test passes on a failure the real one never reports: check a new failure rule on a real canvas too.
- A real canvas (Selfbase admin) keeps its colours as variables in a `project/theme.css` that every artboard links. `check-artboard.js` does not read a linked sheet: it lists the sheet and each `var()` as not checked. Unit 4 decides whether it reads the canvas's own sheets, or that canvas is hardly checked.
- `render-artboards.js` names every file it misses, imported components and sheets included, so the caller can get those and run it again.
- `list_files` gives each file's `sha256`, so two copies of a `tokens.json` are compared without downloading them.
- `sync-plan.js` says `changed: true` for notes and paths alone: only `added` and `updated` mean that the code is newer. A token published under another name (a type group, a spacing role) counts as added and removed. On huellitas-id it names 34 added and 32 removed: both that, and tokens newer than its last sync of 2026-12-09.
- An artboard can be a file of a few lines that imports another with props: whoever reads its code needs the imported file too.
- To compare two token systems on one artboard, call `inspect()` of `mock/check.js` twice. A skipped entry's `value` can be the whole declaration, so two runs are told apart only with `reason` in the key.
- The check compares a shadow line with no blur only by its colour, so a change of its size is invisible to it and to `stale-artboards.js`.
- The `design.md` of huellitas-id names a third canvas, for the staff app, that does not open any more.
- The canvas's old `tokens.json` is the only record of the old values: once `mock` copies the new one, no later run finds the artboards drawn with them, so the owner is asked before the copy.
