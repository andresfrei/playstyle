// One artboard as lists: the declarations it draws with, its SVG paint attributes, and what of it
// could not be read.
import { dirname, resolve } from 'node:path';
import { buildCssModel } from '../checker/static/lib/css-model.js';
import { loadPostcss } from '../lib/deps.js';
import { tokenize, positions } from './html.js';
import { blankHoles, splitDeclarations } from './declarations.js';
import { cssName } from './props.js';
import { readScript } from './script.js';

const postcss = await loadPostcss();

const PAINT = ['fill', 'stroke', 'stop-color', 'flood-color', 'color', 'font-size', 'font-family'];
const FONTS = /^(?:https?:)?\/\/fonts\.(?:googleapis|gstatic)\.com\//i;

// { decls: [{ prop, value, offset, label? }], paints, unread: [{ property, value, offset, reason }], position }
export function readArtboard(file, source, given) {
  const position = positions(source);
  const { elements, broken } = tokenize(source);
  const decls = [];
  const paints = [];
  const unread = [];
  const skip = (offset, property, value, reason) => unread.push({ offset, property, value, reason });
  for (const b of broken) skip(b.offset, null, '', `${b.what}: what follows may not be read`);
  if (!elements.some((e) => e.name === 'x-dc')) skip(0, null, '', 'no <x-dc> in the file: is it an artboard?');

  const attribute = (piece) => {
    for (const d of splitDeclarations(blankHoles(piece.text))) {
      const offset = piece.at(d.index);
      if (d.prop !== null) decls.push({ prop: cssName(d.prop), value: d.value, offset });
      else if (d.value.includes('§')) skip(offset, 'style', '{{…}}', 'the value comes from the script ({{ … }})');
      else skip(offset, 'style', d.value, 'not a declaration');
    }
  };

  const sheet = (body) => {
    const css = blankHoles(body.text);
    const local = positions(css);
    const at = (line, column) => body.at(local.lineStart(line) + column - 1);
    try {
      for (const block of buildCssModel(file, css).blocks) {
        for (const d of block.decls) {
          decls.push({ prop: d.prop, value: d.value, offset: at(d.line, d.column) });
        }
      }
      // What the model has no block for: an import, and declarations straight inside an at-rule.
      const root = postcss.parse(css, { from: file });
      root.walkAtRules('import', (rule) => {
        const url = rule.params.replace(/^url\(\s*/i, '').replace(/^["']/, '');
        if (!FONTS.test(url)) skip(at(rule.source.start.line, rule.source.start.column), '@import', rule.params, 'an imported sheet is not read');
      });
      root.walkDecls((d) => {
        for (let p = d.parent; p.type !== 'root'; p = p.parent) {
          if (p.type === 'rule' || /keyframes$|^font-face$/.test(p.name)) return;
        }
        const where = d.parent.type === 'root' ? 'outside any rule' : `straight inside @${d.parent.name}`;
        skip(at(d.source.start.line, d.source.start.column), d.prop, d.value, `a declaration ${where} is not read`);
      });
    } catch (error) {
      if (error.name !== 'CssSyntaxError') throw error;
      skip(at(error.line ?? 1, error.column ?? 1), '<style>', '', `the <style> does not parse, none of it is checked: ${error.reason}`);
    }
  };

  const script = (element) => {
    const props = element.attrs.get('data-props');
    if (props) colorProps(props);
    try {
      const read = readScript(element.body);
      decls.push(...read.decls);
      unread.push(...read.unread);
    } catch (error) {
      if (!error.loc) throw error;
      skip(element.body.at(error.pos ?? 0), '<script>', '', `the script does not parse, none of it is checked: ${error.reasonCode ?? error.message}`);
    }
  };

  // The colours a Tweaks control offers are drawn when chosen.
  const colorProps = (piece) => {
    let props;
    try {
      props = JSON.parse(piece.text);
    } catch (error) {
      skip(piece.at(0), 'data-props', '', `data-props is not JSON: ${error.message}`);
      return;
    }
    for (const [name, prop] of Object.entries(props ?? {})) {
      if (prop?.editor !== 'color') continue;
      const from = Math.max(0, piece.text.indexOf(JSON.stringify(name)));
      for (const value of [prop.default, prop.options].flat(3)) {
        if (typeof value !== 'string') continue;
        const index = piece.text.indexOf(value, from);
        decls.push({ prop: 'color', label: `data-props ${name}`, value, offset: piece.at(Math.max(index, 0)) });
      }
    }
  };

  for (const element of elements) {
    const { name, attrs, offset } = element;
    for (const [attr, piece] of attrs) {
      // style-hover, style-focus and the rest are the runtime's inline pseudo-classes.
      if (attr === 'style' || /^style-[a-z-]+$/.test(attr)) attribute(piece);
      else if (element.inSvg && PAINT.includes(attr)) {
        paints.push({ prop: attr, value: blankHoles(piece.text), shown: piece.text, offset: piece.at(0) });
      }
    }
    if (name === 'style') sheet(element.body);
    else if (name === 'script') {
      const src = attrs.get('src')?.text;
      if (attrs.has('data-dc-script')) script(element);
      else if (src && !/^(?:\.\/)?support\.js$/.test(src)) skip(offset, '<script>', src, 'a script from another file is not read, nor the styles it adds');
      else if (!src && element.body.text.trim() && !/json/i.test(attrs.get('type')?.text ?? '')) {
        skip(offset, '<script>', '', 'only the data-dc-script is read');
      }
    } else if (name === 'link' && /\bstylesheet\b/i.test(attrs.get('rel')?.text ?? '')) {
      const href = attrs.get('href')?.text ?? '';
      if (!FONTS.test(href)) skip(offset, '<link>', href, 'a linked sheet is not read');
    } else if (name === 'dc-import') {
      const child = attrs.get('name')?.text ?? '';
      if (!child || !given.has(resolve(dirname(file), `${child}.dc.html`))) {
        skip(offset, '<dc-import>', child, `${child}.dc.html is not among the files given: pass that file too`);
      }
    } else if (name === 'x-import') {
      skip(offset, '<x-import>', attrs.get('from')?.text ?? '', 'a component from a module is not read');
    }
  }
  return { decls, paints, unread, position };
}
