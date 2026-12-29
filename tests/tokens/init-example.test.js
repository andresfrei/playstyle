// `init` writes tokens.json by the example of its reference, so the example has to convert whole.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describeTokens } from '../../plugins/playstyle/tokens/to-css.js';
import { readTokens } from '../../plugins/playstyle/tokens/read.js';

const skill = new URL('../../plugins/playstyle/skills/init/', import.meta.url);
const text = (path) => readFileSync(new URL(path, skill), 'utf8');
const example = () => JSON.parse(/```json\n([\s\S]*?)\n```/.exec(text('references/tokens.md'))[1]);

test('the example of init is written to the CSS with nothing left out', () => {
  const { skipped, written, themes } = describeTokens(example());
  assert.deepEqual(skipped, []);
  assert.deepEqual(themes, ['light', 'dark']);
  assert.deepEqual([...new Set(written.map((d) => d.section))], ['color', 'type', 'spacing', 'radius', 'shadow']);
});

test('a value of the example that cannot be written is listed', () => {
  const tokens = example();
  tokens.color.tokens[2].value = '{missing}';
  assert.deepEqual(describeTokens(tokens).skipped.map((s) => s.name), ['focus']);
});

test('the example says that design.md decides, and what is read from code says that the code does', () => {
  const sheet = fileURLToPath(new URL('../fixtures/design/full/tokens.css', import.meta.url));
  assert.equal(example().meta.source, 'design');
  assert.equal(readTokens([sheet]).tokens.meta.source, 'code');
});

test('the description of init fits the limit of a skill', () => {
  const description = /^description: (.*)$/m.exec(text('SKILL.md'))[1];
  assert.ok(description.length <= 1024, `${description.length} characters`);
});
