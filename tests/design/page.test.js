import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import {
  chmodSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, statSync, symlinkSync, utimesSync, writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildPage } from '../../plugins/playstyle/scripts/design-page.js';
import { tokensToCss } from '../../plugins/playstyle/tokens/to-css.js';

const here = dirname(fileURLToPath(import.meta.url));
const SCRIPT = resolve(here, '../../plugins/playstyle/scripts/design-page.js');
const FULL = resolve(here, '../fixtures/design/full');

const temp = () => mkdtempSync(join(tmpdir(), 'design-page-'));
const run = (args, cwd) => spawnSync(process.execPath, [SCRIPT, ...args], { encoding: 'utf8', cwd });

function put(folder, files) {
  for (const [rel, content] of Object.entries(files)) {
    mkdirSync(dirname(join(folder, rel)), { recursive: true });
    writeFileSync(join(folder, rel), content);
  }
  return folder;
}
const folderWith = (files) => put(temp(), files);

// A tokens.json and the CSS written from it, as files of a folder.
const tokenFiles = (tokens) => ({ 'tokens.json': JSON.stringify(tokens), 'tokens.css': tokensToCss(tokens).css });
const colors = (themes, tokens) => ({ color: { themes: themes.map((id) => ({ id })), tokens } });
const drawing = (title, head = '') => `<!doctype html><meta charset="utf-8"><title>${title}</title>${head}<p>x</p>`;
const sized = (content) => drawing('t', `<meta name="playstyle:size" content="${content}">`);
const sectionsOf = (html) => [...html.matchAll(/<section id="([^"]+)"/g)].map((m) => m[1]);

