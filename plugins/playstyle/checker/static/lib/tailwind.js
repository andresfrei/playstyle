// What a rule on Tailwind classes works with.
import { readClasses } from './tailwind-classes.js';

const read = new WeakMap(); // model -> its classes

// { classes, theme } of a model, or null when it is not a script, has no class, or its app does not
// use Tailwind. `project.themes` is the run's theme reader (run.js).
export function tailwindOf(model, project) {
  if (model.kind !== 'script') return null;
  if (!read.has(model)) read.set(model, readClasses(model));
  const classes = read.get(model);
  if (classes.length === 0) return null;
  const theme = project.themes.themeFor(model.file);
  return theme && { classes, theme };
}
