import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { runStatic } from '../../plugins/playstyle/checker/static/run.js';
import { STATIC_RULES } from '../../plugins/playstyle/checker/static/index.js';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const fixtures = join(root, 'tests/fixtures/static');
const rules = JSON.parse(readFileSync(join(root, 'plugins/playstyle/rules/rules.json'), 'utf8'));
const staticRules = rules.filter((r) => r.checks.includes('static'));

const moduleName = (id) => `${id.replace('/', '-')}.js`;
const fixtureFiles = (id) => {
  const dir = join(fixtures, id);
  return existsSync(dir) ? readdirSync(dir).sort() : [];
};

test('every rule with a static check has a module named by its id', () => {
  for (const rule of staticRules) {
    assert.ok(
      existsSync(join(root, 'plugins/playstyle/checker/static', moduleName(rule.id))),
      `${rule.id}: no module ${moduleName(rule.id)}`,
    );
    assert.ok(
      STATIC_RULES.some((m) => m.id === rule.id),
      `${rule.id}: module is not registered in checker/static/index.js`,
    );
  }
});

test('no module checks a rule that is not static', () => {
  const ids = new Set(staticRules.map((r) => r.id));
  for (const m of STATIC_RULES) assert.ok(ids.has(m.id), `${m.id} is registered but is not a static rule`);
  assert.equal(STATIC_RULES.length, staticRules.length);
});

test('every rule with a static check has a passing and a failing fixture', () => {
  for (const rule of staticRules) {
    const files = fixtureFiles(rule.id);
    assert.ok(files.some((f) => f.startsWith('pass.')), `${rule.id}: no pass.* fixture`);
    assert.ok(files.some((f) => f.startsWith('fail.')), `${rule.id}: no fail.* fixture`);
  }
});

test('every rule with a static check has a passing and a failing fixture for each of its platforms', () => {
  // A web fixture is a .css file or a .tsx whose name does not end in .native.tsx; a native
  // fixture is *.native.tsx and imports react-native.
  for (const rule of staticRules) {
    const files = fixtureFiles(rule.id);
    const module = STATIC_RULES.find((m) => m.id === rule.id);
    for (const platform of rule.platforms) {
      if (module.platforms && !module.platforms.includes(platform)) {
        // A platform the module skips: it must say so in its header comment.
        const header = readFileSync(join(root, 'plugins/playstyle/checker/static', moduleName(rule.id)), 'utf8').split('\n').slice(0, 12).join('\n').toLowerCase();
        assert.ok(header.includes(platform) && header.includes('skipped'), `${rule.id}: skips ${platform} without saying so in its header`);
        continue;
      }
      const covers = (prefix) =>
        files.some((f) => f.startsWith(prefix) && f.endsWith('.native.tsx') === (platform === 'native'));
      assert.ok(covers('pass.'), `${rule.id}: no passing ${platform} fixture`);
      assert.ok(covers('fail.'), `${rule.id}: no failing ${platform} fixture`);
    }
  }
});

for (const rule of staticRules) {
  for (const file of fixtureFiles(rule.id)) {
    if (!file.startsWith('pass.') && !file.startsWith('fail.')) continue;
    const dir = join(fixtures, rule.id);
    const tokens = fixtureFiles(rule.id)
      .filter((f) => f.startsWith('tokens.'))
      .map((f) => join(dir, f));
    test(`${rule.id}: ${file} ${file.startsWith('pass.') ? 'passes' : 'fails'}`, () => {
      const { findings, summary } = runStatic({
        paths: [join(dir, file)],
        tokens,
        rules: [rule.id],
        cwd: root,
      });
      assert.deepEqual(summary.errors, []);
      const mine = findings.filter((f) => f.rule === rule.id);
      if (file.startsWith('pass.')) {
        assert.deepEqual(mine, [], `unexpected findings: ${mine.map((f) => `${f.line}:${f.column} ${f.message}`).join(' | ')}`);
      } else {
        assert.ok(mine.length > 0, 'expected at least one finding');
        for (const f of mine) {
          assert.equal(f.tier, rule.tier);
          assert.ok(f.line >= 1 && f.column >= 1, 'finding has a position');
          assert.ok(f.message.length > 0);
        }
      }
    });
  }
}
