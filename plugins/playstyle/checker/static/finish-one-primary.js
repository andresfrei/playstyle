// finish/one-primary: one filled primary button per screen region (web and native).
// A primary button is a button element (button, Button, anything ending in Button or Btn,
// Pressable, Touchable*) that either names itself primary with a static variant, kind, intent,
// appearance, tone or mode ("primary", "filled", "solid", "contained") or a `primary` flag, or whose
// resolved style has a non-transparent background. Its region is the nearest section, form, main,
// aside, dialog, header, footer, article, fieldset, or Card, Modal, Dialog, Sheet, Drawer, Form,
// Section component around it; without one, the whole top-level component. Buttons in different
// arms of a condition or switch do not show together and are not counted against each other.
import { resolveStyle } from './lib/style.js';
import { strAttr, getAttr, ancestors } from './lib/jsx.js';
import { exclusive } from './lib/script-model.js';
import { hasWord } from './lib/words.js';
import { loc } from './lib/ast.js';

export const id = 'finish/one-primary';
export const classes = 'unread';

const VARIANT_ATTRS = ['variant', 'kind', 'intent', 'appearance', 'tone', 'mode', 'buttonType'];
const PRIMARY_VALUES = new Set(['primary', 'filled', 'solid', 'contained']);
const REGION_HOSTS = new Set(['section', 'form', 'main', 'aside', 'dialog', 'header', 'footer', 'article', 'fieldset']);
const REGION_WORDS = ['card', 'modal', 'dialog', 'sheet', 'drawer', 'form', 'section'];
const TOUCHABLES = new Set(['Pressable', 'TouchableOpacity', 'TouchableHighlight', 'TouchableWithoutFeedback']);

const isButton = (el) =>
  el.name === 'button' || el.name === 'Button' || el.name.endsWith('Button') || el.name.endsWith('Btn') || TOUCHABLES.has(el.name);

function isPrimary(model, el) {
  for (const name of VARIANT_ATTRS) {
    const v = strAttr(el, name);
    if (v !== null) return PRIMARY_VALUES.has(v.toLowerCase());
  }
  const flag = getAttr(el, 'primary');
  if (flag && flag.kind === 'boolean') return flag.value;
  const bg = resolveStyle(model, el).props.get('background-color') ?? resolveStyle(model, el).props.get('background');
  return Boolean(bg) && bg.literal !== 'transparent' && bg.literal !== 'none';
}

function regionOf(el) {
  for (const a of ancestors(el)) {
    if ((a.isHost && REGION_HOSTS.has(a.name)) || (!a.isHost && hasWord(a.name, ...REGION_WORDS))) return a;
  }
  return `scope:${el.scope}`;
}

export function check({ model, report }) {
  const groups = new Map();
  for (const el of model.elements) {
    if (!isButton(el) || !isPrimary(model, el)) continue;
    const key = regionOf(el);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(el);
  }
  for (const buttons of groups.values()) {
    const shown = [];
    for (const el of buttons) {
      const together = shown.some((s) => !exclusive(s, el));
      if (together) report(loc(el.node.openingElement), `A second primary button in this region: keep one filled button.`);
      else shown.push(el);
    }
  }
}
