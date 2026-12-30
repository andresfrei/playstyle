// The check of drawn values on graphic pieces, whose sizes belong to the piece and not to the app.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkArtboards } from '../../plugins/playstyle/mock/check.js';
import { project } from '../static/temp-project.js';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const tokens = join(root, 'tests/fixtures/mock/check/tokens.json');

const meta = '<meta name="playstyle-mode" content="piece">';
const link = (...sheets) => sheets.map((s) => `<link rel="stylesheet" href="${s}.css">`).join('');
const sizes = '.t { font-size: 76pt; margin: 61px; padding: 7px; border-radius: 30px }';

function written(t, files, given) {
  const dir = project(t, files);
  const result = checkArtboards({ tokens, files: given.map((f) => join(dir, f)) });
  return { dir, result };
}
const found = (result) => result.findings.map((f) => `${f.file.split('/').pop()} ${f.kind} ${f.value}`).sort();
const leftNotes = (result) => result.notes.filter((n) => /on a piece/.test(n));
const sized = ['font-size 76pt', 'radius 30px', 'spacing 61px', 'spacing 7px'];
const sizedIn = (file) => sized.map((s) => `${file} ${s}`);

test('a piece: a title of 76 pt and margins off the scale pass, and it is said', (t) => {
  const page = `${meta}<style>${sizes} .u { font: 700 76pt/1 Inter; color: var(--ink); width: 10px }</style>
<h1 style="font-size: 120px; margin: var(--nope); gap: calc(1em + 3px)">x</h1><svg><text font-size="90" font-family="Inter">x</text></svg>`;
  const { dir, result } = written(t, { 'a.html': page }, ['a.html']);
  assert.deepEqual(found(result), []);
  assert.deepEqual(result.notChecked, []);
  assert.deepEqual(leftNotes(result), [`not checked on a piece, whose sizes are its own: font-size, spacing, radius, in ${join(dir, 'a.html')}`]);
  assert.equal(result.summary.checked['font-size'] + result.summary.checked.spacing + result.summary.checked.radius, 0);
  assert.ok(result.summary.checked['font-family'] > 0);
});

test('a piece with nothing to leave out has no note', (t) => {
  const { result } = written(t, { 'a.html': `${meta}<p style="color: #222222">x</p>` }, ['a.html']);
  assert.deepEqual(leftNotes(result), []);
});

test('a piece: a family of its own, a literal colour and a shadow are still found', (t) => {
  const page = `${meta}<style>:root { --f: Comic; --size: 76pt }
.a { font-family: Arial } .b { font: 76pt Papyrus } .c { font: var(--size)/1 var(--f) }
.d { color: #ff0000; box-shadow: 0 0 9px #222222 }</style>
<svg><path fill="#abcabc"/><text font-family="Impact">x</text></svg>`;
  const { result } = written(t, { 'a.html': page }, ['a.html']);
  assert.deepEqual(found(result), [
    'a.html color #ff0000',
    'a.html font-family Arial',
    'a.html font-family Comic',
    'a.html font-family Papyrus',
    'a.html shadow 0 0 9px #222222',
  ]);
  assert.deepEqual(result.notChecked.map((n) => n.property).sort(), ['fill', 'font-family']);
});

test('piece.css is judged as a piece, and its family and colour are found', (t) => {
  const files = {
    'piece.css': `${sizes} .f { font: 60px Verdana; color: #ff0000 }`,
    'post.html': meta + link('piece'),
    'story.html': meta + link('piece'),
  };
  const { result } = written(t, files, ['post.html', 'story.html']);
  assert.deepEqual(found(result), ['piece.css color #ff0000', 'piece.css font-family Verdana']);
  assert.equal(leftNotes(result).length, 1);
  assert.match(leftNotes(result)[0], /piece\.css/);
});

test('a sheet a piece and a screen link is judged for the screen, in any order', (t) => {
  const files = { 'components.css': sizes, 'p.html': meta + link('components'), 's.html': link('components') };
  for (const given of [['p.html', 's.html'], ['s.html', 'p.html'], ['components.css', 'p.html', 's.html']]) {
    const { result } = written(t, files, given);
    assert.deepEqual(found(result), sizedIn('components.css'), given.join(' '));
    assert.equal(result.summary.checked.spacing, 2, given.join(' '));
  }
});

test('a sheet given with no page has no mode', (t) => {
  const { result } = written(t, { 'piece.css': sizes }, ['piece.css']);
  assert.deepEqual(found(result), sizedIn('piece.css'));
});

