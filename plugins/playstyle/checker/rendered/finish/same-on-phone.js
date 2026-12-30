// finish/same-on-phone: what the desktop says, the phone says too: at most 40 words are missing.
// It runs once for each page, at the widest width of the run when that is 1024 px or more: it
// reads the text there, then in a window of 390 x 844, and compares.
//
// The desktop side is the text of the rendered blocks, without inert parts, menus (nav,
// role=navigation, role=menu, the site's header bar) and pictures (figure, role=img, svg). A
// figure with a blockquote (a testimonial) is text, whatever picture it has.
// Text wholly cut by a box of no height or width that hides what overflows counts on neither side.
// The phone side is every rendered text, menus and pictures included, plus what a reader can open:
// a closed <details>, what a rendered control names (aria-controls with aria-expanded, a tab, a
// popovertarget or commandfor) and a tab panel named by a rendered tab.
// A heading or a paragraph is one block, and a block reaches through inline and inline-block
// boxes, so a text split word by word is one.
//
// How words are counted, without case and accents:
// - a desktop block whose whole text is in the phone's text misses nothing;
// - in any other block, a word is there when it is part of three words in a row that the phone
//   also has in a row, or of a whole phone block. So a block cut in two, joined or moved misses
//   nothing, a reworded sentence misses only the words that changed (and those caught between
//   two changes), and a common word found somewhere else does not hide a lost paragraph;
// - a text shown twice on the desktop counts once, and once on the phone is enough.
//
// Opacity and transforms do not hide text here: a page may hide it until it is scrolled to.
//
// Known limits:
// - text in an image, a pseudo-element or a shadow root is not read;
// - text the phone opens with a script and no aria attributes counts as missing;
// - a sentence written anew for the phone counts as missing words, even with the same meaning;
// - a header that holds the h1 is read as content, not as the site's bar;
// - text that line-clamp cuts counts as there;
// - in a language without spaces between words, a whole sentence counts as one word;
// - a testimonial that a timer rotates with display: none: the ones not showing are not read;
// - a testimonial in a figure with no blockquote is read as a picture;
// - a text split word by word outside a heading and a paragraph, one box each, stays split.
import { atViewport } from '../viewport.js';

export const id = 'finish/same-on-phone';

const MAX_MISSING = 40;
const PHONE = { width: 390, height: 844 };

export function appliesAt({ width, widths }) {
  return width >= 1024 && width === Math.max(...widths);
}

