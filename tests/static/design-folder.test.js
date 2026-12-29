import { test } from 'node:test';
import assert from 'node:assert/strict';
import { join, relative } from 'node:path';
import { runStatic } from '../../plugins/playstyle/checker/static/run.js';
import { readTokens } from '../../plugins/playstyle/tokens/read.js';
import { project } from './temp-project.js';

const BAD = '.a { color: #ff0000; }\n';
const RULES = ['floor/spacing-token', 'reflex/off-scale'];
const check = (dir, path = dir, rules) => runStatic({ paths: [path], cwd: dir, rules });
const found = (result) => [...new Set(result.findings.map((f) => f.file))].sort();

test('a token defined only in docs/playbook/design/ is not the app\'s', (t) => {
  const dir = project(t, {
    'package.json': {},
    'docs/playbook/design/tokens.css': ':root { --space-4: 16px; }\n',
    'app.css': '.a { padding: 16px; margin: 13px; }\n',
  });
  const result = check(dir, dir, RULES);
  assert.deepEqual(result.findings, []);
  assert.ok(result.summary.notes.some((n) => n.includes('No spacing scale')));
});

test('a value that exists only in the design folder is still off the scale of the app', (t) => {
  const dir = project(t, {
    'package.json': {},
    'tokens.css': ':root { --space-4: 16px; }\n',
    'docs/playbook/design/tokens.css': ':root { --space-3: 13px; }\n',
    'app.css': '.a { margin: 13px; }\n',
  });
  assert.equal(check(dir, dir, ['reflex/off-scale']).findings.length, 1);
});

test('the walk leaves out docs/playbook/design at any depth, and only that path', (t) => {
  const dir = project(t, {
    'package.json': {},
    'docs/playbook/design/components.css': BAD,
    'apps/web/docs/playbook/design/screens/home/a.css': BAD,
    'docs/playbook/design-old/x.css': BAD,
    'docs/playbook/other/x.css': BAD,
    'docs/design/x.css': BAD,
    'src/design/x.css': BAD,
  });
  assert.deepEqual(found(check(dir)), [
    'docs/design/x.css',
    'docs/playbook/design-old/x.css',
    'docs/playbook/other/x.css',
    'src/design/x.css',
  ]);
  // Named directly, a file or the folder is checked.
  assert.deepEqual(found(check(dir, join(dir, 'docs/playbook/design/components.css'))), ['docs/playbook/design/components.css']);
  assert.deepEqual(found(check(dir, join(dir, 'docs/playbook/design'))), ['docs/playbook/design/components.css']);
});

test('readTokens leaves the design folder out of a folder, given absolute or relative', (t) => {
  const dir = project(t, {
    'package.json': {},
    'app.css': ':root { --ink: #111111; }\n',
    'docs/playbook/design/tokens.css': ':root { --drawn: #222222; }\n',
  });
  const names = (path) => readTokens([path]).tokens.color.tokens.map((c) => c.name);
  for (const path of [dir, relative(process.cwd(), dir), relative(process.cwd(), join(dir, 'docs'))]) {
    assert.equal(JSON.stringify(readTokens([path])).includes('drawn'), false, path);
  }
  assert.deepEqual(names(dir), ['ink']);
  assert.deepEqual(names(join(dir, 'docs/playbook/design')), ['drawn']);
  assert.deepEqual(names(join(dir, 'docs/playbook/design/tokens.css')), ['drawn']);
});
