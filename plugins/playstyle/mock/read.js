// One HTML file as lists: the declarations it draws with, its SVG paint attributes, and what of it
// could not be read. readMarkup is what any page has; readArtboard adds what only Claude's runtime
// gives a meaning to. The plain page's reader is in plain.js.
import { dirname, resolve } from 'node:path';
import { tokenize, positions } from './html.js';
import { blankHoles, showHoles, splitDeclarations } from './declarations.js';
import { cssName } from './props.js';
import { readScript } from './script.js';
import { isSheet, canvasSheets, readCss, readSheet, importedDecls } from './sheets.js';

const PAINT = ['fill', 'stroke', 'stop-color', 'flood-color', 'color', 'font-size', 'font-family'];

// { decls: [{ prop, value, offset, label? }], paints, unread: [{ property, value, offset, reason }],
// paths (the sheets it brings in), position }. `kind` says what differs between the two pages:
//   text(raw)                  the CSS as it is to be read
//   isStyle(attr)              whether an attribute holds declarations
//   refer(address, from)       what a <link> or an @import brings in
//   opening(elements, skip)    what is said of the file as a whole
//   other(element, { decls, skip })  the elements only this kind of page cares about
export function readMarkup(file, source, { text, isStyle, refer, opening, other }) {
  const position = positions(source);
  const { elements, broken } = tokenize(source);
  const decls = [];
  const paints = [];
  const unread = [];
  const paths = [];
  const skip = (offset, property, value, reason) => unread.push({ offset, property, value, reason });
  for (const b of broken) skip(b.offset, null, '', `${b.what}: what follows may not be read`);
  opening(elements, skip);

  const attribute = (piece) => {
    for (const d of splitDeclarations(text(piece.text))) {
      const offset = piece.at(d.index);
      if (d.prop !== null) decls.push({ prop: cssName(d.prop), value: d.value, offset });
      else if (d.value.includes('§')) skip(offset, 'style', '{{…}}', 'the value comes from the script ({{ … }})');
      else skip(offset, 'style', d.value, 'not a declaration');
    }
  };

  const link = (offset, href) => {
    const ref = refer(href, file);
    if (ref?.path) paths.push(ref.path);
    else if (ref) skip(offset, '<link>', showHoles(href), ref.reason);
  };

  const sheet = (body) => {
    const css = readCss(file, { text: text(body.text), at: body.at }, { from: file, refer, label: '<style>' });
    decls.push(...css.decls);
    unread.push(...css.unread);
    paths.push(...css.paths);
  };

  for (const element of elements) {
    const { name, attrs, offset } = element;
    for (const [attr, piece] of attrs) {
      if (isStyle(attr)) attribute(piece);
      else if (element.inSvg && PAINT.includes(attr)) {
        paints.push({ prop: attr, value: text(piece.text), shown: piece.text, offset: piece.at(0) });
      }
    }
    if (name === 'style') sheet(element.body);
    else if (name === 'link' && /\bstylesheet\b/i.test(attrs.get('rel')?.text ?? '')) {
      link(offset, attrs.get('href')?.text ?? '');
    } else other(element, { decls, unread, skip });
  }
  return { decls, paints, unread, paths, position };
}

// The shape of readMarkup, and `shared`, the declarations of its sheets.
export function readArtboard(file, source, find) {
  const sheets = canvasSheets(find);

  const script = (element, { decls, unread, skip }) => {
    const props = element.attrs.get('data-props');
    if (props) colorProps(props, decls, skip);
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
  const colorProps = (piece, decls, skip) => {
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

  const runtime = (element, found) => {
    const { name, attrs, offset } = element;
    const { skip } = found;
    if (name === 'script') {
      const src = attrs.get('src')?.text;
      if (attrs.has('data-dc-script')) script(element, found);
      else if (src && !/^(?:\.\/)?support\.js$/.test(src)) skip(offset, '<script>', src, 'a script from another file is not read, nor the styles it adds');
      else if (!src && element.body.text.trim() && !/json/i.test(attrs.get('type')?.text ?? '')) {
        skip(offset, '<script>', '', 'only the data-dc-script is read');
      }
    } else if (name === 'dc-import') {
      const child = attrs.get('name')?.text ?? '';
      if (!child || find(resolve(dirname(file), `${child}.dc.html`)) === null) {
        skip(offset, '<dc-import>', child, `${child}.dc.html is not among the files given: pass that file too`);
      }
    } else if (name === 'x-import') {
      skip(offset, '<x-import>', attrs.get('from')?.text ?? '', 'a component from a module is not read');
    }
  };

  const read = readMarkup(file, source, {
    text: blankHoles,
    // style-hover, style-focus and the rest are the runtime's inline pseudo-classes.
    isStyle: (attr) => attr === 'style' || /^style-[a-z-]+$/.test(attr),
    refer: sheets.refer,
    opening: (elements, skip) => {
      if (!elements.some((e) => e.name === 'x-dc')) skip(0, null, '', 'no <x-dc> in the file: is it an artboard?');
    },
    other: runtime,
  });
  return { ...read, shared: importedDecls(read.paths, sheets), where: 'artboard' };
}

// An artboard or a sheet of its canvas, by its name.
export const readDrawing = (file, source, find) => (isSheet(file) ? readSheet : readArtboard)(file, source, find);
