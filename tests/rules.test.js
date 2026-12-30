import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { validateRule, validateRules } from '../plugins/playstyle/rules/schema.js';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const rules = JSON.parse(readFileSync(resolve(root, 'plugins/playstyle/rules/rules.json'), 'utf8'));
const credits = readFileSync(resolve(root, 'CREDITS.md'), 'utf8');

const valid = () => ({
  id: 'reflex/no-example',
  tier: 'reflex',
  requires: 'No example',
  why: 'Examples confuse users.',
  checks: ['static'],
  platforms: ['web'],
  sources: ['playstyle spec'],
});

test('every rule in rules.json validates', () => {
  assert.deepEqual(validateRules(rules), []);
});

test('the set has 19 floor, 33 reflex and 16 finish rules', () => {
  const count = (tier) => rules.filter((r) => r.tier === tier).length;
  assert.equal(count('floor'), 19);
  assert.equal(count('reflex'), 33);
  assert.equal(count('finish'), 16);
  assert.equal(rules.length, 68);
});

test('the rules for a landing alone', () => {
  // Some hold for a piece too; reflex/line-length, also for a Read screen, is not one of these.
  const landing = rules.filter((r) => r.modes?.includes('landing') && !r.modes.includes('read')).map((r) => r.id);
  assert.deepEqual(landing, [
    'floor/moving-content',
    'floor/live-links',
    'reflex/no-card-trio',
    'reflex/no-false-steps',
    'reflex/first-screen',
    'reflex/short-opening',
    'reflex/no-pattern-ground',
    'reflex/clear-offer',
    'reflex/one-ask',
    'reflex/own-shape',
    'reflex/sourced-proof',
    'reflex/real-picture',
    'finish/same-on-phone',
    'finish/label-on-one-line',
    'finish/page-identity',
    'finish/steady-pictures',
  ]);
});

test('the rules that hold for a piece too, those for a piece alone and those that leave it out', () => {
  const ids = (keep) => rules.filter(keep).map((r) => r.id);
  assert.deepEqual(ids((r) => r.modes?.includes('piece') && r.modes.length > 1), [
    'reflex/no-card-trio',
    'reflex/no-false-steps',
    'reflex/line-length',
    'reflex/no-pattern-ground',
    'reflex/sourced-proof',
    'reflex/real-picture',
  ]);
  assert.deepEqual(ids((r) => r.modes?.join() === 'piece'), [
    'floor/text-on-picture',
    'floor/scannable-code',
    'reflex/clear-margins',
    'reflex/title-from-afar',
    'reflex/few-words',
    'reflex/one-focus',
    'reflex/own-idea',
    'reflex/doable-ask',
    'reflex/complete-facts',
    'finish/few-sizes',
    'finish/same-family',
    'finish/sharp-pictures',
  ]);
  assert.deepEqual(ids((r) => r.except?.join() === 'piece'), [
    'floor/focus-visible',
    'floor/accessible-name',
    'floor/tap-target',
    'floor/no-sideways-scroll',
    'floor/viewport-height',
    'floor/reduced-motion',
    'floor/visible-at-rest',
    'floor/no-layout-transition',
    'floor/spacing-token',
    'reflex/no-bounce',
    'reflex/off-scale',
    'reflex/heading-order',
    'reflex/screen-states',
    'reflex/honest-feedback',
    'finish/one-primary',
    'finish/reserved-helper',
    'finish/button-labels',
  ]);
});

test('the validator accepts the modes of a rule', () => {
  assert.deepEqual(validateRule({ ...valid(), modes: ['operate', 'read', 'landing'] }), []);
  assert.deepEqual(validateRule({ ...valid(), modes: ['piece'] }), []);
});

test('the validator takes except as it takes modes, and never both', () => {
  assert.deepEqual(validateRule({ ...valid(), except: ['piece'] }), []);
  for (const [rule, message] of [
    [{ except: [] }, /except must be a non-empty array/],
    [{ except: ['print'] }, /except has unknown value "print"/],
    [{ except: ['read', 'read'] }, /except has duplicate values/],
    [{ modes: ['read'], except: ['piece'] }, /modes or except, not both/],
  ]) {
    const errors = validateRule({ ...valid(), ...rule });
    assert.ok(errors.some((e) => message.test(e)), `${JSON.stringify(rule)}: ${errors}`);
  }
});

test('the validator rejects modes that are empty, unknown, duplicated or not an array', () => {
  for (const [modes, message] of [
    [[], /modes must be a non-empty array/],
    [['print'], /modes has unknown value "print"/],
    [['read', 'read'], /modes has duplicate values/],
    ['landing', /modes must be a non-empty array/],
    [undefined, /modes must be a non-empty array/],
  ]) {
    const errors = validateRule({ ...valid(), modes });
    assert.ok(errors.some((e) => message.test(e)), `${JSON.stringify(modes)}: ${errors}`);
  }
});

test('rule ids are unique', () => {
  assert.equal(new Set(rules.map((r) => r.id)).size, rules.length);
});

test('every rule id appears in the table of CREDITS.md', () => {
  const rows = credits.split('\n').filter((line) => line.startsWith('|'));
  for (const { id } of rules) {
    assert.ok(
      rows.some((row) => row.split('|')[1].trim() === `\`${id}\``),
      `${id} has a row in CREDITS.md`,
    );
  }
});

test('the validator accepts a valid rule', () => {
  assert.deepEqual(validateRule(valid()), []);
});

test('the validator rejects an unknown tier', () => {
  const errors = validateRule({ ...valid(), id: 'bogus/no-example', tier: 'bogus' });
  assert.ok(errors.some((e) => e.includes('tier')));
});

test('the validator rejects a tier and id prefix mismatch', () => {
  const errors = validateRule({ ...valid(), tier: 'finish' });
  assert.ok(errors.some((e) => e.includes('id prefix')));
});

test('the validator rejects an unknown field', () => {
  const errors = validateRule({ ...valid(), severity: 'high' });
  assert.ok(errors.some((e) => e.includes('unknown field')));
});

test('the validator rejects an empty checks array', () => {
  const errors = validateRule({ ...valid(), checks: [] });
  assert.ok(errors.some((e) => e.includes('checks')));
});

test('the validator rejects a floor rule checked only by critic', () => {
  const errors = validateRule({ ...valid(), id: 'floor/no-example', tier: 'floor', checks: ['critic'] });
  assert.ok(errors.some((e) => e.includes('floor rule')));
});

test('the validator rejects duplicate ids', () => {
  const errors = validateRules([valid(), valid()]);
  assert.ok(errors.some((e) => e.includes('duplicate id')));
});
