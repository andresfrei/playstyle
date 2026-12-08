// Reads React Native theme objects with @babel/parser and returns declarations.
// It reads top-level `const` object literals whose name says they hold tokens (`colors`,
// `spacing`, `radius`, `fontSize`, `theme`, `brand`, `lightTheme`, ...: the first or last word
// of the name is one of those), exported or not,
// with `as const` / `satisfies` allowed. Light and dark come from structure only (see
// `readRn`). A spread of an object literal in the same file is resolved; a value that is
// not a literal (an identifier, a call, a template with expressions, an array) and a
// spread that cannot be resolved go to `skipped`.
import { loadParser } from '../lib/deps.js';

// Loaded once, when this module is first imported; a missing @babel/parser throws from the import.
const parse = await loadParser();

const ROOT_WORDS = new Set(
  ('theme themes color colors colour colours palette spacing space radius radii shadow shadows ' +
    'typography font fonts brand tokens light dark gap line leading weight').split(' '),
);
const GENERIC = new Set(['theme', 'themes', 'brand', 'tokens', 'token']);
const COLOR_WORDS = new Set(['color', 'colors', 'colour', 'colours', 'palette']);
const THEME_WORDS = new Set(['light', 'dark']);

export const wordsOf = (text) =>
  String(text)
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .split(/[\s_\-./]+/)
    .filter(Boolean)
    .map((w) => w.toLowerCase());

function pluginsFor(file) {
  if (/\.tsx$/i.test(file)) return ['typescript', 'jsx'];
  if (/\.ts$/i.test(file)) return ['typescript'];
  return ['jsx'];
}

const WRAPPERS = ['TSAsExpression', 'TSSatisfiesExpression', 'ParenthesizedExpression', 'TSNonNullExpression'];

function unwrap(node) {
  let n = node;
  while (n && WRAPPERS.includes(n.type)) n = n.expression;
  return n;
}

function literalOf(node) {
  const n = unwrap(node);
  if (n.type === 'StringLiteral' || n.type === 'NumericLiteral') return { value: n.value };
  if (n.type === 'TemplateLiteral' && n.expressions.length === 0) return { value: n.quasis[0].value.cooked };
  if (n.type === 'UnaryExpression' && n.operator === '-' && n.argument.type === 'NumericLiteral') {
    return { value: -n.argument.value };
  }
  return null;
}

const oneLine = (text) =>
  text
    .replace(/^\s*\*+/gm, '')
    .replace(/\s+/g, ' ')
    .trim();

// The comment on the line above the property, else a trailing one on the same line.
function usageOf(node, comments, lines) {
  const line = node.loc.start.line;
  const above = comments.find(
    (c) => c.loc.end.line === line - 1 && lines[c.loc.start.line - 1].slice(0, c.loc.start.column).trim() === '',
  );
  if (above) return oneLine(above.value);
  const trailing = comments.find((c) => c.loc.start.line === node.loc.end.line && c.start >= node.end);
  return trailing ? oneLine(trailing.value) : '';
}

function keyOf(prop) {
  if (prop.computed) return null;
  if (prop.key.type === 'Identifier') return prop.key.name;
  if (prop.key.type === 'StringLiteral') return prop.key.value;
  if (prop.key.type === 'NumericLiteral') return String(prop.key.value);
  return null;
}

// Turns a path of keys, such as ['brand', 'colors', 'ground'], into a declaration. The
// theme is decided by the walk, from structure only; the name is every word of the path.
function declarationOf(path, theme, value, usage, location) {
  const words = path.flatMap(wordsOf);
  const isColor = words.some((w) => COLOR_WORDS.has(w));
  const drop = (w) => GENERIC.has(w) || (isColor && COLOR_WORDS.has(w));
  let kept = words.filter((w) => !drop(w));
  if (kept.length === 0) kept = words;
  return {
    name: kept.join('-'),
    theme,
    value,
    hint: isColor ? 'color' : null,
    numberUnit: 'px',
    usage,
    location,
    source: 'rn',
  };
}

