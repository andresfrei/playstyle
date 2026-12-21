// No message of a static rule holds a line number: the gate compares findings by rule and message,
// and lines move when a file is edited.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cpSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { runStatic } from '../../plugins/playstyle/checker/static/run.js';
import { STATIC_RULES } from '../../plugins/playstyle/checker/static/index.js';

const fixtures = join(resolve(dirname(fileURLToPath(import.meta.url)), '../..'), 'tests/fixtures/static');
const SHIFT = 7;

for (const { id } of STATIC_RULES) {
  test(`${id}: its messages stay the same when the lines move`, () => {
    const dir = mkdtempSync(join(tmpdir(), 'playstyle-messages-'));
    try {
      cpSync(join(fixtures, id), dir, { recursive: true });
      const names = readdirSync(dir);
      const tokens = names.filter((n) => n.startsWith('tokens.')).map((n) => join(dir, n));
      const failing = names.filter((n) => n.startsWith('fail.'));
      assert.ok(failing.length > 0);
      for (const name of failing) {
        const file = join(dir, name);
        const read = () => {
          const { findings, summary } = runStatic({ paths: [file], tokens, rules: [id], cwd: dir });
          assert.deepEqual(summary.errors, []);
          return findings;
        };
        const before = read();
        writeFileSync(file, '\n'.repeat(SHIFT) + readFileSync(file, 'utf8'));
        const after = read();
        assert.ok(before.length > 0, `${name}: no finding`);
        assert.deepEqual(after.map((f) => f.line), before.map((f) => f.line + SHIFT), name);
        assert.deepEqual(after.map((f) => f.message), before.map((f) => f.message), name);
      }
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
}
