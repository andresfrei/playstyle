import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const script = join(root, 'plugins/playstyle/scripts/check-static.js');

const run = (...args) => {
  const r = spawnSync(process.execPath, [script, ...args], { encoding: 'utf8' });
  let json = null;
  try {
    json = JSON.parse(r.stdout);
  } catch {
    // not JSON
  }
  return { status: r.status, json };
};
const tmp = () => mkdtempSync(join(tmpdir(), 'playstyle-fix2-'));
const write = (dir, name, content) => {
  const file = join(dir, name);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, content);
  return file;
};

test('a selector list is read one selector at a time', () => {
  const file = join(root, 'tests/fixtures/static/floor/focus-visible/fail.list.css');
  const r = run('--rule', 'floor/focus-visible', file);
  assert.equal(r.json.findings.length, 1);
  assert.match(r.json.findings[0].message, /\.link/);
  assert.doesNotMatch(r.json.findings[0].message, /\.btn/);
});

test('a token file that fails to parse inside a --tokens directory is listed, not fatal; named directly it is fatal', () => {
  const dir = tmp();
  write(dir, 'src/app.css', '.a { color: var(--x); }\n');
  write(dir, 'defs/good.css', ':root { --x: #111111; }\n');
  write(dir, 'defs/bad.ts', 'export const = ;\n');
  const viaDir = run('--tokens', join(dir, 'defs'), join(dir, 'src'));
  assert.equal(viaDir.status, 0);
  assert.equal(viaDir.json.summary.errors.length, 1);
  assert.equal(viaDir.json.summary.errors[0].fatal, false);
  const direct = run('--tokens', join(dir, 'defs/bad.ts'), join(dir, 'src'));
  assert.equal(direct.status, 2);
});

test('a project-wide fallback covers only its own kind of animation', () => {
  const rule = ['--rule', 'floor/reduced-motion'];
  const motion = "import { motion } from 'framer-motion';\nexport const A = () => <motion.div animate={{ opacity: 1 }} />;\n";
  const animated = "import { Animated } from 'react-native';\nexport const go = (v) => Animated.timing(v, { toValue: 1, useNativeDriver: true });\n";
  const globalCss = '@media (prefers-reduced-motion: reduce) {\n  * { animation: none !important; }\n}\n';
  const motionConfig = "import { MotionConfig } from 'framer-motion';\nexport const R = ({ children }) => <MotionConfig reducedMotion=\"user\">{children}</MotionConfig>;\n";
  const rnMarker = "import { AccessibilityInfo } from 'react-native';\nexport const q = () => AccessibilityInfo.isReduceMotionEnabled();\n";

  // a global CSS rule covers neither framer-motion nor React Native Animated
  let dir = tmp();
  write(dir, 'reset.css', globalCss);
  write(dir, 'a.tsx', motion);
  write(dir, 'b.tsx', animated);
  assert.equal(run(...rule, dir).json.findings.length, 2);

  // MotionConfig covers framer-motion only
  dir = tmp();
  write(dir, 'root.tsx', motionConfig);
  write(dir, 'a.tsx', motion);
  write(dir, 'b.tsx', animated);
  let r = run(...rule, dir);
  assert.equal(r.json.findings.length, 1);
  assert.match(r.json.findings[0].message, /Animated\.timing/);

  // isReduceMotionEnabled / useReducedMotion anywhere covers React Native Animated only
  dir = tmp();
  write(dir, 'marker.ts', rnMarker);
  write(dir, 'a.tsx', motion);
  write(dir, 'b.tsx', animated);
  r = run(...rule, dir);
  assert.equal(r.json.findings.length, 1);
  assert.match(r.json.findings[0].message, /motion\.div/);
});
