// floor/live-links: every link leads somewhere.
// Looks at every `a` with an href (also `xlink:href` in an inline svg) and `area[href]`, also in
// a closed menu or dialog, at every width. Reports a link whose address:
// - is empty or only spaces;
// - is `#` or `#!` alone, or has nothing after the `#` on this same page (`/#`, `page.html#`);
// - is a `javascript:` that does nothing (`javascript:;`, `void(0)`, `void('')`, `undefined`);
// - is `mailto:` or `tel:` with nothing after it;
// - cannot be read as an address (`https://`);
// - names a part of this same page (`#id`, `/#id` or the full address with the same origin,
//   path and query) that no element has, as an `id` or an `a[name]`, read as HTML reads it.
//
// A Floor rule can never be waived, so it reports only what is certain. Left alone:
// - `#top` (the top of the page), a text fragment (`#:~:text=`), and the part before `:~:`;
// - a router's address: `#/...`, `#!...`, or a fragment with `=` (`#tab=price`);
// - an `a` with the role of a control (button, tab, menu item, switch, checkbox, radio,
//   option), and an `a` with no href;
// - links to other pages (also another query, or another page given by `<base>`): not requested;
// - a missing `#name` that an element carries as `data-anchor` (fullPage.js), or that an open
//   shadow root has as an id;
// - a missing `#name` on a link that a library opens something with (`data-bs-toggle`,
//   `data-toggle`, `data-bs-target`, `popovertarget`, `commandfor`, or `aria-controls` naming
//   an element that exists).
//
// Known limits:
// - a hash router read by a script (`#about`) cannot be told from a dead link: write `#/about`;
// - `#` and `javascript:void(0)` with a click handler are reported, as the rule's words say:
//   use a `button`. A widget of others in the page is read like the rest;
// - a part that exists but is not shown at this width passes, since a script may show it;
// - a part that a script adds after the load is missed, so its link is reported;
// - links inside shadow roots are not looked at, and a closed shadow root cannot be seen.
// At most 20 findings for each page and width.
export const id = 'floor/live-links';

const MAX = 20;

export async function check(page) {
  return page.evaluate((max) => {
    const ps = window.__playstyle;
    const found = [];
    const ROLES = /^(button|tab|menuitem|menuitemcheckbox|menuitemradio|switch|checkbox|radio|option)$/;
    const OPENERS = ['data-bs-toggle', 'data-toggle', 'data-bs-target', 'popovertarget', 'commandfor'];
    const here = document.URL.split('#')[0];
    const isAnchor = (e, name) => e.localName === 'a' && e.getAttribute('name') === name;
    const named = (name) =>
      !!document.getElementById(name) || [...document.getElementsByName(name)].some((e) => isAnchor(e, name));
    let roots = null;
    const inShadow = (name) => {
      if (!roots) {
        roots = [];
        const walk = (root) => {
          for (const e of root.querySelectorAll('*')) {
            if (!e.shadowRoot) continue;
            roots.push(e.shadowRoot);
            walk(e.shadowRoot);
          }
        };
        walk(document);
      }
      return roots.some((r) => r.getElementById(name) || [...r.querySelectorAll('a[name]')].some((e) => isAnchor(e, name)));
    };
    const anchored = (name) =>
      [...document.querySelectorAll('[data-anchor]')].some((e) => e.getAttribute('data-anchor') === name);
    const opens = (el) =>
      OPENERS.some((a) => el.hasAttribute(a)) ||
      (el.getAttribute('aria-controls') ?? '').split(/\s+/).some((i) => i && document.getElementById(i));

    // As HTML does: each %XX is a byte, a lone % stays, and the bytes are read as UTF-8.
    const percentDecode = (text) => {
      const source = new TextEncoder().encode(text);
      const bytes = [];
      for (let i = 0; i < source.length; i++) {
        const hex = source[i] === 37 ? String.fromCharCode(source[i + 1] ?? 0, source[i + 2] ?? 0) : '';
        if (/^[0-9a-f]{2}$/i.test(hex)) {
          bytes.push(parseInt(hex, 16));
          i += 2;
        } else bytes.push(source[i]);
      }
      return new TextDecoder().decode(new Uint8Array(bytes));
    };

    // What is wrong with the address, or null when it is fine or cannot be decided.
    const problem = (href, el) => {
      const value = href.replace(/^[\u0000-\u0020]+|[\u0000-\u0020]+$/g, '');
      const short = value.slice(0, 60);
      if (value === '') return 'has an empty href';
      if (value === '#' || value === '#!') return `points to "${value}" alone`;
      if (/^javascript:/i.test(value)) {
        const code = percentDecode(value.slice(11)).trim();
        const nothing = /^(void\s*(\(\s*(0|''|""|``|undefined|null|false)?\s*\)|0)|undefined)?[\s;]*$/.test(code);
        return nothing ? `has the href "${short}", which does nothing` : null;
      }
      if (/^(mailto|tel):$/i.test(percentDecode(value).replace(/\s+/g, ''))) {
        return `has the href "${short}" with nothing after it`;
      }
      let url;
      try {
        url = new URL(value, document.baseURI);
      } catch {
        // A relative address cannot be read either against a base such as `data:`.
        const readable = /^[a-z][a-z0-9+.-]*:/i.test(value) || /^(https?|file):/.test(document.baseURI);
        return readable ? `has the href "${short}", which no browser can read` : null;
      }
      if (!url.href.includes('#') || url.href.split('#')[0] !== here) return null;
      const raw = url.href.slice(url.href.indexOf('#') + 1);
      if (raw === '' || raw === '!') return `has the href "${short}", with nothing after the "#"`;
      const fragment = raw.split(':~:')[0];
      if (fragment === '' || /^[/!]/.test(fragment) || fragment.includes('=')) return null;
      const decoded = percentDecode(fragment);
      if (decoded.toLowerCase() === 'top') return null;
      if ([fragment, decoded].some((name) => named(name) || anchored(name) || inShadow(name))) return null;
      if (opens(el)) return null;
      return `points to "#${decoded.slice(0, 60)}" and no element of the page has that id`;
    };

    const textOf = (el) => {
      const text = el.textContent.trim() || el.getAttribute('aria-label') || el.getAttribute('alt') ||
        el.querySelector('img[alt]')?.alt || '';
      return text.replace(/\s+/g, ' ').trim().slice(0, 40);
    };

    for (const el of document.querySelectorAll('a[*|href], area[href]')) {
      const role = (el.getAttribute('role') ?? '').trim().split(/\s+/)[0].toLowerCase();
      if (ROLES.test(role)) continue;
      const href = el.getAttribute('href') ?? el.getAttributeNS('http://www.w3.org/1999/xlink', 'href');
      if (href === null) continue;
      const why = problem(href, el);
      if (!why) continue;
      const text = textOf(el);
      found.push({
        selector: ps.selectorOf(el),
        message: `${text ? `The link "${text}"` : 'A link with no text'} ${why}; point it to a part or a page that exists, or make it a button`,
      });
      if (found.length >= max) break;
    }
    return found;
  }, MAX);
}
