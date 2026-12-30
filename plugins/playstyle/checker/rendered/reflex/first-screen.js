// reflex/first-screen: the main heading and the main action are seen whole without scrolling.
//
// Looks twice: on a phone (a run width of 480 px or less) in a window of that width x 844,
// and, at the widest width of the run when it is 1024 px or more, in a window of 1280 x 800.
// The finding carries the width of the run, so the message says the size it looked at.
// Reports one finding for the heading and one for the action, when its box ends outside the
// window by more than 1 px.
//
// The main heading is the first h1 that can be seen. The main action is the first action
// with a solid background in the opening (`ps.opening`), else the first action of the
// opening, else the first action after the heading. A page with no action has only its
// heading judged.
//
// Left alone: no h1, and a page whose opening cannot be told.
// Known limits: what covers them (a cookie notice, a fixed bar) is not seen; a text link
// that is not drawn as a button is not an action; a part still moved by a script or an
// animation is measured where it is.
import { atViewport } from '../viewport.js';

export const id = 'reflex/first-screen';

const PHONE = 480;
const WIDE = 1024;

const sizeFor = ({ width, widths }) => {
  if (width <= PHONE) return { width, height: 844 };
  if (width >= WIDE && width === Math.max(...(widths ?? [width]))) return { width: 1280, height: 800 };
  return null;
};

export function appliesAt(ctx) {
  return sizeFor(ctx) !== null;
}

export async function check(page, ctx) {
  const size = sizeFor(ctx);
  return atViewport(page, size, () =>
    page.evaluate(({ width, height }) => {
      const ps = window.__playstyle;
      const opening = ps.opening();
      if (!opening) return [];
      const h1 = ps.mainHeading();
      const solid = (el) => {
        const cs = getComputedStyle(el);
        return cs.backgroundImage.includes('gradient') || ps.parseColor(cs.backgroundColor)[3] >= 0.9;
      };
      const actions = ps.actionsIn(opening, ps.drawnMocks(opening));
      const action =
        actions.find(solid) ??
        actions[0] ??
        ps
          .actionsIn(document.body)
          .find((a) => h1.compareDocumentPosition(a) & Node.DOCUMENT_POSITION_FOLLOWING);

      const found = [];
      for (const [el, name] of [
        [h1, 'main heading'],
        [action, 'main action'],
      ]) {
        if (!el) continue;
        const r = el.getBoundingClientRect();
        const past = {
          below: r.bottom - innerHeight,
          'past the right edge': r.right - innerWidth,
          'past the left edge': -r.left,
          'above the top': -r.top,
        };
        const [side, px] = Object.entries(past).sort((a, b) => b[1] - a[1])[0];
        if (px <= 1) continue;
        const label = name === 'main action' ? ` ("${ps.labelOf(el).replace(/\s+/g, ' ').slice(0, 40)}")` : '';
        const where =
          side === 'below' && r.top >= innerHeight
            ? `starts ${Math.round(r.top - innerHeight)} px below the first screen and ends ${Math.round(px)} px below it`
            : side === 'below'
              ? `is cut: it ends ${Math.round(px)} px below the first screen`
              : `goes ${Math.round(px)} px ${side}`;
        found.push({
          selector: ps.selectorOf(el),
          message: `At ${width} x ${height} the ${name}${label} ${where}; make the first section fit so it is seen without scrolling`,
        });
      }
      return found;
    }, size),
  );
}
