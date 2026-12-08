// Reads React Native theme objects with @babel/parser and returns declarations.
// It reads top-level `const` object literals whose name says they hold tokens (`colors`,
// `spacing`, `radius`, `fontSize`, `theme`, `brand`, `lightTheme`, ...: the first or last word
// of the name is one of those), exported or not,
// with `as const` / `satisfies` allowed. Light and dark variants are found in the path:
// `colors.light.x`, `darkColors.x` or `groundDark`. A value that is not a literal
// (an identifier, a call, a template with expressions, an array) goes to `skipped`.
import { parse } from '@babel/parser';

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

// Turns a path such as ['brand', 'colors', 'groundLight'] into a declaration:
// the theme comes from a `light` / `dark` word, the name from the other words.
// A last key that is only `light` or `dark` is a theme branch only when its siblings are
// themes too (`primary: { light, dark }`); in `colors: { primary, dark }` it is a name.
function declarationOf(path, value, usage, location, siblingsAreThemes) {
  let theme = 'light';
  const words = [];
  path.forEach((segment, at) => {
    const bare = at === path.length - 1 && !siblingsAreThemes;
    for (const word of wordsOf(segment)) {
      if (THEME_WORDS.has(word) && !(bare && wordsOf(segment).length === 1)) theme = word;
      else words.push(word);
    }
  });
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

export function readRn(text, file) {
  const ast = parse(text, { sourceType: 'module', plugins: pluginsFor(file) });
  const lines = text.split(/\r?\n/);
  const declarations = [];
  const skipped = [];

  function walk(object, path) {
    const siblingsAreThemes = object.properties.every((p) => THEME_WORDS.has(String(keyOf(p)).toLowerCase()));
    for (const prop of object.properties) {
      const location = `${file}:${prop.loc.start.line}`;
      if (prop.type !== 'ObjectProperty') {
        skipped.push({ name: path.join('.'), value: null, reason: 'spread or method in a theme object', location });
        continue;
      }
      const key = keyOf(prop);
      if (key === null) {
        skipped.push({ name: path.join('.'), value: null, reason: 'computed key in a theme object', location });
        continue;
      }
      const here = [...path, key];
      const value = unwrap(prop.value);
      if (value.type === 'ObjectExpression') {
        walk(value, here);
        continue;
      }
      const literal = literalOf(value);
      if (!literal) {
        skipped.push({
          name: here.join('.'),
          value: null,
          reason: `JS expression (${value.type}), not a literal`,
          location,
        });
        continue;
      }
      declarations.push(declarationOf(here, literal.value, usageOf(prop, ast.comments, lines), location, siblingsAreThemes));
    }
  }

  for (const statement of ast.program.body) {
    const declaration = statement.type === 'ExportNamedDeclaration' ? statement.declaration : statement;
    if (declaration?.type !== 'VariableDeclaration') continue;
    for (const d of declaration.declarations) {
      if (d.id.type !== 'Identifier' || !d.init) continue;
      const init = unwrap(d.init);
      if (init.type !== 'ObjectExpression') continue;
      const rootWords = wordsOf(d.id.name);
      if (!ROOT_WORDS.has(rootWords[0]) && !ROOT_WORDS.has(rootWords.at(-1))) continue;
      walk(init, [d.id.name]);
    }
  }

  return { declarations, skipped };
}
