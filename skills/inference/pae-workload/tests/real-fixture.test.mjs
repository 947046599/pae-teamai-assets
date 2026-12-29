import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const TEST_DIR = path.dirname(fileURLToPath(import.meta.url));
const ANALYZE_PATH = path.resolve(TEST_DIR, '..', 'scripts', 'analyze.mjs');
const FIXTURE = process.env.PAE_PROFILING_ZIP;

test('streams a real profiling ZIP fixture when PAE_PROFILING_ZIP is provided', {
  skip: !FIXTURE,
}, () => {
  const completed = spawnSync(process.execPath, [
    ANALYZE_PATH,
    '--input', FIXTURE,
    '--action', 'overview',
  ], { encoding: 'utf8' });
  assert.equal(completed.status, 0, completed.stderr);
  const payload = JSON.parse(completed.stdout);
  assert.equal(payload.ok, true);
  assert.equal(payload.input.kind, 'zip');
  assert.ok(payload.input.ranks >= 1);
  assert.ok(payload.input.model);
});
