// finish/page-identity: the page has its language, a title, a description and a picture for
// when its link is shared.
// Reports, one finding each, when it lacks or is empty: `lang` on <html> (selector `html`),
// the title, `meta name="description"` and `og:image` or `twitter:image` (selector `head`).
// Looks once for each page, at the first width of the run.
//
// Left alone:
// - a drawing, which has no page to share: it has `<meta name="playstyle:size">`;
// - `property` or `name` for the picture, and its `:url` and `:secure_url` forms;
// - a tag outside <head>.
//
// Known limits: the rule reads the page as it is, so a tag that a script writes after the load
// counts, although most programs that show a shared link run no script and will not see it.
// The picture is not requested: an address that answers nothing passes. `lang` is not checked
// to name a real language.
export const id = 'finish/page-identity';

export function appliesAt({ width, widths }) {
  return width === widths[0];
}

export async function check(page) {
  return page.evaluate(() => {
    if (document.querySelector('meta[name="playstyle:size"]')) return [];
    const filled = (value) => !!value && value.trim() !== '';
    const metas = [...document.querySelectorAll('meta')];
    const has = (keys) =>
      metas.some((meta) => {
        const names = [meta.getAttribute('name'), meta.getAttribute('property')];
        return names.some((n) => n && keys.includes(n.trim().toLowerCase())) && filled(meta.getAttribute('content'));
      });
    const found = [];
    const lacks = (selector, message) => found.push({ selector, message });
    if (!filled(document.documentElement.getAttribute('lang'))) {
      lacks('html', 'The page declares no language; add lang to <html>');
    }
    if (!filled(document.title)) lacks('head', 'The page has no title; add a <title> that names it');
    if (!has(['description'])) {
      lacks('head', 'The page has no description; add <meta name="description"> with what it offers');
    }
    if (!has(['og:image', 'og:image:url', 'og:image:secure_url', 'twitter:image', 'twitter:image:src'])) {
      lacks('head', 'The page has no picture for when its link is shared; add <meta property="og:image">');
    }
    return found;
  });
}