// The text of each block of the page: `side` is 'desktop' or 'phone'.
function readBlocks(side) {
  const ps = window.__playstyle;

  const isBar = (el) => {
    if (el.matches('header, [role="banner"]')) {
      return !el.parentElement.closest('main, article, section, aside') && !el.querySelector('h1');
    }
    const cs = getComputedStyle(el);
    if (cs.position !== 'fixed' && cs.position !== 'sticky') return false;
    const box = el.getBoundingClientRect();
    // A bar at the top, also one that floats a little under it.
    return box.top <= 32 && box.height <= 160 && el.querySelectorAll('a[href]').length >= 2 && !el.querySelector('h1');
  };

  // Text wholly cut by a box of no height or no width that hides what overflows.
  const cut = (el) => {
    for (let e = el; e && e !== document.body; e = e.parentElement) {
      const cs = getComputedStyle(e);
      if (!/^(inline|contents)$/.test(cs.display)) {
        if (cs.overflowY !== 'visible' && e.clientHeight <= 1) return true;
        if (cs.overflowX !== 'visible' && e.clientWidth <= 1) return true;
      }
      if (cs.position === 'fixed') return false;
    }
    return false;
  };

  const skipped = new Map();
  const leftOut = (el) => {
    if (!el || el === document.body) return false;
    if (!skipped.has(el)) {
      skipped.set(
        el,
        el.matches('nav, [role="navigation"], [role="menu"], [role="menubar"], [role="img"], svg') ||
          // A figure with a quote is a testimonial; any other is a picture, a mock included.
          (el.matches('figure') && !el.querySelector('blockquote')) ||
          isBar(el) ||
          leftOut(el.parentElement),
      );
    }
    return skipped.get(el);
  };

  const blockOf = (el) => {
    // A heading or a paragraph is one block, also when a flex box splits it word by word.
    let e = el.closest('h1, h2, h3, h4, h5, h6, p');
    if (e) return e;
    e = el;
    while (e.parentElement && /^(inline$|inline-block$|contents$|ruby)/.test(getComputedStyle(e).display)) {
      e = e.parentElement;
    }
    return e;
  };

  // The box of a text inside its block, when it stands apart: a box that is not inline (a flex
  // item), or an inline-block with a margin or a padding.
  const boxOf = (el, block) => {
    for (let e = el; e && e !== block; e = e.parentElement) {
      const cs = getComputedStyle(e);
      if (/^(inline$|contents$|ruby)/.test(cs.display)) continue;
      const space = ['marginLeft', 'marginRight', 'paddingLeft', 'paddingRight'];
      if (cs.display !== 'inline-block' || space.some((name) => parseFloat(cs[name]) > 1)) return e;
    }
    return null;
  };

  const blocks = new Map();
  for (const { node, el } of ps.textNodes(document.body)) {
    if (side === 'desktop' && (ps.isInert(el) || leftOut(el))) continue;
    if (side === 'phone' && el.closest('[aria-hidden="true"]')) continue;
    // On both sides: a closed accordion is as closed on one as on the other.
    if (cut(el)) continue;
    const block = blockOf(el);
    if (!blocks.has(block)) blocks.set(block, { text: '', last: null });
    const entry = blocks.get(block);
    // Space, a <br> or a box set apart separates two pieces of text.
    const box = boxOf(el, block);
    if (entry.last) {
      const between = document.createRange();
      between.setStartAfter(entry.last);
      between.setEndBefore(node);
      if (/\s/.test(between.toString()) || between.cloneContents().querySelector('br') || box !== entry.box) {
        entry.text += ' ';
      }
    }
    entry.text += node.nodeValue;
    entry.last = node;
    entry.box = box;
  }
  const result = [...blocks].map(([el, { text }]) => ({ selector: ps.selectorOf(el), text }));

  if (side === 'phone') {
    const usable = (el) => ps.isRendered(el) && !el.closest('[aria-hidden="true"]');
    const openable = new Set(document.querySelectorAll('details'));
    const controls = document.querySelectorAll(
      '[aria-controls][aria-expanded], [role="tab"][aria-controls], [popovertarget], [commandfor]',
    );
    for (const control of controls) {
      if (!usable(control)) continue;
      const refs = ['aria-controls', 'popovertarget', 'commandfor'].map((name) => control.getAttribute(name) ?? '').join(' ');
      for (const ref of refs.split(/\s+/)) {
        const target = ref && document.getElementById(ref);
        if (target) openable.add(target);
      }
    }
    for (const panel of document.querySelectorAll('[role="tabpanel"][aria-labelledby]')) {
      const tab = document.getElementById(panel.getAttribute('aria-labelledby'));
      if (tab && usable(tab)) openable.add(panel);
    }
    for (const part of openable) {
      if (part.localName === 'details' && !usable(part)) continue;
      // Each text node is followed by a space, so that two paragraphs do not glue together.
      const walker = document.createTreeWalker(part, NodeFilter.SHOW_TEXT);
      let text = '';
      for (let n = walker.nextNode(); n; n = walker.nextNode()) {
        if (!n.parentElement.closest('script, style, template')) text += `${n.nodeValue} `;
      }
      result.push({ selector: '', text });
    }
  }
  return result;
}

const wordsOf = (text) => text.match(/[\p{L}\p{N}\p{M}]+(?:['’.,-][\p{L}\p{N}\p{M}]+)*/gu) ?? [];
const plain = (word) => word.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

export async function check(page) {
  const desktop = await page.evaluate(readBlocks, 'desktop');
  const phone = await atViewport(page, PHONE, () => page.evaluate(readBlocks, 'phone'));

  const line = (words) => ` ${words.join(' ')} `;
  const phoneBlocks = phone.map((b) => wordsOf(b.text).map(plain)).filter((w) => w.length > 0);
  const phoneText = line(phoneBlocks.flat());

  const seen = new Set();
  let missing = 0;
  let largest = null;
  for (const { selector, text } of desktop) {
    const written = wordsOf(text);
    const words = written.map(plain);
    const all = line(words);
    if (words.length === 0 || seen.has(all)) continue;
    seen.add(all);
    if (phoneText.includes(all)) continue;
    const there = words.map(() => false);
    for (let i = 0; i + 3 <= words.length; i++) {
      if (phoneText.includes(line(words.slice(i, i + 3)))) there.fill(true, i, i + 3);
    }
    for (const part of phoneBlocks) {
      if (part.length > words.length || !all.includes(line(part))) continue;
      for (let i = 0; i + part.length <= words.length; i++) {
        if (part.every((w, k) => w === words[i + k])) there.fill(true, i, i + part.length);
      }
    }
    const lost = written.filter((_, i) => !there[i]);
    missing += lost.length;
    if (!largest || lost.length > largest.lost.length) largest = { selector, lost };
  }

  if (missing <= MAX_MISSING) return [];
  const start = largest.lost.slice(0, 8).join(' ');
  return [
    {
      selector: largest.selector,
      message: `At 390 px ${missing} words of the desktop text are missing (at most ${MAX_MISSING}), the largest part starting "${start}": show them on the phone too, or let the reader open them`,
    },
  ];
}
