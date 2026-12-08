import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const readJson = (path) => JSON.parse(readFileSync(resolve(root, path), 'utf8'));
const semver = /^\d+\.\d+\.\d+(-[0-9A-Za-z.-]+)?(\+[0-9A-Za-z.-]+)?$/;

const marketplace = readJson('.claude-plugin/marketplace.json');
const entry = marketplace.plugins.find((p) => p.name === 'playstyle');
const pluginPath = entry && resolve(root, entry.source, '.claude-plugin/plugin.json');

test('manifests parse and the plugin is named playstyle', () => {
  assert.ok(entry, 'marketplace lists a plugin named playstyle');
  assert.equal(readJson('plugins/playstyle/.claude-plugin/plugin.json').name, 'playstyle');
});

test('versions are equal and semver', () => {
  const versions = [
    readJson('plugins/playstyle/.claude-plugin/plugin.json').version,
    entry.version,
    readJson('package.json').version,
  ];
  for (const v of versions) assert.match(v, semver);
  assert.equal(new Set(versions).size, 1, `versions differ: ${versions.join(', ')}`);
});

test('marketplace source resolves to the directory holding plugin.json', () => {
  assert.ok(existsSync(pluginPath), `${pluginPath} exists`);
  assert.equal(
    pluginPath,
    resolve(root, 'plugins/playstyle/.claude-plugin/plugin.json'),
  );
});
