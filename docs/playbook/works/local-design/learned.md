# Learned: local-design

- The static checker takes any file named `tokens.*` under an app's folder as its token source and does not skip `docs/`, so with `package.json` at the root, `docs/playbook/design/tokens.css` can hide a token the code no longer defines.
- The gate checks every `.css` file changed with Edit or Write, also under `docs/`, so `design/components.css` can block a turn; `.html` files are not read by it.
- `mock/read.js` reports any file with no `<x-dc>` as not checked, and `render-artboards.js` accepts only `.dc.html` names, so neither works on plain HTML as it is.
- `capture.js` already renders a local `.html` path or a `file://` URL at given widths, height and scheme, so unit 3 has a base to start from.
- `critique` also depends on claude.ai (canvas render and `read_artifact`), not only `sync` and `mock`.
