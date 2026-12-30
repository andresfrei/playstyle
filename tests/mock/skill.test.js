import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { chromium } from 'playwright';

import { checkUrls } from '../../plugins/playstyle/checker/rendered/index.js';
import { openFolder, readGroups } from '../../plugins/playstyle/design/read.js';
import { tokenize } from '../../plugins/playstyle/mock/html.js';
import { declaresPiece } from '../../plugins/playstyle/mock/plain.js';
import {
  FORMATS,
  PAPER_DISTANCE,
  RUNNING_TEXT_MIN,
  SHORT_TEXT_MIN,
  TITLE_MIN,
  resolvePiece,
} from '../../plugins/playstyle/pieces/formats.js';

const plugin = resolve(dirname(fileURLToPath(import.meta.url)), '../../plugins/playstyle');
const read = (path) => readFileSync(join(plugin, path), 'utf8');
const skill = read('skills/mock/SKILL.md');
const approve = read('skills/mock/references/approve.md');
const identity = read('skills/mock/references/identity.md');
const landing = read('skills/mock/references/landing.md');
const piece = read('skills/mock/references/piece.md');
const all = [
  skill,
  approve,
  identity,
  landing,
  piece,
  read('skills/mock/references/components.md'),
  read('skills/mock/references/screen-example.md'),
];
const scripts = join(plugin, 'scripts');

test('the description fits 1024 characters', () => {
  const description = /^---\nname: mock\ndescription: (.*)\n---\n/.exec(skill)?.[1];
  assert.ok(description, 'no name and one-line description in the frontmatter');
  assert.ok(description.length <= 1024, `${description.length} characters`);
});

test('the skill names no claude-artifacts tool and no file of the canvas', () => {
  const gone = /publish_files|create_from_type|upload_asset|describe_type|list_types|list_files|read_file|get_artifact|copy_file|mcp__|claude-artifacts|canvas\.json|dc-runtime|\.dc\.html|render-artboards\.js/;
  for (const text of all) assert.doesNotMatch(text, gone);
});

