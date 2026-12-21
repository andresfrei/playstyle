// Reads what an app's Tailwind theme defines: colour names, and the text, spacing and radius
// scales, and the pixels of a rem on native. The project's files are parsed, never executed or
// imported.
import { existsSync, readFileSync, realpathSync } from 'node:fs';
import { builtinModules } from 'node:module';
import { dirname, extname, join, sep } from 'node:path';
import { loadParser, loadPostcss } from '../../../lib/deps.js';
import { keyName, staticString, unwrap, walk } from './ast.js';
import { walkDir } from './files.js';
import { isFile, isRelative, resolveCss, resolveScript, splitSpecifier } from './resolve-import.js';
import { parseNumber, toPx } from './units.js';
import { parseValue } from './value.js';

const parse = await loadParser();
const postcss = await loadPostcss();

const CONFIG_NAMES = ['js', 'cjs', 'mjs', 'ts'].map((e) => `tailwind.config.${e}`);
const METRO_NAMES = ['js', 'cjs', 'mjs', 'ts'].map((e) => `metro.config.${e}`);
const NATIVE_REM = 14; // NativeWind's default
const BUILTINS = new Set(builtinModules);
const SCRIPTS = new Set(['.js', '.cjs', '.mjs', '.jsx', '.ts', '.cts', '.mts', '.tsx']);
const TAILWIND_CSS = /@import\s+(url\()?\s*["']?tailwindcss|@tailwind\b|@theme\b/;

const isTailwind = (specifier) => specifier === 'tailwindcss' || specifier.startsWith('tailwindcss/');
// Modules that are never read and never missing.
const isIgnored = (specifier) =>
  isTailwind(specifier) || specifier === 'nativewind/preset' || specifier.startsWith('node:') || BUILTINS.has(splitSpecifier(specifier).name);
const inNodeModules = (file) => file.split(sep).includes('node_modules');

function appRoot(file) {
  let dir = dirname(file);
  for (;;) {
    if (isFile(join(dir, 'package.json'))) return dir;
    const up = dirname(dir);
    if (up === dir) return null;
    dir = up;
  }
}

// The specifier of an @import: "x", 'x', url(x), followed or not by layer and media words.
function importTarget(params) {
  const [first] = parseValue(params);
  if (first?.type === 'string') return first.value;
  if (first?.type === 'func' && first.name === 'url') {
    const inner = first.args[0]?.value.trim() ?? '';
    return inner.startsWith('"') || inner.startsWith("'") ? inner.slice(1, -1) : inner;
  }
  return null;
}

// ---- scales -----------------------------------------------------------------------------------

// { n, unit: 'px' | 'num' | 'pct' } of a length, or null when it cannot be said. `lookup(name,
// seen)` gives the same for a custom property; `lookup.rem` is the pixels of a rem, or null.
function evaluate(nodes, lookup, seen) {
  if (nodes.length === 3) {
    const [a, b] = [evaluate([nodes[0]], lookup, seen), evaluate([nodes[2]], lookup, seen)];
    const op = nodes[1].type === 'div' ? '/' : nodes[1].value;
    if (!a || !b || a.unit === 'pct' || b.unit === 'pct') return null;
    if ((op === '+' || op === '-') && a.unit === b.unit) return { n: op === '+' ? a.n + b.n : a.n - b.n, unit: a.unit };
    if (op === '*' && (a.unit === 'num' || b.unit === 'num')) return { n: a.n * b.n, unit: a.unit === 'num' ? b.unit : a.unit };
    if (op === '/' && b.unit === 'num' && b.n !== 0) return { n: a.n / b.n, unit: a.unit };
    return null;
  }
  if (nodes.length !== 1) return null;
  const [node] = nodes;
  if (node.type === 'func') {
    if (node.name === 'calc' || node.name === '') return evaluate(node.args, lookup, seen);
    if (node.name !== 'var' || node.args[0]?.type !== 'word') return null;
    const found = lookup(node.args[0].value, seen);
    if (found !== undefined) return found;
    return node.args[1]?.type === 'comma' ? evaluate(node.args.slice(2), lookup, seen) : null;
  }
  if (node.type !== 'word') return null;
  const parsed = parseNumber(node.value);
  if (!parsed) return null;
  if (parsed.unit === '') return { n: parsed.n, unit: 'num' };
  if (parsed.unit === '%') return { n: parsed.n, unit: 'pct' };
  const px = parsed.unit !== 'rem' ? toPx(node.value, false) : lookup.rem === null ? null : parsed.n * lookup.rem;
  return px === null ? null : { n: px, unit: 'px' };
}

// The custom properties of the files read: undefined when a name has no definition, null when it
// cannot be resolved (a cycle, or two different values such as light and dark).
function customProperties(definitions, rem = 16) {
  const lookup = (name, seen) => {
    const texts = definitions.get(name);
    if (!texts) return undefined;
    if (seen.has(name)) return null;
    const inside = new Set(seen).add(name);
    // `--x: var(--x)` in @theme inline points at the definition elsewhere.
    const values = [...texts].filter((t) => t.replace(/\s/g, '') !== `var(${name})`);
    if (values.length === 0) return null;
    const results = values.map((t) => evaluate(parseValue(t), lookup, inside));
    const [first] = results;
    return results.every((r) => r && r.n === first.n && r.unit === first.unit) ? first : null;
  };
  lookup.rem = rem;
  return lookup;
}

// px of a theme entry: a number, 'skip' (zero, a percentage) or null (unresolved).
function entryPx(entry, lookup) {
  let result;
  if (entry.name !== undefined) result = lookup(entry.name, new Set());
  else if (entry.value === null) result = null;
  else result = evaluate(parseValue(String(entry.value)), lookup, new Set());
  if (!result) return null;
  if (result.unit === 'pct' || result.n === 0) return 'skip';
  // A bare number is pixels in a config (NativeWind), not in CSS.
  if (result.unit === 'num' && entry.name !== undefined) return null;
  return result.n > 0 ? result.n : 'skip';
}

// ---- scripts ----------------------------------------------------------------------------------

function parseScript(file, source) {
  const ext = extname(file);
  const typed = ext === '.ts' || ext === '.cts' || ext === '.mts';
  const plugins = typed ? ['typescript'] : ext === '.tsx' ? ['typescript', 'jsx'] : ['jsx'];
  return parse(source, { sourceType: 'unambiguous', plugins, allowReturnOutsideFunction: true }).program;
}

const requireArgument = (node) =>
  node?.type === 'CallExpression' && node.callee.type === 'Identifier' && node.callee.name === 'require' ? node.arguments[0] : undefined;

// The names a file binds to another module, and its top-level variables.
function bindingsOf(program) {
  const imports = new Map(); // local name -> { specifier, name: 'default' | '*' | export name }
  const locals = new Map(); // local name -> initial expression
  for (const statement of program.body) {
    if (statement.type === 'ImportDeclaration') {
      for (const s of statement.specifiers) {
        const name = s.type === 'ImportDefaultSpecifier' ? 'default' : s.type === 'ImportNamespaceSpecifier' ? '*' : s.imported.name ?? s.imported.value;
        imports.set(s.local.name, { specifier: statement.source.value, name });
      }
      continue;
    }
    const declaration = statement.type === 'ExportNamedDeclaration' ? statement.declaration : statement;
    if (declaration?.type !== 'VariableDeclaration') continue;
    for (const { id, init } of declaration.declarations) {
      let source = unwrap(init);
      let member = null;
      if (source?.type === 'MemberExpression' && !source.computed) {
        member = source.property.name;
        source = source.object;
      }
      const specifier = staticString(requireArgument(source));
      if (specifier === null) {
        if (id.type === 'Identifier' && init) locals.set(id.name, init);
      } else if (id.type === 'Identifier') {
        imports.set(id.name, { specifier, name: member ?? 'default' });
      } else if (id.type === 'ObjectPattern') {
        for (const p of id.properties) {
          if (p.type === 'ObjectProperty' && p.value.type === 'Identifier') imports.set(p.value.name, { specifier, name: keyName(p) });
        }
      }
    }
  }
  return { imports, locals };
}

// Every module a file loads: { specifier (null when computed), reexport, packageOnlyInPlugins }.
function dependenciesOf(program) {
  const plugins = []; // the ranges of `plugins: ...`
  const uses = new Map(); // identifier name -> positions where it is read
  const found = [];
  walk(program, (node, parent, key) => {
    if (node.type === 'ObjectProperty' && keyName(node) === 'plugins') plugins.push([node.value.start, node.value.end]);
    if (node.type === 'Identifier') {
      const declares =
        (parent.type === 'VariableDeclarator' && key === 'id') ||
        parent.type.startsWith('Import') ||
        (parent.type === 'ObjectProperty' && key === 'key' && !parent.computed) ||
        (parent.type === 'MemberExpression' && key === 'property' && !parent.computed) ||
        parent.type === 'ObjectPattern';
      // In a destructuring the value of a property is a binding, not a use.
      if (!declares && !(parent.type === 'ObjectProperty' && key === 'value' && parent.value.start === parent.key.start && !parent.shorthand)) {
        if (!uses.has(node.name)) uses.set(node.name, []);
        uses.get(node.name).push(node.start);
      }
    }
    if (node.type === 'ImportDeclaration') {
      if (node.importKind === 'type') return false;
      if (node.specifiers.length > 0 && node.specifiers.every((s) => s.importKind === 'type')) return false;
      found.push({ specifier: node.source.value, names: node.specifiers.map((s) => s.local.name) });
      return false;
    }
    if ((node.type === 'ExportNamedDeclaration' || node.type === 'ExportAllDeclaration') && node.source) {
      if (node.exportKind !== 'type') found.push({ specifier: node.source.value, names: [], reexport: true });
      return false;
    }
    if (node.type === 'VariableDeclarator' && node.id.type === 'Identifier') {
      let init = unwrap(node.init);
      if (init?.type === 'MemberExpression') init = init.object;
      const argument = requireArgument(init);
      if (argument) init.boundTo = node.id.name;
    }
    const argument = requireArgument(node);
    if (argument) found.push({ specifier: staticString(argument), names: node.boundTo ? [node.boundTo] : [], at: node.start });
    return undefined;
  });
  const inPlugins = (at) => plugins.some(([from, to]) => at >= from && at < to);
  return found.map((dependency) => {
    const reads = dependency.names.flatMap((name) => uses.get(name) ?? []);
    const only = (dependency.at !== undefined && inPlugins(dependency.at)) || (reads.length > 0 && reads.every(inPlugins));
    return { ...dependency, onlyInPlugins: only };
  });
}

// What `name` ('default' or a named export) is in a file: { node } or { specifier, name }.
function exportOf(program, name) {
  let exported = null; // module.exports = ...
  for (const statement of program.body) {
    if (statement.type === 'ExportDefaultDeclaration' && name === 'default') return { node: statement.declaration };
    if (statement.type === 'TSExportAssignment' && name === 'default') return { node: statement.expression };
    if (statement.type === 'ExportNamedDeclaration') {
      for (const s of statement.specifiers) {
        if ((s.exported?.name ?? s.exported?.value) !== name) continue;
        if (statement.source) return { specifier: statement.source.value, name: s.local.name };
        return { node: s.local };
      }
      for (const d of statement.declaration?.declarations ?? []) {
        if (d.id.name === name && d.init) return { node: d.init };
      }
    }
    if (statement.type !== 'ExpressionStatement' || statement.expression.type !== 'AssignmentExpression') continue;
    const { left, right } = statement.expression;
    if (left.type !== 'MemberExpression' || left.computed) continue;
    const target = left.object.type === 'Identifier' ? left.object.name : null;
    if (target === 'module' && left.property.name === 'exports') exported = right;
    else if (left.property.name === name) {
      const object = left.object;
      const onExports = target === 'exports' || (object.type === 'MemberExpression' && object.object.name === 'module');
      if (onExports) return { node: right };
    }
  }
  if (!exported) return null;
  if (name === 'default') return { node: exported };
  const property = unwrap(exported).properties?.find((p) => p.type === 'ObjectProperty' && keyName(p) === name);
  return property ? { node: property.value } : null;
}

// The pixels of a rem that NativeWind gives the app: the `inlineRem` its Metro configuration sets,
// 14 without one, and null when it is set to anything but a number (`false`, a variable).
function nativeRemOf(root) {
  const file = METRO_NAMES.map((name) => join(root, name)).find(isFile);
  if (!file) return NATIVE_REM;
  const values = new Set();
  try {
    const source = readFileSync(file, 'utf8');
    if (!source.includes('inlineRem')) return NATIVE_REM;
    const set = (node) => values.add(node.type === 'NumericLiteral' && node.value > 0 ? node.value : null);
    walk(parseScript(file, source), (node) => {
      if (node.type === 'ObjectProperty' && keyName(node) === 'inlineRem') set(unwrap(node.value));
      if (node.type === 'AssignmentExpression' && node.left.property?.name === 'inlineRem') set(unwrap(node.right));
    });
  } catch {
    return null;
  }
  if (values.size === 0) return NATIVE_REM;
  return values.size === 1 ? [...values][0] : null;
}

// ---- one app ----------------------------------------------------------------------------------

function readApp(root) {
  const colors = { exact: new Set(), families: new Set(), keys: new Set(), computed: false };
  const text = new Map(); // name -> entry
  let textComplete = true; // no text size is set or removed in a way that cannot be read
  const scales = { spacing: { entries: [], complete: true }, radius: { entries: [], complete: true } };
  const definitions = new Map(); // --name -> Set of value texts
  const missing = new Map();
  const sources = new Set();
  const stylesheets = new Set();
  const modules = new Map(); // real path -> { file, program, imports, locals }
  const followed = new Set();
  const configs = new Set();

  const miss = (from, specifier) => missing.set(`${from}\u0000${specifier}`, { from, specifier });
  const read = (file) => {
    const source = readFileSync(file, 'utf8');
    sources.add(file);
    return source;
  };

  // ---- CSS

  function readCss(file) {
    if (stylesheets.has(file)) return;
    stylesheets.add(file);
    let tree;
    try {
      tree = postcss.parse(read(file), { from: file });
    } catch {
      miss(file, file);
      return;
    }
    tree.walkDecls((decl) => {
      if (!decl.prop.startsWith('--') || decl.value.trim() === 'initial') return;
      if (!definitions.has(decl.prop)) definitions.set(decl.prop, new Set());
      definitions.get(decl.prop).add(decl.value.trim());
    });
    tree.walkAtRules((at) => {
      if (at.name === 'theme') for (const node of at.nodes ?? []) if (node.type === 'decl') themeName(node);
      if (at.name !== 'import' && at.name !== 'config') return;
      const specifier = importTarget(at.params);
      if (specifier === null || /^([a-z]+:|\/\/)/i.test(specifier) || isTailwind(specifier)) return;
      if (at.name === 'config') {
        const config = resolveScript(isRelative(specifier) ? specifier : `./${specifier}`, file);
        if (config) readConfig(config);
        else miss(file, specifier);
        return;
      }
      const target = resolveCss(specifier, file);
      if (!target) miss(file, specifier);
      else if (!target.includes(`${sep}node_modules${sep}tailwindcss${sep}`)) readCss(target);
    });
  }

  function themeName(decl) {
    const { prop } = decl;
    if ((prop === '--*' || prop === '--text-*') && decl.value.trim() === 'initial') textComplete = false;
    if (decl.value.trim() === 'initial' || prop.includes('*')) return;
    const named = (prefix) => (prop.startsWith(prefix) && prop.length > prefix.length ? prop.slice(prefix.length) : null);
    if (named('--color-')) colors.exact.add(named('--color-'));
    else if (named('--spacing-')) scales.spacing.entries.push({ name: prop });
    else if (named('--radius-')) scales.radius.entries.push({ name: prop });
    else if (named('--text-') && !named('--text-shadow-') && !named('--text-').includes('--')) text.set(named('--text-'), { name: prop });
  }

  // ---- scripts

  // Parses a module and follows what it loads. `direct` (the config and its presets) follows
  // every package; other files follow relative files, re-exports and workspace packages.
  function load(file, direct) {
    if (!SCRIPTS.has(extname(file)) && extname(file) !== '.json') return null;
    let module = modules.get(file);
    if (module === undefined) {
      module = null;
      try {
        const source = read(file);
        if (extname(file) === '.json') {
          JSON.parse(source, (key, value) => {
            colors.keys.add(key);
            return value;
          });
        } else {
          const program = parseScript(file, source);
          module = { file, program, ...bindingsOf(program) };
          walk(program, (node) => {
            if (node.type !== 'ObjectExpression') return;
            for (const p of node.properties) {
              const key = p.type === 'SpreadElement' ? null : keyName(p);
              if (key !== null) colors.keys.add(key);
            }
          });
        }
      } catch {
        miss(file, file);
      }
      modules.set(file, module);
    }
    const mark = `${direct}\u0000${file}`;
    if (module && !followed.has(mark)) {
      followed.add(mark);
      follow(module, direct);
    }
    return module;
  }

  function follow(module, direct) {
    const { file, program } = module;
    const external = inNodeModules(file);
    for (const { specifier, reexport, onlyInPlugins } of dependenciesOf(program)) {
      if (specifier === null) {
        if (!external) miss(file, 'require() of a computed name');
        continue;
      }
      if (isIgnored(specifier)) continue;
      const relative = isRelative(specifier);
      if (!relative && (onlyInPlugins || (external && !reexport))) continue;
      const target = resolveScript(specifier, file);
      if (!target) miss(file, specifier);
      else if (relative || reexport || direct || !inNodeModules(target)) load(target, false);
    }
  }

  // The config objects the export `name` of another module stands for.
  function fromModule(from, specifier, name, seen) {
    if (isIgnored(specifier)) return;
    const target = resolveScript(specifier, from);
    if (!target) {
      miss(from, specifier);
      return;
    }
    const mark = `${target}\u0000${name}`;
    if (seen.has(mark)) return;
    seen.add(mark);
    const module = load(target, true);
    if (!module) return;
    const found = exportOf(module.program, name);
    if (!found) miss(target, 'config object');
    else if (found.node) readObject(found.node, module, seen);
    else fromModule(target, found.specifier, found.name, seen);
  }

  // Reads the config an expression stands for, through variables, imports and wrapping calls.
  function readObject(expression, module, seen) {
    const node = unwrap(expression);
    const unreadable = () => miss(module.file, 'config object');
    if (node.type === 'ObjectExpression') {
      readTheme(node, module, seen);
    } else if (node.type === 'Identifier') {
      const imported = module.imports.get(node.name);
      const local = module.locals.get(node.name);
      if (imported) fromModule(module.file, imported.specifier, imported.name === '*' ? 'default' : imported.name, seen);
      else if (local && !seen.has(local)) readObject(local, module, seen.add(local));
      else unreadable();
    } else if (node.type === 'CallExpression') {
      const specifier = staticString(requireArgument(node));
      if (specifier !== null) fromModule(module.file, specifier, 'default', seen);
      else if (node.arguments.length === 1 && node.callee.type !== 'CallExpression') readObject(node.arguments[0], module, seen);
      else unreadable();
    } else if (node.type === 'MemberExpression' && !node.computed) {
      const object = unwrap(node.object);
      const specifier = staticString(requireArgument(object));
      const imported = object.type === 'Identifier' ? module.imports.get(object.name) : null;
      if (specifier !== null) fromModule(module.file, specifier, node.property.name, seen);
      else if (imported) fromModule(module.file, imported.specifier, node.property.name, seen);
      else unreadable();
    } else {
      unreadable();
    }
  }

  const computedTheme = () => {
    colors.computed = true;
    textComplete = false;
    scales.spacing.complete = false;
    scales.radius.complete = false;
  };

  const plain = (p) => p.type === 'ObjectProperty' && keyName(p) !== null;

  // Presets first, so that the config's own values win.
  function readTheme(config, module, seen) {
    const own = [];
    for (const p of config.properties) {
      if (p.type === 'SpreadElement') {
        computedTheme();
        readObject(p.argument, module, seen);
      } else if (plain(p) && keyName(p) === 'presets') {
        const list = unwrap(p.value);
        if (list.type !== 'ArrayExpression') miss(module.file, 'presets');
        else for (const item of list.elements) {
          if (item?.type === 'SpreadElement') miss(module.file, 'presets');
          else if (item) readObject(item, module, new Set(seen));
        }
      } else if (plain(p) && keyName(p) === 'theme') {
        own.push(p.value);
      }
    }
    for (const theme of own) readSections(theme, true);
  }

  function readSections(expression, top) {
    const node = unwrap(expression);
    if (node.type !== 'ObjectExpression') {
      computedTheme();
      return;
    }
    for (const p of node.properties) {
      if (!plain(p)) {
        computedTheme();
        continue;
      }
      const key = keyName(p);
      if (key === 'extend' && top) readSections(p.value, false);
      else if (key === 'colors') readColors(p.value, '');
      else if (key === 'spacing') readScale(p.value, scales.spacing);
      else if (key === 'borderRadius') readScale(p.value, scales.radius);
      else if (key === 'fontSize') readText(p.value);
    }
  }

  function readColors(expression, prefix) {
    const node = unwrap(expression);
    if (node.type !== 'ObjectExpression') {
      colors.computed = true;
      return;
    }
    for (const p of node.properties) {
      const key = p.type === 'SpreadElement' ? null : keyName(p);
      if (key === null) {
        colors.computed = true;
        continue;
      }
      const name = key === 'DEFAULT' ? prefix : prefix ? `${prefix}-${key}` : key;
      const value = p.type === 'ObjectProperty' ? unwrap(p.value) : null;
      if (value?.type === 'ObjectExpression') readColors(value, name);
      else if (value?.type === 'StringLiteral' || value?.type === 'TemplateLiteral') colors.exact.add(name);
      else colors.families.add(name);
    }
  }

  const literal = (expression) => {
    const node = unwrap(expression);
    if (node?.type === 'NumericLiteral') return `${node.value}px`;
    return staticString(node);
  };

  function readScale(expression, scale) {
    const node = unwrap(expression);
    if (node.type !== 'ObjectExpression') {
      scale.complete = false;
      return;
    }
    for (const p of node.properties) {
      if (plain(p)) scale.entries.push({ value: literal(p.value) });
      else scale.complete = false;
    }
  }

  function readText(expression) {
    const node = unwrap(expression);
    if (node.type !== 'ObjectExpression') {
      textComplete = false;
      return;
    }
    for (const p of node.properties) {
      if (!plain(p)) {
        textComplete = false;
        continue;
      }
      const value = unwrap(p.value);
      text.set(keyName(p), { value: literal(value.type === 'ArrayExpression' ? value.elements[0] : value) });
    }
  }

  function readConfig(file) {
    const real = realpathSync(file);
    if (configs.has(real)) return;
    configs.add(real);
    const module = load(real, true);
    if (!module) return;
    const found = exportOf(module.program, 'default');
    if (!found) miss(real, 'config object');
    else if (found.node) readObject(found.node, module, new Set());
    else fromModule(real, found.specifier, found.name, new Set());
  }

  // A broken file must not stop the run: whatever goes wrong is a file that was not read.
  const guarded = (file, action) => {
    try {
      action(file);
    } catch {
      miss(file, file);
    }
  };

  // ---- the app

  const own = [];
  walkDir(root, own, {
    extensions: new Set(['.css']),
    skipDir: (dir) => existsSync(join(dir, 'package.json')),
    onError: (dir) => miss(dir, dir),
  });
  const entries = own.filter((file) => {
    try {
      return TAILWIND_CSS.test(readFileSync(file, 'utf8').replace(/\/\*[\s\S]*?\*\//g, ''));
    } catch {
      return false;
    }
  });
  const config = CONFIG_NAMES.map((name) => join(root, name)).find(isFile);

  if (entries.length === 0 && !config) {
    const manifest = join(root, 'package.json');
    let json = null;
    try {
      json = JSON.parse(readFileSync(manifest, 'utf8'));
    } catch {
      return null;
    }
    const names = { ...json?.dependencies, ...json?.devDependencies, ...json?.peerDependencies };
    if (!names.tailwindcss && !names.nativewind) return null;
    miss(manifest, 'tailwind theme');
  } else {
    // All of the app's stylesheets: a var() of the theme may be defined in any of them.
    for (const file of own) guarded(file, (f) => readCss(realpathSync(f)));
    if (config) guarded(config, readConfig);
  }

  const lookup = customProperties(definitions);
  const scale = ({ entries: list, complete }) => {
    const values = new Set();
    let whole = complete && missing.size === 0;
    for (const entry of list) {
      const px = entryPx(entry, lookup);
      if (px === null) whole = false;
      else if (px !== 'skip') values.add(px);
    }
    return { values, complete: whole };
  };
  const under = (set, name) => {
    for (let at = name.length; at > 0; at = name.lastIndexOf('-', at - 1)) if (set.has(name.slice(0, at))) return true;
    return false;
  };

  const textPx = (entry, from) => {
    const px = entryPx(entry, from);
    return typeof px === 'number' ? px : null;
  };

  return {
    root,
    nativeRem: nativeRemOf(root),
    colors: {
      defines: (name) => colors.exact.has(name) || under(colors.families, name) || (colors.computed && under(colors.keys, name)),
    },
    text: new Map([...text].map(([name, entry]) => [name, textPx(entry, lookup)])), // px, a rem being 16
    // The px of a name in `text` when a rem is `rem` px; null when it cannot be said.
    textPx: (name, rem) => (text.has(name) ? textPx(text.get(name), customProperties(definitions, rem)) : null),
    textComplete,
    spacing: scale(scales.spacing),
    radius: scale(scales.radius),
    missing: [...missing.values()],
    sources: [...sources],
  };
}

export function createThemeReader() {
  const apps = new Map(); // root -> theme or null
  return {
    themeFor(file) {
      const root = appRoot(file);
      if (root === null) return null;
      if (!apps.has(root)) apps.set(root, readApp(root));
      return apps.get(root);
    },
  };
}
