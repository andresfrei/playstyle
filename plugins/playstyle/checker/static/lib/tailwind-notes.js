// What a run says about the apps that use Tailwind, so that a clean run does not look cleaner than
// it is: the rules that do not read their classes and what of their theme was not read.
import { isAbsolute } from 'node:path';
import { tailwindOf } from './tailwind.js';

const NO_SCALE = {
  spacing: 'No spacing scale in the token files: floor/spacing-token and reflex/off-scale (spacing) found nothing to compare with',
  radius: 'No radius scale in the token files: reflex/off-scale (radius) found nothing to compare with',
};

// The note on a scale the token files do not define. `apps` are those whose classes were still
// compared with their theme's: by floor/spacing-token for spacing, by reflex/off-scale for radius.
export function noScaleNote(category, apps) {
  if (apps.length === 0) return `${NO_SCALE[category]}.`;
  const also =
    category === 'spacing'
      ? `in declarations, nor reflex/off-scale in classes; floor/spacing-token compared the classes of ${apps.join(', ')}`
      : `in declarations; it compared the classes of ${apps.join(', ')}`;
  return `${NO_SCALE[category]} ${also} with the ${category} scale of the Tailwind theme.`;
}

// The apps with classes among the models, each with the platforms of the files that have them.
function appsOf(models, project, display) {
  const apps = new Map(); // theme -> { app, theme, platforms }
  for (const model of models) {
    const theme = tailwindOf(model, project)?.theme;
    if (!theme) continue;
    if (!apps.has(theme)) apps.set(theme, { app: display(theme.root), theme, platforms: new Set() });
    apps.get(theme).platforms.add(model.platform);
  }
  return [...apps.values()].sort((a, b) => (a.app < b.app ? -1 : 1));
}

// { apps: summary.tailwind, notes, compared: { spacing, radius } (see noScaleNote) }.
// `rules` are the selected ones; `appliesTo(rule, platform)` is the run's own test.
export function tailwindNotes({ models, project, rules, appliesTo, display }) {
  const out = { apps: [], notes: [], compared: { spacing: [], radius: [] } };
  // No theme is read for rules that classes say nothing to.
  if (!rules.some((rule) => rule.classes !== 'none')) return out;
  const missingFile = ({ from, specifier }) =>
    from === specifier ? display(from) : `${isAbsolute(specifier) ? display(specifier) : specifier} (from ${display(from)})`;

  for (const { app, theme, platforms } of appsOf(models, project, display)) {
    const applying = rules.filter((rule) => [...platforms].some((platform) => appliesTo(rule, platform)));
    const runs = (id) => applying.some((rule) => rule.id === id);
    const unread = applying.filter((rule) => rule.classes === 'unread').map((rule) => rule.id);
    const missing = rules.some((rule) => rule.classes === 'read') ? theme.missing.map(missingFile) : [];
    out.apps.push({ app, unread, missing });
    if (unread.length > 0) out.notes.push(`Tailwind classes in ${app}: not read by ${unread.join(', ')}.`);
    if (missing.length > 0) {
      out.notes.push(
        `Tailwind theme of ${app}: not found: ${missing.join(', ')}. Palette colours, Tailwind's default text sizes, ` +
          'and values off the spacing and radius scales are not reported in its classes.',
      );
    }

    if (runs('floor/spacing-token') && theme.spacing.values.size > 0) out.compared.spacing.push(app);
    if (!runs('reflex/off-scale')) continue;
    if (theme.radius.complete && theme.radius.values.size > 0) out.compared.radius.push(app);
    // A missing file leaves both scales not whole, and has its own note above.
    if (theme.missing.length > 0) continue;
    // Only where reading the scale whole would have made the rule compare (see reflex-off-scale.js).
    const skipped = [];
    if (!theme.spacing.complete && project.scales.spacing.size > 0) skipped.push('spacing');
    if (!theme.radius.complete && project.scales.radius.size + theme.radius.values.size > 0) skipped.push('radius');
    if (skipped.length === 0) continue;
    const scales = skipped.length > 1 ? 'scales were' : 'scale was';
    out.notes.push(
      `Tailwind theme of ${app}: the ${skipped.join(' and ')} ${scales} not read whole, so reflex/off-scale does not report ` +
        `${skipped.join(' or ')} values off the scale in its classes.`,
    );
  }
  return out;
}
