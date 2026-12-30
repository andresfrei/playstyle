// finish/label-on-one-line: the text of a button, and of a link of the main navigation, does
// not wrap. At every width.
//
// Buttons are `window.__playstyle.isButton`. The main navigation is a `nav` or `header` of the
// site that starts in the first 200 px of the page. A label wraps when one run of text has
// boxes on two lines or more. A `<br>` or a block ends a run, so a title over a note is fine.
//
// Left alone on purpose: the head of an accordion (`aria-expanded`, `summary`, a button inside
// a heading), a button that holds a card or an option (over 60 characters, or with a heading,
// paragraph or list inside), what a tab panel holds, the footer's navigation, a side menu (in
// an `aside`, or with more than 15 links), and hidden or inert content.
//
// Known limits: a wrap between two inline blocks is not seen. A dropdown of the main navigation
// that has `aria-expanded`, and a button inside a tab panel, are not seen either.
export const id = 'finish/label-on-one-line';

export async function check(page) {
  return page.evaluate(() => {
    const ps = window.__playstyle;
    const LONG = 60;
    const CUT = 40;

    const navs = [...document.querySelectorAll('nav, header, [role="navigation"], [role="banner"]')].filter(
      (nav) =>
        ps.isRendered(nav) &&
        !nav.parentElement.closest('footer, aside, article, [role="contentinfo"]') &&
        !(nav.matches('header') && nav.parentElement.closest('main, section')) &&
        nav.getBoundingClientRect().top + window.scrollY < 200 &&
        nav.querySelectorAll('a[href]').length <= 15,
    );

    // The runs of text of an element: what flows on the same lines.
    const runsOf = (root) => {
      const runs = [[]];
      const walk = (el) => {
        for (const child of el.childNodes) {
          if (child.nodeType === 3) {
            if (/\S/.test(child.nodeValue)) runs.at(-1).push(child);
          } else if (child.nodeType === 1) {
            const display = getComputedStyle(child).display;
            const breaks = child.localName === 'br' || (display !== 'inline' && display !== 'contents');
            if (breaks) runs.push([]);
            if (child.localName !== 'svg' && ps.isRendered(child) && !ps.isSrOnly(child)) walk(child);
            if (breaks) runs.push([]);
          }
        }
      };
      walk(root);
      return runs.filter((run) => run.length > 0);
    };

    const linesOf = (run) => {
      const rects = [];
      for (const node of run) {
        const range = document.createRange();
        range.selectNodeContents(node);
        rects.push(...[...range.getClientRects()].filter((r) => r.width > 1 && r.height > 0));
      }
      rects.sort((a, b) => a.top - b.top);
      let lines = 0;
      let bottom = -Infinity;
      for (const r of rects) {
        // A new line starts under the middle of the box: mixed sizes on a line overlap more.
        if (r.top + r.height / 2 > bottom) {
          lines++;
          bottom = r.bottom;
        }
      }
      return lines;
    };

    const found = [];
    for (const el of document.querySelectorAll('button, [role="button"], a[href]')) {
      if (!ps.isButton(el) && !(el.matches('a') && navs.some((nav) => nav.contains(el)))) continue;
      if (!ps.isRendered(el) || ps.isSrOnly(el) || ps.isInert(el)) continue;
      if (el.matches('[aria-expanded]') || el.closest('summary, h1, h2, h3, h4, h5, h6, [role="tabpanel"]')) continue;
      if (el.querySelector('h1, h2, h3, h4, h5, h6, p, ul, ol')) continue;
      if (getComputedStyle(el).writingMode !== 'horizontal-tb') continue;
      const text = ps.textNodes(el).map(({ node }) => node.nodeValue).join(' ').replace(/\s+/g, ' ').trim();
      if (!text || text.length > LONG) continue;
      const lines = Math.max(...runsOf(el).map(linesOf), 0);
      if (lines < 2) continue;
      const shown = text.length > CUT ? `${text.slice(0, CUT).trimEnd()}...` : text;
      found.push({
        selector: ps.selectorOf(el),
        message: `The label "${shown}" wraps onto ${lines} lines: shorten it or give it room for one`,
      });
    }
    return found;
  });
}
