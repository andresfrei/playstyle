import { test } from 'node:test';
import assert from 'node:assert/strict';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { runStatic } from '../../plugins/playstyle/checker/static/run.js';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');

const reported = (file) => {
  const rule = 'reflex/no-nested-cards';
  const { findings, summary } = runStatic({ paths: [join(root, 'tests/fixtures/static', rule, file)], rules: [rule], cwd: root });
  assert.deepEqual(summary.errors, []);
  return findings.map((f) => `${f.line} ${f.message.split(' is a card inside ')[0]}`);
};

test('a card inside a card is reported, whatever its name starts with', () => {
  assert.deepEqual(reported('fail.parts.tsx'), [
    '7 Card', // Card in Card
    '10 ProductCard', // ProductCard in Card
    '14 Card', // Card in CardContent in Card
    '18 Card.Root', // Card.Root in Card.Root
    '21 CardHeader', // a part with a radius and a surface of its own
  ]);
});

test('a part with a card style of its own is reported on native', () => {
  assert.deepEqual(reported('fail.parts.native.tsx'), ['7 CardContent']);
});

test('a class that names the element a card is reported, with variants, marks and opacity', () => {
  assert.deepEqual(
    reported('fail.class-names.tsx'),
    [4, 5, 6, 7, 8, 9, 10, 11].map((line) => `${line} div`),
  );
});
