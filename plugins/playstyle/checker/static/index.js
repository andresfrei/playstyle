// The static rule modules, one per rule id. Each exports { id, check({ model, project, report }) }
// and may set definitionsAllowed: true to be skipped on token definition files.
// Each also exports classes, which the run's notes are built from (lib/tailwind-notes.js):
//   'read'    it reads Tailwind classes;
//   'unread'  it judges a style that a class can set, and does not read it there;
//   'none'    it judges markup or text, so classes do not matter.
import * as finishFontWeights from './finish-font-weights.js';
import * as finishOnePrimary from './finish-one-primary.js';
import * as finishOneSystem from './finish-one-system.js';
import * as finishTabularNumbers from './finish-tabular-numbers.js';
import * as floorAccessibleName from './floor-accessible-name.js';
import * as floorContrast from './floor-contrast.js';
import * as floorFocusVisible from './floor-focus-visible.js';
import * as floorMinTextSize from './floor-min-text-size.js';
import * as floorNoLayoutTransition from './floor-no-layout-transition.js';
import * as floorReducedMotion from './floor-reduced-motion.js';
import * as floorSpacingToken from './floor-spacing-token.js';
import * as floorTapTarget from './floor-tap-target.js';
import * as floorTokenColor from './floor-token-color.js';
import * as floorTokenType from './floor-token-type.js';
import * as floorViewportHeight from './floor-viewport-height.js';
import * as reflexHeadingOrder from './reflex-heading-order.js';
import * as reflexNoBounce from './reflex-no-bounce.js';
import * as reflexNoDotMeta from './reflex-no-dot-meta.js';
import * as reflexNoEmojiIcons from './reflex-no-emoji-icons.js';
import * as reflexNoEyebrow from './reflex-no-eyebrow.js';
import * as reflexNoGlow from './reflex-no-glow.js';
import * as reflexNoGradientText from './reflex-no-gradient-text.js';
import * as reflexNoNestedCards from './reflex-no-nested-cards.js';
import * as reflexNoSideStripe from './reflex-no-side-stripe.js';
import * as reflexNoSoftShadow from './reflex-no-soft-shadow.js';
import * as reflexNoTrackedCaps from './reflex-no-tracked-caps.js';
import * as reflexOffScale from './reflex-off-scale.js';

export const STATIC_RULES = [
  floorTokenColor,
  floorTokenType,
  floorContrast,
  floorFocusVisible,
  floorAccessibleName,
  floorTapTarget,
  floorViewportHeight,
  floorReducedMotion,
  floorNoLayoutTransition,
  floorMinTextSize,
  floorSpacingToken,
  reflexNoEyebrow,
  reflexNoTrackedCaps,
  reflexNoNestedCards,
  reflexNoSideStripe,
  reflexNoGradientText,
  reflexNoGlow,
  reflexNoSoftShadow,
  reflexNoBounce,
  reflexNoEmojiIcons,
  reflexNoDotMeta,
  reflexOffScale,
  reflexHeadingOrder,
  finishTabularNumbers,
  finishOnePrimary,
  finishOneSystem,
  finishFontWeights,
];
