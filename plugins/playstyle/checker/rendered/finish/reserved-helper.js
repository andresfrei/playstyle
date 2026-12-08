// finish/reserved-helper: field helper and error text reserve their space.
// For each visible field, it finds the helper and error elements: those named by
// aria-describedby or aria-errormessage, and the siblings in the field's wrapper that
// carry role="alert", aria-live, or a data-error, data-helper or data-hint attribute, or
// a class named error, helper, hint or help. Each one must take up space at rest, even
// when empty: not display none, not [hidden], and not zero height.
// Not seen here: an error element that the app adds to the page only when an error
// happens, since nothing of it exists at rest.
export const id = 'finish/reserved-helper';

export async function check(page) {
  return page.evaluate(() => {
    const ps = window.__playstyle;
    const found = [];
    const reported = new Set();
    const HELPER =
      '[role="alert"], [aria-live], [data-error], [data-helper], [data-hint], ' +
      '[class*="error" i], [class*="helper" i], [class*="hint" i], [class*="help-" i], [class="help"]';
    const fields = document.querySelectorAll(
      'input:not([type="hidden"]):not([type="submit"]):not([type="button"]), select, textarea',
    );
    for (const field of fields) {
      if (!ps.isRendered(field) || ps.isSrOnly(field)) continue;
      const helpers = new Set();
      for (const attr of ['aria-describedby', 'aria-errormessage']) {
        for (const id of (field.getAttribute(attr) || '').split(/\s+/).filter(Boolean)) {
          const target = document.getElementById(id);
          if (target) helpers.add(target);
        }
      }
      const wrapper = field.parentElement;
      if (wrapper) {
        for (const sibling of wrapper.children) {
          if (sibling !== field && !sibling.contains(field) && sibling.matches(HELPER)) {
            helpers.add(sibling);
          }
        }
      }
      for (const helper of helpers) {
        if (reported.has(helper)) continue;
        const cs = getComputedStyle(helper);
        const reserved =
          !helper.hidden &&
          cs.display !== 'none' &&
          helper.getBoundingClientRect().height > 0;
        if (!reserved) {
          reported.add(helper);
          found.push({
            selector: ps.selectorOf(helper),
            message: 'Helper or error text takes no space at rest, so the layout jumps when it shows',
          });
        }
      }
    }
    return found;
  });
}
