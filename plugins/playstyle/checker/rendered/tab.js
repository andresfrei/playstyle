// Walks the page with the Tab key, as a keyboard user does.
// `record` is a function that runs in the page after each Tab press. It reads the
// focused element (window.__playstyle.activeElement()) and returns 'next', or 'end'
// when the focus left the page content or came back to an element already seen.
// Only elements the Tab key reaches are visited.
export const MAX_TABS = 300;

export async function tabThrough(page, record) {
  await page.evaluate(() => {
    window.scrollTo(0, 0);
    document.activeElement?.blur();
  });
  for (let i = 0; i < MAX_TABS; i++) {
    await page.keyboard.press('Tab');
    if ((await page.evaluate(record)) === 'end') break;
  }
}
