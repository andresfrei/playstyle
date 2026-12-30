// finish/steady-pictures: pictures keep their place while they load, and the ones of the
// first screen do not load late. Looks at every width.
//
// It reads the page at rest, at its top, so it runs before the rules that scroll (see index.js).
//
// (a) A rendered `img` or `video` is reported when nothing reserves its place, also one that
// has not loaded and takes 0 x 0 px. It is reserved by:
// - a height in CSS or in the `height` attribute (a percentage only when the parent's height
//   is definite);
// - an aspect-ratio (also the one that `width` and `height` attributes give) with a width: set,
//   or given by a column flex box or by flex growth;
// - its own absolute or fixed position;
// - flex growth in a column of definite height (with `min-height: 0`, clipping, or room to
//   spare), or a grid with rows of a set height (`grid-auto-rows`, `grid-template-rows`);
// - an ancestor below the section with any of these, or a height or an aspect-ratio. A top
//   block of the page is read too; a section only for its absolute or fixed position.
// (b) A picture seen in the first screen (a third of its height, or 100 px) is not
// `loading="lazy"`.
//
// Left alone: hidden pictures and the ones inside a box for screen readers; pictures under
// 40 px high (one that did not load yet, only when it has a width under 100 px); broken ones
// (floor/no-load-errors); `data:` and `blob:` sources; an image with no source; a video with no
// source, or one with `preload="none"` and no poster or autoplay, which keeps its default size;
// an image that a flex row stretches beside a neighbour as tall as the picture. For (b): icons
// under 40 px, and pictures at opacity 0 (a slide that waits).
//
// Known limits:
// - misses: an ancestor with a set height keeps what follows it, so what moves inside it is not
//   seen; an ancestor with an aspect-ratio and no clipping can still grow with a taller
//   picture; a percentage inside a stretched flex or grid item is taken as definite; a picture
//   covered by another (a stacked slide) is taken as seen; a width that is a percentage of a
//   box that takes its width from the picture reserves nothing;
// - in a stretched row, a neighbour's height is read without the outer margins of its content,
//   and a picture that has not loaded is left alone beside any neighbour of 40 px or more.
// At most 20 findings for each page and width.
export const id = 'finish/steady-pictures';

const MAX = 20;

