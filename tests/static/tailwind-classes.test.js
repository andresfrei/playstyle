import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseClass, readClasses } from '../../plugins/playstyle/checker/static/lib/tailwind-classes.js';
import { buildScriptModel } from '../../plugins/playstyle/checker/static/lib/script-model.js';
import { buildCssModel } from '../../plugins/playstyle/checker/static/lib/css-model.js';

const read = (...lines) => readClasses(buildScriptModel('/x/a.tsx', lines.join('\n')));
const texts = (...lines) => read(...lines).map((c) => c.text);
const attr = (expr) => texts(`const a = <div className={${expr}} />;`);
const flags = (expr) => read(`const a = <div className={${expr}} />;`).map((c) => `${c.text}${c.maybe ? '?' : ''}`);
const part = (text, ...keys) => {
  const parsed = parseClass(text);
  return keys.map((k) => parsed[k]);
};

test('variants are cut at colons outside brackets and parentheses', () => {
  assert.deepEqual(part('dark:md:focus-visible:p-4', 'variants', 'base'), [['dark', 'md', 'focus-visible'], 'p-4']);
  assert.deepEqual(part('data-[state=open]:[&_svg]:size-4', 'variants', 'base'), [['data-[state=open]', '[&_svg]'], 'size-4']);
  assert.deepEqual(part('supports-(display:grid):grid', 'variants', 'base'), [['supports-(display:grid)'], 'grid']);
  assert.deepEqual(part('p-4', 'variants', 'base', 'important', 'negative', 'modifier', 'property', 'arbitrary'), [
    [], 'p-4', false, false, null, null, null,
  ]);
});

test('the important mark, leading or trailing, and a negative value', () => {
  assert.deepEqual(part('md:!p-4', 'important', 'base'), [true, 'p-4']);
  assert.deepEqual(part('md:p-4!', 'important', 'base'), [true, 'p-4']);
  assert.deepEqual(part('bg-red-500/50!', 'important', 'base', 'modifier'), [true, 'bg-red-500', '50']);
  assert.deepEqual(part('-mt-2', 'negative', 'base'), [true, 'mt-2']);
  assert.deepEqual(part('!-m-[4px]', 'important', 'negative', 'base'), [true, true, 'm']);
});

test('the modifier follows the last slash outside brackets', () => {
  assert.deepEqual(part('bg-red-500/50', 'base', 'modifier'), ['bg-red-500', '50']);
  assert.deepEqual(part('text-[13px]/[20px]', 'base', 'modifier'), ['text', '[20px]']);
  assert.deepEqual(part('w-1/2', 'base', 'modifier'), ['w-1', '2']);
  assert.deepEqual(part('bg-[url(/a/b.png)]', 'modifier'), [null]);
  assert.deepEqual(part('group-hover/item:p-1', 'variants', 'modifier'), [['group-hover/item'], null]);
});

test('arbitrary values, their spaces, hints and variable shorthands', () => {
  const value = (text) => parseClass(text).arbitrary;
  assert.deepEqual(part('text-[13px]', 'base'), ['text']);
  assert.deepEqual(value('text-[13px]'), { value: '13px', hint: null });
  assert.equal(value('grid-cols-[1fr_2fr]').value, '1fr 2fr');
  assert.equal(value('content-[a\\_b_c]').value, 'a_b c');
  assert.equal(value('bg-[url(/a_b.png)_center]').value, 'url(/a_b.png) center');
  assert.equal(value('w-[var(--a_b,_2px)]').value, 'var(--a_b, 2px)');
  assert.deepEqual(value('text-[length:var(--x)]'), { value: 'var(--x)', hint: 'length' });
  assert.deepEqual(value('bg-(color:--x)'), { value: 'var(--x)', hint: 'color' });
  assert.deepEqual(value('bg-(--a_b)'), { value: 'var(--a_b)', hint: null });
  assert.deepEqual(value('bg-[--x]'), { value: 'var(--x)', hint: null });
  assert.deepEqual(value('bg-[url(https://a.test/x.png)]'), { value: 'url(https://a.test/x.png)', hint: null });
  assert.deepEqual(value('bg-[https://a.test]'), { value: 'https://a.test', hint: null });
  assert.equal(value("content-['(']").value, "'('");
  assert.equal(value('bg-red-500'), null);
});

