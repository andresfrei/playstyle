# Learned: mocks

- The canvas runtime applies `style-hover`, `style-focus` and the other `style-*` attributes as pseudo-class styles, so whatever reads an artboard's styles reads them too.
- `checker/static/lib/shadow.js` drops the spread and the layers it cannot resolve without saying so: it does not serve to compare a shadow whole.
- An old canvas gives hundreds of findings (460 on three artboards of huellitas-id's web landing), mostly spacing and font sizes: unit 4 needs a way to go through them, such as by value.
