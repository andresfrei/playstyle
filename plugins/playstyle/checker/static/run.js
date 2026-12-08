// Runs the static rules over files and directories and returns { findings, summary }.
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { extname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildCssModel } from './lib/css-model.js';
import { buildScriptModel } from './lib/script-model.js';
import { buildProject, defaultIsTokenFile } from './lib/tokens.js';
import { STATIC_RULES } from './index.js';

export class UsageError extends Error {}

export const EXTENSIONS = new Set(['.css', '.tsx', '.jsx', '.ts', '.js']);
export const IGNORED_DIRS = new Set(['node_modules', 'dist', 'build', '.git']);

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
      if (!IGNORED_DIRS.has(entry.name)) walkDir(full, out);
    } else if (entry.isFile() && EXTENSIONS.has(extname(entry.name).toLowerCase())) {
      out.push(full);
    }
  }
}

// Absolute paths of the .css/.tsx/.jsx/.ts/.js files under the given paths, in order, without repeats.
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

function readModel(file) {
  const source = readFileSync(file, 'utf8');
  return extname(file).toLowerCase() === '.css' ? buildCssModel(file, source) : buildScriptModel(file, source);
}

function parseError(file, error) {
  return {
    file,
    message: error.reason ?? error.message,
    line: error.line ?? error.loc?.line ?? null,
    column: error.column ?? (error.loc ? error.loc.column + 1 : null),
  };
}

export function runStatic({ paths, tokens = null, platform = null, rules = null, cwd = process.cwd() }) {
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
  const explicitTokens = tokens ? new Set(collectFiles(tokens)) : null;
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
      errors.push(parseError(display(file, cwd), error));
    }
  }
  const extra = [];
  for (const file of explicitTokens ?? []) {
    if (files.includes(file)) continue;
    try {
      extra.push(readModel(file));
    } catch (error) {
      errors.push(parseError(display(file, cwd), error));
    }
  }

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

  const findings = [];
  const seen = new Set();
  for (const model of models) {
    const file = display(model.file, cwd);
    for (const rule of selected) {
      const ruleMeta = meta.get(rule.id);
      if (!ruleMeta.platforms.includes(model.platform)) continue;
      if (rule.definitionsAllowed && isTokenFile(model.file)) continue;
      const report = (where, message) => {
        const finding = { rule: rule.id, tier: ruleMeta.tier, file, line: where.line, column: where.column, message };
        const key = `${finding.rule}|${finding.file}|${finding.line}|${finding.column}|${finding.message}`;
        if (seen.has(key)) return;
        seen.add(key);
        findings.push(finding);
      };
      try {
        rule.check({ model, project, report, platform: model.platform });
      } catch (error) {
        errors.push({ file, rule: rule.id, message: `rule crashed: ${error.message}`, line: null, column: null });
      }
    }
  }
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
  return {
    findings,
    summary: { files: models.length, platforms, total: findings.length, byTier, byRule, notes, errors },
  };
}

function display(file, cwd) {
  const rel = relative(cwd, file);
  return rel.startsWith('..') ? file : rel;
}
