// floor/moving-content: text, pictures or video that move by themselves for more than 5 seconds
// have a visible control to pause them, and nothing plays sound by itself (WCAG 2.2.2).
// A Floor rule blocks the work and is never waived, so it reports only what is certain.
//
// Movement is a running animation (CSS or script) of the document's own timeline whose keyframes
// move or resize its target by 2 px or more, or turn it by 1 degree or more, and that keeps it
// moving for more than 5 s in all: the time in which its place changes, over all iterations,
// without the rests of more than 1 s (so a notice that comes in and goes out later is short).
// The delay is left out, and endless counts. This is measured on a hidden copy of the target's
// box, which is removed at once: the page's animations are not touched.
// Properties read: transform, translate, rotate, scale, inset, margin, offset, and the
// background-position of a picture. A `marquee` with text or a named picture always counts. A video
// counts when it plays (or has autoplay), lasts more than 5 s or loops, and has no `controls`.
// What a script stops within 5 s passes: when there is something to report, the rule waits until
// it has run 5 s since it began (5.5 s of waiting at most, once for all) and looks again. What
// has not run 5 s by then is left alone, and so is a video that is paused then. What took the
// place of a moving thing (same parent, same animation) counts as that thing.
// Sound is an audio or video that autoplays or plays and is not muted, whatever its length. A
// video counts only when Chromium has decoded audio from it: without that it cannot be known.
//
// Left alone on purpose:
// - opacity and colour alone; animations driven by the scroll; pseudo-elements;
// - decoration: aria-hidden, inert, an empty alt, an unnamed svg, a box with no text
//   (fewer than 2 letters or digits);
// - content under an ancestor at opacity under 0.05: a closed overlay;
// - an indicator of progress: role=status, role=progressbar, aria-busy="true", <progress>;
// - a background picture that moves, unless the box is named as a picture (role=img and a label):
//   an unnamed pattern behind a text moves no content;
// - movement, when the page has a visible control (button, role=button, checkbox, role=switch,
//   also in an open shadow root; never summary; not one under an overlay at opacity 0) named
//   pause or stop in English, Spanish, Portuguese, French, German or Italian. The name comes from
//   its text, label and what it holds. Words that calls to action use too (stop, parar,
//   detener ...) count in a name of at most 3 words, not before an -ing word such as "wasting";
//   pause and pausar in one of at most 6; pare, pará and ferma only as the whole name; none after
//   "sin", "sem", "sans", "non" or "without"; "para" never, since it is also "for". A hyphenated
//   word is one word (non-stop).
//   Pausing only under the pointer is no control. Sound is never excused.
//
// One finding for each moving thing: siblings with the same animation give one, on their parent,
// and nothing inside a reported element is reported again.
//
// Known limits (misses):
// - movement made by script by hand (a carousel with setInterval or requestAnimationFrame), a
//   canvas, a gif, an SMIL animation, an iframe, animations inside a shadow root;
// - the runner waits up to 3 s for finite animations first, so one that ended by then is not seen;
// - animated width or height;
// - an animated @property that the element's own transform uses;
// - a moving img with no alt attribute at all;
// - a moving shape or group inside a named svg;
// - a marquee stopped by script is still reported;
// - any control whose name holds one of the words counts, wherever it is and whatever it pauses;
// - a video of unknown duration counts only when it loops;
// - a delay of more than the wait (about 5 s from the look) hides the movement;
// - what starts after the first look is not seen;
// - less than one iteration with rests (iterations below 1) is measured as if it had none;
// - a video whose sound is not decoded in 2 s, or starts later in the file, is not reported.
export const id = 'floor/moving-content';

const MAX_WAIT_MS = 5500;
const DECODE_WAIT_MS = 2000;

export async function check(page) {
  // Headless Chromium starts with the pointer at (0, 0), where it may pause or start a :hover
  // animation: it is moved out of the window. It leaves by the bottom right corner: by the top a
  // page would take it for a reader about to leave.
  const { width, height } = page.viewportSize();
  await page.mouse.move(width + 1, height + 1);
  await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
  // A video that would play sound needs its first frames decoded to tell whether it has any.
  await page.evaluate(
    (ms) =>
      Promise.race([
        Promise.all(
          [...document.querySelectorAll('video[autoplay]:not([muted])')]
            .filter((v) => v.readyState < 3 && v.networkState !== HTMLMediaElement.NETWORK_NO_SOURCE)
            .map(
              (v) =>
                new Promise((done) => {
                  v.addEventListener('canplay', done, { once: true });
                  v.addEventListener('error', done, { once: true });
                  v.querySelector('source:last-of-type')?.addEventListener('error', done, { once: true });
                }),
            ),
        ),
        new Promise((done) => setTimeout(done, ms)),
      ]),
    DECODE_WAIT_MS,
  );
  const wait = await page.evaluate(look, { again: false, maxWait: MAX_WAIT_MS });
  if (wait > 0) await page.waitForTimeout(wait);
  return page.evaluate(look, { again: true });
}

