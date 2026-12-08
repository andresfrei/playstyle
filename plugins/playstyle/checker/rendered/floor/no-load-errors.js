// floor/no-load-errors: no script errors on load and no broken images.
// Listens from before the page loads: uncaught script errors, and scripts or
// stylesheets that fail to load or answer with an error status. After the load it
// looks for images that finished loading without a picture. An SVG image that reports
// a width of 0 (one with only a viewBox) is not counted: its size cannot be told. Console messages are
// not counted: they carry too much noise (a failed API call, a favicon).
export const id = 'floor/no-load-errors';

const FAILS = new Set(['script', 'stylesheet']);

export function setup(page) {
  const found = [];
  page.on('pageerror', (error) => {
    found.push({ selector: 'window', message: `Script error: ${String(error.message).split('\n')[0]}` });
  });
  page.on('requestfailed', (request) => {
    if (FAILS.has(request.resourceType())) {
      found.push({
        selector: 'window',
        message: `The ${request.resourceType()} ${request.url()} failed to load`,
      });
    }
  });
  page.on('response', (response) => {
    const type = response.request().resourceType();
    if (FAILS.has(type) && response.status() >= 400) {
      found.push({
        selector: 'window',
        message: `The ${type} ${response.url()} answered ${response.status()}`,
      });
    }
  });
  return async () => {
    const images = await page.evaluate(() => {
      const ps = window.__playstyle;
      const broken = [];
      for (const img of document.images) {
        const asked = img.getAttribute('src') || img.currentSrc;
        if (!asked || !img.complete || img.naturalWidth > 0) continue;
        if (/\.svg([?#]|$)|^data:image\/svg/i.test(asked)) continue;
        broken.push({ selector: ps.selectorOf(img), message: `Broken image: ${asked.slice(0, 120)}` });
      }
      return broken;
    });
    return [...found, ...images];
  };
}
