import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { lstatSync, mkdtempSync, readFileSync, statSync, symlinkSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { planSync } from '../../plugins/playstyle/sync/plan.js';
import { planValues } from '../../plugins/playstyle/sync/values.js';
import { readTokens } from '../../plugins/playstyle/tokens/read.js';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const SCRIPT = join(root, 'plugins/playstyle/scripts/design-values.js');
const FIXTURES = join(root, 'tests/fixtures/sync/values');
const design = () => readFileSync(join(FIXTURES, 'design.md'), 'utf8');
const json = () => JSON.parse(readFileSync(join(FIXTURES, 'tokens.json'), 'utf8'));

const temp = () => mkdtempSync(join(tmpdir(), 'values-'));
const run = (...args) => spawnSync(process.execPath, [SCRIPT, ...args], { encoding: 'utf8' });
const files = (markdown, tokens, before) => {
  const dir = temp();
  const md = join(dir, 'design.md');
  const tk = join(dir, 'tokens.json');
  writeFileSync(md, markdown);
  writeFileSync(tk, JSON.stringify(tokens));
  const old = join(dir, 'before.json');
  if (before) writeFileSync(old, JSON.stringify(before));
  return { dir, md, tk, old };
};

const colors = (themes, tokens) => ({ color: { themes: themes.map((id) => ({ id })), tokens: tokens.map(([name, value]) => ({ name, value })) } });
const spacing = (...tokens) => ({ spacing: { tokens: tokens.map(([name, value]) => ({ name, value })) } });
const styles = (...groups) => ({ type: { families: { sans: '"Inter", sans-serif' }, groups: groups.map((s, i) => ({ name: `g${i}`, family: 'sans', styles: s })) } });
const table = (head, ...rows) => [head, head.map(() => '---'), ...rows].map((r) => `| ${r.join(' | ')} |`).join('\n');
const values = (...rows) => table(['Token', 'Value'], ...rows);
const pick = (items, ...keys) => items.map((item) => keys.map((k) => item[k]));

test('a design that already says the values: nothing is written', () => {
  const { text, report } = planValues(design(), json());
  assert.equal(text, design());
  assert.deepEqual(report.updated, []);
  assert.deepEqual(report.unread, []);
  assert.deepEqual(report.elsewhere, []);
  assert.deepEqual(pick(report.unknown, 'token', 'section'), [['border-1', 'Shape']]);
  assert.deepEqual(pick(report.notRead, 'token', 'section'), [['z-menu', 'Layers']]);
  assert.deepEqual(pick(report.empty, 'token', 'column'), []);
  assert.deepEqual(report.undocumented, []);
});

test('a value changed in each table: only those cells change, reasons and bytes are kept', () => {
  const next = json();
  next.color.tokens[1].value.light = '#0a5a2a';
  const [heading, body] = next.type.groups[0].styles;
  Object.assign(heading, { fontSize: 30, lineHeight: '36px', fontWeight: 600, letterSpacing: '-1px' });
  body.fontSize = '17px';
  next.spacing.tokens[0].value = '6px';
  next.radius.tokens[0].value = '10px';
  next.shadow.tokens[0].value = '0 2px 4px rgba(0, 0, 0, 0.3)';
  const { text, report } = planValues(design(), next);
  const expected = design()
    .replace('| 28px | 34px | 700 | -0.5px |', '| 30px | 36px | 600 | -1px |')
    .replace('| 1rem |', '| 17px |')
    .replace('| `#1f6b3a` |', '| `#0a5a2a` |')
    .replace('|   8px   |', '|   6px   |')
    .replace('| 12px |', '| 10px |')
    .replace('0 1px 3px rgba(0, 0, 0, 0.2)', '0 2px 4px rgba(0, 0, 0, 0.3)');
  assert.equal(text, expected);
  assert.equal(report.updated.length, 9);
  assert.deepEqual(report.updated.find((u) => u.token === 'primary'), {
    line: 15, section: 'Colours', token: 'primary', column: 'Light', from: '#1f6b3a', to: '#0a5a2a',
  });
  // The reasons still name the old values, and are listed.
  assert.ok(report.elsewhere.some((e) => e.token === 'primary' && e.line === 15 && e.now === '#0a5a2a'));
  assert.ok(report.elsewhere.some((e) => e.token === 'space-2' && e.value === '8px'));
  // {primary} still resolves to the colour the light cell does not repeat.
  assert.ok(!report.updated.some((u) => u.token === 'focus'));
  assert.deepEqual(planValues(text, next).report.updated, []);
});

test('CRLF, a BOM and a missing final newline stay as they are', () => {
  const source = `\uFEFF${values(['space-2', '8px'])}\r\n\r\nText 8px`;
  const { text } = planValues(source, spacing(['space-2', '6px']));
  assert.equal(text, source.replace('| 8px |', '| 6px |'));
});

test('tables in fences and comments are not written, and their lines count elsewhere', () => {
  const inner = values(['space-2', '8px']);
  const source = `\`\`\`\n${inner} space-2\n\`\`\`\n<!--\n${inner}\n-->\n\n${inner}\n`;
  const { text, report } = planValues(source, spacing(['space-2', '6px']));
  assert.equal(report.updated.length, 1);
  assert.equal(text, `${source.slice(0, source.lastIndexOf('8px'))}6px |\n`);
  assert.deepEqual(pick(report.elsewhere, 'line'), [[4], [9]]);
});

test('odd tables: no outer pipes, escaped pipes, short and long rows, alignment', () => {
  const source = 'Token|Use|Value\n:--|:-:|--:\nspace-2|a \\| b|8px|extra\nspace-4\n\n| Token | Value |\n|:--|--|\n| `space-2` |\n';
  const { text, report } = planValues(source, spacing(['space-2', '6px'], ['space-4', '16px']));
  assert.equal(text, source.replace('|8px|', '|6px|'));
  assert.deepEqual(pick(report.empty, 'line', 'token'), [[8, 'space-2']]);
});

test('a pipe splits a cell also inside backticks', () => {
  const source = '| Token | Use | Value |\n|--|--|--|\n| space-2 | `a|b` | 8px |\n';
  const { text, report } = planValues(source, spacing(['space-2', '6px']));
  assert.equal(text, source);
  // As GitHub renders it, the Value column holds the second half of the code span.
  assert.equal(report.unread[0].text, 'b`');
});

test('a value with a pipe is escaped, and one with a line break is listed', () => {
  const shadow = (value) => ({ spacing: { tokens: [] }, shadow: { tokens: [{ name: 's', value }] } });
  const piped = planValues(values(['s', '0 1px 2px #000']), shadow('var(a|b)'));
  assert.match(piped.text, /\| var\(a\\\|b\) \|/);
  assert.deepEqual(planValues(piped.text, shadow('var(a|b)')).report.unread, []);
  const broken = planValues(values(['s', '0 1px 2px #000']), shadow('0 1px\n2px #111'));
  assert.equal(broken.report.updated.length, 0);
  assert.equal(broken.report.unread.length, 1);
});

test('the same value written another way is not a change', () => {
  const pairs = [['white', '#ffffff'], ['#FFF', '#ffffff'], ['rgb(0, 0, 0)', '#000'], ['oklch(0.5  0.1 20)', 'oklch(0.5 0.1 20)']];
  for (const [cell, value] of pairs) {
    assert.deepEqual(planValues(values(['c', cell]), colors(['light'], [['c', value]])).report.updated, [], cell);
  }
  for (const [cell, value] of [['8', '8px'], ['1rem', 16], ['0.5em', '0.5em']]) {
    assert.deepEqual(planValues(values(['space-1', cell]), spacing(['space-1', value])).report.updated, [], cell);
  }
  assert.equal(planValues(values(['space-1', '0.5em']), spacing(['space-1', '8px'])).report.updated.length, 1);
});

test('line height: a bare number is a ratio; a weight as text is the same', () => {
  const head = ['Token', 'Line height', 'Weight'];
  const tokens = styles([{ name: 'base', lineHeight: '24px', fontWeight: '400' }]);
  const { report } = planValues(table(head, ['base', '24', '400']), tokens);
  assert.deepEqual(pick(report.updated, 'column', 'from', 'to'), [['Line height', '24', '24px']]);
});

test('a cell that is not plainly one value is listed only when it does not state it', () => {
  const tokens = spacing(['space-1', '8px'], ['space-2', '6px']);
  const { text, report } = planValues(values(['space-1', '8px on phones'], ['space-2', '8px / 10px']), tokens);
  assert.equal(report.updated.length, 0);
  assert.equal(text, values(['space-1', '8px on phones'], ['space-2', '8px / 10px']));
  assert.deepEqual(pick(report.unread, 'token', 'text', 'value'), [['space-2', '8px / 10px', '6px']]);
});

test('empty cells and rows not built yet are not written', () => {
  const head = ['Token', 'Value', 'Why'];
  const source = table(head, ['space-1', '-', 'x'], ['space-2', '8px', 'Not Built Yet']);
  const before = spacing(['space-1', '4px'], ['space-2', '8px']);
  const { text, report } = planValues(source, spacing(['space-1', '4px'], ['space-2', '6px']), before);
  assert.equal(text, source);
  assert.deepEqual(pick(report.empty, 'token', 'value'), [['space-1', '4px']]);
  assert.deepEqual(pick(report.pending, 'token', 'design', 'code'), [['space-2', '8px', '6px']]);
  assert.deepEqual(report.elsewhere, []);
});

test('aliases: equal or resolving alike is kept, a literal takes the resolved colour', () => {
  const tokens = colors(['light'], [['primary', '#111111'], ['twin', '#111111'], ['focus', '{primary}'], ['link', '{primary}'], ['other', '#222222']]);
  const source = values(['focus', '{twin}'], ['link', '#000000'], ['primary', '{other}'], ['twin', '{gone}']);
  const { report } = planValues(source, tokens);
  assert.deepEqual(pick(report.updated, 'token', 'to'), [['link', '#111111'], ['primary', '#111111']]);
  assert.deepEqual(pick(report.unread, 'token'), [['twin']]);
});

test('themes: by name, a plain string for every theme, a missing one is not known', () => {
  const tokens = colors(['light', 'dark'], [['a', '#111111'], ['b', { light: '#222222' }]]);
  const source = table(['Token', 'Light', 'Dark'], ['a', '#000000', '#000000'], ['b', '#222222', '#000000']);
  const { report } = planValues(source, tokens);
  assert.deepEqual(pick(report.updated, 'token', 'column', 'to'), [['a', 'Light', '#111111'], ['a', 'Dark', '#111111']]);
  assert.deepEqual(pick(report.unread, 'token', 'column', 'value'), [['b', 'Dark', null]]);
  for (const cell of ['#222222', '-', '']) {
    const quiet = planValues(table(['Token', 'Dark'], ['b', cell]), tokens).report;
    assert.deepEqual([quiet.updated, quiet.unread, quiet.empty], [[], [], []], cell);
  }
});

test('an alias through a missing theme is unresolved, and a Value column is not written from one theme', () => {
  const tokens = colors(['light', 'dark'], [['b', { light: '#222222' }], ['link', '{b}']]);
  const through = planValues(table(['Token', 'Dark'], ['link', '#000000']), tokens).report;
  assert.equal(through.updated.length, 0);
  assert.deepEqual(pick(through.unread, 'token', 'value'), [['link', '{b}']]);
  const value = planValues(values(['b', '#000000']), tokens).report;
  assert.equal(value.updated.length, 0);
  assert.deepEqual(pick(value.unread, 'token', 'value'), [['b', null]]);
  assert.deepEqual(planValues(values(['b', '#222']), tokens).report.unread, []);
});

test('--before: a theme that went missing gives now null', () => {
  const before = colors(['light', 'dark'], [['b', { light: '#222222', dark: '#333333' }]]);
  const after = colors(['light', 'dark'], [['b', { light: '#222222' }]]);
  const { report } = planValues('Was #333333.', after, before);
  assert.deepEqual(pick(report.elsewhere, 'value', 'now'), [['#333333', null]]);
});

test('a filled cell with nothing in the JSON to compare it with is listed', () => {
  const source = table(['Token', 'Size', 'Letter spacing', 'Line height'], ['base', '16px', '-0.5px', '24px']);
  const { report } = planValues(source, styles([{ name: 'base', fontSize: '16px' }]));
  assert.deepEqual(pick(report.unread, 'column', 'value'), [['Letter spacing', null], ['Line height', null]]);
  const dark = planValues(table(['Token', 'Light'], ['b', '#222222']), colors(['light', 'dark'], [['b', { dark: '#111111' }]]));
  assert.deepEqual(pick(dark.report.unread, 'column', 'value'), [['Light', null]]);
  const mixed = planValues(table(['Token', 'Size', 'Light'], ['base', '16px', '#000000']), styles([{ name: 'base', fontSize: '16px' }]));
  assert.deepEqual(pick(mixed.report.unread, 'column'), [['Light']]);
  const colour = planValues(table(['Token', 'Colour'], ['a', '#000000']), colors(['light', 'dark'], [['a', '#111111']]));
  assert.deepEqual(pick(colour.report.unread, 'column'), [['Colour']]);
});

test('Family: the key only as the whole cell, the name only as a whole item', () => {
  const families = { sans: '"Inter", sans-serif' };
  const tokens = { type: { families, groups: [{ name: 'g', family: 'sans', styles: ['a', 'b', 'c', 'd', 'e'].map((name) => ({ name })) }] } };
  const source = table(['Token', 'Family'], ['a', 'DM Sans'], ['b', 'Inter Tight'], ['c', 'font-sans'], ['d', "'inter', rounded"], ['e', 'the sans one']);
  const { report } = planValues(source, tokens);
  assert.deepEqual(pick(report.unread, 'token'), [['a'], ['b'], ['e']]);
});

test('Family of a style with no key: any family of the file, and none at all is listed', () => {
  const type = (families) => ({ type: { families, groups: [{ name: 'g', styles: [{ name: 'a' }, { name: 'b' }] }] } });
  const source = table(['Token', 'Family'], ['a', 'Barlow'], ['b', 'Georgia']);
  const two = planValues(source, type({ title: 'Barlow, sans-serif', text: 'system-ui' })).report;
  assert.deepEqual(pick(two.unread, 'token', 'value'), [['b', ['Barlow, sans-serif', 'system-ui']]]);
  assert.deepEqual(pick(planValues(source, type({})).report.unread, 'token', 'value'), [['a', null], ['b', null]]);
});

test('a row that names a family is compared with its stack', () => {
  const tokens = { type: { families: { sans: '"Inter", sans-serif' }, groups: [] } };
  const source = values(['font-sans', 'Inter'], ['sans', 'Inter, sans-serif'], ['font-sans', 'Inter, serif'], ['font-sans', 'Roboto']);
  const { report } = planValues(source, tokens);
  assert.deepEqual(pick(report.unread, 'line', 'value'), [[5, '"Inter", sans-serif'], [6, '"Inter", sans-serif']]);
  assert.deepEqual(report.unknown, []);
});

test('--before: the old first family of a changed stack is listed', () => {
  const type = (stack) => ({ type: { families: { sans: stack }, groups: [] } });
  const source = 'Titles in INTER.\nNot Interstate.\n';
  const changed = planValues(source, type('Roboto, sans-serif'), type('"Inter", sans-serif')).report;
  assert.deepEqual(pick(changed.elsewhere, 'line', 'value', 'now', 'token'), [[1, 'INTER', 'Roboto', 'sans']]);
  assert.deepEqual(planValues(source, type('Inter, serif'), type('"Inter", sans-serif')).report.elsewhere, []);
});

test('a cell with words is right only when every value in it is the wanted one', () => {
  const colour = colors(['light'], [['ink', '#0f6b2f']]);
  const wrong = planValues(values(['ink', '#17803a (sign green #0f6b2f for headers)']), colour).report;
  assert.equal(wrong.unread.length, 1);
  for (const cell of ['28px, 24px on phones', '24px-32px', '24px or 2rem', '24px (10vh on web)']) {
    assert.equal(planValues(values(['space-1', cell]), spacing(['space-1', '24px'])).report.unread.length, 1, cell);
  }
  assert.deepEqual(planValues(values(['space-1', '1rem (16px)']), spacing(['space-1', '16px'])).report.unread, []);
  assert.equal(planValues(values(['ink', 'rgb(0 0 0 / 1 ) or rgb(9 9 9)']), colors(['light'], [['ink', '#000']])).report.unread.length, 1);
  const shadow = { spacing: { tokens: [] }, shadow: { tokens: [{ name: 's', value: '0 1px 2px #000' }] } };
  assert.equal(planValues(values(['s', '0 1px 2px #000, 0 4px 8px #000 on hover']), shadow).report.unread.length, 1);
  assert.deepEqual(planValues(values(['s', '0 1px 2px #000 on cards']), shadow).report.unread, []);
});

test('--before: a token is named also as normalizeName reads it', () => {
  const source = `${values(['spacing.md', '8px'])}\nspacing.md: 8px keeps it tight`;
  const { report } = planValues(source, spacing(['spacing-md', '6px']), spacing(['spacing-md', '8px']));
  assert.deepEqual(pick(report.elsewhere, 'line', 'value'), [[4, '8px']]);
});

test('a Family that differs on a row not built yet is pending', () => {
  const source = table(['Token', 'Family', 'Why'], ['a', 'Georgia', 'not built yet']);
  const { report } = planValues(source, styles([{ name: 'a' }]));
  assert.deepEqual(pick(report.pending, 'column', 'design'), [['Family', 'Georgia']]);
  assert.deepEqual(report.unread, []);
});

test('a row not built yet whose token the code lacks is pending; one with no value or no mark is unknown', () => {
  const source = table(['Token', 'Value', 'Why'], ['warning', '#b35c00', 'not built yet'], ['later', '-', 'not built yet'], ['gone', '#ffffff', 'x']);
  const { text, report } = planValues(source, colors(['light'], [['ink', '#000000']]));
  assert.equal(text, source);
  assert.deepEqual(pick(report.pending, 'token', 'column', 'design', 'code'), [['warning', 'Value', '#b35c00', null]]);
  assert.deepEqual(pick(report.unknown, 'token'), [['later'], ['gone']]);
});

test('a replaced colour name is also found in hex', () => {
  const { report } = planValues(`${values(['ink', 'white'])}\nWhy: #ffffff reads well.`, colors(['light'], [['ink', '#000000']]));
  assert.deepEqual(pick(report.elsewhere, 'line', 'value'), [[4, '#ffffff']]);
});

test('a right cell stays masked when a longer value is written before it on its line', () => {
  const themes = ['light', 'dark'];
  const before = colors(themes, [['ink', '#000'], ['paper', '#fff']]);
  const after = colors(themes, [['ink', { light: 'rgb(10, 10, 10)', dark: '#fff' }], ['paper', '#eeeeee']]);
  const { report } = planValues(table(['Token', 'Light', 'Dark'], ['ink', '#000', '#fff']), after, before);
  assert.deepEqual(pick(report.updated, 'column'), [['Light']]);
  assert.deepEqual(report.elsewhere, []);
});

// Whatever a value cell of the fixture is changed to, its row ends up in some list.
test('no changed value cell of the fixture goes unlisted', () => {
  const others = { Family: 'Comic', Size: '99px', 'Line height': '99px', Weight: '900', 'Letter spacing': '99px', Light: '#abcdef', Dark: '#abcdef', Value: '99px' };
  const lines = design().split('\n');
  let head = [];
  let tried = 0;
  lines.forEach((line, index) => {
    const cells = line.split('|');
    const names = cells.map((c) => c.trim());
    if (names.includes('Token')) head = names;
    if (!line.includes('|') || names.includes('Token') || /^[\s|:-]+$/.test(line)) return;
    head.forEach((column, i) => {
      if (!(column in others)) return;
      const old = names[i];
      for (const next of [others[column], `${old} or ${others[column]}`]) {
        const changed = cells.with(i, ` ${next} `).join('|');
        const { report } = planValues(lines.with(index, changed).join('\n'), json());
        const { undocumented, elsewhere, ...byRow } = report;
        assert.ok(Object.values(byRow).flat().some((item) => item.line === index + 1), `line ${index + 1}, ${column}: ${next}`);
        tried += 1;
      }
    });
  });
  assert.equal(tried, 44);
});

test('a Value column with a colour that differs between themes, and a Dark column with no dark theme', () => {
  const two = planValues(values(['a', '#000000']), colors(['light', 'dark'], [['a', { light: '#111111', dark: '#222222' }]]));
  assert.equal(two.report.updated.length, 0);
  assert.equal(two.report.unread.length, 1);
  const one = planValues(table(['Token', 'Light', 'Dark'], ['a', '#111111', '#222222']), colors(['light'], [['a', '#111111']]));
  assert.deepEqual(pick(one.report.unread, 'column', 'text'), [['Dark', '#222222']]);
});

test('type rows match the short name of the reader, and columns tell a style from a colour', () => {
  const tokens = { ...styles([{ name: 'base', fontSize: '16px' }]), ...colors(['light'], [['base', '#111111']]) };
  const source = `${table(['Token', 'Size'], ['`--text-base`', '14px'])}\n\n${values(['base', '#000000'])}`;
  const { report } = planValues(source, tokens);
  assert.deepEqual(pick(report.updated, 'column', 'to'), [['Size', '16px'], ['Value', '#111111']]);
});

test('two groups with one name: written when equal, listed when not', () => {
  const source = table(['Token', 'Size', 'Weight'], ['base', '10px', '300']);
  const tokens = styles([{ name: 'base', fontSize: '16px', fontWeight: 400 }], [{ name: 'base', fontSize: '18px', fontWeight: 400 }]);
  const { report } = planValues(source, tokens);
  assert.deepEqual(pick(report.updated, 'column'), [['Weight']]);
  assert.deepEqual(pick(report.unread, 'column', 'value'), [['Size', ['16px', '18px']]]);
});

test('rows that claim one token: the exact name wins, and differing rows are listed', () => {
  const size = (...rows) => planValues(table(['Token', 'Size'], ...rows), styles([{ name: 'base', fontSize: '16px' }])).report;
  const exact = size(['base', '14px'], ['text-base', '12px']);
  assert.deepEqual(pick(exact.updated, 'token'), [['base']]);
  assert.deepEqual(pick(exact.unread, 'token'), [['text-base']]);
  const unsure = size(['base', '14px'], ['base', '18px']);
  assert.equal(unsure.updated.length, 0);
  assert.equal(unsure.unread.length, 2);
  const repeated = planValues(`${values(['space-1', '1px'])}\n\n${values(['space-1', '2px'])}`, spacing(['space-1', '4px']));
  assert.equal(repeated.report.updated.length, 2);
});

test('Family is never written, and listed when it names neither the key nor the first family', () => {
  const head = ['Token', 'Family'];
  const source = table(head, ['a', 'Inter, rounded'], ['b', 'sans'], ['c', 'Georgia']);
  const tokens = styles([{ name: 'a' }, { name: 'b' }, { name: 'c' }]);
  const { text, report } = planValues(source, tokens);
  assert.equal(text, source);
  assert.deepEqual(pick(report.unread, 'token', 'column'), [['c', 'Family']]);
});

test('undocumented tokens, and names matched through normalizeName', () => {
  const { report } = planValues(values(['spacing.md', '1px']), spacing(['spacing-md', '2px'], ['spacing-lg', '3px']));
  assert.equal(report.updated.length, 1);
  assert.deepEqual(report.undocumented, ['spacing-lg']);
});

test('--before: old values elsewhere, whole, colours always and lengths with their token', () => {
  const before = { ...colors(['light'], [['ink', '#fff']]), ...spacing(['space-2', '8px']) };
  const after = { ...colors(['light'], [['ink', '#000000']]), ...spacing(['space-2', '6px']) };
  const source = [
    'Paint it #FFF.',
    'Not #fffaaa.',
    '```',
    'gap: var(--space-2, 8px); color: #ffffff;',
    '```',
    'A gap of 8px alone.',
    'space-2 is 18px here.',
  ].join('\n');
  const { report } = planValues(source, after, before);
  assert.deepEqual(pick(report.elsewhere, 'line', 'value', 'token'), [
    [1, '#FFF', 'ink'],
    [4, '#ffffff', 'ink'],
    [4, '8px', 'space-2'],
  ]);
  assert.deepEqual(planValues(source, after).report.elsewhere, []);
});

test('CLI: writes, then leaves the file alone on a second run; --check writes nothing', () => {
  const next = json();
  next.spacing.tokens[0].value = '6px';
  const { md, tk } = files(design(), next);
  const checked = JSON.parse(run(md, tk, '--check').stdout);
  assert.equal(checked.changed, true);
  assert.equal(readFileSync(md, 'utf8'), design());
  const first = run(md, tk);
  assert.equal(first.status, 0, first.stderr);
  assert.deepEqual(JSON.parse(first.stdout), checked);
  assert.equal(checked.path, md);
  assert.equal(readFileSync(md, 'utf8'), design().replace('|   8px   |', '|   6px   |'));
  utimesSync(md, new Date(0), new Date(0));
  const second = JSON.parse(run(md, tk).stdout);
  assert.equal(second.changed, false);
  assert.deepEqual(second.updated, []);
  assert.equal(statSync(md).mtimeMs, 0);
});

test('CLI: a symbolic link is not written through', () => {
  const next = json();
  next.spacing.tokens[0].value = '6px';
  const { dir, md, tk } = files(design(), next);
  const link = join(dir, 'link.md');
  symlinkSync(md, link);
  const result = run(link, tk);
  assert.equal(result.status, 2);
  assert.match(result.stderr, /symbolic link/);
  assert.equal(readFileSync(md, 'utf8'), design());
  assert.ok(lstatSync(link).isSymbolicLink());
});

test('CLI: exit 2 for usage, unreadable files and a JSON that is not a tokens.json', () => {
  const { dir, md, tk } = files(design(), json());
  const bad = join(dir, 'bad.json');
  writeFileSync(bad, '{"a":1}');
  const latin = join(dir, 'latin.md');
  writeFileSync(latin, Buffer.from([0x61, 0xe9]));
  const cases = [[], [md], [md, tk, '--before'], [md, tk, '--nope'], [join(dir, 'no.md'), tk], [md, md], [md, bad], [md, tk, '--before', bad], [latin, tk]];
  for (const args of cases) assert.equal(run(...args).status, 2, args.join(' '));
  assert.equal(run(md, tk).status, 0);
});

test('end to end: a value changed in the CSS reaches design.md', () => {
  const dir = temp();
  const css = join(dir, 'app.css');
  const sheet = (ink, gap, size) =>
    `:root { --ink: ${ink}; --space-2: ${gap}; --text-base: ${size}; --leading-base: 24px; }\n`;
  const read = () => readTokens([css], { synced: '2026-01-01' }).tokens;
  writeFileSync(css, sheet('#111111', '8px', '16px'));
  const current = planSync(read(), undefined, { synced: '2026-01-01' }).tokens;
  writeFileSync(css, sheet('#222222', '6px', '17px'));
  const next = planSync(read(), current, { synced: '2026-01-02' }).tokens;
  const source = [
    table(['Token', 'Light', 'Why'], ['ink', '#111111', 'Was #111111']),
    values(['space-2', '8px']),
    table(['Token', 'Size', 'Line height'], ['text-base', '16px', '24px']),
  ].join('\n\n');
  const { md, tk, old } = files(source, next, current);
  const result = JSON.parse(run(md, tk, '--before', old).stdout);
  assert.deepEqual(pick(result.updated, 'token', 'to'), [['ink', '#222222'], ['space-2', '6px'], ['text-base', '17px']]);
  assert.equal(readFileSync(md, 'utf8'), source.replace('| #111111 |', '| #222222 |').replace('| 8px |', '| 6px |').replace('| 16px |', '| 17px |'));
  assert.deepEqual(pick(result.elsewhere, 'line', 'token'), [[3, 'ink']]);
});

test('end to end: the example of tokens.md writes a design with old values', () => {
  const reference = readFileSync(join(root, 'plugins/playstyle/skills/init/references/tokens.md'), 'utf8');
  const example = JSON.parse(/```json\n([\s\S]*?)```/.exec(reference)[1]);
  const old = design().replace('| white |', '| #fafafa |').replace('| 28px |', '| 26px |').replace('--space-4 | 16', '--space-4 | 14');
  const { md, tk } = files(old, example);
  const result = run(md, tk);
  assert.equal(result.status, 0, result.stderr);
  const report = JSON.parse(result.stdout);
  assert.deepEqual(pick(report.updated, 'token', 'to'), [['heading', '28px'], ['ground', '#ffffff']]);
  assert.deepEqual(pick(report.unknown, 'token'), [['--space-4'], ['border-1']]);
  assert.equal(readFileSync(md, 'utf8'), design().replace('| white |', '| #ffffff |').replace('--space-4 | 16', '--space-4 | 14'));
});
