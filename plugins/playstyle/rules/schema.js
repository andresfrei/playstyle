// Schema and validator for rules.json (playstyle-15). Plain ESM, no dependencies.

export const TIERS = ['floor', 'reflex', 'finish'];
export const CHECKS = ['static', 'rendered', 'critic'];
export const PLATFORMS = ['web', 'native'];
// The kinds of screen, and the graphic piece, which is looked at and not used. A rule with `modes`
// is for those alone and one with `except` for every other page; with neither it is for all.
export const SCREEN_MODES = ['operate', 'read', 'landing'];
export const MODES = [...SCREEN_MODES, 'piece'];

const FIELDS = ['id', 'tier', 'requires', 'why', 'checks', 'platforms', 'sources', 'modes', 'except'];
const ID_PATTERN = /^[a-z]+\/[a-z0-9]+(-[a-z0-9]+)*$/;

const isText = (v) => typeof v === 'string' && v.trim() !== '';

function checkSet(rule, field, allowed, errors) {
  const value = rule[field];
  if (!Array.isArray(value) || value.length === 0) {
    errors.push(`${field} must be a non-empty array`);
    return;
  }
  for (const item of value) {
    if (!allowed.includes(item)) errors.push(`${field} has unknown value ${JSON.stringify(item)}`);
  }
  if (new Set(value).size !== value.length) errors.push(`${field} has duplicate values`);
}

export function validateRule(rule) {
  if (rule === null || typeof rule !== 'object' || Array.isArray(rule)) {
    return ['rule must be an object'];
  }
  const errors = [];

  for (const key of Object.keys(rule)) {
    if (!FIELDS.includes(key)) errors.push(`unknown field ${JSON.stringify(key)}`);
  }

  if (!isText(rule.id) || !ID_PATTERN.test(rule.id)) {
    errors.push('id must be <tier>/<kebab-name>');
  }
  if (!TIERS.includes(rule.tier)) {
    errors.push(`tier must be one of ${TIERS.join(', ')}`);
  } else if (isText(rule.id) && rule.id.split('/')[0] !== rule.tier) {
    errors.push(`id prefix does not match tier ${JSON.stringify(rule.tier)}`);
  }
  for (const field of ['requires', 'why']) {
    if (!isText(rule[field])) errors.push(`${field} must be a non-empty string`);
  }
  checkSet(rule, 'checks', CHECKS, errors);
  checkSet(rule, 'platforms', PLATFORMS, errors);
  if ('modes' in rule) checkSet(rule, 'modes', MODES, errors);
  if ('except' in rule) checkSet(rule, 'except', MODES, errors);
  if ('modes' in rule && 'except' in rule) errors.push('a rule has modes or except, not both');

  if (!Array.isArray(rule.sources) || rule.sources.length === 0) {
    errors.push('sources must be a non-empty array');
  } else {
    if (!rule.sources.every(isText)) errors.push('sources must be non-empty strings');
    if (new Set(rule.sources).size !== rule.sources.length) errors.push('sources has duplicate values');
  }

  // A Floor rule blocks the turn and the gate is deterministic (playstyle-14).
  if (
    rule.tier === 'floor' &&
    Array.isArray(rule.checks) &&
    !rule.checks.some((c) => c === 'static' || c === 'rendered')
  ) {
    errors.push('a floor rule needs a static or rendered check, not only critic');
  }
  return errors;
}

export function validateRules(rules) {
  if (!Array.isArray(rules)) return ['rules must be an array'];
  const errors = [];
  const seen = new Set();
  rules.forEach((rule, i) => {
    const label = rule && typeof rule.id === 'string' ? rule.id : `#${i}`;
    for (const e of validateRule(rule)) errors.push(`${label}: ${e}`);
    if (rule && typeof rule.id === 'string') {
      if (seen.has(rule.id)) errors.push(`${label}: duplicate id`);
      seen.add(rule.id);
    }
  });
  return errors;
}
