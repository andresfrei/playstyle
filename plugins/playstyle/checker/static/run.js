// Runs the static rules over files and directories and returns { findings, summary }.
// With `before` (absolute path -> the source a file had, or null when it did not exist) it also
// returns before: { findings, uncompared }: what the same rules find in those files as they were,
// against the tokens of the files as they are now. Only files the run has a model of are compared.
// A file whose old source does not parse, or on which a rule crashes, is named in `uncompared`,
// has no before finding and is not an error of the run.
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { extname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildCssModel } from './lib/css-model.js';
import { buildScriptModel } from './lib/script-model.js';
import { buildProject, defaultIsTokenFile } from './lib/tokens.js';
import { STATIC_RULES } from './index.js';

export class UsageError extends Error {}

export const EXTENSIONS = new Set(['.css', '.tsx', '.jsx', '.ts', '.js']);
// Directories a directory walk does not enter: dependencies, build output and caches, tool
// folders, and the places tests, mocks, stories and fixtures live (they are not screens). A path
// ending in one of IGNORED_SUBPATHS is skipped too. A file named directly is always checked.
export const IGNORED_DIRS = new Set([
  'node_modules', 'dist', 'build', '.git', '.next', '.expo', 'web-build', 'out', '.turbo',
  'storybook-static', 'coverage', '.claude',
  '__tests__', '__mocks__', 'e2e', 'fixtures',
]);
export const IGNORED_SUBPATHS = [['ios', 'Pods'].join(sep), ['android', 'build'].join(sep)];
// Files a directory walk skips by name: *.test.*, *.spec.* and *.stories.*.
const TEST_MARKERS = ['.test.', '.spec.', '.stories.'];

const isIgnoredDir = (name, full) =>
  IGNORED_DIRS.has(name) || IGNORED_SUBPATHS.some((sub) => full.endsWith(sep + sub));
const isTestFile = (name) => TEST_MARKERS.some((m) => name.includes(m));

const RULES_JSON = fileURLToPath(new URL('../../rules/rules.json', import.meta.url));

export function loadRuleMeta() {
  return new Map(JSON.parse(readFileSync(RULES_JSON, 'utf8')).map((r) => [r.id, r]));
}

function statOrUsage(path) {
  try {
    return statSync(path);
  } catch {
    throw new UsageError(`no such file or directory: ${path}`);
  }
}

function walkDir(dir, out) {
  const entries = readdirSync(dir, { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : 1));
  for (const entry of entries) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) {
      if (!isIgnoredDir(entry.name, full)) walkDir(full, out);
    } else if (entry.isFile() && EXTENSIONS.has(extname(entry.name).toLowerCase()) && !isTestFile(entry.name)) {
      out.push(full);
    }
  }
}

// Absolute paths of the .css/.tsx/.jsx/.ts/.js files under the given paths, in order, without repeats.
// Directories are walked (see IGNORED_DIRS); a file given by name is always included.
export function collectFiles(paths) {
  const out = [];
  for (const p of paths) {
    const abs = resolve(p);
    if (statOrUsage(abs).isDirectory()) {
      walkDir(abs, out);
    } else if (EXTENSIONS.has(extname(abs).toLowerCase())) {
      out.push(abs);
    } else {
      throw new UsageError(`not a .css, .tsx, .jsx, .ts or .js file: ${p}`);
    }
  }
  return [...new Set(out)];
}

function buildModel(file, source) {
  return extname(file).toLowerCase() === '.css' ? buildCssModel(file, source) : buildScriptModel(file, source);
}

const readModel = (file) => buildModel(file, readFileSync(file, 'utf8'));

function parseError(file, error, fatal) {
  return {
    file,
    fatal,
    message: error.reason ?? error.message,
    line: error.line ?? error.loc?.line ?? null,
    column: error.column ?? (error.loc ? error.loc.column + 1 : null),
  };
}

