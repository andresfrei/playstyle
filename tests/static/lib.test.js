import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseValue } from '../../plugins/playstyle/checker/static/lib/value.js';
import { findColorLiterals, parseColor, contrastRatio } from '../../plugins/playstyle/checker/static/lib/color.js';
import { toPx, parseNumber } from '../../plugins/playstyle/checker/static/lib/units.js';
import { parseSelectors } from '../../plugins/playstyle/checker/static/lib/css-model.js';
import { defaultIsTokenFile } from '../../plugins/playstyle/checker/static/lib/tokens.js';
import { words } from '../../plugins/playstyle/checker/static/lib/words.js';
import { buildScriptModel } from '../../plugins/playstyle/checker/static/lib/script-model.js';

test('parseValue reads words, functions, commas and slashes', () => {
  const nodes = parseValue('1px solid rgba(0, 0, 0, .5), url(a.png) 12px/1.5');
  assert.equal(nodes[0].value, '1px');
  assert.equal(nodes[2].name, 'rgba');
  assert.equal(nodes[2].args.length, 7);
  assert.equal(nodes[3].type, 'comma');
  assert.equal(nodes[4].name, 'url');
  assert.deepEqual(nodes.slice(-3).map((n) => n.type), ['word', 'div', 'word']);
});

test('findColorLiterals finds hex, functions and names, and ignores tokens', () => {
  const found = (v, opts) => findColorLiterals(parseValue(v), opts).map((f) => f.kind);
  assert.deepEqual(found('#fff'), ['hex']);
  assert.deepEqual(found('1px solid rgb(0 0 0 / 50%)'), ['function']);
  assert.deepEqual(found('rgb(var(--ink-rgb) / 50%)'), []);
  assert.deepEqual(found('var(--ink)'), []);
  assert.deepEqual(found('transparent'), []);
  assert.deepEqual(found('white'), ['named']);
  assert.deepEqual(found('white', { names: false }), []);
  assert.deepEqual(found('linear-gradient(90deg, #000, var(--x))'), ['hex']);
  assert.deepEqual(found('#12'), []);
});

test('parseColor and contrastRatio', () => {
  assert.deepEqual(parseColor('#fff'), { r: 255, g: 255, b: 255, a: 1 });
  assert.deepEqual(parseColor('rgb(0, 0, 0)'), { r: 0, g: 0, b: 0, a: 1 });
  assert.equal(parseColor('rgba(0,0,0,.5)').a, 0.5);
  assert.equal(Math.round(parseColor('hsl(0, 100%, 50%)').r), 255);
  assert.equal(parseColor('var(--x)'), null);
  assert.equal(contrastRatio(parseColor('#000'), parseColor('#fff')).toFixed(1), '21.0');
  assert.ok(contrastRatio(parseColor('#777777'), parseColor('#ffffff')) < 4.5);
});

test('lengths: rem and em are 16 px, bare numbers are pixels only where asked', () => {
  assert.equal(toPx('1rem', false), 16);
  assert.equal(toPx('12px', false), 12);
  assert.equal(toPx('16', false), null);
  assert.equal(toPx('16', true), 16);
  assert.equal(toPx('0', false), 0);
  assert.equal(toPx('50%', true), null);
  assert.equal(toPx('auto', true), null);
  assert.deepEqual(parseNumber('-0.5em'), { n: -0.5, unit: 'em' });
});

test('selectors: the last compound of each selector in a list', () => {
  const list = parseSelectors('.a .b:hover, button.primary[disabled]::before');
  assert.equal(list.length, 2);
  assert.deepEqual(list[0].subject.classes, ['b']);
  assert.deepEqual(list[0].subject.pseudos, ['hover']);
  assert.equal(list[1].subject.tag, 'button');
  assert.deepEqual(list[1].subject.classes, ['primary']);
  assert.deepEqual(list[1].subject.attrs, ['[disabled]']);
});

test('the default token files', () => {
  assert.ok(defaultIsTokenFile('/p/src/theme.ts'));
  assert.ok(defaultIsTokenFile('/p/src/Tokens.css'));
  assert.ok(defaultIsTokenFile('/p/src/theme/index.ts'));
  assert.ok(defaultIsTokenFile('/p/src/colors.tsx'));
  assert.ok(!defaultIsTokenFile('/p/src/components/Button.tsx'));
  assert.ok(!defaultIsTokenFile('/p/src/globals.css'));
});

test('words splits camel, kebab and snake case', () => {
  assert.deepEqual(words('priceTotal'), ['price', 'total']);
  assert.deepEqual(words('price-total_x'), ['price', 'total', 'x']);
});

test('the script model reads StyleSheet entries, inline style, JSX text and exclusive branches', () => {
  const model = buildScriptModel(
    '/x/a.tsx',
    [
      "import { StyleSheet, View, Text } from 'react-native';",
      'export function A({ ok }: { ok: boolean }) {',
      '  return ok ? <View style={[styles.box, { marginTop: 4 }]}><Text>hi there</Text></View> : <View />;',
      '}',
      'const styles = StyleSheet.create({ box: { padding: 8, color: theme.ink } });',
    ].join('\n'),
  );
  assert.equal(model.platform, 'native');
  assert.deepEqual(model.blocks.map((b) => [b.kind, b.name]), [['inline', 'View:style'], ['rn', 'box']]);
  const box = model.sheets.get('styles').get('box');
  assert.equal(box.decls[0].prop, 'padding');
  assert.equal(box.decls[0].literal, '8');
  assert.equal(box.decls[1].ref, 'theme.ink');
  assert.equal(model.elements.length, 3);
  assert.equal(model.elements[0].children[0].type, 'element');
  assert.equal(model.elements[1].children[0].value, 'hi there');
  assert.notEqual(model.elements[0].branch[0].arm, model.elements[2].branch[0].arm);
});
