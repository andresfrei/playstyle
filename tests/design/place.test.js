// The place where a design is drawn: one line of design.md, defined in one reference file.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { parseDesign } from '../../plugins/playstyle/scripts/gate-rendered.js';

const here = dirname(fileURLToPath(import.meta.url));
const plugin = resolve(here, '../../plugins/playstyle');
const read = (path) => readFileSync(join(plugin, path), 'utf8');
const place = read('skills/init/references/place.md');
const pointer = '${CLAUDE_PLUGIN_ROOT}/skills/init/references/place.md';
const stepOne = (skill) => {
  const text = read(`skills/${skill}/SKILL.md`);
  return text.slice(text.indexOf('\n1. **'), text.indexOf('\n2. **'));
};

test('place.md states the line, its two values and where it goes', () => {
  assert.match(place, /^Design place: repository$/m);
  assert.ok(place.includes('`Design place: claude`'));
  assert.match(place, /right below the title of `design\.md` and before the first `## `/);
  assert.match(place, /`Design canvas:` or `Design System artifact:` line does not choose Claude/);
});

test('place.md recommends the repository and warns about the account and what is sent', () => {
  assert.match(place, /`repository` first and recommended/);
  assert.match(place, /only from the claude\.ai account that made it/);
  assert.match(place, /sends the design's values, the drawings.*to claude\.ai, in private artifacts/);
  assert.match(place, /with Claude nothing new can be drawn for now/);
  assert.match(place, /With no answer, write nothing and go on as with `repository`/);
});

test('place.md says that claude is not built yet and does not fall back to the repository', () => {
  assert.match(place, /not built in this version yet/);
  assert.match(place, /claude-artifacts tools/);
  assert.match(place, /do not draw in the repository instead/);
});

test('init, sync, mock and import point to place.md, and audit, compare and critique do not', () => {
  for (const skill of ['init', 'sync', 'mock', 'import']) {
    assert.ok(read(`skills/${skill}/SKILL.md`).includes(pointer), skill);
  }
  for (const skill of ['audit', 'compare', 'critique']) {
    assert.doesNotMatch(read(`skills/${skill}/SKILL.md`), /place\.md|Design place/, skill);
  }
});

test('sync, mock and import read or ask the line in step 1', () => {
  for (const skill of ['sync', 'mock', 'import']) assert.ok(stepOne(skill).includes(pointer), skill);
  assert.match(stepOne('sync'), /nothing was published/);
});

test('init counts a missing line as missing and asks it first', () => {
  const skill = read('skills/init/SKILL.md');
  const step = (from, to) => skill.slice(skill.indexOf(from), skill.indexOf(to));
  assert.match(step('4. **List what is missing**', '5. **Draft'), /`Design place:` line counts/);
  assert.match(step('6. **Ask and write.**', '7. **Verify.**'), /first question.*right below the title/);
});

test('mock stops with claude, draws nothing in the repository, and still takes an approval', () => {
  const step = stepOne('mock');
  assert.match(step, /with `claude`, stop here/);
  assert.match(step, /draw nothing in the repository/);
  assert.match(step, /approval of a drawing already in the repository goes on to step 11/);
  for (const name of ['components', 'identity']) {
    assert.match(read(`skills/mock/references/${name}.md`), /as step 1 of `SKILL\.md` says/, name);
  }
});

const withLine = (text) => text.replace(/^(# .*\n)/, '$1\nDesign place: claude\n');

const DESIGN = `# Design

## Colours

| Token | Role | Light | Dark |
|-------|------|-------|------|
| brand | Buttons | #000000 | #ffffff |

## Screen modes

Dev server: apps/web http://localhost:5173

| Route | Mode |
|-------|------|
| apps/web / | Read |
`;

test('no script gives another result with the line in design.md', () => {
  const root = mkdtempSync(join(tmpdir(), 'playstyle-place-'));
  try {
    const design = join(root, 'design');
    cpSync(join(here, '../fixtures/design/full'), design, { recursive: true });
    const md = join(root, 'design.md');
    const run = (name, ...args) =>
      execFileSync(process.execPath, [join(plugin, 'scripts', name), ...args], { cwd: root, encoding: 'utf8' });
    const results = (text) => {
      writeFileSync(md, text);
      const values = JSON.parse(run('design-values.js', md, join(design, 'tokens.json')));
      const written = readFileSync(md, 'utf8');
      run('design-page.js', design);
      return { values, written, page: readFileSync(join(design, 'index.html'), 'utf8') };
    };
    const without = results(DESIGN);
    const marked = results(withLine(DESIGN));
    assert.ok(without.values.updated.length > 0, 'the fixture gives nothing to write');
    assert.equal(marked.written, withLine(without.written));
    assert.equal(marked.page, without.page);
    // Only the line numbers move, by the two lines added.
    const unnumbered = (report) => JSON.parse(JSON.stringify(report, (key, value) => (key === 'line' ? undefined : value)));
    assert.deepEqual(unnumbered(marked.values), unnumbered(without.values));
    assert.deepEqual(parseDesign(withLine(DESIGN)), parseDesign(DESIGN));

    const copy = join(root, 'before.md');
    writeFileSync(copy, DESIGN);
    writeFileSync(md, withLine(DESIGN));
    const kept = spawnSync(process.execPath, [join(plugin, 'scripts/keeps-lines.js'), copy, md]);
    assert.equal(kept.status, 0, String(kept.stdout));
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
