// Renders one local HTML file to a PNG and/or a PDF of exactly its frame, or says every reason why
// the page did not come out whole. See scripts/render-file.js for the contract.
import { mkdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { pathToFileURL } from 'node:url';
import { inspect, isBlank, oneLine, settle, watch } from '../mock/render.js';
import { withTrimBox } from './pdf-boxes.js';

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

// Chromium paints nothing outside the printed page, and resolves vw, vh and media queries
// against it: one page larger than the cut would move the drawing. So two pages are printed. The
// first, empty, is the cut, and Chromium takes those units from it; the second is larger by the
// bleed, holds the drawing, and is the only one kept.
//
// The drawing goes into boxes of our own, since sealing the root would keep the page from
// breaking, and without a seal what hangs over the right edge makes printing shrink it all:
//   <playstyle-sheet>   the frame, and the only thing that cuts: at the bleed, not at the frame
//     <playstyle-ground> x9  the page's background, and its mirror image on each side and corner
//     <playstyle-root>  the root's box, with what it did to lay out the body
//       <body>
const buildSheet = (page, { width, height }) =>
  page.evaluate(
    ([w, h]) => {
      const root = document.documentElement;
      const body = document.body;
      const own = getComputedStyle(root);
      const bare = own.backgroundColor === 'rgba(0, 0, 0, 0)' && own.backgroundImage === 'none';
      const paint = bare && body ? getComputedStyle(body) : own;
      const { background, backgroundColor, backgroundImage, backgroundSize } = paint;
      const box = root.getBoundingClientRect();
      // Read before anything moves: the body keeps the size it has, whatever its new parent is.
      const bodyBox = body?.getBoundingClientRect();
      const rootStyle = {};
      for (const property of [
        'display', 'flex-direction', 'flex-wrap', 'justify-content', 'justify-items', 'align-content',
        'align-items', 'gap', 'grid-template-columns', 'grid-template-rows', 'grid-template-areas',
      ]) rootStyle[property] = own.getPropertyValue(property);
      if (rootStyle.display === 'block') rootStyle.display = 'flow-root';
      for (const side of ['top', 'right', 'bottom', 'left']) {
        rootStyle[`padding-${side}`] =
          `${parseFloat(own.getPropertyValue(`padding-${side}`)) +
            parseFloat(own.getPropertyValue(`border-${side}-width`))}px`;
      }
      // As before the move: an overflow of the body that the window took never cut at the body.
      const bodyCut = own.overflow !== 'visible';

      const set = (element, styles) => {
        for (const [property, value] of Object.entries(styles)) {
          element.style.setProperty(property, value, 'important');
        }
        return element;
      };
      // `unset`: nothing of the page's own rules holds on a box, and what is inherited goes through.
      const make = (name, styles) =>
        set(document.createElement(name), { all: 'unset', display: 'block', ...styles });

      const inner = make('playstyle-root', {
        ...rootStyle, 'box-sizing': 'border-box', 'margin-left': `${box.x}px`,
        'margin-top': `${box.y}px`, width: `${box.width}px`, height: `${box.height}px`,
      });
      const sheet = make('playstyle-sheet', {
        position: 'relative', width: `${w}px`, height: `${h}px`, contain: 'paint', overflow: 'clip',
        // Here and not in a sheet: `all` on the element itself would undo it.
        page: 'playstyle-bleed',
      });
      // A gradient fills the root's own box: it keeps that size.
      const size =
        backgroundImage.includes('gradient(') && backgroundSize === 'auto'
          ? `${box.width}px ${box.height}px`
          : backgroundSize;
      if (backgroundImage !== 'none') {
        // Corners, then sides, then the middle, each 1 px under the next: two that only touch
        // leave a white hairline in the print.
        const places = [-1, 0, 1].flatMap((x) => [-1, 0, 1].map((y) => [x, y]));
        places.sort((a, b) => Math.abs(b[0]) + Math.abs(b[1]) - Math.abs(a[0]) - Math.abs(a[1]));
        for (const [x, y] of places) {
          sheet.append(
            make('playstyle-ground', {
              position: 'absolute', left: `${x * (w - 1)}px`, top: `${y * (h - 1)}px`,
              width: `${w}px`, height: `${h}px`, 'z-index': '-2147483647', background,
              'background-size': size, transform: `scale(${x ? -1 : 1}, ${y ? -1 : 1})`,
            }),
          );
        }
      }
      inner.append(...[...root.children].filter((child) => child !== document.head));
      sheet.append(inner);
      root.append(make('playstyle-first', {}), sheet);

      set(root, {
        display: 'block', position: 'static', width: 'auto', height: 'auto', 'min-width': '0',
        'min-height': '0', 'max-width': 'none', 'max-height': 'none', margin: '0', padding: '0',
        border: 'none', overflow: 'visible', contain: 'none', transform: 'none',
        background: backgroundColor,
      });
      if (body) {
        set(body, {
          'box-sizing': 'border-box', width: `${bodyBox.width}px`, height: `${bodyBox.height}px`,
          'min-width': '0', 'min-height': '0', 'max-width': 'none', 'max-height': 'none',
        });
        if (bare) set(body, { background: 'none' });
        if (!bodyCut) set(body, { overflow: 'visible' });
      }
    },
    [width, height],
  );

// Puts the frame `x`, `y` px away from where it is, cut `bleed` px beyond its edges.
const placeSheet = (page, x, y, bleed) =>
  page.evaluate(
    ([left, top, margin]) => {
      const sheet = document.querySelector('playstyle-sheet');
      // A transform, since layout snaps `left` and `top` and 3 mm are not a whole number of px.
      sheet.style.setProperty('transform', `translate(${left}px, ${top}px)`, 'important');
      sheet.style.setProperty('overflow-clip-margin', `${margin}px`, 'important');
    },
    [x, y, bleed],
  );

// A side has a ground that does not reach when more than this share of its length, and more than
// one run, has just outside the cut a colour that differs from the one just inside by more than
// STEP in a channel. Each colour is the mean of up to DEPTH px across the cut, no more than the
// bleed, and RUN px along it, so the grain of a photo does not count: on an A3 poster, 2 by 4 px
// read a continuing photo as cut on 14% of a side, 11 by 16 on 2%.
// Such a run can also be the slanted or rounded edge of a shape that does go on. A ground that
// stops leaves an edge parallel to the cut, so a run counts only when one next to it, which differs
// too, has its edge at the same whole px of depth. One px of tolerance still warned of 7 degrees.
const STEP = 32;
const SHARE = 0.03;
const RUN = 16;
const DEPTH = 12;

// The sides of the cut where the ground does not reach, with the share of each. Two shots of the
// window, the frame moved first down and right and then up and left, show the bleed of two sides
// each without changing the size of the window, which would move the drawing.
async function bareSides(page, browser, { width, height }, bleed) {
  const margin = Math.max(2, Math.ceil(bleed));
  const shots = [];
  for (const offset of [margin, -margin]) {
    await placeSheet(page, offset, offset, margin);
    shots.push((await page.screenshot({ animations: 'disabled' })).toString('base64'));
  }
  const context = await browser.newContext();
  try {
    const reader = await context.newPage();
    return await reader.evaluate(
      async ({ shots: images, width: w, height: h, margin: m, step, share, run, depth: d }) => {
        const [first, second] = await Promise.all(
          images.map(async (base64) => {
            const bytes = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
            const bitmap = await createImageBitmap(new Blob([bytes], { type: 'image/png' }));
            const canvas = new OffscreenCanvas(bitmap.width, bitmap.height).getContext('2d');
            canvas.drawImage(bitmap, 0, 0);
            return canvas;
          }),
        );
        const mean = (lines) => [0, 1, 2].map((c) => lines.reduce((sum, line) => sum + line[c], 0) / lines.length);
        // The colour at each px across the cut, from `d` inside it to `d` outside, each the mean
        // of the px along it.
        const profile = (canvas, [x, y, cw, ch], vertical, outward) => {
          const { data } = canvas.getImageData(x, y, cw, ch);
          const lines = Array.from({ length: 2 * d }, () => [0, 0, 0]);
          for (let i = 0; i < data.length; i += 4) {
            const line = lines[vertical ? (i / 4) % cw : Math.floor(i / 4 / cw)];
            for (let c = 0; c < 3; c++) line[c] += data[i + c] / (vertical ? ch : cw);
          }
          return outward ? lines : lines.reverse();
        };
        // Where the colour changes: the split that leaves the two parts furthest from each other.
        const edge = (lines) => {
          let best = { score: -1 };
          for (let k = 1; k < lines.length; k++) {
            const rest = mean(lines.slice(k));
            const apart = mean(lines.slice(0, k)).reduce((sum, v, c) => sum + (v - rest[c]) ** 2, 0);
            const score = k * (lines.length - k) * apart;
            if (score > best.score) best = { k, score };
          }
          return best.k;
        };
        // The part of each side that the shot shows: from the frame's corner it has, `m` in.
        const sides = [
          ['left', first, h - m, (at, n) => [m - d, m + at, 2 * d, n], true, false],
          ['top', first, w - m, (at, n) => [m + at, m - d, n, 2 * d], false, false],
          ['right', second, h - m, (at, n) => [w - m - d, at, 2 * d, n], true, true],
          ['bottom', second, w - m, (at, n) => [at, h - m - d, n, 2 * d], false, true],
        ];
        return sides.flatMap(([side, canvas, length, strip, vertical, outward]) => {
          const runs = [];
          for (let at = 0; at < length; at += run) {
            const n = Math.min(run, length - at);
            const lines = profile(canvas, strip(at, n), vertical, outward);
            const inside = mean(lines.slice(0, d));
            const outside = mean(lines.slice(d));
            const differs = inside.some((v, c) => Math.abs(v - outside[c]) > step);
            runs.push({ n, depth: differs ? edge(lines) : NaN });
          }
          // NaN, a run that does not differ, is near nothing.
          const level = ({ depth }, i) => runs[i - 1]?.depth === depth || runs[i + 1]?.depth === depth;
          const differing = runs.filter(level).reduce((sum, { n }) => sum + n, 0);
          return differing > Math.max(length * share, run) ? [{ side, share: differing / length }] : [];
        });
      },
      { shots, width, height, margin, step: STEP, share: SHARE, run: RUN, depth: Math.min(margin, DEPTH) },
    );
  } finally {
    await context.close();
  }
}

// The boxes can move the drawing, and a wrong print cannot be undone. Measured: every drawing that
// stayed as it was differs by 10 of 255 at most, none by more than STRONG; a title that moved, in
// 1393 px; one 30 px box moved on an A3, in 1800. MOVED is under a box of 6x6 px gone elsewhere.
const STRONG = 64;
const MOVED = 64;

// How many px inside the cut are not as in the picture taken before the page was changed: the
// window again, the frame where it was and nothing beyond it.
async function changed(page, browser, before, { exact, px }) {
  // The window has whole px and 297 mm does not: at the print's size, what hangs from the right or
  // the foot would be 1 px off.
  const resize = ({ width, height }) =>
    page.evaluate(
      ([w, h]) => {
        const sheet = document.querySelector('playstyle-sheet');
        sheet.style.setProperty('width', `${w}px`, 'important');
        sheet.style.setProperty('height', `${h}px`, 'important');
      },
      [width, height],
    );
  await placeSheet(page, 0, 0, 0);
  await resize(px);
  const after = await page.screenshot({ animations: 'disabled' });
  await resize(exact);
  const context = await browser.newContext();
  try {
    const reader = await context.newPage();
    return await reader.evaluate(
      async ({ images, strong }) => {
        const [one, two] = await Promise.all(
          images.map(async (base64) => {
            const bytes = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
            const bitmap = await createImageBitmap(new Blob([bytes], { type: 'image/png' }));
            const canvas = new OffscreenCanvas(bitmap.width, bitmap.height).getContext('2d');
            canvas.drawImage(bitmap, 0, 0);
            return canvas.getImageData(0, 0, bitmap.width, bitmap.height).data;
          }),
        );
        let count = 0;
        for (let i = 0; i < one.length; i += 4) {
          if ([0, 1, 2].some((c) => Math.abs(one[i + c] - two[i + c]) > strong)) count++;
        }
        return count;
      },
      { images: [before.toString('base64'), after.toString('base64')], strong: STRONG },
    );
  } finally {
    await context.close();
  }
}

// `before` is the PNG of the page as it came.
async function toPdf(page, size, content, bleed, browser, before) {
  const { exact, px, value, unit } = size;
  const sheet = (width, height) => `size:${width}px ${height}px!important;margin:0!important`;
  const cut = sheet(exact.width, exact.height);
  const larger = bleed && sheet(exact.width + 2 * bleed.px, exact.height + 2 * bleed.px);
  // A page's own @page must not change the size or add margins, nor a named page the sheet.
  await page.addStyleTag({
    content:
      '*,*::before,*::after{-webkit-print-color-adjust:exact!important;' +
      `print-color-adjust:exact!important;page:auto!important}@page{${cut}}@page :first{${cut}}` +
      (bleed ? `@page playstyle-bleed{${larger}}` : ''),
  });
  await page.emulateMedia({ media: 'screen' });
  const warnings = [];
  if (bleed) {
    await buildSheet(page, exact);
    // Moving the body starts its animations again.
    await freeze(page);
    const moved = await changed(page, browser, before, size);
    if (moved > MOVED) {
      const share = ((100 * moved) / (px.width * px.height)).toFixed(1);
      const cause =
        `the bleed would change the drawing inside the cut: ${moved} px (${share}%) are not as ` +
        'without it. Likely a selector that asks for the body as a child of the root, such as ' +
        '`html > body`: write `body`';
      return { warnings, causes: [cause] };
    }
    for (const { side, share } of await bareSides(page, browser, px, bleed.px)) {
      warnings.push(
        `the ground does not reach the bleed on the ${side}: along ${Math.round(share * 100)}% of ` +
          'that side the colour just outside the cut is not the one just inside',
      );
    }
    await placeSheet(page, bleed.px, bleed.px, bleed.px);
  } else if (content.width > exact.width || content.height > exact.height) {
    await clip(page, exact);
  }
  const data = await page.pdf({
    width: `${value.width}${unit}`,
    height: `${value.height}${unit}`,
    printBackground: true,
    // With bleed, the two pages have the sizes the style above gives them.
    preferCSSPageSize: Boolean(bleed),
    pageRanges: bleed ? '2' : '1',
  });
  if (!bleed) return { data, warnings };
  try {
    return { data: withTrimBox(data, { bleed: bleed.px, ...exact }), warnings };
  } catch (error) {
    // A Chromium that writes its PDFs another way: the print is right, only its mark is missing.
    warnings.push(`the PDF does not mark its cut, so tell the printer that it is ${value.width}x${value.height} ${unit}: ${oneLine(error)}`);
    return { data, warnings };
  }
}

async function shoot(context, { browser, url, size, bleed, theme, outs, timeout }, watchers) {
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
  // Printed once: it changes the page, and with bleed a second run would build the boxes again.
  let pdf;
  for (const out of outs) {
    if (out.format === 'pdf') pdf ??= await toPdf(page, size, found, bleed, browser, png);
    files.push({ ...out, data: out.format === 'png' ? png : pdf.data });
  }

  const causes = watcher.all(isRemote).map(explain);
  causes.push(...found.broken.map((source) => `image not loaded: ${source.slice(0, 200) || '<img> without src'}`));
  causes.push(...found.fonts.map((family) => `font not loaded: ${family}`));
  causes.push(...found.videos.map((source) => `video not loaded: ${source}`));
  if (blank) causes.push('the page is blank: the picture has one single colour');
  causes.push(...(pdf?.causes ?? []));
  const warnings = [];
  const { width, height } = size.px;
  // What hangs over the frame by no more than the bleed is there to be printed.
  const over = pdf && bleed ? Math.ceil(bleed.px) : 0;
  if (found.width > width + over || found.height > height + over) {
    warnings.push(`the content is ${found.width}x${found.height}, larger than the ${width}x${height} frame`);
  }
  warnings.push(...(pdf?.warnings ?? []));
  return { files, causes, warnings };
}

// The size of the PDF's page, in the unit of --size: the cut and the bleed on each side.
const withBleed = ({ exact, value }, bleed) => {
  const side = (s) => Number(((exact[s] + 2 * bleed.px) / (exact[s] / value[s])).toFixed(2));
  return { width: side('width'), height: side('height') };
};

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
  const { html, outs, size, bleed, theme, timeout, scale = 1 } = options;
  const watchers = [];
  let context;
  let timer;
  try {
    clearOutputs(outs);
    if (!/\.html$/i.test(html)) throw new Error(`not an .html file: ${html}`);
    if (!statSync(html, { throwIfNoEntry: false })?.isFile()) throw new Error(`no such file: ${html}`);
    context = await browser.newContext({
      viewport: size.px,
      deviceScaleFactor: scale,
      colorScheme: theme === 'dark' ? 'dark' : 'light',
      acceptDownloads: false,
      serviceWorkers: 'block',
    });
    const late = new Promise((_, fail) => {
      timer = setTimeout(() => fail(new Error(`not finished after ${timeout} ms`)), timeout);
    });
    const url = pathToFileURL(html).href;
    const work = shoot(context, { browser, url, size, bleed, theme, outs, timeout }, watchers);
    const { files, causes, warnings } = await Promise.race([work, late]);
    if (causes.length > 0) return failure(causes);
    write(files);
    const outputs = files.map(({ path, format }) =>
      format === 'png'
        ? { path, format, width: size.px.width * scale, height: size.px.height * scale, unit: 'px' }
        : bleed
          ? { path, format, ...withBleed(size, bleed), unit: size.unit, bleed: bleed.text }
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
