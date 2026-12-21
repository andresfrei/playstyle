// reflex/no-emoji-icons: an import of the project's own code is not an icon library.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { runStatic } from '../../plugins/playstyle/checker/static/run.js';

const RULE = 'reflex/no-emoji-icons';
const second = (source) => `${source} is a second icon library or set in this file: keep one.`;

function messages(...sources) {
  const dir = mkdtempSync(join(tmpdir(), 'local-icons-'));
  try {
    const file = join(dir, 'bar.tsx');
    writeFileSync(file, sources.map((s, i) => `import { Icon${i} } from '${s}';\n`).join(''));
    const { findings, summary } = runStatic({ paths: [file], tokens: [], rules: [RULE], cwd: dir });
    assert.deepEqual(summary.errors, []);
    return findings.map((f) => [f.line, f.message]);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

const OWN = [
  '.',
  '..',
  './profile-icons',
  '../../ui/button-icon',
  '@/components/icons',
  '~/ui/icon-button',
  '#icons/star',
  'src/ui/icon',
];

for (const own of OWN) {
  test(`${own} is not an icon library`, () => {
    assert.deepEqual(messages('lucide-react', own), []);
    assert.deepEqual(messages(own, 'lucide-react'), []);
  });
}

for (const source of ['~icons/mdi/home', '@tabler/icons-react', '@expo/vector-icons']) {
  test(`${source} is still counted as a library`, () => {
    const key = source === '@expo/vector-icons' ? `${source}:Icon1` : source;
    assert.deepEqual(messages('lucide-react', source), [[2, second(key)]]);
  });
}

test('a local icon import between two libraries: the second library is named', () => {
  assert.deepEqual(messages('lucide-react', '../../ui/button-icon', '@tabler/icons-react'), [
    [3, second('@tabler/icons-react')],
  ]);
});
