// Reads a .tsx / .jsx / .ts / .js file with @babel/parser into the common model:
//   blocks    style objects (StyleSheet.create entries, inline style props, typed style objects)
//   elements  the JSX tree, with attributes, text and the style each element uses
//   imports, texts, sheets and the AST itself for rules that need to look at calls.
import { extname } from 'node:path';
import { loadParser } from '../../../lib/deps.js';
import { walk, loc, memberPath, unwrap, leaves, staticString, kebab, keyName } from './ast.js';

// Loaded once, when this module is first imported; a missing @babel/parser throws from the import.
const parse = await loadParser();

const STYLE_TYPES = new Set(['ViewStyle', 'TextStyle', 'ImageStyle', 'CSSProperties']);

function pluginsFor(file) {
  const ext = extname(file).toLowerCase();
  if (ext === '.ts' || ext === '.mts' || ext === '.cts') return ['typescript', 'decorators-legacy'];
  if (ext === '.tsx') return ['jsx', 'typescript', 'decorators-legacy'];
  return ['jsx', 'decorators-legacy'];
}

const isNativeSource = (source) =>
  source === 'react-native' ||
  source.startsWith('react-native-') ||
  source.startsWith('react-native/') ||
  source === 'expo' ||
  source.startsWith('expo-') ||
  source.startsWith('expo/') ||
  source.startsWith('@expo/') ||
  source.startsWith('@react-native');

function typeName(annotation) {
  const t = annotation?.typeAnnotation;
  if (!t) return null;
  if (t.type === 'TSTypeReference') {
    if (t.typeName.type === 'Identifier') return t.typeName.name;
    if (t.typeName.type === 'TSQualifiedName') return t.typeName.right.name;
  }
  return null;
}

function jsxName(node) {
  if (node.type === 'JSXIdentifier') return node.name;
  if (node.type === 'JSXNamespacedName') return `${node.namespace.name}:${node.name.name}`;
  if (node.type === 'JSXMemberExpression') return `${jsxName(node.object)}.${node.property.name}`;
  return '?';
}

// Could this expression, as a JSX child, put text on the screen?
function mayBeText(node) {
  const n = unwrap(node);
  switch (n.type) {
    case 'JSXElement':
    case 'JSXFragment':
    case 'ArrowFunctionExpression':
    case 'FunctionExpression':
      return false;
    case 'LogicalExpression':
      return mayBeText(n.right) || (n.operator !== '&&' && mayBeText(n.left));
    case 'ConditionalExpression':
      return mayBeText(n.consequent) || mayBeText(n.alternate);
    case 'CallExpression':
      return !(n.callee.type === 'MemberExpression' && n.callee.property.name === 'map');
    default:
      return true;
  }
}

const collapse = (text) => text.split(/\s+/).filter((w) => w !== '').join(' ');