export function runStatic({ paths, tokens = null, platform = null, rules = null, cwd = process.cwd(), before = null }) {
  if (!Array.isArray(paths) || paths.length === 0) throw new UsageError('give at least one file or directory');
  if (platform !== null && platform !== 'web' && platform !== 'native') {
    throw new UsageError(`--platform must be web or native, not ${platform}`);
  }
  const meta = loadRuleMeta();
  const active = STATIC_RULES.filter((r) => meta.get(r.id)?.checks.includes('static'));
  if (rules) {
    for (const id of rules) if (!active.some((r) => r.id === id)) throw new UsageError(`not a static rule: ${id}`);
  }
  const selected = rules ? active.filter((r) => rules.includes(r.id)) : active;

  const files = collectFiles(paths);
  // Files named directly: a parse failure there is fatal. In a directory walk it is reported and
  // the run goes on, unless every file failed.
  const direct = new Set(paths.map((p) => resolve(p)).filter((p) => statOrUsage(p).isFile()));
  const explicitTokens = tokens ? new Set(collectFiles(tokens)) : null;
  // Token files named directly with --tokens (not found by walking a directory they were given as).
  const tokenDirect = new Set((tokens ?? []).map((p) => resolve(p)).filter((p) => statOrUsage(p).isFile()));
  const isTokenFile = explicitTokens ? (f) => explicitTokens.has(f) : defaultIsTokenFile;

  const errors = [];
  const notes = [];
  const models = [];
  for (const file of files) {
    try {
      const model = readModel(file);
      if (platform && model.kind === 'script') model.platform = platform;
      if (platform === 'native' && model.kind === 'css') {
        notes.push(`${display(file, cwd)}: skipped, CSS is web only and --platform is native.`);
        continue;
      }
      models.push(model);
    } catch (error) {
      errors.push(parseError(display(file, cwd), error, direct.has(file) || tokenDirect.has(file)));
    }
  }
  const extra = [];
  for (const file of explicitTokens ?? []) {
    if (files.includes(file)) continue;
    try {
      extra.push(readModel(file));
    } catch (error) {
      errors.push(parseError(display(file, cwd), error, tokenDirect.has(file)));
    }
  }
  if (models.length === 0 && files.length > 0 && errors.length > 0) for (const e of errors) e.fatal = true;

  const project = buildProject(models, isTokenFile, extra);
  if (models.length > 0 && project.tokenFiles.size === 0) {
    notes.push('No token definition files found (name them with --tokens): every colour, font and size is read as a literal.');
  }
  if (models.length > 0 && project.scales.spacing.size === 0) {
    notes.push('No spacing scale in the token files: floor/spacing-token and reflex/off-scale (spacing) found nothing to compare with.');
  }
  if (models.length > 0 && project.scales.radius.size === 0) {
    notes.push('No radius scale in the token files: reflex/off-scale (radius) found nothing to compare with.');
  }

  for (const rule of selected) if (rule.prepare) rule.prepare(models, project);

  // The findings of one model; `onCrash` hears of each rule that throws on it.
  const checkModel = (model, facts, onCrash) => {
    const file = display(model.file, cwd);
    const found = [];
    const seen = new Set();
    for (const rule of selected) {
      const ruleMeta = meta.get(rule.id);
      if (!ruleMeta.platforms.includes(model.platform)) continue;
      if (rule.platforms && !rule.platforms.includes(model.platform)) continue; // a platform the module skips
      if (rule.definitionsAllowed && isTokenFile(model.file)) continue;
      const report = (where, message) => {
        const finding = { rule: rule.id, tier: ruleMeta.tier, file, line: where.line, column: where.column, message };
        const key = `${finding.rule}|${finding.line}|${finding.column}|${finding.message}`;
        if (seen.has(key)) return;
        seen.add(key);
        found.push(finding);
      };
      try {
        rule.check({ model, project: facts, report, platform: model.platform });
      } catch (error) {
        onCrash({ file, fatal: true, rule: rule.id, message: `rule crashed: ${error.message}`, line: null, column: null });
      }
    }
    return found;
  };

  const findings = models.flatMap((model) => checkModel(model, project, (e) => errors.push(e)));
  findings.sort(
    (a, b) => (a.file < b.file ? -1 : a.file > b.file ? 1 : 0) || a.line - b.line || a.column - b.column || (a.rule < b.rule ? -1 : 1),
  );

  const byTier = { floor: 0, reflex: 0, finish: 0 };
  const byRule = {};
  for (const f of findings) {
    byTier[f.tier] += 1;
    byRule[f.rule] = (byRule[f.rule] ?? 0) + 1;
  }
  const platforms = { web: 0, native: 0 };
  for (const m of models) platforms[m.platform] += 1;
  const result = {
    findings,
    summary: { files: models.length, platforms, total: findings.length, byTier, byRule, notes, errors },
  };
  if (before) result.before = runBefore();
  return result;

  // The same rules on the files of `before` as they were. The facts a rule reads across files
  // (prepare) come from the old models too, so that what a change took away does not count as old.
  function runBefore() {
    const uncompared = new Set();
    const old = new Map(); // current model -> the model it had, or null when the file did not exist
    for (const model of models) {
      if (!Object.hasOwn(before, model.file)) continue;
      const source = before[model.file];
      if (source === null) {
        old.set(model, null);
        continue;
      }
      try {
        const was = buildModel(model.file, source);
        if (platform && was.kind === 'script') was.platform = platform;
        old.set(model, was);
      } catch {
        uncompared.add(display(model.file, cwd));
      }
    }
    const facts = { ...project };
    const then = models.map((m) => (old.has(m) ? old.get(m) : m)).filter(Boolean);
    // A file deleted since is part of what was there; it has no finding of its own to compare.
    for (const [file, source] of Object.entries(before)) {
      if (source === null || existsSync(file) || !paths.some((p) => isUnder(file, resolve(p)))) continue;
      try {
        then.push(buildModel(file, source));
      } catch {
        // it told the rules nothing before either
      }
    }
    try {
      for (const rule of selected) if (rule.prepare) rule.prepare(then, facts);
    } catch {
      return { findings: [], uncompared: models.filter((m) => Object.hasOwn(before, m.file)).map((m) => display(m.file, cwd)) };
    }
    const found = [];
    for (const was of old.values()) {
      if (was === null) continue;
      let crashed = false;
      const own = checkModel(was, facts, () => {
        crashed = true;
      });
      if (crashed) uncompared.add(display(was.file, cwd));
      else found.push(...own);
    }
    return { findings: found, uncompared: [...uncompared] };
  }
}

function isUnder(file, dir) {
  const rel = relative(dir, file);
  return !rel.startsWith('..') && !isAbsolute(rel);
}

function display(file, cwd) {
  const rel = relative(cwd, file);
  return rel.startsWith('..') ? file : rel;
}
