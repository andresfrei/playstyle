// finish/font-weights: at most three font weights in running use (web and native).
// Counts the distinct literal font-weight values in one file (normal is 400, bold is 700) and
// reports the first declaration of each weight past the third. Weights set through a token are
// not counted: they are one system by construction. The count is per file, not per project.
export const id = 'finish/font-weights';
export const classes = 'unread';

const NAMES = { normal: '400', bold: '700' };

export function check({ model, report }) {
  const seen = new Map(); // normalised weight -> first decl
  for (const block of model.blocks) {
    for (const d of block.decls) {
      if (d.prop !== 'font-weight' || d.literal === null) continue;
      const raw = d.literal.trim().toLowerCase();
      const weight = NAMES[raw] ?? raw;
      if (['inherit', 'initial', 'unset', 'lighter', 'bolder'].includes(weight)) continue;
      if (!seen.has(weight)) seen.set(weight, d);
    }
  }
  const all = [...seen.entries()];
  if (all.length <= 3) return;
  const list = all.map(([w]) => w).join(', ');
  for (const [weight, decl] of all.slice(3)) {
    report(decl, `Font weight ${weight} is the ${all.findIndex(([w]) => w === weight) + 1}th weight in this file (${list}): use at most three.`);
  }
}
