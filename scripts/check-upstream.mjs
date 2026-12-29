#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const lock = JSON.parse(
  fs.readFileSync(path.join(ROOT, 'manifest', 'upstream-lock.json'), 'utf8'),
);
const result = spawnSync('git', ['ls-remote', lock.repo, lock.ref], {
  encoding: 'utf8',
});
if (result.error || result.status !== 0) {
  process.stderr.write(
    `无法检查上游 ${lock.repo}: ${result.error?.message || result.stderr || result.stdout}\n`,
  );
  process.exit(2);
}
const upstream = String(result.stdout || '').trim().split(/\s+/)[0];
if (upstream === lock.commit) {
  process.stdout.write(`upstream unchanged: ${upstream}\n`);
} else {
  process.stderr.write(
    `upstream changed: locked=${lock.commit}, upstream=${upstream || 'unknown'}\n`,
  );
  process.exit(1);
}