export async function check(page) {
  return page.evaluate((max) => {
    const ps = window.__playstyle;
    const styleOf = (el, name) => el.computedStyleMap().get(name)?.toString() ?? 'auto';
    const isLength = (value) => /\d/.test(value) && !/content|fill|stretch|^auto$/.test(value);
    const outOfFlow = (el) => ['absolute', 'fixed'].includes(getComputedStyle(el).position);
    const isColumn = (box) => /flex$/.test(box.display) && box.flexDirection.startsWith('column');
    const clips = (cs) => cs.overflowX !== 'visible' || cs.overflowY !== 'visible';

    // A flex or grid item that its container stretches: its height is set from outside.
    const stretched = (el) => {
      const parent = el.parentElement;
      if (!parent) return false;
      const box = getComputedStyle(parent);
      const self = getComputedStyle(el).alignSelf;
      const align = self === 'auto' ? box.alignItems : self;
      if (!/^(normal|stretch)$/.test(align)) return false;
      if (/grid$/.test(box.display)) return true;
      return /flex$/.test(box.display) && box.flexDirection.startsWith('row');
    };

    // Is the height of this box known before its content is?
    const definite = (el) => {
      if (!el) return true;
      const height = styleOf(el, 'height');
      if (isLength(height)) return !height.includes('%') || definite(el.parentElement);
      if (height !== 'auto') return false;
      const cs = getComputedStyle(el);
      if (outOfFlow(el) && styleOf(el, 'top') !== 'auto' && styleOf(el, 'bottom') !== 'auto') return true;
      return cs.aspectRatio !== 'auto' || stretched(el);
    };
    const setHeight = (el) => {
      const height = styleOf(el, 'height');
      return isLength(height) && (!height.includes('%') || definite(el.parentElement));
    };

    const hasWidth = (el) => {
      if (isLength(styleOf(el, 'width'))) return true;
      const cs = getComputedStyle(el);
      const box = el.parentElement && getComputedStyle(el.parentElement);
      if (!box || !/flex$/.test(box.display)) return false;
      if (isColumn(box)) return /^(normal|stretch)$/.test(cs.alignSelf === 'auto' ? box.alignItems : cs.alignSelf);
      return Number(cs.flexGrow) > 0 || cs.flexBasis !== 'auto';
    };
    const sized = (el) =>
      outOfFlow(el) || setHeight(el) || (getComputedStyle(el).aspectRatio !== 'auto' && hasWidth(el));

    // What is inside a box, with its padding and borders, whatever height the box has.
    const insideHeight = (el) => {
      const range = document.createRange();
      range.selectNodeContents(el);
      const cs = getComputedStyle(el);
      return range.getBoundingClientRect().height +
        ['paddingTop', 'paddingBottom', 'borderTopWidth', 'borderBottomWidth'].reduce((sum, k) => sum + parseFloat(cs[k]), 0);
    };
    // The height a box takes by itself, also when the box is stretched.
    const contentHeight = (el) =>
      el.matches('img, video') || setHeight(el) || !stretched(el) ? el.getBoundingClientRect().height : insideHeight(el);
    // The height a loaded picture takes at its width, or null when it is not known yet.
    const ownHeight = (el) => {
      const [w, h] = el.localName === 'img' ? [el.naturalWidth, el.naturalHeight] : [el.videoWidth, el.videoHeight];
      return w > 0 && h > 0 ? (el.getBoundingClientRect().width * h) / w : null;
    };

    // A picture that a flex row stretches, beside a neighbour that sets the height of the row.
    const heldByRow = (el) => {
      if (!/flex$/.test(getComputedStyle(el.parentElement).display) || !stretched(el)) return false;
      const need = ownHeight(el) ?? 40;
      return [...el.parentElement.children].some(
        (s) => s !== el && !outOfFlow(s) && ps.isRendered(s) && !(s.matches('img, video') && !sized(s)) &&
          contentHeight(s) >= need - 1,
      );
    };

    // Held by the box around it: flex growth in a column, or a grid row of a set height.
    const heldByParent = (el) => {
      const parent = el.parentElement;
      if (!parent) return false;
      const box = getComputedStyle(parent);
      const cs = getComputedStyle(el);
      if (isColumn(box) && Number(cs.flexGrow) > 0 && (setHeight(parent) || (outOfFlow(parent) && definite(parent)))) {
        const media = el.matches('img, video');
        // Chromium gives every picture `overflow: clip`, which lifts no floor.
        if (styleOf(el, 'min-height') === '0px' || (!media && clips(cs))) return true;
        // Otherwise the content sets a floor: held only when there is room to spare.
        const need = media ? ownHeight(el) : insideHeight(el);
        return need === null || el.getBoundingClientRect().height > need + 1;
      }
      if (!/grid$/.test(box.display)) return false;
      if (/^\d+(\.\d+)?px$/.test(box.gridAutoRows)) return true;
      const rows = styleOf(parent, 'grid-template-rows');
      if (!/^(\s|[\d.]+px|repeat\(\d+, [\d.]+px\))+$/.test(rows)) return false;
      // Counted in the template: the used value also lists the rows the grid adds by itself.
      const tracks = rows.replace(/repeat\((\d+), ([\d.]+px)\)/g, (_, n, size) => Array(Number(n)).fill(size).join(' '));
      const cells = tracks.trim().split(/\s+/).length * box.gridTemplateColumns.split(' ').length;
      return [...parent.children].filter((c) => !outOfFlow(c) && ps.isRendered(c)).length <= cells;
    };

    const reserved = (el) => {
      if (sized(el) || heldByParent(el) || heldByRow(el)) return true;
      for (let a = el.parentElement; a; a = a.parentElement) {
        if (/^(picture|a|span)$/.test(a.localName) && getComputedStyle(a).display === 'inline') continue;
        if (outOfFlow(a)) return true;
        // Where the walk stops, only the position of the section counts.
        if (a.matches('section, header, footer, main, body, html')) return false;
        if (getComputedStyle(a).aspectRatio !== 'auto' || setHeight(a) || heldByParent(a)) return true;
      }
      return false;
    };

    const own = (src) => !!src && !/^(data|blob):/i.test(src);
    const loadsLate = (el) => {
      if (el.localName === 'img') {
        const src = el.currentSrc || el.getAttribute('src') || el.getAttribute('srcset');
        if (!own(src)) return false;
        const broken = el.complete && el.naturalWidth === 0 && !/\.svg([?#]|$)/i.test(src);
        return !broken;
      }
      const src = el.currentSrc || el.getAttribute('src') || el.querySelector('source')?.getAttribute('src');
      if (!own(src) && !el.getAttribute('poster')) return false;
      return !(el.preload === 'none' && !el.autoplay && !el.getAttribute('poster'));
    };

    // Inside a box of 1 px or less that hides it, kept for screen readers.
    const inSrOnly = (el) => {
      for (let a = el.parentElement; a && a !== document.body; a = a.parentElement) {
        const r = a.getBoundingClientRect();
        const cs = getComputedStyle(a);
        if (r.width <= 1 && r.height <= 1 && (outOfFlow(a) || clips(cs))) return true;
      }
      return false;
    };

    // The part of the element's box inside the first screen.
    const seen = (el) => {
      const r = el.getBoundingClientRect();
      let fixed = false;
      for (let a = el; a; a = a.parentElement) fixed ||= getComputedStyle(a).position === 'fixed';
      const dx = fixed ? 0 : scrollX;
      const dy = fixed ? 0 : scrollY;
      let left = Math.max(r.left + dx, 0);
      let right = Math.min(r.right + dx, innerWidth);
      let top = Math.max(r.top + dy, 0);
      let bottom = Math.min(r.bottom + dy, innerHeight);
      for (let a = el.parentElement; a && a !== document.body && a !== document.documentElement; a = a.parentElement) {
        if (!clips(getComputedStyle(a))) continue;
        const box = a.getBoundingClientRect();
        left = Math.max(left, box.left + dx);
        right = Math.min(right, box.right + dx);
        top = Math.max(top, box.top + dy);
        bottom = Math.min(bottom, box.bottom + dy);
      }
      return { width: right - left, height: bottom - top };
    };

    const found = [];
    for (const el of document.querySelectorAll('img, video')) {
      if (found.length >= max) break;
      if (!ps.isRendered(el) || inSrOnly(el) || !loadsLate(el)) continue;
      const waiting = el.localName === 'img' && !el.complete;
      // One that has not loaded may take 0 x 0 px, which is not a box for screen readers.
      if (!waiting && ps.isSrOnly(el)) continue;
      const r = el.getBoundingClientRect();
      const width = Math.round(r.width);
      const height = Math.round(r.height);
      const kind = el.localName === 'img' ? 'picture' : 'video';
      const small = waiting ? r.width > 0 && r.width < 100 : r.height < 40;
      if (!small && !reserved(el)) {
        const which = waiting ? `this picture, which has not loaded yet and takes ${width} x ${height} px` : `this ${kind} of ${width} x ${height} px`;
        found.push({
          selector: ps.selectorOf(el),
          message: `Nothing reserves the place of ${which}, so the page jumps when it loads; give it width and height attributes or an aspect-ratio`,
        });
      }
      if (found.length >= max) break;
      if (el.localName !== 'img' || el.getAttribute('loading')?.toLowerCase() !== 'lazy') continue;
      if (r.width < 40 || r.height < 40 || ps.opacityOf(el) < 0.05) continue;
      const shown = seen(el);
      if (shown.height < Math.min(r.height / 3, 100) || shown.width < Math.min(r.width / 3, 100)) continue;
      found.push({
        selector: ps.selectorOf(el),
        message: `This picture is loading="lazy" and ${Math.round(shown.height)} of its ${height} px are in the first screen, so it shows late; remove loading="lazy"`,
      });
    }
    return found;
  }, MAX);
}