// Runs in the page. The first pass keeps what moves in window.__psMoving and returns the time to
// wait; the second one looks again and returns the findings.
function look({ again, maxWait }) {
  const ps = window.__playstyle;
  const LONG_MS = 5000;
  const REST_MS = 1000;
  // "offset" alone is the keyframe's time, not a property.
  const MOVES = /^(transform|translate|rotate|scale|top|right|bottom|left|inset|margin|offset[A-Z]|backgroundPosition)/;
  const PROGRESS = '[role="status"], [role="progressbar"], [aria-busy="true"], progress';
  const CONTROLS = 'button, [role="button"], input[type="button"], input[type="checkbox"], [role="switch"]';
  // Words of a pause; words that a call to action uses too; words that are a control only alone.
  const PAUSES = new Set('pause pausa pausar pausá pausare pausieren'.split(' '));
  const STOPS = new Set(
    ('stop parar detener detén deten detené detene frenar frená arrêter arrête arrêtez arreter ' +
      'arrete arretez anhalten stoppen stopp fermare arresta').split(' '),
  );
  const ALONE = new Set(['pare', 'pará', 'ferma']);
  const NEGATIONS = new Set(['sin', 'sem', 'sans', 'non', 'without']);
  // "Stop wasting time" is a call to action, "Stop scrolling" may be a control.
  const MOTION = /^(playing|scrolling|moving|animating|rotating|sliding|looping)$/;

  const hostOf = (el) => el.getRootNode().host ?? null;
  const inert = (el) => {
    for (let e = el; e; e = hostOf(e)) if (ps.isInert(e)) return true;
    return false;
  };
  const veiled = (el) => {
    for (let e = ps.parentOf(el); e; e = ps.parentOf(e)) {
      if (Number(getComputedStyle(e).opacity) < 0.05) return true;
    }
    return false;
  };
  const visible = (el) => ps.isRendered(el) && !ps.isSrOnly(el) && !inert(el);
  const shown = (el) => visible(el) && !veiled(el);

  const readable = (el) =>
    ps
      .textNodes(el)
      .filter(({ el: e }) => !ps.isInert(e))
      .map(({ node }) => node.nodeValue)
      .join('')
      .replace(/[^\p{L}\p{N}]/gu, '').length >= 2;

  const within = (el, selector) => [
    ...(el.matches(selector) ? [el] : []),
    ...el.querySelectorAll(selector),
  ];

  const labelled = (el) =>
    !!(el.getAttribute('aria-label')?.trim() || el.getAttribute('aria-labelledby'));
  const namedSvg = (svg) =>
    !!svg.querySelector(':scope > title')?.textContent.trim() ||
    !!svg.getAttribute('title')?.trim() ||
    (svg.getAttribute('role') === 'img' && labelled(svg));
  const namedPicture = (el) =>
    el.getAttribute('role') === 'img' &&
    labelled(el) &&
    getComputedStyle(el).backgroundImage.includes('url(');
  const altPicture = (el) => within(el, 'img[alt]').some((img) => img.alt.trim() && visible(img));

  const carries = (el) =>
    readable(el) ||
    altPicture(el) ||
    within(el, '[role="img"]').some((e) => namedPicture(e) && visible(e)) ||
    within(el, 'video').some(visible) ||
    within(el, 'svg').some((svg) => namedSvg(svg) && visible(svg));

  // The keyframe properties that can have an effect on this element.
  const applies = (el, name) => {
    const cs = getComputedStyle(el);
    const inline = cs.display === 'inline' && !el.matches('img, video, svg, canvas, iframe, svg *');
    if (/^(transform|translate|rotate|scale|offset)/.test(name)) return !inline;
    if (/^(top|right|bottom|left|inset)/.test(name)) return cs.position !== 'static';
    return true;
  };

  // Plays one iteration on a hidden box of the same size. Returns the two kinds of change, of
  // place and of background picture: whether each is big enough to be movement, and `samples`.
  const replay = (el, keyframes, easing) => {
    const names = keyframes
      .flatMap((k) => Object.keys(k).filter((n) => MOVES.test(n)))
      .filter((n) => applies(el, n));
    if (names.length === 0) return null;
    const cs = getComputedStyle(el);
    const rect = el.getBoundingClientRect();
    const width = el.offsetWidth ?? rect.width;
    const height = el.offsetHeight ?? rect.height;
    const frame = document.createElement('ps-probe');
    const probe = document.createElement('ps-probe');
    const parent = el.parentElement;
    frame.style.cssText = `display:block;position:fixed;left:0;top:0;visibility:hidden;pointer-events:none;width:${parent?.clientWidth || width}px;height:${parent?.clientHeight || height}px`;
    probe.style.cssText = `display:block;position:absolute;width:${width}px;height:${height}px`;
    for (const name of ['fontSize', 'transformOrigin', 'offsetPath', 'offsetRotate', 'offsetAnchor']) {
      probe.style[name] = cs[name];
    }
    // A script's keyframes keep var(), whose property may be set on the element itself.
    for (const [, name] of JSON.stringify(keyframes).matchAll(/var\(\s*(--[^\s,)"]+)/g)) {
      probe.style.setProperty(name, cs.getPropertyValue(name));
    }
    frame.append(probe);
    document.documentElement.append(frame);
    try {
      const frames = keyframes.map(({ computedOffset, offset, ...rest }) => ({ ...rest, offset: computedOffset }));
      const animation = probe.animate(frames, { duration: 1000, fill: 'both', easing });
      animation.pause();
      const steps = Array.from({ length: 201 }, (_, i) => i / 200);
      const times = [...new Set([...steps, ...keyframes.map((k) => k.computedOffset)])].sort((a, b) => a - b);
      const samples = times.map((t) => {
        animation.currentTime = t * 1000;
        const now = getComputedStyle(probe);
        const box = probe.getBoundingClientRect();
        const matrix = new DOMMatrix(now.transform === 'none' ? undefined : now.transform);
        const turn = now.rotate === 'none' ? 0 : parseFloat(now.rotate.split(' ').pop()) || 0;
        // "40px", "25%" or "calc(25% - 10px)", as pixels against the box.
        const spot = [now.backgroundPositionX, now.backgroundPositionY].map((v, axis) =>
          [...v.replace(/- /g, '-').matchAll(/(-?[\d.]+)(px|%)/g)].reduce(
            (sum, [, n, unit]) => sum + (unit === '%' ? (n / 100) * (axis ? height : width) : Number(n)),
            0,
          ),
        );
        return {
          t,
          box: [box.left, box.top, box.right, box.bottom],
          angle: (Math.atan2(matrix.b, matrix.a) * 180) / Math.PI + turn,
          spot,
        };
      });
      animation.cancel();
      const far = (a, b, by) => a.some((v, i) => Math.abs(v - b[i]) >= by);
      const turned = (a, b) => Math.abs(((((a.angle - b.angle + 180) % 360) + 360) % 360) - 180);
      const place = {
        big: (a, b) => far(a.box, b.box, 1.99) || turned(a, b) >= 0.99,
        any: (a, b) => far(a.box, b.box, 0.02) || turned(a, b) >= 0.01,
      };
      const picture = {
        big: (a, b) => far(a.spot, b.spot, 1.99),
        any: (a, b) => far(a.spot, b.spot, 0.02),
      };
      const moved = (kind) => samples.some((s) => kind.big(s, samples[0]));
      return { samples, place: { ...place, moved: moved(place) }, picture: { ...picture, moved: moved(picture) } };
    } finally {
      frame.remove();
    }
  };

  // For how long the animation moves something that carries content, without its rests, and when
  // the last change comes, counted from its beginning (delay left out), both in ms. Null when it
  // does not move it.
  const movement = (animation) => {
    const { effect } = animation;
    const el = effect.target;
    // Asked before replaying: a page may have hundreds of decorative particles.
    const content = carries(el);
    const picturing = namedPicture(el);
    if (!content && !picturing) return null;
    const replayed = replay(el, effect.getKeyframes(), effect.getTiming().easing);
    if (!replayed) return null;
    const kinds = [];
    if (replayed.place.moved && content) kinds.push(replayed.place);
    if (replayed.picture.moved && picturing) kinds.push(replayed.picture);
    if (kinds.length === 0) return null;
    // One iteration changes between `from` and `to`, as fractions of it.
    const { samples } = replayed;
    const differs = (s, ref) => kinds.some((kind) => kind.any(s, ref));
    const first = samples.findIndex((s) => differs(s, samples[0]));
    const last = samples.findLastIndex((s) => differs(s, samples.at(-1)));
    const from = first > 0 ? samples[first - 1].t : 0;
    const to = last >= 0 ? samples[Math.min(last + 1, samples.length - 1)].t : 1;
    const { duration, iterations, direction } = effect.getComputedTiming();
    const rate = Math.abs(animation.playbackRate);
    if (iterations === Infinity) return { ms: Infinity, end: Infinity, rate };
    const reversed = (i) =>
      direction === 'reverse' || (direction === 'alternate' && i % 2 === 1) || (direction === 'alternate-reverse' && i % 2 === 0);
    const lastIteration = Math.max(0, Math.ceil(iterations) - 1);
    const start = (reversed(0) ? 1 - to : from) * duration;
    const end = Math.min(
      (lastIteration + (reversed(lastIteration) ? 1 - from : to)) * duration,
      iterations * duration,
    );
    // The rests: inside one iteration, and between the last change of one and the first of the next.
    const rest = (part) => (part * duration > REST_MS * rate ? part * duration : 0);
    let inside = 0;
    let [anchor, since, before] = [samples[0], from, from];
    for (const s of samples) {
      if (s.t <= from) continue;
      if (differs(s, anchor)) {
        inside += rest(before - since);
        [anchor, since] = [s, s.t];
      }
      before = s.t;
    }
    const between = (i) => rest((reversed(i) ? from : 1 - to) + (reversed(i + 1) ? 1 - to : from));
    const rests =
      inside * iterations + between(0) * Math.ceil(lastIteration / 2) + between(1) * Math.floor(lastIteration / 2);
    return { ms: Math.max(0, end - start - rests) / rate, end: end / rate, rate };
  };

  // Every element of the page, also inside open shadow roots.
  const everything = (root) =>
    [...root.querySelectorAll('*')].flatMap((el) => [el, ...(el.shadowRoot ? everything(el.shadowRoot) : [])]);

  // The text of a node without what a style or a script holds.
  const textOf = (node) => {
    if (!node) return '';
    const walker = document.createTreeWalker(node, NodeFilter.SHOW_TEXT);
    let text = '';
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      if (!n.parentElement?.closest('style, script')) text += n.nodeValue;
    }
    return text;
  };

  // The names of a control, each judged by itself: its text, its label, its title and so on.
  const namesOf = (el) => {
    const root = el.getRootNode();
    const names = [textOf(el), textOf(el.shadowRoot), el.getAttribute('aria-label'), el.title];
    if (el.matches('input[type="button"]')) names.push(el.value);
    const refs = (el.getAttribute('aria-labelledby') ?? '').split(/\s+/).filter(Boolean);
    names.push(refs.map((ref) => textOf(root.getElementById?.(ref))).join(' '));
    for (const label of el.labels ?? []) names.push(textOf(label));
    names.push(textOf(el.closest('label')));
    for (const inside of [el, el.shadowRoot].filter(Boolean)) {
      for (const child of inside.querySelectorAll('img[alt], [aria-label], [title], svg title')) {
        names.push(child.getAttribute('alt'), child.getAttribute('aria-label'), child.getAttribute('title'));
        if (child.localName === 'title') names.push(child.textContent);
      }
    }
    return names.filter(Boolean);
  };

  const saysPause = (name) => {
    const words = name.normalize('NFC').toLowerCase().match(/[\p{L}\p{M}]+(?:[-‐‑][\p{L}\p{M}]+)*/gu) ?? [];
    if (words.length === 1 && ALONE.has(words[0])) return true;
    return words.some((word, i) => {
      if (words.slice(0, i).some((w) => NEGATIONS.has(w))) return false;
      if (PAUSES.has(word)) return words.length <= 6;
      const next = words[i + 1] ?? '';
      return STOPS.has(word) && words.length <= 3 && (!next.endsWith('ing') || MOTION.test(next));
    });
  };

  const hasControl = () =>
    everything(document).some((el) => {
      if (!el.matches(CONTROLS) || el.matches('summary') || el.disabled || inert(el)) return false;
      // A checkbox is often hidden, with its label drawn as the switch.
      if (!shown(el) && ![...(el.labels ?? [])].some(shown)) return false;
      return namesOf(el).some(saysPause);
    });

  // What moves now: element -> { what, ran (ms since it began), slot, parent, and by kind: key,
  // end, animation }.
  const scan = () => {
    const moving = new Map();
    if (hasControl()) return moving;
    for (const animation of document.getAnimations()) {
      const el = animation.effect?.target;
      if (!el || animation.effect.pseudoElement || animation.playState !== 'running') continue;
      if (animation.timeline !== document.timeline || animation.playbackRate === 0) continue;
      if (moving.has(el) || !shown(el) || el.closest(PROGRESS)) continue;
      const found = movement(animation);
      if (!found || !(found.ms > LONG_MS)) continue;
      const key = animation.animationName ?? JSON.stringify(animation.effect.getKeyframes());
      const how = Number.isFinite(found.ms) ? `for ${Math.round(found.ms / 100) / 10} s` : 'without end';
      const ran = (animation.currentTime - animation.effect.getTiming().delay) / found.rate;
      moving.set(el, { key, what: `Content moves ${how} by itself`, ran, end: found.end, animation });
    }
    for (const el of document.querySelectorAll('marquee')) {
      // readable() already leaves out hidden and inert text.
      if (!veiled(el) && !inert(el) && (readable(el) || altPicture(el))) {
        moving.set(el, { what: 'A marquee moves its content by itself', ran: Infinity });
      }
    }
    for (const video of document.querySelectorAll('video')) {
      if (video.controls || !shown(video) || (video.paused && !video.autoplay)) continue;
      // With no source there is nothing to play.
      if (video.networkState === video.NETWORK_EMPTY || video.networkState === video.NETWORK_NO_SOURCE) continue;
      const long = video.duration > LONG_MS / 1000;
      if (!long && !video.loop) continue;
      const how = video.loop ? 'in a loop' : `for ${Math.round(video.duration * 10) / 10} s`;
      moving.set(video, {
        what: `A video with no controls plays by itself ${how}`,
        // One that never played began with the page.
        ran: video.paused ? performance.now() : video.currentTime * 1000,
      });
    }
    // What another element would have to match to take its place.
    for (const [el, thing] of moving) Object.assign(thing, { slot: thing.key ?? el.localName, parent: el.parentElement });
    return moving;
  };

  if (!again) {
    const moving = scan();
    window.__psMoving = { moving, at: performance.now() };
    // What cannot have run 5 s within the wait is not waited for.
    const waits = [...moving.values()].map((m) => LONG_MS - m.ran).filter((ms) => ms > 0 && ms <= maxWait);
    return waits.length > 0 ? Math.min(maxWait, Math.max(...waits) + 50) : 0;
  }

  const before = window.__psMoving;
  delete window.__psMoving;
  const now = scan();
  const since = performance.now() - before.at;
  const controlled = hasControl();
  const moving = new Map();
  for (const [el, first] of before.moving) {
    // What has not run 5 s yet (a delayed animation) may never do it. A timer may be 100 ms early.
    if (controlled || first.ran + since < LONG_MS - 100) continue;
    // The same element, or what took its place: a ticker mounted again, the next slide.
    const successor = () =>
      [...now].find(([, m]) => m.parent === first.parent && m.slot === first.slot)?.[0];
    // Gone, but it ran to its own end: nothing stopped it.
    const ranOut = first.animation?.playState === 'finished' && first.ran + since >= first.end;
    const at = now.has(el) ? el : (successor() ?? (ranOut || el.ended ? el : null));
    if (!at || (at.localName === 'video' && at.paused && !at.ended)) continue;
    moving.set(at, first);
  }

  // Siblings that move the same way are one thing: their parent.
  const groups = new Map();
  const things = new Map(); // element -> what it does
  for (const [el, { key, what }] of moving) {
    if (key === undefined) {
      things.set(el, what);
      continue;
    }
    const parent = el.parentElement;
    if (!groups.has(parent)) groups.set(parent, new Map());
    const byKey = groups.get(parent);
    if (!byKey.has(key)) byKey.set(key, []);
    byKey.get(key).push(el);
  }
  for (const [parent, byKey] of groups) {
    for (const els of byKey.values()) {
      const alone = els.length === 1 || !parent || parent === document.body;
      for (const el of alone ? els : [parent]) things.set(el, moving.get(alone ? el : els[0]).what);
    }
  }

  const found = [];
  for (const [el, what] of things) {
    let inside = false;
    for (let a = el.parentElement; a; a = a.parentElement) inside ||= things.has(a);
    if (inside) continue;
    found.push({
      selector: ps.selectorOf(el),
      message: `${what}, more than 5 s, and the page has no visible button to pause it (pausing under the pointer does not count): add a pause button or stop the movement within 5 s`,
    });
  }

  for (const media of document.querySelectorAll('audio, video')) {
    if (!media.autoplay && media.paused) continue;
    if (media.muted || media.hasAttribute('muted') || media.volume === 0) continue;
    if (!media.getAttribute('src') && !media.srcObject && !media.querySelector('source[src]')) continue;
    // Of a video it is only known that it has sound when some of it was decoded.
    if (media.localName === 'video' && !(media.webkitAudioDecodedByteCount > 0)) continue;
    found.push({
      selector: ps.selectorOf(media),
      message: `The ${media.localName} plays sound by itself: remove autoplay or start it muted`,
    });
  }
  return found;
}
