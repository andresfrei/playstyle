// floor/focus-visible on Tailwind classes.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { runStatic } from '../../plugins/playstyle/checker/static/run.js';
import { project } from './temp-project.js';

const RULE = 'floor/focus-visible';
const AT = (cls) => `Outline removed by class ${cls} with no focus indicator in a focus or focus-visible class.`;
const APPS = [
  ['v4', { 'package.json': {}, 'src/index.css': '@import "tailwindcss";' }],
  ['v3', { 'package.json': {}, 'tailwind.config.js': 'module.exports = { theme: { extend: {} } };' }],
];

const file = (jsx) => `export const A = ({ on, p }) => (\n  ${jsx}\n);\n`;
const button = (classes) => file(`<button className="${classes}">Go</button>`);

// The messages of each component in one app.
function check(t, app, sources) {
  const files = Object.fromEntries(sources.map((s, i) => [`src/f${i}.tsx`, s]));
  const dir = project(t, { ...app, ...files });
  const { findings, summary } = runStatic({ paths: [join(dir, 'src')], rules: [RULE], cwd: dir });
  assert.deepEqual(summary.errors, []);
  return sources.map((_, i) => findings.filter((f) => f.file === `src/f${i}.tsx`).map((f) => f.message));
}

function passes(t, app, sources) {
  check(t, app, sources).forEach((found, i) => assert.deepEqual(found, [], sources[i]));
}

const REMOVING = [
  'outline-none', 'outline-hidden', 'outline-0', 'outline-[0]', 'outline-[0px]', '[outline:none]', '[outline-style:none]',
  '!outline-none', 'focus:outline-none', 'focus-visible:outline-none', 'md:dark:focus:outline-hidden', 'hover:outline-none',
];