test('an artboard is never a piece', (t) => {
  const { result } = written(t, { 'a.dc.html': `${meta}<x-dc><p style="padding: 7px">x</p></x-dc>` }, ['a.dc.html']);
  assert.deepEqual(found(result), ['a.dc.html spacing 7px']);
});

const off = '<p style="padding: 7px">x</p>';
for (const [how, page, piece] of [
  ['the meta', meta + off, true],
  ['the meta, its attributes in another order and case', `<META content=piece NAME='playstyle-mode'>${off}`, true],
  ['data-mode on <html>', `<html data-mode="piece">${off}</html>`, true],
  ['data-mode on <body>', `<body data-mode="piece">${off}</body>`, true],
  ['a meta with no content, then <body>', `<meta name="playstyle-mode"><body data-mode="piece">${off}</body>`, true],
  ['the meta before data-mode', `<html data-mode="piece"><meta name="playstyle-mode" content="screen">${off}`, false],
  ['<html> before <body>', `<html data-mode="screen"><body data-mode="piece">${off}`, false],
  ['data-mode on another element', `<div data-mode="piece">${off}</div>`, false],
  ['another mode', `<meta name="playstyle-mode" content="landing">${off}`, false],
  ['a meta in a comment', `<!-- ${meta} -->${off}`, false],
  ['a meta in a script', `<script type="application/json">${meta}</script>${off}`, false],
  ['a meta in a <template>', `<template>${meta}</template>${off}`, false],
  ['a meta in a <noscript>', `<noscript>${meta}</noscript>${off}`, false],
  ['a meta in an attribute', `<div title='${meta}'>${off}</div>`, false],
  ['a meta after a <template>', `<template><p></p></template>${meta}${off}`, true],
]) {
  test(`the mode: ${how}`, (t) => {
    const { result } = written(t, { 'a.html': page }, ['a.html']);
    assert.deepEqual(found(result), piece ? [] : ['a.html spacing 7px']);
  });
}

// `now` and `before` of one project, compared with --root; `given` are the files of now/.
function changed(t, now, before, given) {
  const files = {};
  for (const [name, body] of Object.entries(now)) files[`now/${name}`] = body;
  for (const [name, body] of Object.entries(before)) files[`before/${name}`] = body;
  const dir = project(t, files);
  const result = checkArtboards({ tokens, files: given.map((f) => join(dir, 'now', f)), root: join(dir, 'now'), before: join(dir, 'before') });
  return { result, added: result.findings.map((f) => `${relative(join(dir, 'now'), f.file)} ${f.kind} ${f.value}`).sort() };
}
const kept = (result) => result.existing.map((e) => e.value).sort();

test('--before: a page that became a piece lists only the family it adds', (t) => {
  const was = `<style>${sizes} .c { color: #ff0000 }</style>`;
  const now = `${meta}<style>${sizes} .c { color: #ff0000; font-family: Arial }</style>`;
  const { result, added } = changed(t, { 'a.html': now }, { 'a.html': was }, ['a.html']);
  assert.deepEqual(added, ['a.html font-family Arial']);
  assert.deepEqual(kept(result), ['#ff0000']);
});

test('--before: a page that stopped being a piece has its sizes added', (t) => {
  const body = `<style>${sizes} .c { color: #ff0000 }</style>`;
  const { result, added } = changed(t, { 'a.html': body }, { 'a.html': meta + body }, ['a.html']);
  assert.deepEqual(added, sizedIn('a.html'));
  assert.deepEqual(kept(result), ['#ff0000']);
});

test('--before: the sheet of a page that stopped being a piece has its sizes added', (t) => {
  const sheet = { 'piece.css': sizes };
  const { added } = changed(t, { ...sheet, 'a.html': link('piece') }, { ...sheet, 'a.html': meta + link('piece') }, ['a.html']);
  assert.deepEqual(added, sizedIn('piece.css'));
});

test('--before: a sheet only pieces brought in is added to a screen that links it now', (t) => {
  const sheet = { 'piece.css': sizes };
  const before = { ...sheet, 'p.html': meta + link('piece') };
  const { added } = changed(t, { ...before, 's.html': link('piece') }, before, ['p.html', 's.html']);
  assert.deepEqual(added, sizedIn('piece.css'));
});

test('--before: what a shared sheet had on a screen is still there', (t) => {
  const files = { 'c.css': sizes, 'p.html': meta + link('c'), 's.html': link('c') };
  const { result, added } = changed(t, files, files, ['p.html', 's.html']);
  assert.deepEqual(added, []);
  assert.deepEqual(kept(result), ['30px', '61px', '76pt', '7px']);
});
