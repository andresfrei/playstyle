// What the page shows of `tokens.json`: each token with the variable `tokens.css` gives it, and
// what is not written there, by section. The names and the rules are those of tokens/to-css.js.
import { describeTokens } from '../tokens/to-css.js';

const ALIAS = /^\{([^{}]+)\}$/;
const PROPS = {
  fontSize: ['font-size', 'Size'],
  lineHeight: ['line-height', 'Line height'],
  fontWeight: ['font-weight', 'Weight'],
  letterSpacing: ['letter-spacing', 'Letter spacing'],
};

const usageOf = (token) => (typeof token?.usage === 'string' ? token.usage.trim() : '');
const listed = (value) => (Array.isArray(value) ? value : []);

// Throws when `tokens` is not a tokens.json.
export function readValues(tokens) {
  const { css, themes: ids, written, skipped } = describeTokens(tokens);
  const themes = ids.map((id) => {
    const named = listed(tokens.color?.themes).find((t) => t?.id === id)?.name;
    const label = typeof named === 'string' && named.trim() ? named : (id ?? 'Default');
    return { id, label, scheme: id === 'light' || id === 'dark' ? id : null };
  });
  const of = (section) => written.filter((d) => d.section === section);

  // The text of one theme's value, as the JSON has it; an alias says what it points to.
  const textIn = (decl, theme) => {
    const { value } = decl.source;
    const raw = typeof value === 'object' && value !== null ? (value[theme] ?? value[ids[0]]) : value;
    const alias = typeof raw === 'string' ? ALIAS.exec(raw.trim()) : null;
    return alias ? `Alias of ${alias[1]}` : decl.byTheme.get(theme);
  };
  const inThemes = (decl) => themes.map((theme) => ({ theme, text: decl.byTheme.has(theme.id) ? textIn(decl, theme.id) : null }));

  const colors = of('color').map((d) => ({
    name: String(d.source.name),
    usage: usageOf(d.source),
    variable: d.variable,
    themes: inThemes(d),
  }));

  const families = of('type')
    .filter((d) => d.prop === 'family')
    .map((d) => ({ name: d.source, variable: d.variable, text: d.byTheme.get(ids[0]) }));
  const familyOf = (name) => families.find((f) => f.name === name)?.variable ?? null;

  const styles = of('type').filter((d) => d.prop !== 'family');
  const groups = listed(tokens.type?.groups).map((group) => ({
    name: typeof group?.name === 'string' ? group.name : '',
    styles: listed(group?.styles)
      .map((style) => {
        const own = styles.filter((d) => d.source === style);
        if (own.length === 0) return null;
        const family = style.family ?? group.family;
        return {
          name: String(style.name),
          usage: usageOf(style),
          family: familyOf(family),
          familyName: familyOf(family) ? family : null,
          props: own.map((d) => ({
            css: PROPS[d.prop][0],
            label: PROPS[d.prop][1],
            variable: d.variable,
            text: d.byTheme.get(ids[0]),
          })),
        };
      })
      .filter(Boolean),
  }));

  const lengths = (section) =>
    of(section).map((d) => ({
      name: String(d.source.name),
      usage: usageOf(d.source),
      variable: d.variable,
      text: d.byTheme.get(ids[0]),
    }));

  const shadows = of('shadow').map((d) => ({
    name: String(d.source.name),
    usage: usageOf(d.source),
    variable: d.variable,
    themed: typeof d.source.value === 'object',
    themes: inThemes(d),
  }));

  const missing = (section) => skipped.filter((s) => s.section === section);

  return {
    css,
    name: typeof tokens.name === 'string' && tokens.name.trim() ? tokens.name.trim() : null,
    color: { items: colors, skipped: missing('color') },
    type: { families, groups: groups.filter((g) => g.styles.length > 0), skipped: missing('type') },
    spacing: { items: lengths('spacing'), skipped: missing('spacing') },
    radius: { items: lengths('radius'), skipped: missing('radius') },
    shadow: { items: shadows, skipped: missing('shadow') },
  };
}