test('the full fixture: every section, no warning, no script and no remote address', () => {
  const { html, warnings } = buildPage(FULL);
  assert.deepEqual(warnings, []);
  assert.deepEqual(sectionsOf(html), [
    'colours', 'type', 'spacing', 'radius', 'shadows', 'assets', 'components', 'screens', 'pieces',
  ]);
  for (const found of ['<link rel="stylesheet" href="tokens.css">', '<title>Verde Market</title>', 'href="../design.md"']) {
    assert.ok(html.includes(found), found);
  }
  assert.doesNotMatch(html, /<script|https?:\/\/|file:\/\//);
  assert.ok(!html.includes(FULL), 'no absolute path');
  assert.ok(html.indexOf('default.html') < html.indexOf('empty.html'));
  assert.match(html, /Approved \(local-design-6\)/);
  assert.match(html, /Buttons and links\./);
  // Values go through their variables: no token value is written into a style.
  for (const [, style] of html.matchAll(/ style="([^"]*)"/g)) assert.doesNotMatch(style, /#[0-9a-f]{3}|rgba/i, style);
});

test('a state comes before its variants, and the default one before the others, which go by name', () => {
  const names = ['defaulted', 'error', 'default-dark', 'changed-meanwhile', 'default'];
  const { html } = buildPage(folderWith(Object.fromEntries(names.map((name) => [`screens/s/${name}.html`, drawing(name)]))));
  const shown = [...html.matchAll(/<iframe[^>]* src="screens\/s\/([^"]+)\.html"/g)].map((m) => m[1]);
  assert.deepEqual(shown, ['default', 'default-dark', 'changed-meanwhile', 'defaulted', 'error']);
});

test('themes: one swatch for each, inside its data-theme; an alias names its target', () => {
  const tokens = colors(['light', 'dark', 'brand'], [
    { name: 'ink', value: { light: '#111', dark: '#eee' } },
    { name: 'text', value: '{ink}' },
  ]);
  const { html } = buildPage(folderWith(tokenFiles(tokens)));
  for (const id of ['light', 'dark', 'brand']) {
    assert.equal(html.match(new RegExp(`data-theme="${id}"`, 'g')).length, 2);
  }
  assert.equal(html.match(/background: var\(--text\)/g).length, 3);
  assert.equal(html.match(/Alias of ink/g).length, 3);
  assert.ok(!buildPage(folderWith(tokenFiles(colors(['light'], [{ name: 'ink', value: '#111' }])))).html.includes('Alias of'));
});

test('a skipped token is not drawn: it is listed in its section with the reason', () => {
  const tokens = {
    ...colors(['light'], [{ name: 'good', value: '#111' }, { name: 'bad', value: 'red; x' }]),
    spacing: { tokens: [{ name: 'broken', value: 'url(a)' }] },
  };
  const { html } = buildPage(folderWith(tokenFiles(tokens)));
  assert.ok(!html.includes('var(--bad)') && !html.includes('var(--broken)'));
  const section = (id) => html.slice(html.indexOf(`<section id="${id}"`)).split('</section>')[0];
  assert.match(section('colours'), /<strong>bad<\/strong>: the value holds/);
  assert.match(section('spacing'), /<strong>broken<\/strong>: the value holds url\(\)/);
  assert.ok(!buildPage(FULL).html.includes('Not written to tokens.css'));
});

test('type: the family a style names, its numbers; shadows with and without themes', () => {
  const { html } = buildPage(FULL);
  assert.match(html, /font-family: var\(--font-mono\); font-size: var\(--font-size-price\)/);
  assert.match(html, /letter-spacing: var\(--letter-spacing-title\)/);
  assert.match(html, /Letter spacing -0\.5px/);
  assert.equal(html.match(/box-shadow: var\(--shadow-lg\)/g).length, 2);
  assert.equal(html.match(/box-shadow: var\(--shadow-sm\)/g).length, 1);
});

test('text of tokens, files and folders is escaped, and paths are percent-encoded', () => {
  const tokens = {
    name: '<script>"n"</script>',
    ...colors(['light'], [{ name: 'ink', value: '#111', usage: '<img src=x onerror=a>' }]),
  };
  const odd = 'a #?% "q" \'s\' <b>.html';
  const folder = folderWith({
    ...tokenFiles(tokens),
    [`screens/my screen#1/${odd}`]: drawing('&lt;script&gt; &amp; "q" #'),
    'screens/my screen#1/README.md': '# <i>Title</i>\n\nStatus: <u>Draft</u>\n',
    'assets/a b#.png': 'x',
  });
  const { html } = buildPage(folder);
  assert.doesNotMatch(html, /<script|<img src=x|<i>|<u>|<b>/);
  assert.ok(html.includes('<title>&lt;script&gt;&quot;n&quot;&lt;/script&gt;</title>'));
  assert.ok(html.includes('title="&lt;script&gt; &amp; &quot;q&quot; #"'), 'the title is decoded once, then escaped');
  assert.ok(html.includes('src="screens/my%20screen%231/a%20%23%3F%25%20%22q%22%20&#39;s&#39;%20%3Cb%3E.html"'));
  assert.ok(html.includes('src="assets/a%20b%23.png"'));
});

test('titles: of the drawing and of the README, else the file and folder names', () => {
  const folder = folderWith({
    'screens/named/README.md': '```\n# not this\n```\n# The cart\n\nStatus: Draft\n',
    'screens/named/a.html': '<!-- <title>old</title> --><title>Empty state</title>',
    'screens/bare/b.html': '<p>no title</p>',
  });
  const { html, warnings } = buildPage(folder);
  assert.deepEqual(warnings, []);
  assert.match(html, /<h3>The cart<\/h3><p class="ps-status">Draft\./);
  assert.match(html, /<h3>bare<\/h3><p class="ps-status">No status\./);
  assert.ok(html.includes('title="Empty state"') && html.includes('title="b.html"'));
});

test('a README with no Status line is a warning', () => {
  const folder = folderWith({ 'pages/home/README.md': '# Home\n', 'pages/home/a.html': drawing('a') });
  assert.deepEqual(buildPage(folder).warnings, ['pages/home/README.md: no `Status:` line']);
});

test('the PDF of an approved piece is linked beside its PNG', () => {
  const files = (status) => ({
    'pieces/p/README.md': `# P\nStatus: ${status}\n| File | Picture |\n|---|---|\n| \`poster-a3.html\` | \`poster-a3.png\` |\n`,
    'pieces/p/poster-a3.html': drawing('p'),
    'pieces/p/poster-a3.png': 'png',
    'pieces/p/poster-a3.pdf': 'pdf',
  });
  const approved = buildPage(folderWith(files('Approved (x-1)'))).html;
  assert.ok(approved.includes('href="pieces/p/poster-a3.png"') && approved.includes('href="pieces/p/poster-a3.pdf"'));
  assert.ok(!buildPage(folderWith(files('Draft'))).html.includes('poster-a3.pdf'));
});

test('PNGs are linked only when the folder is approved', () => {
  const files = (status) => ({
    'screens/s/README.md': `# S\nStatus: ${status}\n`,
    'screens/s/a.html': drawing('a'),
    'screens/s/a.png': 'png',
  });
  const approved = buildPage(folderWith(files('Approved (x-1)'))).html;
  assert.ok(approved.includes('href="screens/s/a.png"') && !approved.includes('src="screens/s/a.png"'));
  assert.ok(!buildPage(folderWith(files('Draft'))).html.includes('a.png'));
});

const table = (...rows) => ['| State | File | Size | Picture |', '|---|---|---|---|', ...rows].join('\n');
const approvedFolder = (body, files = {}) =>
  folderWith({
    'screens/s/README.md': `# S\nStatus: Approved (x-1)\n\n${body}\n`,
    'screens/s/a.html': drawing('Cart'),
    'screens/s/b.html': drawing('Empty &lt;cart>'),
    'screens/s/a-light.png': 'png',
    ...files,
  });
const statusOf = (html) => /<p class="ps-status">(.*?)<\/p>/.exec(html)[1];
const restOf = (html) => /Not approved yet: (.*)\.$/.exec(statusOf(html))?.[1] ?? null;
const NO_TABLE = 'screens/s/README.md: approved, with no table that says the picture of each drawing';

test('a part approved: the page names the rest, escaped, and a draft names nothing', () => {
  const a = '| Full | `a.html` | 390x844 | `a-light.png` |';
  for (const picture of ['not approved', 'Not Approved yet', '', '-']) {
    const { html, warnings } = buildPage(approvedFolder(table(a, `| None | \`b.html\` | 390x844 | ${picture} |`)));
    assert.deepEqual([restOf(html), warnings], ['Empty &lt;cart&gt;', []], picture);
  }
  const missingRow = buildPage(approvedFolder(table(a)));
  assert.deepEqual([restOf(missingRow.html), missingRow.warnings], ['Empty &lt;cart&gt;', []]);
  const none = buildPage(approvedFolder(table()));
  assert.equal(restOf(none.html), 'Cart, Empty &lt;cart&gt;');

  const draft = buildPage(folderWith({ 'screens/s/README.md': `Status: Draft\n${table()}\n`, 'screens/s/a.html': drawing('a') }));
  assert.deepEqual([statusOf(draft.html), draft.warnings], ['Draft.', []]);
});

test('all approved adds nothing; cells may be links, hold escaped pipes and lack outer pipes', () => {
  const body = ' PICTURE | Note | file\n:--|---|--:\n[a](a-light.png) | x \\| y | [state](./a.html)\n`a-light.png`, `a.pdf` | | b.html';
  const { html, warnings } = buildPage(approvedFolder(body, { 'screens/s/a.pdf': 'pdf' }));
  assert.deepEqual([restOf(html), warnings], [null, []]);
});

test('two sizes of one file: the size with no picture is named', () => {
  const body = table(
    '| Desk | `a.html` | 1280x900 | `a-light.png` |',
    '| Phone | `a.html` | 390x844 | not approved |',
    '| Empty | `b.html` | 390x844 | `a-light.png` |',
  );
  assert.equal(restOf(buildPage(approvedFolder(body)).html), 'Cart (390x844)');
});

test('two states that share a file and a size: the one with no picture is named by its state', () => {
  for (const size of ['390x844', '']) {
    const body = table(
      `| Default | \`a.html\` | ${size} | \`a-light.png\` |`,
      `| One long name | \`a.html\` | ${size} | not approved |`,
      `| Empty | \`b.html\` | ${size} | a-light.png and b.pdf |`,
    );
    const { html, warnings } = buildPage(approvedFolder(body, { 'screens/s/b.pdf': 'pdf' }));
    assert.deepEqual([restOf(html), warnings], ['Cart (One long name)', []]);
  }
});

test('an approved README with no table of pictures is a warning, and the page says nothing', () => {
  const rows = table('| Full | `a.html` | 390x844 | not approved |');
  for (const body of [
    '',
    '| State | File |\n|---|---|\n| x | `a.html` |',
    `\`\`\`md\n${rows}\n\`\`\``,
    `~~~~\n~~~\n${rows}\n~~~~`,
    `<!--\n${rows}\n-->`,
  ]) {
    const { html, warnings } = buildPage(approvedFolder(body));
    assert.deepEqual([restOf(html), warnings], [null, [NO_TABLE]], body);
  }
  // A `<!--` in a code span opens no comment, and a commented row does not end its table.
  const body = `Write \`<!--\` so.\n\n${table('<!-- | old | `a.html` | | `a-light.png` | -->', '| Empty | `b.html` | | `a-light.png` |')}`;
  const { html, warnings } = buildPage(approvedFolder(body));
  assert.deepEqual([restOf(html), warnings], ['Cart', []]);
});

test('a picture of a row that is not in the folder is a warning', () => {
  const body = table('| Full | `a.html` | | `a-light.png` |', '| Empty | `b.html` | | `b-light.png` |');
  assert.deepEqual(buildPage(approvedFolder(body)).warnings, [
    'screens/s/README.md: the picture `b-light.png` is not in the folder',
  ]);
});

test('sizes: px, mm and in, the default of each kind, and a wrong one with its warning', () => {
  const frameOf = (files) => {
    const { html, warnings } = buildPage(folderWith(files));
    return { size: /<iframe[^>]*style="width: (\d+)px; height: (\d+)px"/.exec(html)?.slice(1).join('x'), html, warnings };
  };
  for (const [content, size] of [['390x844', '390x844'], ['100x50.5mm', '378x191'], ['8.5x11in', '816x1056']]) {
    const found = frameOf({ 'screens/s/a.html': sized(content) });
    assert.deepEqual([found.size, found.warnings], [size, []], content);
    assert.ok(found.html.includes(`aspect-ratio: ${size.replace('x', ' / ')}; --ps-width`));
  }
  // The size it is drawn at is told in its own unit.
  const poster = frameOf({ 'pieces/p/poster-a3.html': sized('297x420mm') });
  assert.equal(poster.size, '1123x1587');
  assert.ok(poster.html.includes('<span class="ps-value">297 x 420 mm</span>') && !poster.html.includes('1123 x 1587<'));
  assert.ok(frameOf({ 'pieces/p/post.html': sized('1080x1350') }).html.includes('<span class="ps-value">1080 x 1350</span>'));
  assert.equal(frameOf({ 'screens/s/a.html': drawing('a') }).size, '1280x800');
  assert.equal(frameOf({ 'pages/s/a.html': drawing('a') }).size, '1280x800');
  assert.equal(frameOf({ 'pieces/s/a.html': drawing('a') }).size, '1080x1080');
  const component = frameOf({ 'components/a.html': drawing('a') });
  assert.equal(component.size, undefined);
  assert.ok(component.html.includes('<figure class="ps-full">'));
  const wrong = frameOf({ 'screens/s/a.html': sized('10.5x10') });
  assert.equal(wrong.size, '1280x800');
  assert.deepEqual(wrong.warnings, [
    'screens/s/a.html: the playstyle:size `10.5x10` is not <W>x<H>[px|mm|in]; the default size is used',
  ]);
});

test('tokens.css missing or not of the JSON is a warning', () => {
  const tokens = colors(['light'], [{ name: 'ink', value: '#111' }]);
  const json = JSON.stringify(tokens);
  const missing = buildPage(folderWith({ 'tokens.json': json }));
  assert.deepEqual(missing.warnings, ['tokens.css: is missing; write it with scripts/tokens-css.js']);
  assert.ok(!missing.html.includes('<link'));
  const stale = buildPage(folderWith({ 'tokens.json': json, 'tokens.css': ':root {}\n' }));
  assert.deepEqual(stale.warnings, ['tokens.css: does not match tokens.json; write it with scripts/tokens-css.js']);
  assert.deepEqual(buildPage(folderWith(tokenFiles(tokens))).warnings, []);
});

test('a drawing folder with no HTML is a warning, and its section is left out', () => {
  const folder = folderWith({ 'screens/s/README.md': '# S\nStatus: Draft\n', 'components/README.md': '# C\n' });
  const { html, warnings } = buildPage(folder);
  assert.deepEqual(warnings, ['components: a drawing folder with no HTML', 'screens/s: a drawing folder with no HTML']);
  assert.deepEqual(sectionsOf(html), []);
});

test('a folder with nothing says so and names init', () => {
  const { html, warnings } = buildPage(temp());
  assert.deepEqual(warnings, []);
  assert.match(html, /Nothing is drawn yet\. Run <code>\/playstyle:init<\/code>/);
  assert.doesNotMatch(html, /<nav|<link/);
  assert.ok(!buildPage(FULL).html.includes('Nothing is drawn yet'));
});

test('a link that leaves the folder is not followed, and what cannot be read is a warning', () => {
  const outside = folderWith({ 'secret.html': drawing('secret'), 'secret.png': 'x' });
  const folder = folderWith({ 'screens/s/a.html': drawing('a'), 'assets/in.svg': '<svg/>' });
  symlinkSync(join(outside, 'secret.html'), join(folder, 'screens/s/b.html'));
  symlinkSync(outside, join(folder, 'assets/out'));
  symlinkSync(join(folder, 'nowhere'), join(folder, 'screens/s/c.html'));
  symlinkSync('a.html', join(folder, 'screens/s/d.html'));
  symlinkSync('..', join(folder, 'assets/loop'));
  const { html, warnings } = buildPage(folder);
  assert.ok(!html.includes('secret'));
  assert.ok(html.includes('screens/s/d.html'), 'a link inside the folder is followed');
  assert.deepEqual(warnings.sort(), [
    'assets/out: a symbolic link that leaves the design folder; not read',
    'screens/s/b.html: a symbolic link that leaves the design folder; not read',
    'screens/s/c.html: cannot be read (ENOENT)',
  ]);
});

test('a file without read permission is a warning', { skip: process.getuid?.() === 0 }, () => {
  const folder = folderWith({ 'screens/s/a.html': drawing('a'), 'screens/s/b.html': drawing('b') });
  chmodSync(join(folder, 'screens/s/b.html'), 0);
  assert.deepEqual(buildPage(folder).warnings, ['screens/s/b.html: cannot be read (EACCES)']);
});

test('the same folder gives the same bytes, and an unchanged page is not written again', () => {
  const folder = temp();
  cpSync(FULL, folder, { recursive: true });
  const first = run([folder]);
  assert.equal(first.status, 0, first.stderr);
  const page = join(folder, 'index.html');
  assert.deepEqual(JSON.parse(first.stdout), { path: page, changed: true, warnings: [] });
  assert.equal(readFileSync(page, 'utf8'), buildPage(FULL).html);
  const old = new Date('2000-01-01');
  utimesSync(page, old, old);
  assert.equal(JSON.parse(run([folder]).stdout).changed, false);
  assert.equal(statSync(page).mtimeMs, old.getTime());
  writeFileSync(join(folder, 'screens/cart/new.html'), drawing('New'));
  assert.equal(JSON.parse(run([folder]).stdout).changed, true);
});

test('exit codes: the default folder, warnings are 0; usage, no folder and a bad tokens.json are 2', () => {
  const project = temp();
  put(project, { 'docs/playbook/design/pages/p/README.md': '# P\n', 'docs/playbook/design/pages/p/a.html': drawing('a') });
  const ok = run([], project);
  assert.equal(ok.status, 0, ok.stderr);
  assert.equal(JSON.parse(ok.stdout).warnings.length, 1);
  assert.ok(existsSync(join(project, 'docs/playbook/design/index.html')));

  const file = join(project, 'docs/playbook/design/pages/p/a.html');
  for (const args of [['a', 'b'], ['--out'], [join(project, 'gone')], [file]]) {
    assert.equal(run(args, project).status, 2, JSON.stringify(args));
  }
  for (const json of ['{', '{"name": "no tokens"}']) {
    const folder = folderWith({ 'tokens.json': json });
    const bad = run([folder]);
    assert.equal(bad.status, 2, json);
    assert.match(bad.stderr, /tokens\.json/);
    assert.equal(existsSync(join(folder, 'index.html')), false);
  }
  const outside = folderWith({ 'keep.html': 'keep' });
  const linked = temp();
  symlinkSync(join(outside, 'keep.html'), join(linked, 'index.html'));
  assert.equal(run([linked]).status, 2);
  assert.equal(readFileSync(join(outside, 'keep.html'), 'utf8'), 'keep');
});
