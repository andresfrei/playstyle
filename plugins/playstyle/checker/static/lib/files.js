// The directory walk of the static checker, and what it does not enter.
import { readdirSync } from 'node:fs';
import { extname, join, resolve, sep } from 'node:path';

// Directories a directory walk does not enter: dependencies, build output and caches, tool
// folders, and the places tests, mocks, stories and fixtures live (they are not screens). A path
// ending in one of IGNORED_SUBPATHS is skipped too, and so is DESIGN_DIR. A file or folder named
// directly is always checked.
export const IGNORED_DIRS = new Set([
  'node_modules', 'dist', 'build', '.git', '.next', '.expo', 'web-build', 'out', '.turbo',
  'storybook-static', 'coverage', '.claude',
  '__tests__', '__mocks__', 'e2e', 'fixtures',
]);
export const IGNORED_SUBPATHS = [['ios', 'Pods'].join(sep), ['android', 'build'].join(sep)];
// The project's design: plain HTML and CSS drawn from the app's values, not the app's code. Read as
// code, its tokens.css would pass for a token source of the app and its components.css for one of its
// sheets. Only this exact path: an app's own design/ folders are its code.
const DESIGN_DIR = ['docs', 'playbook', 'design'].join(sep);

// Both resolve first, so a relative path matches too, and match whole segments only.
export const isDesignDir = (dir) => resolve(dir).endsWith(sep + DESIGN_DIR);
export const inDesignDir = (file) => resolve(file).includes(sep + DESIGN_DIR + sep);

// Files a directory walk skips by name: *.test.*, *.spec.* and *.stories.*.
const TEST_MARKERS = ['.test.', '.spec.', '.stories.'];

const isIgnoredDir = (name, full) =>
  IGNORED_DIRS.has(name) || IGNORED_SUBPATHS.some((sub) => full.endsWith(sep + sub)) || isDesignDir(full);
const isTestFile = (name) => TEST_MARKERS.some((m) => name.includes(m));

// Adds to `out` the files under `dir` whose extension is in `extensions`, in order.
// `skipDir(full)` leaves out more folders; `onError` hears of a folder that cannot be read, which
// throws without it.
export function walkDir(dir, out, { extensions, skipDir = null, onError = null }) {
  let entries;
  try {
    entries = readdirSync(dir, { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : 1));
  } catch (error) {
    if (!onError) throw error;
    onError(dir, error);
    return;
  }
  for (const entry of entries) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) {
      if (!isIgnoredDir(entry.name, full) && !skipDir?.(full)) walkDir(full, out, { extensions, skipDir, onError });
    } else if (entry.isFile() && extensions.has(extname(entry.name).toLowerCase()) && !isTestFile(entry.name)) {
      out.push(full);
    }
  }
}
