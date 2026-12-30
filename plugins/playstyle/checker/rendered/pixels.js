// Reads what is painted. A canvas that draws an image of a file:// page is tainted, so the
// pixels come from a screenshot of the browser, handed back to the page and decoded there.

// A PNG in base64 of `clip` ({ x, y, width, height } in px of the page), drawn `scale` times as
// large: Chromium draws text and vectors again at that size, and the page is not touched.
export async function shoot(page, clip, scale = 1) {
  const session = await page.context().newCDPSession(page);
  try {
    const { data } = await session.send('Page.captureScreenshot', {
      format: 'png',
      // Without it a photo takes seconds to compress.
      optimizeForSpeed: true,
      clip: { ...clip, scale },
    });
    return data;
  } finally {
    await session.detach();
  }
}

// Puts `window.__playstylePixels(base64)` in the page: the ImageData of a PNG. A blob made of
// bytes is not held back by the Content-Security-Policy of the page.
export async function installDecoder(page) {
  await page.evaluate(() => {
    window.__playstylePixels = async (base64) => {
      const bytes = Uint8Array.from(atob(base64), (ch) => ch.charCodeAt(0));
      const bitmap = await createImageBitmap(new Blob([bytes], { type: 'image/png' }));
      const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
      const context = canvas.getContext('2d', { willReadFrequently: true });
      context.drawImage(bitmap, 0, 0);
      return context.getImageData(0, 0, bitmap.width, bitmap.height);
    };
  });
}
