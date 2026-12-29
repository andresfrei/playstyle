// Renders one local HTML file to a PNG and/or a PDF of exactly its frame, or says every reason why
// the page did not come out whole. See scripts/render-file.js for the contract.
import { mkdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { pathToFileURL } from 'node:url';
import { inspect, isBlank, oneLine, settle, watch } from '../mock/render.js';

// Chromium reaches nothing: every connection, loopback included, goes to a proxy that is not
// there. Launch arguments, since request routing does not see sockets or WebRTC.
export const LAUNCH = {
  args: [
    '--proxy-server=http://127.0.0.1:9',
    '--proxy-bypass-list=<-loopback>',
    '--force-webrtc-ip-handling-policy=disable_non_proxied_udp',
  ],
};

const isRemote = (url) => !/^(file|data|blob|about):/i.test(url);
const remote = (url) => `remote address asked for (the render reaches no network): ${url.slice(0, 200)}`;

// Chromium gives a file another file asks for with CORS or as part of its own document no
// origin: it fails although it is there, and it fails in the owner's browser too.
const explain = (cause) =>
  /^(origin|net::ERR_FAILED): file:/.test(cause)
    ? `${cause} (a file:// page cannot take a mask or an SVG <use> from another file)`
    : cause;

// Ends every animation for good, so the PNG and the PDF are taken of the same still page:
// Playwright resumes the endless ones after a screenshot. An endless one has no end to go to.
const freeze = (page) =>
  page.evaluate(() => {
    for (const animation of document.getAnimations()) {
      try {
        animation.finish();
      } catch {
        animation.cancel();
      }
    }
    scrollTo(0, 0);
  });

// Printing shrinks a page whose content is wider than the paper, and moves a box that crosses
// its foot to a second sheet. Making the root a sealed box of the frame's size stops both.
// Containment also stops the body from handing its background and its overflow to the canvas,
// so both are done by hand.
const clip = (page, { width, height }) =>
  page.evaluate(
    ([w, h]) => {
      const root = document.documentElement;
      const own = getComputedStyle(root);
      const body = document.body && getComputedStyle(document.body);
      const rules = {
        width: `${w}px`, height: `${h}px`, 'min-width': '0', 'min-height': '0',
        'max-width': 'none', 'max-height': 'none', 'box-sizing': 'border-box',
        margin: '0', overflow: 'clip', contain: 'strict',
      };
      // The page's background: the root's, else the body's, which the canvas would have painted.
      const bare = own.backgroundColor === 'rgba(0, 0, 0, 0)' && own.backgroundImage === 'none';
      const ground = bare && body ? body : own;
      // A gradient fills the root's own box, as tall as the content: it keeps that size.
      const box = root.getBoundingClientRect();
      if (ground.backgroundImage.includes('gradient(') && ground.backgroundSize === 'auto') {
        rules['background-size'] = `${box.width}px ${box.height}px`;
      }
      if (ground === body) {
        const { background, backgroundSize } = body;
        rules.background = background;
        rules['background-size'] ??= backgroundSize;
        // Left on the body too, it would be painted a second time, from the body's own corner.
        document.body.style.setProperty('background', 'none', 'important');
      }
      if (body && own.overflow === 'visible') {
        document.body.style.setProperty('overflow', 'visible', 'important');
      }
      const { 'background-size': size, ...first } = rules;
      for (const [property, value] of Object.entries(first)) {
        root.style.setProperty(property, value, 'important');
      }
      if (size) root.style.setProperty('background-size', size, 'important');
    },
    [width, height],
  );

async function toPdf(page, size, content) {
  const { exact, value, unit } = size;
  const sheet = `size:${exact.width}px ${exact.height}px!important;margin:0!important`;
  // A page's own @page must not change the size or add margins, nor a named page the sheet.
  await page.addStyleTag({
    content:
      '*,*::before,*::after{-webkit-print-color-adjust:exact!important;' +
      `print-color-adjust:exact!important;page:auto!important}@page{${sheet}}@page :first{${sheet}}`,
  });
  await page.emulateMedia({ media: 'screen' });
  if (content.width > exact.width || content.height > exact.height) await clip(page, exact);
  return page.pdf({
    width: `${value.width}${unit}`,
    height: `${value.height}${unit}`,
    printBackground: true,
    preferCSSPageSize: false,
    pageRanges: '1',
  });
}

async function shoot(context, { browser, url, size, theme, outs, timeout }, watchers) {
  const page = await context.newPage();
  page.setDefaultTimeout(timeout);
  // No origin to shorten: a file is named by its whole address.
  const watcher = watch(page, '', url, { name: 'page', holes: false });
  watchers.push(watcher);
  page.on('request', (request) => {
    if (isRemote(request.url())) watcher.causes.add(remote(request.url()));
  });
  page.on('websocket', (socket) => watcher.causes.add(remote(socket.url())));
  await page.goto(url, { waitUntil: 'load', timeout });
  if (theme) {
    await page.evaluate((id) => document.documentElement.setAttribute('data-theme', id), theme);
  }
  await settle(page, watcher);
  await freeze(page);
  await settle(page, watcher);
  const png = await page.screenshot({ animations: 'disabled', timeout });
  const found = await inspect(page);
  const blank = await isBlank(browser, png);
  const files = [];
  for (const out of outs) {
    files.push({ ...out, data: out.format === 'png' ? png : await toPdf(page, size, found) });
  }

  const causes = watcher.all(isRemote).map(explain);
  causes.push(...found.broken.map((source) => `image not loaded: ${source.slice(0, 200) || '<img> without src'}`));
  causes.push(...found.fonts.map((family) => `font not loaded: ${family}`));
  causes.push(...found.videos.map((source) => `video not loaded: ${source}`));
  if (blank) causes.push('the page is blank: the picture has one single colour');
  const warnings = [];
  const { width, height } = size.px;
  if (found.width > width || found.height > height) {
    warnings.push(`the content is ${found.width}x${found.height}, larger than the ${width}x${height} frame`);
  }
  return { files, causes, warnings };
}

// Removes every output, so that after a failure there is nothing to take for the current page.
export function clearOutputs(outs) {
  for (const { path } of outs) rmSync(path, { force: true });
}

function write(files) {
  try {
    for (const { path, data } of files) {
      mkdirSync(dirname(path), { recursive: true });
      writeFileSync(path, data);
    }
  } catch (error) {
    for (const { path } of files) {
      try {
        rmSync(path, { force: true });
      } catch {
        // The write's own error is the one to tell.
      }
    }
    throw error;
  }
}

const failure = (messages) => ({
  outputs: [],
  warnings: [],
  errors: [...new Set(messages)].map((message) => ({ message })),
});

// `browser` is one launched with LAUNCH. `options` is what parseArgs of the script returns.
export async function renderFile(options, browser) {
  const { html, outs, size, theme, timeout } = options;
  const watchers = [];
  let context;
  let timer;
  try {
    clearOutputs(outs);
    if (!/\.html$/i.test(html)) throw new Error(`not an .html file: ${html}`);
    if (!statSync(html, { throwIfNoEntry: false })?.isFile()) throw new Error(`no such file: ${html}`);
    context = await browser.newContext({
      viewport: size.px,
      deviceScaleFactor: 1,
      colorScheme: theme === 'dark' ? 'dark' : 'light',
      acceptDownloads: false,
      serviceWorkers: 'block',
    });
    const late = new Promise((_, fail) => {
      timer = setTimeout(() => fail(new Error(`not finished after ${timeout} ms`)), timeout);
    });
    const url = pathToFileURL(html).href;
    const work = shoot(context, { browser, url, size, theme, outs, timeout }, watchers);
    const { files, causes, warnings } = await Promise.race([work, late]);
    if (causes.length > 0) return failure(causes);
    write(files);
    const outputs = files.map(({ path, format }) =>
      format === 'png'
        ? { path, format, ...size.px, unit: 'px' }
        : { path, format, ...size.value, unit: size.unit },
    );
    return { outputs, warnings, errors: [] };
  } catch (error) {
    const [watcher] = watchers;
    const causes = [oneLine(error), ...(watcher?.all(isRemote).map(explain) ?? [])];
    const waiting = watcher?.pending() ?? [];
    if (waiting.length > 0) causes.push(`still waiting for: ${waiting.join(', ')}`);
    return failure(causes);
  } finally {
    clearTimeout(timer);
    await context?.close().catch(() => {});
  }
}