const usageOf = (name) => /^const USAGE =\s*([\s\S]*?);$/m.exec(readFileSync(join(scripts, name), 'utf8'))[1];
const flagsIn = (text) => text.match(/(?<![\w(-])--[a-z][a-z-]*/g) ?? [];

test('every script the skill runs exists, and takes the flags it is given', () => {
  const commands = all
    .flatMap((text) => text.split('\n'))
    .filter((line) => /(<plugin>|\$\{CLAUDE_PLUGIN_ROOT\})\/scripts\//.test(line) && line.includes('node "'));
  assert.ok(commands.length > 0);
  for (const line of commands) {
    const name = /\/scripts\/([\w-]+\.js)/.exec(line)[1];
    assert.ok(existsSync(join(scripts, name)), name);
    for (const flag of flagsIn(line)) assert.ok(usageOf(name).includes(flag), `${name} does not take ${flag}`);
  }
});

test('every reference file the skill sends to exists', () => {
  const named = [...skill.matchAll(/\$\{CLAUDE_PLUGIN_ROOT\}\/(skills\/[\w./-]+\.md)/g)].map((found) => found[1]);
  assert.ok(named.includes('skills/mock/references/identity.md'));
  assert.ok(named.includes('skills/mock/references/landing.md'));
  assert.ok(named.includes('skills/mock/references/piece.md'));
  for (const path of named) assert.ok(existsSync(join(plugin, path)), path);
});

test('the example logo is a file that stands alone', () => {
  const svg = /^```svg\n([\s\S]*?)^```$/m.exec(identity)[1];
  assert.match(svg, /^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg" viewBox="[\d. -]+"/);
  assert.match(svg, /<title>[^<]+<\/title>/);
  assert.doesNotMatch(svg, /var\(|<script|\son[a-z]+=|href=|url\(|<use|<image/i);
});

test('the headings of approve.md that other files point to exist', () => {
  const headings = new Set([...approve.matchAll(/^## (.+)$/gm)].map((found) => found[1]));
  const pointers = [skill, read('skills/mock/references/components.md'), read('skills/sync/SKILL.md'), approve];
  for (const text of pointers) {
    assert.ok(text.includes('"When a shared sheet changes an approved screen"'));
    for (const [, name] of text.matchAll(/"(When [^"]+)"/g)) assert.ok(headings.has(name), `no heading ${name}`);
  }
});

test('the README template of an approval gives the page its status and picture', () => {
  const template = /^```markdown\n([\s\S]*?)^```$/m.exec(approve)[1]
    .replaceAll('<decision id>', 'first-version-18')
    .replaceAll('<Screen title>', 'My booking');
  const root = mkdtempSync(join(tmpdir(), 'playstyle-approve-'));
  try {
    const screen = join(root, 'screens/my-booking');
    mkdirSync(screen, { recursive: true });
    writeFileSync(join(screen, 'README.md'), template);
    writeFileSync(join(screen, 'default.html'), '<title>Default</title>');
    writeFileSync(join(screen, 'default-light.png'), '');
    const [folder] = readGroups(openFolder(root)).find((group) => group.kind === 'screens').folders;
    assert.equal(folder.title, 'My booking');
    assert.equal(folder.status, 'Approved (first-version-18)');
    assert.deepEqual(folder.pictures.map((picture) => picture.name), ['default-light.png']);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

const blockOf = (text, kind) => new RegExp(`^\`\`\`${kind}\\n([\\s\\S]*?)^\`\`\`$`, 'm').exec(text)[1];

test('the rules landing.md names exist, and the critic ones are those of a landing', () => {
  const rules = JSON.parse(read('rules/rules.json'));
  const byId = new Map(rules.map((rule) => [rule.id, rule]));
  const named = new Set(landing.match(/\b(?:floor|reflex|finish)\/[a-z0-9-]+/g));
  for (const id of named) assert.ok(byId.has(id), `no rule ${id}`);
  const critic = (rule) => rule.checks.includes('critic');
  assert.deepEqual(
    [...named].filter((id) => critic(byId.get(id))).sort(),
    rules.filter((rule) => rule.modes?.includes('landing') && critic(rule)).map((rule) => rule.id).sort(),
  );
});

test('the README template of a landing gives the page its title and status', () => {
  const template = blockOf(landing, 'markdown').replaceAll('<Page title>', 'Home');
  const root = mkdtempSync(join(tmpdir(), 'playstyle-landing-'));
  try {
    const page = join(root, 'pages/home');
    mkdirSync(page, { recursive: true });
    writeFileSync(join(page, 'README.md'), template);
    writeFileSync(join(page, 'default.html'), '<title>Default</title>');
    const [folder] = readGroups(openFolder(root)).find((group) => group.kind === 'pages').folders;
    assert.equal(folder.title, 'Home');
    assert.equal(folder.status, 'Draft');
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('the example landing has one h1 and uses the classes its CSS defines', () => {
  const html = blockOf(landing, 'html');
  const defined = new Set([...blockOf(landing, 'css').matchAll(/\.([a-z][\w-]*)/g)].map((found) => found[1]));
  defined.add('button');
  const used = [...html.matchAll(/class="([^"]*)"/g)].flatMap((found) => found[1].split(/\s+/));
  assert.ok(used.length > 0);
  for (const name of used) assert.ok(defined.has(name), `no style for .${name}`);
  assert.equal(html.match(/<h1\b/g).length, 1);
});

test('the rules piece.md names exist, and the critic ones are those of a piece', () => {
  const rules = JSON.parse(read('rules/rules.json'));
  const byId = new Map(rules.map((rule) => [rule.id, rule]));
  const named = new Set(piece.match(/\b(?:floor|reflex|finish)\/[a-z0-9-]+/g));
  for (const id of named) assert.ok(byId.has(id), `no rule ${id}`);
  const critic = (rule) => rule.checks.includes('critic');
  const holds = (rule) => (rule.modes ? rule.modes.includes('piece') : !rule.except?.includes('piece'));
  assert.deepEqual(
    [...named].filter((id) => critic(byId.get(id))).sort(),
    rules.filter((rule) => holds(rule) && critic(rule)).map((rule) => rule.id).sort(),
  );
});

test('the table of formats of piece.md is what formats.js gives', () => {
  // The smallest size that passes, a seen size being rounded to a tenth: whole px on a phone,
  // half points on paper.
  const least = (min, scale, paper) => {
    const px = (min - 0.05) / scale;
    return paper ? `${Math.ceil(px * 1.5) / 2} pt` : `${Math.ceil(px)} px`;
  };
  const measure = (text) => text.replace(/(px|mm)$/, ' $1');
  const expected = FORMATS.map((format) => {
    const { scale, titleScale, seen } = resolvePiece(format.size);
    const paper = seen.on === 'paper';
    const where = !paper
      ? 'phone'
      : seen.distance === PAPER_DISTANCE
        ? 'in the hand'
        : `${seen.distance} m, title ${seen.titleDistance} m`;
    const { top, right, bottom, left } = format.margins;
    assert.equal(left, right);
    const margins = new Set([top, right, bottom, left]).size === 1 ? measure(top) : `${top} above, ${bottom} below, ${left} at the sides`;
    return [
      `\`${format.id}\``,
      format.size.endsWith('mm') ? measure(format.size) : `${format.size} px`,
      where,
      least(RUNNING_TEXT_MIN, scale, paper),
      least(SHORT_TEXT_MIN, scale, paper),
      least(TITLE_MIN, titleScale, paper),
      // Large text as floor/contrast takes it: 24 px, or 18.66 bold (18.7 once rounded).
      `${least(24, scale, paper)}, bold ${least(18.7, scale, paper)}`,
      margins,
      String(format.words),
    ];
  });
  const rows = piece
    .split('\n')
    .filter((line) => line.startsWith('| `'))
    .map((line) => line.split('|').slice(1, -1).map((cell) => cell.trim()));
  assert.deepEqual(rows, expected);
});

test('the README template of a piece gives the page its title and status', () => {
  const template = blockOf(piece, 'markdown').replaceAll('<Piece title>', 'Autumn post');
  const root = mkdtempSync(join(tmpdir(), 'playstyle-piece-'));
  try {
    const folder = join(root, 'pieces/autumn');
    mkdirSync(folder, { recursive: true });
    writeFileSync(join(folder, 'README.md'), template);
    writeFileSync(join(folder, 'post.html'), '<title>Post</title>');
    const [found] = readGroups(openFolder(root)).find((group) => group.kind === 'pieces').folders;
    assert.equal(found.title, 'Autumn post');
    assert.equal(found.status, 'Draft');
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('the example piece declares itself, has one h1 and uses the classes its CSS defines', () => {
  const html = blockOf(piece, 'html');
  const css = blockOf(piece, 'css');
  const { elements } = tokenize(html);
  assert.ok(declaresPiece(elements));
  const meta = (name) => elements.find((e) => e.name === 'meta' && e.attrs.get('name')?.text === name)?.attrs.get('content').text;
  assert.equal(resolvePiece(meta('playstyle:size'), meta('playstyle:seen')).format, 'post');
  const defined = new Set([...css.matchAll(/\.([a-z][\w-]*)/g)].map((found) => found[1]));
  const used = [...html.matchAll(/class="([^"]*)"/g)].flatMap((found) => found[1].split(/\s+/));
  assert.ok(used.length > 0);
  for (const name of used) assert.ok(defined.has(name), `no style for .${name}`);
  assert.equal(html.match(/<h1\b/g).length, 1);
  assert.doesNotMatch(css, /html\s*>\s*body/);
});

test('the example piece passes the rendered checks with no finding', async (t) => {
  let browser;
  try {
    browser = await chromium.launch();
  } catch (error) {
    t.skip(`Chromium is not available: ${String(error.message).split('\n')[0]}`);
    return;
  }
  const root = mkdtempSync(join(tmpdir(), 'playstyle-piece-example-'));
  try {
    const folder = join(root, 'pieces/at-work');
    mkdirSync(folder, { recursive: true });
    writeFileSync(
      join(root, 'tokens.css'),
      ':root { --primary: #1f5c4a; --on-primary: #fff7e8; --font-text: system-ui, sans-serif; }\n',
    );
    writeFileSync(join(folder, 'piece.css'), blockOf(piece, 'css'));
    writeFileSync(join(folder, 'post.html'), blockOf(piece, 'html'));
    const { findings, errors } = await checkUrls([pathToFileURL(join(folder, 'post.html')).href], { browser });
    assert.deepEqual(errors, []);
    assert.deepEqual(findings, []);
  } finally {
    await browser.close();
    rmSync(root, { recursive: true, force: true });
  }
});

test('the example button is 44 px high as a button and as a link, in a line and in a column', async (t) => {
  let browser;
  try {
    browser = await chromium.launch();
  } catch (error) {
    t.skip(`Chromium is not available: ${String(error.message).split('\n')[0]}`);
    return;
  }
  try {
    const page = await browser.newPage();
    const pair = '<button type="button" class="button">Save</button><a class="button" href="/save">Save</a>';
    await page.setContent(
      '<!doctype html><style>:root { --space-2: 8px; --space-4: 16px; --font-text: sans-serif; ' +
        '--font-size-label: 14px; --font-weight-label: 600; --line-height-label: 20px; }\n' +
        `${blockOf(read('skills/mock/references/components.md'), 'css')}</style>` +
        `<p>${pair}</p><div style="display: grid; justify-items: start">${pair}</div>`,
    );
    const heights = await page.evaluate(() =>
      [...document.querySelectorAll('.button')].map((el) => el.getBoundingClientRect().height),
    );
    assert.deepEqual(heights, [44, 44, 44, 44]);
  } finally {
    await browser.close();
  }
});
