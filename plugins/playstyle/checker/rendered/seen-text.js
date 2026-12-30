// The text a person sees on a graphic piece, for the rules that count or measure it. Runs in the
// page, after dom.js: it must stay self-contained.
export function installSeenText() {
  const ps = window.__playstyle;
  // ps.spokenText() without what is not on the picture: no opacity, no size, or all of it off the
  // frame. Known limit: text cut away by a box, covered or in the colour of its ground counts.
  ps.seenText = (root) =>
    ps.spokenText(root).filter(({ node, el }) => {
      if (ps.opacityOf(el) <= 0.05 || !(ps.drawnTextSize(el) >= 1)) return false;
      const range = document.createRange();
      range.selectNodeContents(node);
      return [...range.getClientRects()].some(
        (r) => r.width > 0 && r.height > 0 && r.right > 0 && r.bottom > 0 && r.left < innerWidth && r.top < innerHeight,
      );
    });
}