test('an arbitrary property', () => {
  assert.deepEqual(part('hover:[color:#ff0000]', 'base', 'property', 'arbitrary', 'variants'), [
    '', 'color', { value: '#ff0000', hint: null }, ['hover'],
  ]);
  assert.equal(parseClass('[--my_gap:4px]').property, '--my_gap');
  assert.equal(parseClass('[&_svg]').property, null);
});

test('odd input does not throw', () => {
  for (const text of ['', '!', '-', '[', ']', 'a-[', 'a-]', '[:', '(a', 'a-()', '-[x]', '/', ':', 'x:']) {
    assert.equal(parseClass(text).text, text);
  }
  assert.equal(parseClass('').base, '');
  assert.equal(parseClass('w-[10px').arbitrary, null);
});

test('className and class are read, other attributes and CSS are not', () => {
  assert.deepEqual(texts('const a = <div className="p-1 m-1" class="p-2" />;'), ['p-1', 'm-1', 'p-2']);
  assert.deepEqual(texts('const a = <div classNames="p-1" contentClassName="p-2" title="p-3" style={{ a: "p-4" }} />;'), []);
  assert.deepEqual(texts('const a = "p-1"; const b = <div className={a}>p-2</div>;'), []);
  assert.deepEqual(readClasses(buildCssModel('/x/a.css', '.a { color: red }')), []);
});

test('the literals inside ${} are read, with the maybe of the place they are in', () => {
  assert.deepEqual(flags("`p-1 ${on ? 'bg-primary' : 'bg-muted'}`"), ['p-1', 'bg-primary?', 'bg-muted?']);
  assert.deepEqual(flags("`${'a'} ${on && 'b'} ${cn('c', { d })} ${`e ${f || 'g'}`}`"), ['a', 'b?', 'c', 'd?', 'e', 'g?']);
  assert.deepEqual(attr("`p-1 ${size === 'sm' ? x : y}`"), ['p-1']);
});

test('a literal joined to a static piece loses the word at the join', () => {
  assert.deepEqual(attr("`text-${big ? 'lg' : 'sm'}`"), []);
  assert.deepEqual(attr("`p-4 text-${on ? 'lg m-2' : 'sm'} m-1`"), ['p-4', 'm-2', 'm-1']);
  assert.deepEqual(attr("`${on ? 'p-1 bg' : 'm'}-red`"), ['p-1']);
  assert.deepEqual(attr("`${a ? 'p-1 x' : 'y'}${b ? 'z p-2' : 'w'}`"), ['p-1', 'p-2']);
  assert.deepEqual(attr("`text-${on ? ' p-1 ' : 'x'}-red`"), ['p-1']);
});

test('a literal at an end of the template or next to a space is whole', () => {
  assert.deepEqual(attr("`${'p-1'} m-1 ${'p-2'}`"), ['p-1', 'm-1', 'p-2']);
  assert.deepEqual(attr("`${'p-1'}\n${'p-2'}`"), ['p-1', 'p-2']);
});

test('the join reaches through conditions, logicals, helpers and nested templates', () => {
  assert.deepEqual(attr("`a-${x && (y || 'b c')}`"), ['c']);
  assert.deepEqual(attr("`a-${cn(['b p-1', 'c p-2'], { d: x, 'e p-3': y })}`"), ['p-1', 'p-2', 'p-3']);
  assert.deepEqual(attr("`${cn('p-1 b', 'p-2 c')}-d`"), ['p-1', 'p-2']);
  assert.deepEqual(attr("`a-${`b p-1 ${'p-2'}`} m-1`"), ['p-1', 'p-2', 'm-1']);
  assert.deepEqual(attr("`a-${`${'b p-1'} m-1 ${'p-2 c'}`}-d`"), ['p-1', 'm-1', 'p-2']);
  assert.deepEqual(attr("`a-${`${'b'}`}`"), []);
});

