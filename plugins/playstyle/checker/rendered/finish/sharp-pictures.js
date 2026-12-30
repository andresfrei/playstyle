// finish/sharp-pictures: a picture has at least one pixel of its own for each px drawn, and on
// paper at least 200 for each inch (rules-pieces.md of local-design).
//
// It looks at img (and so picture), the url() pictures of background-image and border-image, of
// elements and of ::before and ::after, the <image> of an inline SVG, and canvas. What counts is
// the part shown at its real scale: object-fit, background-size and transforms. A vector passes; a
// picture that does not load is another rule's. A picture blurred by a filter at least as wide as
// one of its own pixels drawn is left alone, since its pixels are not seen.
//
// Known limits, which pass in silence: a bitmap inside an SVG file or data URL used as a picture;
// image-set() backgrounds; a canvas filled with a small picture; the background of a pseudo-element
// with no size in px; the stretched sides of a border-image (only its width is compared).
export const id = 'finish/sharp-pictures';
export const modes = ['piece'];

export async function check(page, ctx) {
  return page.evaluate(
    async ({ need }) => {
      const ps = window.__playstyle;
      // Vector by its name, or, for a served file that does not say, by its type.
      const vector = async (url) => {
        if (/\.svgz?([?#]|$)|^data:image\/svg/i.test(url)) return true;
        if (!/^https?:/.test(url) || /\.(png|jpe?g|webp|avif|gif)([?#]|$)/i.test(url)) return false;
        const type = await fetch(url).then((r) => r.headers.get('content-type'), () => null);
        return !!type?.startsWith('image/svg');
      };
      const read = async (url) => {
        if (await vector(url)) return null;
        const image = new Image();
        image.src = url;
        await image.decode();
        return image.naturalWidth > 0 ? { width: image.naturalWidth, height: image.naturalHeight } : null;
      };
      const loaded = new Map();
      // The pixels of a bitmap, or null when it is a vector or does not load.
      const sizeOf = (url) => {
        if (!url) return null;
        if (!loaded.has(url)) loaded.set(url, read(url).catch(() => null));
        return loaded.get(url);
      };
      const found = [];
      const blurOf = (el) => {
        let blur = 0;
        for (let e = el; e; e = ps.parentOf(e)) {
          blur = Math.max(blur, Number(/blur\(([\d.]+)px\)/.exec(getComputedStyle(e).filter)?.[1] ?? 0));
        }
        return blur;
      };
      // `own`: its pixels. `drawn`: the px of the piece the whole of it takes.
      const report = (el, pseudo, own, drawn) => {
        const short = own.width + 1 < drawn.width * need || own.height + 1 < drawn.height * need;
        if (!short || blurOf(el) >= Math.max(drawn.width / own.width, drawn.height / own.height)) return;
        const size = (w, h) => `${Math.round(w)}x${Math.round(h)}`;
        found.push({
          selector: ps.selectorOf(el) + pseudo,
          message: `The picture has ${size(own.width, own.height)} px, is drawn at ${size(drawn.width, drawn.height)} and needs ${size(Math.ceil(drawn.width * need), Math.ceil(drawn.height * need))}`,
        });
      };
      const times = (size, k) => ({ width: size.width * k, height: size.height * k });

      const px = (value, total) => (value.endsWith('%') ? (parseFloat(value) / 100) * total : parseFloat(value));
      const number = (value) => parseFloat(value) || 0;

      // The content, padding and border boxes of an element or pseudo-element, in its own CSS px.
      const boxes = (el, cs, pseudo) => {
        const side = (name) => number(cs[`border${name}Width`]);
        const pad = (name) => number(cs[`padding${name}`]);
        let width;
        let height;
        if (pseudo) {
          width = number(cs.width);
          height = number(cs.height);
          if (cs.boxSizing !== 'border-box') {
            width += pad('Left') + pad('Right') + side('Left') + side('Right');
            height += pad('Top') + pad('Bottom') + side('Top') + side('Bottom');
          }
        } else if (el instanceof HTMLElement) {
          width = el.offsetWidth;
          height = el.offsetHeight;
        } else return null;
        const padding = { width: width - side('Left') - side('Right'), height: height - side('Top') - side('Bottom') };
        return {
          'border-box': { width, height },
          'padding-box': padding,
          'content-box': { width: padding.width - pad('Left') - pad('Right'), height: padding.height - pad('Top') - pad('Bottom') },
        };
      };

      // How an object of `natural` CSS px is fitted in a box: its width and height there.
      const fitted = (fit, box, natural) => {
        if (fit === 'fill') return box;
        const [a, b] = [box.width / natural.width, box.height / natural.height];
        const k = { contain: Math.min(a, b), cover: Math.max(a, b), none: 1, 'scale-down': Math.min(1, a, b) }[fit];
        return times(natural, k);
      };

      const layers = (text) => {
        const parts = [];
        let depth = 0;
        let quote = '';
        let part = '';
        for (let i = 0; i < text.length; i++) {
          const ch = text[i];
          if (quote) {
            if (ch === quote && text[i - 1] !== '\\') quote = '';
          } else if (ch === '"') quote = ch;
          else if (ch === '(') depth++;
          else if (ch === ')') depth--;
          else if (ch === ',' && depth === 0) {
            parts.push(part.trim());
            part = '';
            continue;
          }
          part += ch;
        }
        parts.push(part.trim());
        return parts;
      };
      const urlOf = (layer) => /^url\("(.*)"\)$/s.exec(layer)?.[1]?.replace(/\\(.)/g, '$1');

      const visible = (el) => ps.isRendered(el) && ps.opacityOf(el) > 0.05;
      const onPiece = (el) => {
        const r = el.getBoundingClientRect();
        return r.right > 0 && r.bottom > 0 && r.left < innerWidth && r.top < innerHeight;
      };

      const root = document.documentElement;
      for (const el of [root, ...document.querySelectorAll('body, body *')]) {
        if (!visible(el)) continue;
        const scale = ps.drawnScale(el);

        if (el.localName === 'img' || el.localName === 'canvas') {
          const cs = getComputedStyle(el);
          const box = boxes(el, cs)?.['content-box'];
          if (box && box.width > 1 && box.height > 1 && onPiece(el)) {
            const image = el.localName === 'img';
            const own = image ? await sizeOf(el.currentSrc) : { width: el.width, height: el.height };
            if (own && own.width > 0 && own.height > 0) {
              // The CSS size of an image of a srcset is not its count of pixels.
              const natural = image ? { width: el.naturalWidth || own.width, height: el.naturalHeight || own.height } : own;
              report(el, '', own, times(fitted(cs.objectFit, box, natural), scale));
            }
          }
        }

        if (el instanceof SVGImageElement && onPiece(el)) {
          const own = await sizeOf(el.href.baseVal && new URL(el.href.baseVal, el.baseURI).href);
          if (own) {
            const given = (name) => (el.hasAttribute(name) ? el[name].baseVal.value : 0);
            const [w, h] = [given('width'), given('height')];
            const box = { width: w || (h ? (h * own.width) / own.height : own.width), height: h || (w ? (w * own.height) / own.width : own.height) };
            const ratio = el.getAttribute('preserveAspectRatio') ?? '';
            const fit = ratio.startsWith('none') ? 'fill' : ratio.includes('slice') ? 'cover' : 'contain';
            report(el, '', own, times(fitted(fit, box, own), scale));
          }
        }

        for (const pseudo of ['', '::before', '::after']) {
          const cs = getComputedStyle(el, pseudo || null);
          if (pseudo && (cs.content === 'none' || cs.content === 'normal' || cs.display === 'none')) continue;
          const source = urlOf(cs.borderImageSource);
          if (cs.backgroundImage === 'none' && !source) continue;
          // <body> gives its background to the canvas when <html> has none, placed as that of <html>.
          const lent = el === document.body && !pseudo && getComputedStyle(root).backgroundImage === 'none' &&
            ps.parseColor(getComputedStyle(root).backgroundColor)[3] === 0;
          const host = lent ? root : el;
          const area = boxes(host, lent ? getComputedStyle(root) : cs, pseudo);
          if (!area || !onPiece(el) && !lent) continue;

          const images = layers(cs.backgroundImage);
          const sizes = layers(cs.backgroundSize);
          const origins = layers(cs.backgroundOrigin);
          const attachments = layers(cs.backgroundAttachment);
          for (const [i, layer] of images.entries()) {
            const own = await sizeOf(urlOf(layer));
            if (!own) continue;
            const box = attachments[i % attachments.length] === 'fixed'
              ? { width: innerWidth, height: innerHeight }
              : area[origins[i % origins.length]];
            if (!(box.width > 1 && box.height > 1)) continue;
            const size = sizes[i % sizes.length];
            let drawn;
            if (size === 'cover' || size === 'contain') drawn = fitted(size, box, own);
            else {
              const [a, b = 'auto'] = size.split(' ');
              const width = a === 'auto' ? null : px(a, box.width);
              const height = b === 'auto' ? null : px(b, box.height);
              drawn = {
                width: width ?? (height === null ? own.width : (height * own.width) / own.height),
                height: height ?? (width === null ? own.height : (width * own.height) / own.width),
              };
            }
            report(el, pseudo, own, times(drawn, scale));
          }

          const own = source ? await sizeOf(source) : null;
          if (!own) continue;
          // The corners say the scale: the width of the border against the slice of the picture.
          const four = (text) => {
            const [a, b = a, c = a, d = b] = text.replace(' fill', '').trim().split(/\s+/);
            return [a, b, c, d];
          };
          const slices = four(cs.borderImageSlice);
          const widths = four(cs.borderImageWidth);
          let worst = 0;
          for (const [i, name] of ['Top', 'Right', 'Bottom', 'Left'].entries()) {
            const along = i % 2 === 0 ? own.height : own.width;
            const slice = px(slices[i], along);
            const border = number(cs[`border${name}Width`]);
            const value = widths[i];
            const width = value === 'auto' ? slice
              : value.endsWith('%') ? px(value, i % 2 === 0 ? area['border-box'].height : area['border-box'].width)
              : value.endsWith('px') ? parseFloat(value) : Number(value) * border;
            if (slice > 0) worst = Math.max(worst, width / slice);
          }
          if (worst > 0) report(el, pseudo, own, times(own, worst * scale));
        }
      }
      return found;
    },
    { need: ctx.piece.seen.on === 'paper' ? 200 / 96 : 1 },
  );
}
