import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { rules as rendered } from '../../plugins/playstyle/checker/rendered/index.js';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const catalog = JSON.parse(readFileSync(resolve(root, 'plugins/playstyle/rules/rules.json'), 'utf8'));
const wanted = catalog.filter((rule) => rule.checks.includes('rendered'));

test('every rule with a rendered check has a module in the rendered checker', () => {
  assert.deepEqual(
    rendered.map((r) => r.id).sort(),
    wanted.map((r) => r.id).sort(),
  );
  for (const { id } of wanted) {
    assert.ok(
      existsSync(resolve(root, 'plugins/playstyle/checker/rendered', `${id}.js`)),
      `${id} has no module`,
    );
  }
});

test('every rule with a rendered check has a passing and a failing fixture', () => {
  assert.ok(wanted.length > 0);
  for (const { id } of wanted) {
    for (const kind of ['pass', 'fail']) {
      const file = resolve(root, 'tests/fixtures/rendered', id, `${kind}.html`);
      assert.ok(existsSync(file), `${id} is missing ${kind}.html`);
    }
  }
});

test('each rendered rule takes its tier from rules.json', () => {
  for (const rule of rendered) {
    assert.equal(rule.tier, catalog.find((r) => r.id === rule.id).tier);
  }
});
