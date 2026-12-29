#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function collectTests(directory) {
  const files = [];
  for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
    const fullPath = path.join(directory, entry.name);
    if (entry.isDirectory()) files.push(...collectTests(fullPath));
    else if (entry.name.endsWith('.test.mjs')) files.push(fullPath);
  }
  return files;
}

const tests = [
  ...collectTests(path.join(ROOT, 'skills', 'inference')),
  ...(fs.existsSync(path.join(ROOT, 'tests')) ? collectTests(path.join(ROOT, 'tests')) : []),
].sort();
const result = spawnSync(process.execPath, ['--test', ...tests], {
  cwd: ROOT,
  stdio: 'inherit',
});
process.exit(result.status ?? 1);
