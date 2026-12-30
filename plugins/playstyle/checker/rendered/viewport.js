// For a rule that has to look at the page in a window of another size than the one it runs in
// (reflex/first-screen at 1280 x 800, finish/same-on-phone at 390 x 844).

// How long a script may take to redraw after the window changes (a debounced resize handler).
const LATE_MS = 250;

// Keeps the animations of the page before a change, to tell which ones the change starts.
const remember = (page) =>
  page.evaluate(() => {
    window.__psAnimations = new WeakSet(document.getAnimations());
  });

// Waits for the page to lay itself out again and takes what the change started to its end: the
// transitions, and the finite CSS animations of the document's timeline (never an endless one).
const calm = async (page) => {
  await page.evaluate(async () => {
    const frame = () => new Promise((done) => requestAnimationFrame(() => done()));
    await frame();
    await frame();
  });
  await page.waitForTimeout(LATE_MS);
  await page.evaluate(() => {
    const before = window.__psAnimations;
    const started = (a) =>
      a instanceof CSSTransition ||
      (a instanceof CSSAnimation &&
        !before?.has(a) &&
        a.timeline === document.timeline &&
        Number.isFinite(a.effect?.getComputedTiming().endTime));
    for (let round = 0; round < 100; round++) {
      const running = document.getAnimations().filter((a) => a.playState !== 'finished' && started(a));
      if (running.length === 0) break;
      for (const animation of running) animation.finish();
    }
    delete window.__psAnimations;
  });
};

const scrollTo = (page, spot) =>
  page.evaluate(({ x, y }) => window.scrollTo({ left: x, top: y, behavior: 'instant' }), spot);

// Gives what `read()` returns with the window at `size` ({ width, height }) and the page at its
// top, then puts the window and the scroll back as they were, also when `read` fails.
export async function atViewport(page, size, read) {
  const before = page.viewportSize();
  const scroll = await page.evaluate(() => ({ x: window.scrollX, y: window.scrollY }));
  try {
    await remember(page);
    await page.setViewportSize(size);
    await scrollTo(page, { x: 0, y: 0 });
    await calm(page);
    return await read();
  } finally {
    await remember(page);
    await page.setViewportSize(before);
    await calm(page);
    await scrollTo(page, scroll);
  }
}