test('positions of literals inside ${}', () => {
  const found = read('const a = <div className={`text-${on ? \'lg m-2\' : x}', "  ${y && 'p-1'}`} />;");
  assert.deepEqual(found.map((c) => `${c.text} ${c.line}:${c.column}`), ['m-2 1:44', 'p-1 2:11']);
});

test('templates give their static words, not the ones built at run time', () => {
  assert.deepEqual(attr('`p-4 text-${x} m-2`'), ['p-4', 'm-2']);
  assert.deepEqual(attr('`${x}-lg a-${x}-b c ${x} d ${x}e`'), ['c', 'd']);
  assert.deepEqual(attr('`p-1 ${x} p-2`'), ['p-1', 'p-2']);
  assert.deepEqual(attr('`p-1`'), ['p-1']);
});

test('conditions give their results, never their tests', () => {
  assert.deepEqual(flags("size === 'sm' ? 'p-1' : 'p-2'"), ['p-1?', 'p-2?']);
  assert.deepEqual(flags("kind === 'x' && 'p-1'"), ['p-1?']);
  assert.deepEqual(flags("a || 'p-1'"), ['p-1?']);
  assert.deepEqual(flags("'p-1' ?? 'p-2'"), ['p-1?', 'p-2?']);
});

test('arrays, TypeScript wrappers, parentheses and functions', () => {
  assert.deepEqual(flags("['p-1', x && 'p-2']"), ['p-1', 'p-2?']);
  assert.deepEqual(flags("(('p-1' as string)!) satisfies string"), ['p-1']);
  assert.deepEqual(flags("({ isActive }) => isActive ? 'p-1' : 'p-2'"), ['p-1?', 'p-2?']);
  assert.deepEqual(flags("function () { const f = () => 'no'; return 'p-1'; }"), ['p-1']);
  assert.deepEqual(flags("(s) => { if (s) { return 'p-1'; } return 'p-2'; }"), ['p-1?', 'p-2?']);
});

test('the class helpers: strings, and the keys of objects', () => {
  for (const name of ['cn', 'clsx', 'twMerge', 'twJoin']) assert.deepEqual(flags(`${name}('p-1')`), ['p-1']);
  assert.deepEqual(flags("cn('p-1', { 'p-2 p-3': on, underline: other === 'no', [dynamic]: true }, [{ italic }])"), [
    'p-1', 'p-2?', 'p-3?', 'underline?', 'italic?',
  ]);
  assert.deepEqual(flags("cn(buttonVariants({ variant: 'outline' }), 'p-1')"), ['p-1']);
  assert.deepEqual(attr("buttonVariants({ variant: 'outline' })"), []);
  assert.deepEqual(attr("styles.join('p-1')"), []);
  assert.deepEqual(attr("{ 'p-1': true }"), []);
});

test('cva: the base, the variant options and the compound classes, each once', () => {
  const lines = [
    "const v = cva(['base-1', 'base-2'], {",
    "  variants: { size: { sm: 'h-8', lg: ['h-10', 'px-6'] }, tone: { red: 'bg-red-500' } },",
    "  compoundVariants: [{ size: 'sm', tone: 'red', class: 'ring-1' }, { size: 'lg', className: 'ring-2' }],",
    "  defaultVariants: { size: 'sm' },",
    '});',
  ];
  const found = read(...lines);
  assert.deepEqual(found.map((c) => `${c.text}${c.maybe ? '?' : ''}`), [
    'base-1', 'base-2', 'h-8?', 'h-10?', 'px-6?', 'bg-red-500?', 'ring-1?', 'ring-2?',
  ]);
  assert.ok(found.every((c) => c.element === null));
  const inside = read("const a = <div className={cn(cva('p-1', { variants: { a: { b: 'p-2' } } }))} />;");
  assert.deepEqual(inside.map((c) => [c.text, c.element?.name]), [['p-1', 'div'], ['p-2', 'div']]);
});