export function buildScriptModel(file, source) {
  const ast = parse(source, { sourceType: 'module', plugins: pluginsFor(file) });
  if (ast.errors && ast.errors.length > 0) throw new Error(ast.errors[0].message ?? String(ast.errors[0]));

  const model = {
    file,
    kind: 'script',
    platform: 'web',
    source,
    ast,
    blocks: [],
    elements: [],
    texts: [],
    imports: [],
    sheets: new Map(), // variable name -> Map(key -> block)
    varBlocks: new Map(), // variable name -> block (a plain style object in a variable)
    keyframes: new Map(),
  };

  const objectBlocks = new Map(); // ObjectExpression node -> block
  const varObjects = new Map(); // variable name -> ObjectExpression node
  const pendingVars = new Set();
  const styleSheetNames = new Set(['StyleSheet']);
  let usesStyleSheet = false;

  function makeBlock(objNode, kind, name, element) {
    const cached = objectBlocks.get(objNode);
    if (cached) return cached;
    const block = {
      kind,
      name,
      selector: null,
      selectors: [],
      atRules: [],
      inKeyframes: false,
      decls: [],
      dynamic: false,
      ...loc(objNode),
      element,
    };
    for (const p of objNode.properties) {
      if (p.type !== 'ObjectProperty') {
        block.dynamic = true;
        continue;
      }
      const key = keyName(p);
      if (key === null) {
        block.dynamic = true;
        continue;
      }
      const l = leaves(p.value);
      const single = l.values.length === 1 && !l.dynamic ? l.values[0] : null;
      block.decls.push({
        prop: kebab(key),
        rawProp: key,
        custom: false,
        value: single,
        values: l.values,
        dynamic: l.dynamic,
        usesToken: l.dynamic,
        literal: single,
        text: single,
        ref: l.ref,
        important: false,
        valueNode: p.value,
        block,
        ...loc(p),
      });
    }
    objectBlocks.set(objNode, block);
    model.blocks.push(block);
    return block;
  }

  // The ordered list of style sources an expression names: objects, references, dynamic parts.
  function styleItems(node, element, maybe = false) {
    const n = unwrap(node);
    if (!n) return [];
    switch (n.type) {
      case 'ObjectExpression':
        return [{ type: 'block', block: makeBlock(n, 'inline', `${element.name}:style`, element), maybe }];
      case 'ArrayExpression':
        return n.elements.flatMap((e) => (e && e.type !== 'SpreadElement' ? styleItems(e, element, maybe) : [{ type: 'dynamic' }]));
      case 'ConditionalExpression':
        return [...styleItems(n.consequent, element, true), ...styleItems(n.alternate, element, true)];
      case 'LogicalExpression':
        // `cond && style` styles only on the right; `a || b` and `a ?? b` may use either side.
        return [...(n.operator === '&&' ? [] : styleItems(n.left, element, true)), ...styleItems(n.right, element, true)];
      case 'MemberExpression': {
        const path = memberPath(n);
        if (path && !n.computed) {
          const dot = path.lastIndexOf('.');
          return [{ type: 'ref', obj: path.slice(0, dot), key: path.slice(dot + 1), maybe }];
        }
        return [{ type: 'dynamic' }];
      }
      case 'Identifier':
        pendingVars.add(n.name);
        return [{ type: 'var', name: n.name, maybe }];
      case 'ArrowFunctionExpression':
      case 'FunctionExpression': {
        if (n.body.type !== 'BlockStatement') return styleItems(n.body, element, maybe);
        const out = [];
        for (const s of n.body.body) if (s.type === 'ReturnStatement' && s.argument) out.push(...styleItems(s.argument, element, maybe));
        return out.length > 0 ? out : [{ type: 'dynamic' }];
      }
      case 'CallExpression':
        if (memberPath(n.callee)?.endsWith('.flatten')) return n.arguments.flatMap((a) => styleItems(a, element, maybe));
        return [{ type: 'dynamic' }];
      case 'NullLiteral':
      case 'BooleanLiteral':
        return [];
      default:
        return [{ type: 'dynamic' }];
    }
  }

  const elStack = [];
  const branchStack = [];
  const declStack = [];
  let scope = 0;

  const armOf = (node, parent, key) => {
    if (!parent) return null;
    if ((parent.type === 'ConditionalExpression' || parent.type === 'IfStatement') && (key === 'consequent' || key === 'alternate')) {
      return { id: parent.start, arm: key };
    }
    if (parent.type === 'SwitchStatement' && node.type === 'SwitchCase') return { id: parent.start, arm: node.start };
    return null;
  };

  function addText(value, node, kind, key) {
    const element = elStack[elStack.length - 1] ?? null;
    model.texts.push({ value, kind, element, key, ...loc(node) });
  }

  walk(
    ast.program,
    (node, parent, key) => {
      if (parent && parent.type === 'Program') scope += 1;
      const arm = armOf(node, parent, key);
      if (arm) branchStack.push(arm);

      switch (node.type) {
        case 'ImportDeclaration': {
          const locals = new Map();
          for (const s of node.specifiers) {
            const imported = s.type === 'ImportSpecifier' ? (s.imported.name ?? s.imported.value) : s.type === 'ImportDefaultSpecifier' ? 'default' : '*';
            locals.set(s.local.name, imported);
            if (s.type === 'ImportSpecifier' && imported === 'StyleSheet') styleSheetNames.add(s.local.name);
          }
          model.imports.push({ source: node.source.value, locals, ...loc(node) });
          if (isNativeSource(node.source.value)) model.platform = 'native';
          return false;
        }
        case 'VariableDeclarator': {
          declStack.push(node.id.type === 'Identifier' ? node.id.name : null);
          const init = unwrap(node.init);
          if (node.id.type === 'Identifier' && init && init.type === 'ObjectExpression') {
            varObjects.set(node.id.name, init);
            if (STYLE_TYPES.has(typeName(node.id.typeAnnotation))) makeBlock(init, 'object', node.id.name, null);
          }
          break;
        }
        case 'CallExpression': {
          const path = memberPath(node.callee);
          if (path && path.endsWith('.create') && styleSheetNames.has(path.slice(0, -'.create'.length))) {
            usesStyleSheet = true;
            const arg = unwrap(node.arguments[0]);
            if (arg && arg.type === 'ObjectExpression') {
              const sheet = new Map();
              for (const p of arg.properties) {
                const name = p.type === 'ObjectProperty' ? keyName(p) : null;
                const value = p.type === 'ObjectProperty' ? unwrap(p.value) : null;
                if (name !== null && value && value.type === 'ObjectExpression') sheet.set(name, makeBlock(value, 'rn', name, null));
              }
              const owner = [...declStack].reverse().find((d) => d !== null);
              if (owner) model.sheets.set(owner, sheet);
            }
          }
          break;
        }
        case 'JSXElement': {
          const name = jsxName(node.openingElement.name);
          const element = {
            name,
            isHost: name[0] === name[0].toLowerCase() && !name.includes('.') && !name.includes(':'),
            attrs: new Map(),
            hasSpread: false,
            children: [],
            parent: elStack[elStack.length - 1] ?? null,
            scope,
            branch: branchStack.slice(),
            styleItems: {},
            node,
            ...loc(node),
          };
          if (element.parent) element.parent.children.push({ type: 'element', element });
          model.elements.push(element);
          elStack.push(element);
          break;
        }
        case 'JSXSpreadAttribute':
          elStack[elStack.length - 1].hasSpread = true;
          break;
        case 'JSXAttribute': {
          const element = elStack[elStack.length - 1];
          const name = node.name.type === 'JSXNamespacedName' ? `${node.name.namespace.name}:${node.name.name.name}` : node.name.name;
          let attr;
          if (node.value === null) {
            attr = { name, kind: 'boolean', value: true, valueNode: null, node };
          } else if (node.value.type === 'StringLiteral') {
            attr = { name, kind: 'string', value: node.value.value, valueNode: node.value, node };
          } else if (node.value.type === 'JSXExpressionContainer') {
            const expr = node.value.expression;
            const text = staticString(expr);
            const inner = unwrap(expr);
            if (text !== null) attr = { name, kind: 'string', value: text, valueNode: expr, node };
            else if (inner.type === 'NumericLiteral') attr = { name, kind: 'number', value: inner.value, valueNode: expr, node };
            else if (inner.type === 'BooleanLiteral') attr = { name, kind: 'boolean', value: inner.value, valueNode: expr, node };
            else attr = { name, kind: 'expr', value: null, valueNode: expr, node };
          } else {
            attr = { name, kind: 'expr', value: null, valueNode: node.value, node };
          }
          element.attrs.set(name, attr);
          if (name === 'style' || (name.endsWith('Style') && attr.kind === 'expr')) {
            element.styleItems[name] = styleItems(attr.valueNode, element);
          }
          break;
        }
        case 'JSXText': {
          const text = collapse(node.value);
          if (text !== '' && parent && (parent.type === 'JSXElement' || parent.type === 'JSXFragment')) {
            const element = elStack[elStack.length - 1];
            if (element) element.children.push({ type: 'text', value: text, ...loc(node) });
            addText(text, node, 'jsx', key);
          }
          break;
        }
        case 'JSXExpressionContainer': {
          if (parent && (parent.type === 'JSXElement' || parent.type === 'JSXFragment') && node.expression.type !== 'JSXEmptyExpression') {
            const element = elStack[elStack.length - 1];
            const text = staticString(node.expression);
            if (element) {
              if (text !== null) {
                if (collapse(text) !== '') element.children.push({ type: 'text', value: collapse(text), ...loc(node) });
              } else if (mayBeText(node.expression)) {
                element.children.push({ type: 'expr', node: node.expression, ...loc(node) });
              }
            }
          }
          break;
        }
        case 'StringLiteral':
          if (key !== 'key' || parent.type !== 'ObjectProperty') addText(node.value, node, 'string', key);
          break;
        case 'TemplateElement':
          addText(node.value.cooked ?? node.value.raw, node, 'template', key);
          break;
        default:
      }
      return undefined;
    },
    (node, parent, key) => {
      const arm = armOf(node, parent, key);
      if (arm) branchStack.pop();
      if (node.type === 'JSXElement') elStack.pop();
      if (node.type === 'VariableDeclarator') declStack.pop();
    },
  );

  for (const name of pendingVars) {
    const obj = varObjects.get(name);
    if (obj) model.varBlocks.set(name, makeBlock(obj, 'object', name, null));
  }
  if (usesStyleSheet) model.platform = 'native';
  return model;
}

// Two elements in different arms of the same condition or switch never show together.
export function exclusive(a, b) {
  for (const x of a.branch) {
    for (const y of b.branch) if (x.id === y.id && x.arm !== y.arm) return true;
  }
  return false;
}
