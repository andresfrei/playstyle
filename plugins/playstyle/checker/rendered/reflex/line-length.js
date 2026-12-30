// reflex/line-length: prose on Read and Landing screens within 45 to 75 characters a line.
// Runs only on those screens: the page says so with `--mode read` (or `landing`) on the command
// line, `<meta name="playstyle-mode" content="read">`, or data-mode="read" on <html>, <body>
// or any element (then only that element is checked). Without a mode the rule does not
// run. At phone width (480 px or less) the minimum cannot be met, so only the maximum counts.
// Prose is a paragraph, list item or quote that wraps onto at least two lines.
// The characters per line are the width of the text box divided by the average width
// of a character of that text, measured in its own font.
export const id = 'reflex/line-length';

const MIN = 45;
const MAX = 75;
const MODES = ['read', 'landing'];

export async function check(page, { mode, width }) {
  return page.evaluate(
    ({ mode: forced, min, max, modes }) => {
      const ps = window.__playstyle;
      const declared =
        forced ||
        document.querySelector('meta[name="playstyle-mode"]')?.content ||
        document.documentElement.dataset.mode ||
        document.body.dataset.mode;
      const scopes = modes.includes(declared)
        ? [document.body]
        : [...document.querySelectorAll(modes.map((m) => `[data-mode="${m}"]`).join(','))];
      if (scopes.length === 0) return [];
      const canvas = document.createElement('canvas').getContext('2d');
      const found = [];
      const seen = new Set();
      for (const scope of scopes) {
        for (const el of scope.querySelectorAll('p, li, blockquote, dd')) {
          if (seen.has(el) || !ps.isRendered(el) || ps.isSrOnly(el)) continue;
          seen.add(el);
          if (el.querySelector('p, li, blockquote, dd')) continue; // only the innermost block
          const text = el.textContent.replace(/\s+/g, ' ').trim();
          if (text.length < 60) continue;
          const cs = getComputedStyle(el);
          const box =
            el.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
          canvas.font = cs.font;
          const spacing = parseFloat(cs.letterSpacing) || 0;
          const textWidth = canvas.measureText(text).width + spacing * text.length;
          if (box <= 0 || textWidth < box * 1.5) continue; // does not fill two lines
          const perLine = Math.round(box / (textWidth / text.length));
          if (perLine < min || perLine > max) {
            found.push({
              selector: ps.selectorOf(el),
              message: `About ${perLine} characters a line; prose should have ${min ? `${min} to` : 'at most'} ${max}`,
            });
          }
        }
      }
      return found;
    },
    { mode: mode ?? null, min: width <= 480 ? 0 : MIN, max: MAX, modes: MODES },
  );
}
