// reflex/line-length: prose on Read and Landing screens within 45 to 75 characters a line.
// Runs only on those screens: the page says so with `--mode read` (or `landing`) on the command
// line, `<meta name="playstyle-mode" content="read">`, or data-mode="read" on <html>, <body>
// or any element (then only that element is checked). Without a mode the rule does not
// run. At phone width (480 px or less) the minimum cannot be met, so only the maximum counts.
// Prose is a paragraph, list item or quote that wraps onto at least two lines.
// The characters per line are the width of the text box divided by the average width
// of a character of that text, measured in its own font.
//
// A graphic piece counts only the maximum, on any block of its body that wraps, decoration
// apart. There the lines are read as drawn: the average of all but the last one.
// Known limits: rotated text, the text of an SVG and the text of ::before and ::after are not
// counted.
export const id = 'reflex/line-length';
export const elements = true; // it looks for the elements marked with data-mode itself

const MIN = 45;
const MAX = 75;
const MODES = ['read', 'landing'];

export async function check(page, { mode, width, piece }) {
  if (piece) return checkPiece(page);
  return page.evaluate(
    ({ mode: forced, min, max, modes }) => {
      const ps = window.__playstyle;
      const scopes = modes.includes(ps.pageMode(forced))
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

function checkPiece(page) {
  return page.evaluate((max) => {
    const ps = window.__playstyle;
    const blockOf = (el) => {
      for (let e = el; e && e !== document.body; e = e.parentElement) {
        const display = getComputedStyle(e).display;
        if (display !== 'inline' && display !== 'contents') return e;
      }
      return document.body;
    };
    const blocks = new Map();
    for (const { node, el } of ps.spokenText()) {
      if (el instanceof SVGElement) continue;
      const block = blockOf(el);
      if (!blocks.has(block)) blocks.set(block, []);
      blocks.get(block).push(node);
    }
    const range = document.createRange();
    const found = [];
    for (const [block, nodes] of blocks) {
      const lines = []; // { last: the box of its last word, chars }
      const backwards = getComputedStyle(block).direction === 'rtl';
      // A word of another size has another top: it is on the line while the two boxes overlap
      // by more than half the lower one, and it goes on in the direction of reading.
      const follows = (a, b) =>
        Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > Math.min(a.height, b.height) / 2 &&
        (backwards ? b.left <= a.left : b.left >= a.left);
      for (const node of nodes) {
        for (const word of node.nodeValue.matchAll(/\S+/g)) {
          range.setStart(node, word.index);
          range.setEnd(node, word.index + word[0].length);
          const r = range.getClientRects()[0];
          if (!r) continue;
          const line = lines.at(-1);
          if (line && follows(line.last, r)) {
            line.chars += word[0].length + 1;
            line.last = r;
          } else lines.push({ last: r, chars: word[0].length });
        }
      }
      if (lines.length < 2) continue; // does not wrap
      const full = lines.slice(0, -1);
      const perLine = Math.round(full.reduce((sum, line) => sum + line.chars, 0) / full.length);
      if (perLine > max) {
        found.push({
          selector: ps.selectorOf(block),
          message: `About ${perLine} characters a line; prose should have at most ${max}`,
        });
      }
    }
    return found;
  }, MAX);
}