for (const [name, app] of APPS) {
  test(`${name}: a class that removes the outline is reported`, (t) => {
    check(t, app, REMOVING.map(button)).forEach((found, i) => assert.deepEqual(found, [AT(REMOVING[i])], REMOVING[i]));
    assert.deepEqual(check(t, app, [button('outline-none focus:outline-none')])[0], [AT('outline-none'), AT('focus:outline-none')]);
  });

  test(`${name}: other classes, a negated focus and another target are not a removal`, (t) => {
    passes(t, app, [
      'outline', 'outline-2', 'outline-[2px]', 'outline-offset-0', '[outline:2px_solid_red]', 'not-focus-visible:outline-none',
      'not-focus:outline-none', 'focus:not-focus-visible:outline-none', '[&:not(:focus-visible)]:outline-none',
      '[&_span]:outline-none', '[&>svg]:outline-none', '*:outline-none', 'placeholder:outline-none', 'disabled:outline-none',
    ].map(button));
  });

  test(`${name}: only an element that takes focus by itself is judged`, (t) => {
    const c = 'className="outline-none"';
    const focusable = [
      `<input ${c} />`, `<select ${c} />`, `<textarea ${c} />`, `<summary ${c} />`, `<iframe ${c} />`, `<a href="/x" ${c} />`,
      `<motion.button ${c} />`, `<motion.a href={p} ${c} />`, `<div tabIndex={0} ${c} />`, `<div tabIndex="0" ${c} />`,
      `<div tabIndex={on ? 0 : -1} ${c} />`, `<div contentEditable ${c} />`, `<button {...p} ${c} />`,
    ].map(file);
    check(t, app, focusable).forEach((found, i) => assert.deepEqual(found, [AT('outline-none')], focusable[i]));
    passes(t, app, [
      `<div ${c} />`, `<a ${c} />`, `<div {...p} ${c} />`, `<Input ${c} />`, `<Dialog.Content ${c} />`, `<motion.div ${c} />`,
      `<button tabIndex={-1} ${c} />`, `<input tabIndex="-1" ${c} />`, `<div contentEditable={false} ${c} />`,
      `<input type="hidden" ${c} />`, `<button disabled ${c} />`,
    ].map(file));
    passes(t, app, ["import { cva } from 'class-variance-authority';\nexport const b = cva('outline-none');\n"]);
  });

  test(`${name}: a ring, outline, border or shadow under focus excuses it`, (t) => {
    const shown = [
      'focus:ring', 'focus:ring-2', 'focus-visible:ring-blue-500', 'focus-within:border-primary', 'focus:border',
      'data-[focus]:ring-2', '[&:focus]:shadow-md', 'focus:shadow', 'focus:outline-2', 'focus-visible:outline-blue-500',
      'focus:ring-[3px]', 'focus:ring-(--ring)', 'focus:inset-ring-2', 'focus:[box-shadow:0_0_0_2px_red]',
      'focus:[outline:2px_solid_red]', 'focus:[border-color:red]', 'md:focus:ring-2/50',
    ];
    passes(t, app, shown.map((c) => button(`outline-none ${c}`)));
    passes(t, app, [file(`<button className={cn('outline-none', on && 'focus:ring-2')} />`)]);
  });

  test(`${name}: what shows nothing under focus does not excuse it`, (t) => {
    const empty = [
      'focus:ring-0', 'focus:outline-0', 'focus:border-0', 'focus:border-none', 'focus:border-b-0', 'focus:shadow-none',
      'focus:ring-transparent', 'focus:border-transparent', 'focus:outline-transparent', 'focus:shadow-transparent',
      'focus:outline-offset-2', 'focus:ring-offset-2', 'focus:ring-inset', 'focus:ring-[0px]', 'focus:[box-shadow:none]',
      'focus:[outline:none]', 'focus:[border-color:transparent]', 'focus:[outline-offset:2px]', 'focus:bg-accent',
      'focus:underline', 'ring-2', 'border', 'bg-focus', 'text-focus', 'not-focus:ring-2', '[&:not(:focus)]:border',
      'group-focus:ring-2', 'peer-focus:ring-2', 'has-[:checked]:ring-2',
    ];
    check(t, app, empty.map((c) => button(`outline-none ${c}`))).forEach((found, i) => {
      const own = ['focus:outline-0', 'focus:[outline:none]'].includes(empty[i]) ? [AT(empty[i])] : [];
      assert.deepEqual(found, [AT('outline-none'), ...own], empty[i]);
    });
  });

  test(`${name}: a ring shown by an element above excuses it`, (t) => {
    const inside = (classes) => file(`<div className="${classes}"><span><input className="outline-none" /></span></div>`);
    passes(t, app, [
      'focus-within:ring-2', 'has-[:focus-visible]:border-primary', 'has-[input:focus]:ring', 'has-focus:ring-2',
      'has-focus-visible:outline', '[&:has(:focus)]:ring-2',
    ].map(inside));
    const no = ['focus:ring-2', 'has-[:checked]:ring-2', 'focus-within:ring-0', 'focus-within:bg-accent'];
    check(t, app, no.map(inside)).forEach((found, i) => assert.deepEqual(found, [AT('outline-none')], no[i]));
  });

  test(`${name}: a peer or group indicator of the same name excuses it`, (t) => {
    const pair = (mark, variant) =>
      file(`<label><input className="${mark} outline-none" /><span className="${variant}:ring-2" /></label>`);
    passes(t, app, [
      pair('peer', 'peer-focus'), pair('peer', 'peer-focus-visible'), pair('peer/x', 'peer-focus-visible/x'),
      pair('group', 'group-focus'), pair('group/y', 'group-focus-within/y'),
    ]);
    const no = [
      pair('peer', 'group-focus'), pair('peer/x', 'peer-focus'), pair('peer', 'peer-focus/x'), pair('peer/x', 'peer-focus/z'),
      pair('x', 'peer-focus'), pair('peer', 'peer-hover'),
    ];
    check(t, app, no).forEach((found, i) => assert.deepEqual(found, [AT('outline-none')], no[i]));
  });

  test(`${name}: a skip link that shows up on focus is excused`, (t) => {
    passes(t, app, [file('<a href="#m" className="sr-only focus:not-sr-only focus:outline-none">Skip</a>')]);
    const no = ['sr-only focus:outline-none', 'focus:not-sr-only focus:outline-none', 'sr-only md:not-sr-only focus:outline-none'];
    check(t, app, no.map((c) => file(`<a href="#m" className="${c}">Skip</a>`))).forEach((found, i) => {
      assert.deepEqual(found, [AT('focus:outline-none')], no[i]);
    });
  });

  test(`${name}: an element with a part of its class that is not read is not judged`, (t) => {
    passes(t, app, [
      "cn('outline-none', focusRing)", '`outline-none ${focusRing}`', "cn('outline-none', className)",
      "cn('outline-none', styles.ring, ringOf(size))", "'outline-none ' + focusRing", "cn('outline-none', { [ring]: true })",
      "cn('outline-none', ...rings)", '`outline-none focus:${ring}`', "cn('outline-none', cva('p-1', config))",
    ].map((expr) => file(`<button className={${expr}}>Go</button>`)));
    passes(t, app, [file('<button class={p.ring} className="outline-none">Go</button>')]);
  });

  test(`${name}: what cannot hold a class, or an unread class above, does not excuse it`, (t) => {
    const still = [
      "cn('outline-none', on && 'p-2')", "cn('outline-none', on ? 'a' : undefined)", "cn('outline-none', null, false, true, 0, '')",
      "cn('outline-none', { 'p-2': p.on }, [, 'p-1'])", '`outline-none ${on ? "p-2" : ""}`',
      "cn('outline-none', cva('p-1', { variants: { a: { b: 'p-2' } }, defaultVariants: p }))",
    ].map((expr) => file(`<button className={${expr}}>Go</button>`));
    still.push(file('<div className={p.a}><button className="outline-none">Go</button></div>'));
    check(t, app, still).forEach((found, i) => assert.deepEqual(found, [AT('outline-none')], still[i]));
  });

  test(`${name}: a class of the project's own named for focus excuses it`, (t) => {
    passes(t, app, [button('outline-none focus-ring'), button('outline-none btn-focus')]);
  });
}

test('a native file and an app with no Tailwind give nothing', (t) => {
  const native = "import { TextInput } from 'react-native';\nexport const A = () => <input className=\"outline-none\" />;\n";
  passes(t, APPS[1][1], [native]);
  passes(t, { 'package.json': {} }, [button('outline-none')]);
});
