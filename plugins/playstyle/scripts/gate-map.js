// Reads and writes the JSON map of the kept "before" copies (see gate-before.js and gate-record.js).
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';

// path -> content (string) or null; {} when the file is missing or unreadable.
export function readJsonMap(file) {
  try {
    const map = JSON.parse(readFileSync(file, 'utf8'));
    if (map === null || typeof map !== 'object' || Array.isArray(map)) return {};
    return Object.fromEntries(Object.entries(map).filter(([, v]) => v === null || typeof v === 'string'));
  } catch {
    return {};
  }
}

export function writeJsonMap(file, map) {
  mkdirSync(dirname(file), { recursive: true });
  const temp = `${file}.${process.pid}.tmp`;
  writeFileSync(temp, `${JSON.stringify(map)}\n`);
  renameSync(temp, file);
}
