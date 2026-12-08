// floor/min-text-size: running text at least 13 px, functional text at least 11 px.
// Functional text is the text of controls and labels: inside a button, label, th,
// summary, legend, caption, figcaption, small, nav, an option, or an element with a
// button, tab, menuitem or navigation role; and any text block of fewer than 60
// characters. Everything else is running text. The size is the computed font size.
// Text inside an <svg> (chart labels) is not checked: its size is scaled by the viewBox.
export const id = 'floor/min-text-size';

export async function check(page) {
  return page.evaluate(() => {
    const RUNNING_MIN = 13;
    const FUNCTIONAL_MIN = 11;
    const ps = window.__playstyle;
    const FUNCTIONAL =
      'button, label, th, summary, legend, caption, figcaption, small, nav, option, ' +
      '[role="button"], [role="tab"], [role="menuitem"], [role="navigation"]';
    const blockOf = (el) => {
      for (let e = el; e && e !== document.body; e = e.parentElement) {
        if (getComputedStyle(e).display !== 'inline') return e;
      }
      return document.body;
    };
    const found = [];
    const seen = new Set();
    for (const { el } of ps.textNodes(document.body)) {
      if (seen.has(el) || el.closest('svg')) continue;
      seen.add(el);
      const size = parseFloat(getComputedStyle(el).fontSize);
      if (size >= RUNNING_MIN) continue;
      const functional = !!el.closest(FUNCTIONAL) || blockOf(el).textContent.trim().length < 60;
      const min = functional ? FUNCTIONAL_MIN : RUNNING_MIN;
      if (size < min) {
        found.push({
          selector: ps.selectorOf(el),
          message: `${functional ? 'Functional' : 'Running'} text is ${size}px, below ${min}px`,
        });
      }
    }
    return found;
  });
}
