// The one place where the plugin loads its npm dependencies (@babel/parser, postcss, playwright).
//
// An installed plugin has no node_modules of its own: the SessionStart hook installs them into
// the plugin's data folder (scripts/install-deps.js, playstyle-20). Node's ESM resolution knows
// nothing of that folder (and ignores NODE_PATH), so a dependency is resolved here, by file, and
// imported by its file URL. Order:
//   1. <data>/node_modules, when a data folder is known;
//   2. normal resolution from the plugin (the development repo, with its own node_modules).
// A dependency that is in neither place throws one error that says so; the scripts turn it into
// JSON and exit 2.
//
// The data folder is, in order:
//   1. the CLAUDE_PLUGIN_DATA environment variable;
//   2. derived from where this file sits when it is in an installed plugin's cache folder:
//        <...>/plugins/cache/<marketplace>/<plugin>/<version>/...
//      gives <...>/plugins/data/<plugin>-<marketplace>/. That layout is observed, not documented,
//      so it is only the fallback for a process that did not get the variable.
import { createRequire } from 'node:module';
import { existsSync } from 'node:fs';
import { join, resolve, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const HERE = fileURLToPath(import.meta.url);

// The data folder of the plugin whose cache folder holds `file`, or null.
export function deriveDataDir(file = HERE) {
  const parts = resolve(file).split(sep);
  // After "plugins/cache": marketplace, plugin, version, and at least one more part (the file).
  for (let i = 1; i + 4 < parts.length; i += 1) {
    if (parts[i] !== 'cache' || parts[i - 1] !== 'plugins') continue;
    const [marketplace, plugin] = [parts[i + 1], parts[i + 2]];
    const id = `${plugin}-${marketplace}`.replace(/[^a-zA-Z0-9_-]/g, '-');
    return [...parts.slice(0, i), 'data', id].join(sep);
  }
  return null;
}

// The data folder: the environment variable (an empty value, or one the host left unexpanded,
// counts as unset), else the derived one, else null.
export function dataDir({ env = process.env, file = HERE } = {}) {
  const fromEnv = env.CLAUDE_PLUGIN_DATA;
  if (fromEnv && !fromEnv.includes('${')) return resolve(fromEnv);
  return deriveDataDir(file);
}

// Where `name` resolves: { file, from: 'data' | 'plugin' }. `from` is the file whose location the
// plugin resolution starts at (this file; a test passes another). Throws when it is in neither.
export function resolveDependency(name, { dataDir: data = dataDir(), from = HERE } = {}) {
  if (data && existsSync(join(data, 'node_modules', name, 'package.json'))) {
    try {
      return { file: createRequire(join(data, 'package.json')).resolve(name), from: 'data' };
    } catch {
      // Installed but unusable: fall through to the plugin's own resolution.
    }
  }
  try {
    return { file: createRequire(from).resolve(name), from: 'plugin' };
  } catch {
    const where = data ? `${join(data, 'node_modules')} or from the plugin` : 'the plugin';
    throw new Error(
      `the dependency ${name} is not installed (looked in ${where}); the SessionStart hook installs it when a session starts`,
    );
  }
}

const loaded = new Map();

// The namespace of `import(name)`, resolved as above. Loaded once for each name and data folder.
export async function loadDependency(name, options = {}) {
  const data = 'dataDir' in options ? options.dataDir : dataDir();
  const key = `${data}\u0000${options.from ?? ''}\u0000${name}`;
  if (!loaded.has(key)) {
    const { file } = resolveDependency(name, { dataDir: data, from: options.from });
    loaded.set(key, import(pathToFileURL(file).href));
  }
  try {
    return await loaded.get(key);
  } catch (error) {
    loaded.delete(key);
    throw error;
  }
}

// Points Playwright at the browsers the hook installed, when that folder exists and the caller
// did not choose another. Returns the folder in use, or null.
export function useBrowsersFolder({ env = process.env, dataDir: data = dataDir() } = {}) {
  if (env.PLAYWRIGHT_BROWSERS_PATH) return env.PLAYWRIGHT_BROWSERS_PATH;
  if (!data || !existsSync(join(data, 'browsers'))) return null;
  env.PLAYWRIGHT_BROWSERS_PATH = join(data, 'browsers');
  return env.PLAYWRIGHT_BROWSERS_PATH;
}

export async function loadParser() {
  return (await loadDependency('@babel/parser')).parse;
}

export async function loadPostcss() {
  const module = await loadDependency('postcss');
  return module.default ?? module;
}

// Chromium's launcher. The browsers folder is set before Playwright is loaded, so it is in
// place before anything reads it.
export async function loadChromium() {
  useBrowsersFolder();
  const module = await loadDependency('playwright');
  return module.chromium ?? module.default.chromium;
}
