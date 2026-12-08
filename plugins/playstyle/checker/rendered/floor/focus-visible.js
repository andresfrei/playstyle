// floor/focus-visible: every interactive element shows a focus ring, at once.
// Tabs through the page with the keyboard. For each element reached it compares the
// focused look with the unfocused look: an outline, a box-shadow or a border colour
// or width must change. A ring that is set to fade in with a transition longer than
// 200 ms is a finding too. Only elements the Tab key reaches are checked.
export const id = 'floor/focus-visible';

const MAX_TABS = 300;
const MAX_FADE_SECONDS = 0.2;

export async function check(page) {
  // Resting transitions, read before transitions are switched off for measuring.
  await page.evaluate((maxFade) => {
    window.scrollTo(0, 0);
    if (document.activeElement && document.activeElement !== document.body) {
      document.activeElement.blur();
    }
    const ps = window.__playstyle;
    const seconds = (v) => (v.endsWith('ms') ? parseFloat(v) / 1000 : parseFloat(v));
    const RING = /^(all|outline.*|box-shadow|border.*)$/;
    ps.fade = new Map();
    for (const el of document.querySelectorAll('*')) {
      const cs = getComputedStyle(el);
      const props = cs.transitionProperty.split(',').map((s) => s.trim());
      const times = cs.transitionDuration.split(',').map((s) => seconds(s.trim()));
      let longest = 0;
      props.forEach((p, i) => {
        if (RING.test(p)) longest = Math.max(longest, times[i % times.length]);
      });
      if (longest > maxFade) ps.fade.set(el, longest);
    }
    const style = document.createElement('style');
    style.dataset.playstyle = 'no-motion';
    style.textContent = '*, *::before, *::after { transition: none !important; animation: none !important; }';
    document.head.append(style);
    ps.focused = new Map();
    ps.ringOf = (el) => {
      const cs = getComputedStyle(el);
      const outline =
        cs.outlineStyle === 'none' || parseFloat(cs.outlineWidth) === 0
          ? 'none'
          : [cs.outlineStyle, cs.outlineWidth, cs.outlineColor, cs.outlineOffset].join(' ');
      const border = ['Top', 'Right', 'Bottom', 'Left']
        .map((s) => cs[`border${s}Color`] + cs[`border${s}Width`])
        .join(' ');
      return [outline, cs.boxShadow, border].join('|');
    };
  }, MAX_FADE_SECONDS);
  for (let i = 0; i < MAX_TABS; i++) {
    await page.keyboard.press('Tab');
    const status = await page.evaluate(() => {
      const ps = window.__playstyle;
      const el = document.activeElement;
      if (!el || el === document.body || el === document.documentElement) return 'end';
      if (ps.focused.has(el)) return 'end';
      ps.focused.set(el, ps.ringOf(el));
      return 'next';
    });
    if (status === 'end') break;
  }
  const findings = await page.evaluate(() => {
    const ps = window.__playstyle;
    document.activeElement?.blur();
    const found = [];
    for (const [el, ring] of ps.focused) {
      if (ps.ringOf(el) === ring) {
        found.push({
          selector: ps.selectorOf(el),
          message: 'No visible focus ring: outline, box-shadow and border look the same when focused',
        });
      } else if (ps.fade.has(el)) {
        found.push({
          selector: ps.selectorOf(el),
          message: `The focus ring fades in over ${Math.round(ps.fade.get(el) * 1000)} ms; it must show at once`,
        });
      }
    }
    document.querySelector('style[data-playstyle="no-motion"]')?.remove();
    window.scrollTo(0, 0);
    return found;
  });
  return findings;
}
