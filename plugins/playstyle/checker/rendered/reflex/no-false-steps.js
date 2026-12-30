// reflex/no-false-steps: 01, 02, 03 only beside real steps, done in that order.
//
// A script cannot read whether steps are real, so it goes by what the page says. It reports a
// run of three or more labels 01, 02, 03 in page order, styled alike: a zero-padded number
// alone, with a sign (/ . # - ( ) [ ] :), or at the start of a text of up to 80 characters; or
// three or more ::before with a `decimal-leading-zero` counter. One finding for each run.
//
// Left alone on purpose: items inside an `ol`; a run whose section heading (or the text just
// before or after that heading), or a short text beside the numbers, says they are steps
// (paso, como funciona, como empezar, step, how it works, getting started ...); dates, times,
// prices, phone numbers, versions, a slide counter (01 / 05), table data, and numbers that are
// all a link or a button holds (pagination).
//
// Known limits: real steps that no word announces are reported (put them in an `ol`). Labels
// that are not zero-padded, drawn in a picture or an SVG, or styled unlike each other are not
// seen. A counter's values are not read: every ::before of the same counter is taken as a run.
export const id = 'reflex/no-false-steps';

export async function check(page) {
  return page.evaluate(() => {
    const ps = window.__playstyle;
    const SHORT = 80;
    const fold = (text) => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/\s+/g, ' ').trim();
    const STEPS = /\b(pasos?|steps?|como funciona|como empezar|como arrancar|how it works|how to (get )?start(ed)?|getting started)\b/;
    // 0N, between signs or followed by the words of a label.
    const LABEL = /^[\s#/.([\-–—|·]*0([1-9])([\s/.)\]:#\-–—|·]*)(.*)$/s;
    const NOT_A_LABEL =
      /^(\d|(h|hs|am|pm|min|seg|sec|kg|km|cm|mm|gb|mb|usd|ars|eur|de|of)\b|(ene|feb|mar|abr|may|jun|jul|ago|sep|set|oct|nov|dic|jan|apr|aug|dec)\b|(enero|febrero|marzo|abril|mayo|junio|julio|agosto|septiembre|octubre|noviembre|diciembre|january|february|march|april|june|july|august|september|october|november|december)\b)/;

    const blockOf = (el) => {
      let block = el;
      while (block.parentElement && ['inline', 'contents'].includes(getComputedStyle(block).display)) {
        block = block.parentElement;
      }
      return block;
    };
    const styleKey = (cs) => `${cs.fontSize} ${cs.fontWeight} ${cs.fontFamily}`;
    const data = 'table, [role="table"], [role="grid"]';

    const blocks = new Map();
    for (const { node, el } of ps.textNodes(document.body)) {
      if (el.closest('svg')) continue;
      const block = blockOf(el);
      if (!blocks.has(block)) blocks.set(block, { first: el, parts: [] });
      blocks.get(block).parts.push(node.nodeValue.trim());
    }

    const labels = [];
    for (const [block, { first, parts }] of blocks) {
      const text = parts.join(' ');
      if (text.length > SHORT || block.closest(data)) continue;
      const m = LABEL.exec(text);
      if (!m) continue;
      const [, digit, sign, rest] = m;
      // A time, a date, a version or a counter goes on with a sign and a digit.
      if (NOT_A_LABEL.test(fold(rest)) || (rest && !sign)) continue;
      const control = first.closest('a[href], button');
      if (!rest && control && control.textContent.trim() === text) continue;
      labels.push({ el: block, value: Number(digit), key: `${block.localName} ${styleKey(getComputedStyle(first))} ${!rest}` });
    }

    // Counters drawn by CSS.
    const counted = [];
    for (const el of document.body.querySelectorAll('*')) {
      const before = getComputedStyle(el, '::before');
      const counter = /counters?\(\s*([\w-]+)[^)]*decimal-leading-zero/.exec(before.content);
      if (!counter || !ps.isRendered(el) || ps.isSrOnly(el) || el.closest(data)) continue;
      counted.push({ el, key: `counter ${counter[1]} ${styleKey(before)}` });
    }

    const runs = [];
    for (const label of labels) {
      const open = [...runs].reverse().find((r) => r.key === label.key && r.items.at(-1).value === label.value - 1);
      if (open) open.items.push(label);
      else if (label.value === 1) runs.push({ key: label.key, items: [label] });
    }
    for (const key of new Set(counted.map((c) => c.key))) {
      runs.push({ key, items: counted.filter((c) => c.key === key) });
    }

    const commonOf = (els) => {
      let common = els[0];
      while (!els.every((el) => common.contains(el))) common = common.parentElement;
      return common;
    };
    const textOf = (el) => (el ? fold(ps.textNodes(el).map(({ node }) => node.nodeValue).join(' ')) : '');
    const says = (el) => {
      const text = textOf(el);
      return text.length <= SHORT && STEPS.test(text);
    };

    // The heading of the section of the run: the last one before the first label, looked for
    // from the box that holds the whole run outwards.
    const headingOf = (common, els) => {
      for (let scope = common; scope; scope = scope.parentElement) {
        const before = [...scope.querySelectorAll('h1, h2, h3, h4, h5, h6')].filter(
          (h) =>
            ps.isRendered(h) &&
            !els.some((el) => h.contains(el) || el.contains(h)) &&
            h.compareDocumentPosition(els[0]) & Node.DOCUMENT_POSITION_FOLLOWING,
        );
        if (before.length) return before.at(-1);
      }
      return null;
    };

    const found = [];
    for (const { items } of runs) {
      if (items.length < 3) continue;
      const els = items.map((item) => item.el);
      if (els.every((el) => el.closest('ol'))) continue;
      const common = commonOf(els);
      const heading = headingOf(common, els);
      if (heading) {
        if (STEPS.test(textOf(heading))) continue;
        if (says(heading.previousElementSibling) || says(heading.nextElementSibling)) continue;
      }
      // Beside a number: the number's own text, and its neighbours.
      if (els.some((el) => says(el) || says(el.previousElementSibling) || says(el.nextElementSibling))) continue;
      const shown = items.length > 3 ? `01 to ${String(items.length).padStart(2, '0')}` : '01, 02, 03';
      found.push({
        selector: ps.selectorOf(common),
        message: `${items.length} labels numbered ${shown} on things that nothing calls steps: drop the numbers, or if they are real steps put them in an ol`,
      });
    }
    return found;
  });
}
