// Shared by the rendered-rule tests (not a test file itself).
import { dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { chromium } from 'playwright';
import { checkUrls, rules } from '../../plugins/playstyle/checker/rendered/index.js';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
export const fixtureDir = resolve(root, 'tests/fixtures/rendered');

export const fixtureUrl = (ruleId, kind) =>
  pathToFileURL(resolve(fixtureDir, ruleId, `${kind}.html`)).href;

export const launch = () => chromium.launch();

// Findings of one rule on one fixture, in a browser the test file launched once.
export async function run(browser, ruleId, kind, options = {}) {
  const rule = rules.find((r) => r.id === ruleId);
  if (!rule) throw new Error(`no rendered rule ${ruleId}`);
  const result = await checkUrls([fixtureUrl(ruleId, kind)], {
    widths: [390],
    settleMs: 20,
    ...options,
    browser,
    rules: [rule],
  });
  if (result.errors.length > 0) throw new Error(JSON.stringify(result.errors));
  return result.findings;
}
