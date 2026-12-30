// reflex/short-opening: the first section holds one heading, at most two actions and at
// most 60 words, pictures of the product not counted.
//
// Looks at the opening (`ps.opening`) and gives one finding for each of the three limits it
// passes. The words of the actions count. A word is a run with a letter or a digit, so a
// lone "·" or arrow is not one. Text that waits for a scroll reveal counts too.
//
// Not counted: the site's bar and any nav; pictures (figure, [role="img"], svg, canvas,
// aria-hidden parts); a drawn mock of the product (a framed box of 200 x 150 px or more
// beside the text, with no control of its own); hidden and screen-reader text.
//
// Left alone: no h1, and a page whose opening cannot be told.
// Known limits: a mock that is not marked as a picture and has no frame, or has real
// controls, is counted; a framed box of plain text beside the heading is taken for a mock;
// a text link that is not drawn as a button is not an action.
export const id = 'reflex/short-opening';

const MAX_ACTIONS = 2;
const MAX_WORDS = 60;

export async function check(page) {
  return page.evaluate(
    ({ maxActions, maxWords }) => {
      const ps = window.__playstyle;
      const opening = ps.opening();
      if (!opening) return [];
      const mocks = ps.drawnMocks(opening);
      const counted = (el) => !ps.isPictured(el, mocks) && !ps.inSiteBar(el);

      const headings = [...opening.querySelectorAll('h1, h2, h3, h4, h5, h6, [role="heading"]')].filter(
        (h) => counted(h) && ps.isRendered(h) && !ps.isSrOnly(h) && !ps.isInert(h),
      );
      const actions = ps.actionsIn(opening, mocks);

      // Text nodes are joined, so a word split over two inline elements stays one.
      let text = '';
      let lastBlock = null;
      const blockOf = (el) => {
        let e = el;
        while (e !== opening && /^(inline|contents)$/.test(getComputedStyle(e).display)) e = e.parentElement;
        return e;
      };
      for (const { node, el } of ps.textNodes(opening)) {
        if (!counted(el) || el.closest('[hidden], [inert]')) continue;
        const block = blockOf(el);
        const broken = (node.previousSibling ?? el.previousSibling)?.nodeName === 'BR';
        text += (block !== lastBlock || broken ? ' ' : '') + node.nodeValue;
        lastBlock = block;
      }
      for (const a of actions) if (a.localName === 'input') text += ` ${a.value}`;
      const words = text.split(/\s+/).filter((w) => /[\p{L}\p{N}]/u.test(w)).length;

      const selector = ps.selectorOf(opening);
      const found = [];
      const add = (message) => found.push({ selector, message });
      if (headings.length > 1) {
        add(`The first section holds ${headings.length} headings; keep one and move the rest further down`);
      }
      if (actions.length > maxActions) {
        add(`The first section holds ${actions.length} actions; keep at most ${maxActions}`);
      }
      if (words > maxWords) {
        add(`The first section holds ${words} words; cut it to ${maxWords} at most`);
      }
      return found;
    },
    { maxActions: MAX_ACTIONS, maxWords: MAX_WORDS },
  );
}
