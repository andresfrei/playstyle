// finish/one-system: one button style, one card style, one radius per nesting level (web and native).
// Per file. In JSX: button elements (see finish/one-primary) must share one border radius, and
// cards (see reflex/no-nested-cards) at the same nesting depth must share one. In CSS and
// StyleSheet blocks: styles named for buttons (button, btn) must share one radius, and styles
// named for cards must share one. The radius that most elements use is the system's; the others
// are reported. Radii are compared as written, so a token and a number differ.
import { resolveStyle } from './lib/style.js';
import { ancestors } from './lib/jsx.js';
import { hasWord } from './lib/words.js';
import { loc } from './lib/ast.js';
import { isCard } from './reflex-no-nested-cards.js';

export const id = 'finish/one-system';

const TOUCHABLES = new Set(['Pressable', 'TouchableOpacity', 'TouchableHighlight', 'TouchableWithoutFeedback']);
const isButton = (el) =>
  el.name === 'button' || el.name === 'Button' || el.name.endsWith('Button') || el.name.endsWith('Btn') || TOUCHABLES.has(el.name);

const radiusText = (decl) => (decl ? (decl.literal ?? decl.ref ?? '(dynamic)') : null);

// Reports the entries whose radius is not the most common one in the group.
function reportOdd(entries, what, report) {
  const withRadius = entries.filter((e) => e.radius !== null);
  const counts = new Map();
  for (const e of withRadius) counts.set(e.radius, (counts.get(e.radius) ?? 0) + 1);
  if (counts.size < 2) return;
  const [common] = [...counts.entries()].sort((a, b) => b[1] - a[1])[0];
  for (const e of withRadius) {
    if (e.radius !== common) report(e.at, `${what} radius ${e.radius} differs from the one most ${what}s use (${common}).`);
  }
}

export function check({ model, report }) {
  const buttons = [];
  const cardsByDepth = new Map();
  for (const el of model.elements) {
    const style = resolveStyle(model, el);
    const radius = radiusText(style.props.get('border-radius'));
    const at = loc(el.node.openingElement);
    if (isButton(el)) buttons.push({ radius, at });
    if (isCard(model, el)) {
      const depth = [...ancestors(el)].filter((a) => isCard(model, a)).length;
      if (!cardsByDepth.has(depth)) cardsByDepth.set(depth, []);
      cardsByDepth.get(depth).push({ radius, at });
    }
  }
  reportOdd(buttons, 'button', report);
  for (const cards of cardsByDepth.values()) reportOdd(cards, 'card', report);

  const styleButtons = [];
  const styleCards = [];
  for (const block of model.blocks) {
    if (block.kind === 'inline' || block.inKeyframes) continue;
    const decl = [...block.decls].reverse().find((d) => d.prop === 'border-radius');
    const entry = { radius: radiusText(decl), at: decl ?? block };
    if (hasWord(block.name, 'button', 'btn')) styleButtons.push(entry);
    if (hasWord(block.name, 'card')) styleCards.push(entry);
  }
  reportOdd(styleButtons, 'button style', report);
  reportOdd(styleCards, 'card style', report);
}
