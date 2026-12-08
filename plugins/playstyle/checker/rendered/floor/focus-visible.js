// floor/focus-visible: every interactive element shows a focus ring, at once.
// Tabs through the page. For each element reached it compares the focused look with
// the unfocused look in the places a ring can be drawn: the element itself, its
// ::before and ::after, and its ancestors up to three levels (:focus-within). A change
// of outline, box-shadow or border (and, on a pseudo-element, display, opacity or
// background) counts as a ring. The focus is followed into open shadow roots.
// A ring that fades in is a finding too, judged only on the transitions that the
// focus really started on the property that changed: more than 200 ms is too slow.
// Only elements the Tab key reaches are checked. A ring drawn in some other way, such
// as a sibling that a script moves, cannot be told apart from no ring, so it is a miss
// of this check, not a finding.
import { tabThrough } from '../tab.js';

export const id = 'floor/focus-visible';

const MAX_FADE_SECONDS = 0.2;

export async function check(page) {
  await page.evaluate(() => {
    const ps = window.__playstyle;
    ps.focused = new Map();
    ps.ringSignature = (el) => {
      const group = (cs, pseudo) => ({
        outline:
          cs.outlineStyle === 'none' || parseFloat(cs.outlineWidth) === 0
            ? 'none'
            : [cs.outlineStyle, cs.outlineWidth, cs.outlineColor, cs.outlineOffset].join(' '),
        shadow: cs.boxShadow,
        border: ['Top', 'Right', 'Bottom', 'Left']
          .map((s) => cs[`border${s}Color`] + cs[`border${s}Width`])
          .join(' '),
        look: pseudo ? [cs.display, cs.opacity, cs.backgroundColor, cs.content].join(' ') : '',
      });
      const parts = {
        own: group(getComputedStyle(el), false),
        '::before': group(getComputedStyle(el, '::before'), true),
        '::after': group(getComputedStyle(el, '::after'), true),
      };
      let a = ps.parentOf(el);
      for (let n = 1; n <= 3 && a; n++, a = ps.parentOf(a)) parts[`ancestor${n}`] = group(getComputedStyle(a), false);
      return parts;
    };
  });

  await tabThrough(page, async () => {
    const ps = window.__playstyle;
    const el = ps.activeElement();
    if (!el || el === document.body || el === document.documentElement) return 'end';
    if (ps.focused.has(el)) return 'end';
    // Which element and part each running transition is on, for the ring's properties.
    const targets = new Map([[el, 'own']]);
    let a = ps.parentOf(el);
    for (let n = 1; n <= 3 && a; n++, a = ps.parentOf(a)) targets.set(a, `ancestor${n}`);
    const groupOf = (property) =>
      property.startsWith('outline')
        ? 'outline'
        : property === 'box-shadow'
          ? 'shadow'
          : property.startsWith('border')
            ? 'border'
            : 'look';
    const running = document
      .getAnimations()
      .filter((x) => x.transitionProperty && targets.has(x.effect?.target));
    const fades = running.map((x) => {
      const pseudo = x.effect.pseudoElement;
      return {
        part: pseudo || targets.get(x.effect.target),
        group: groupOf(x.transitionProperty),
        seconds: x.effect.getComputedTiming().endTime / 1000,
      };
    });
    await Promise.race([
      Promise.all(running.map((x) => x.finished.catch(() => {}))),
      new Promise((done) => setTimeout(done, 1500)),
    ]);
    ps.focused.set(el, { signature: ps.ringSignature(el), fades });
    return 'next';
  });

  return page.evaluate((maxFade) => {
    const ps = window.__playstyle;
    const style = document.createElement('style');
    style.dataset.playstyle = 'no-motion';
    style.textContent = '*, *::before, *::after { transition: none !important; animation: none !important; }';
    document.head.append(style);
    document.activeElement?.blur();
    const found = [];
    for (const [el, { signature, fades }] of ps.focused) {
      const rest = ps.ringSignature(el);
      const changed = [];
      for (const part of Object.keys(signature)) {
        for (const group of Object.keys(signature[part])) {
          if (rest[part] && signature[part][group] !== rest[part][group]) changed.push({ part, group });
        }
      }
      if (changed.length === 0) {
        found.push({
          selector: ps.selectorOf(el),
          message: 'No visible focus ring: the element, its ::before and ::after and its ancestors look the same when focused',
        });
        continue;
      }
      // Only the transitions on the properties that changed on focus count.
      const slow = Math.max(
        0,
        ...fades
          .filter((f) => changed.some((c) => c.part === f.part && c.group === f.group))
          .map((f) => f.seconds),
      );
      if (slow > maxFade) {
        found.push({
          selector: ps.selectorOf(el),
          message: `The focus ring fades in over ${Math.round(slow * 1000)} ms; it must show at once`,
        });
      }
    }
    style.remove();
    window.scrollTo(0, 0);
    return found;
  }, MAX_FADE_SECONDS);
}