// A theme is inferred only from structure, never from the key of one token:
// - a root object named like `lightColors` or `darkTheme` (a `light` or `dark` word);
// - an object-valued key `light` or `dark`, as in `colors: { light: {...}, dark: {...} }`;
// - a `light` or `dark` key whose siblings are all themes, as in `primary: { light, dark }`.
// So `primaryDark` and `lightGray` stay tokens with their full names.
export function readRn(text, file) {
  const ast = parse(text, { sourceType: 'module', plugins: pluginsFor(file) });
  const lines = text.split(/\r?\n/);
  const skipped = [];
  const note = (name, reason, location) => skipped.push({ name, value: null, reason, location });

  // Every top-level object literal by name, so a spread of one can be resolved.
  const known = new Map();
  const roots = [];
  for (const statement of ast.program.body) {
    const declaration = statement.type === 'ExportNamedDeclaration' ? statement.declaration : statement;
    if (declaration?.type !== 'VariableDeclaration') continue;
    for (const d of declaration.declarations) {
      if (d.id.type !== 'Identifier' || !d.init) continue;
      const init = unwrap(d.init);
      if (init.type !== 'ObjectExpression') continue;
      known.set(d.id.name, init);
      const rootWords = wordsOf(d.id.name);
      if (ROOT_WORDS.has(rootWords[0]) || ROOT_WORDS.has(rootWords.at(-1))) roots.push([d.id.name, init]);
    }
  }

  // Returns Map(id -> declaration); a later key replaces an earlier one, as in JavaScript.
  function collect(object, path, theme, spreading) {
    const found = new Map();
    const objectProps = object.properties.filter((p) => p.type === 'ObjectProperty');
    const siblingsAreThemes =
      objectProps.length > 0 && objectProps.every((p) => THEME_WORDS.has(String(keyOf(p)).toLowerCase()));
    for (const prop of object.properties) {
      const location = `${file}:${prop.loc.start.line}`;
      const label = path.join('.');
      if (prop.type === 'SpreadElement') {
        const argument = unwrap(prop.argument);
        if (argument.type === 'ObjectExpression') {
          for (const [id, d] of collect(argument, path, theme, spreading)) found.set(id, d);
          continue;
        }
        const target = argument.type === 'Identifier' ? known.get(argument.name) : null;
        if (!target) {
          note(label, `spread of ${argument.type === 'Identifier' ? `\`${argument.name}\`, not an object literal in this file` : argument.type}, not resolved`, location);
        } else if (spreading.includes(argument.name)) {
          note(label, `spread of \`${argument.name}\` loops back to itself`, location);
        } else {
          for (const [id, d] of collect(target, path, theme, [...spreading, argument.name])) found.set(id, d);
        }
        continue;
      }
      if (prop.type !== 'ObjectProperty') {
        note(label, 'method or accessor in a theme object', location);
        continue;
      }
      const key = keyOf(prop);
      if (key === null) {
        note(label, 'computed key in a theme object', location);
        continue;
      }
      const isThemeKey = THEME_WORDS.has(key.toLowerCase());
      const value = unwrap(prop.value);
      if (value.type === 'ObjectExpression') {
        const inner = isThemeKey ? collect(value, path, key.toLowerCase(), spreading) : collect(value, [...path, key], theme, spreading);
        for (const [id, d] of inner) found.set(id, d);
        continue;
      }
      const literal = literalOf(value);
      if (!literal) {
        note([...path, key].join('.'), `JS expression (${value.type}), not a literal`, location);
        continue;
      }
      const leafTheme = isThemeKey && siblingsAreThemes ? key.toLowerCase() : theme;
      const leafPath = isThemeKey && siblingsAreThemes ? path : [...path, key];
      const id = `${leafTheme}\u0000${leafPath.join('.')}`;
      found.set(id, declarationOf(leafPath, leafTheme, literal.value, usageOf(prop, ast.comments, lines), location));
    }
    return found;
  }

  const declarations = [];
  for (const [name, init] of roots) {
    const rootWords = wordsOf(name);
    const theme = rootWords.find((w) => THEME_WORDS.has(w)) ?? 'light';
    const rest = rootWords.filter((w) => !THEME_WORDS.has(w)).join('-');
    declarations.push(...collect(init, rest ? [rest] : [], theme, [name]).values());
  }

  // A spread is walked once for each object that uses it and once on its own.
  const seen = new Set();
  const unique = skipped.filter((s) => {
    const key = `${s.location}\u0000${s.reason}`;
    return seen.has(key) ? false : seen.add(key);
  });
  return { declarations, skipped: unique };
}
