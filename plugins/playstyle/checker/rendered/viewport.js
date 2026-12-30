// For a rule that has to look at the page in a window of another size than the one it runs in
// (reflex/first-screen at 1280 x 800, finish/same-on-phone at 390 x 844).

// Waits for the page to lay itself out again and takes the transitions of the change to their end.
const calm = (page) =>
  page.evaluate(async () => {
    const frame = () => new Promise((done) => requestAnimationFrame(() => done()));
    await frame();
    await frame();
    for (let round = 0; round < 100; round++) {
      const running = document.getAnimations().filter((a) => a instanceof CSSTransition);
      if (running.length === 0) return;
      for (const transition of running) transition.finish();
    }
  });

const scrollTo = (page, spot) =>
  page.evaluate(({ x, y }) => window.scrollTo({ left: x, top: y, behavior: 'instant' }), spot);

// Gives what `read()` returns with the window at `size` ({ width, height }) and the page at its
// top, then puts the window and the scroll back as they were, also when `read` fails.
export async function atViewport(page, size, read) {
  const before = page.viewportSize();
  const scroll = await page.evaluate(() => ({ x: window.scrollX, y: window.scrollY }));
  try {
    await page.setViewportSize(size);
    await scrollTo(page, { x: 0, y: 0 });
    await calm(page);
    return await read();
  } finally {
    await page.setViewportSize(before);
    await calm(page);
    await scrollTo(page, scroll);
  }
}