test('each class of an element says that a part of its class is not read', () => {
  const unread = (expr) => read(`const a = <div className={${expr}} />;`).some((c) => c.unread);
  for (const expr of [
    "cn('a', x)", "cn('a', x.y)", "cn('a', f())", "cn('a', f?.())", "['a', ...x]", "cn('a', ...x)", "cn('a', x + 'b')",
    "cn('a', x || 'b')", "cn('a', on ? x : 'b')", "cn('a', { [x]: on })", "cn('a', { ...x })", "cn('a', () => x)",
    '`a ${x}`', '`a b-${1}`', "cn('a', `b-${1}`)", "cn(`a ${'b'}c`, 'd')", "cn(`a b-${''}`, { c: on })",
    "cn(cva('a', x))", "cn(cva('a', { ...x }))", "cn(cva('a', { variants }))", "cn(cva('a', { variants: { s: x } }))",
    "cn(cva('a', { variants: { s: { t: x } } }))", "cn(cva('a', { compoundVariants: x }))",
    "cn(cva('a', { compoundVariants: [x] }))", "cn(cva('a', { compoundVariants: [{ class: x }] }))",
  ]) assert.equal(unread(expr), true, expr);
  for (const expr of [
    "'a'", "cn('a', null, undefined, false, true, 1, -1, void 0, '')", "cn('a', x && 'b', x ? 'c' : undefined)",
    "cn('a', { b: x }, [, 'c'])", '`a ${x ? "b" : ""} ${2}`', "() => { return 'a'; }",
    "cn(cva('a', { variants: { s: { t: 'b' } }, compoundVariants: [{ s: x, class: 'c' }], defaultVariants: x }))",
  ]) assert.equal(unread(expr), false, expr);
});

test('the unread part is that of the element alone', () => {
  const found = read('const v = cva("a", x); const b = <div className={y}><i className="b" class={z} /><i className="c" /></div>;');
  assert.deepEqual(found.map((c) => `${c.text} ${c.unread === true}`), ['a false', 'b true', 'c false']);
});

test('each class knows its element', () => {
  const found = read('const a = <div className="p-1"><Icon className="p-2" /></div>;');
  assert.deepEqual(found.map((c) => c.element.name), ['div', 'Icon']);
});

test('line and column are those of the class, also in a multi-line string or template', () => {
  const at = (...lines) => read(...lines).map((c) => `${c.text} ${c.line}:${c.column}`);
  assert.deepEqual(at('const a = <div className="p-1', '  p-2" />;'), ['p-1 1:27', 'p-2 2:3']);
  assert.deepEqual(at('const a = <div className={`p-1', '\tp-2 ${x}', '  p-3`} />;'), ['p-1 1:28', 'p-2 2:2', 'p-3 3:3']);
  assert.deepEqual(at("const a = <div className={cn('a\\tb', { c: x })} />;"), ['a 1:31', 'b 1:34', 'c 1:40']);
  assert.deepEqual(at("const a = <div className={'p-1 \\", "p-2'} />;"), ['p-1 1:28', 'p-2 2:1']);
  assert.deepEqual(at('const a = <div className="a&#32;[&_svg]:b" />;'), ['a 1:27', '[&_svg]:b 1:33']);
});

test('classes come in source order', () => {
  assert.deepEqual(
    texts("const a = <div className=\"p-1\" />; const v = cva('p-2'); const b = <div className=\"p-3\" />;"),
    ['p-1', 'p-2', 'p-3'],
  );
});
