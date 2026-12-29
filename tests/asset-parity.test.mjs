import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const TEST_DIR = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(TEST_DIR, '..');
const INFERENCE_ROOT = path.join(ROOT, 'skills', 'inference');
const SKILL_ROOT = path.join(INFERENCE_ROOT, 'pae-html-workbench');
const ASSET_ROOT = path.join(SKILL_ROOT, 'assets');

function read(filePath) {
  return fs.readFileSync(filePath, 'utf8');
}

test('shared runtime snapshots are embedded byte-for-byte in the workbench', () => {
  const pairs = [
    ['pae-host/vendor/host-analyzer.js', 'host-base.html'],
    ['pae-workload/vendor/workload-engine.bundle.js', 'workload-base.html'],
    ['pae-html-workbench/assets/scheduler-parser.js', 'scheduler-base.html'],
  ];
  for (const [vendorRel, assetName] of pairs) {
    const vendor = read(path.join(INFERENCE_ROOT, vendorRel)).trim();
    const embedded = read(path.join(ASSET_ROOT, assetName));
    assert.ok(embedded.includes(vendor), `${vendorRel} is not embedded in ${assetName}`);
  }
});

test('KV CLI bundle and workbench asset contain the same engine capabilities', () => {
  const bundle = read(path.join(INFERENCE_ROOT, 'pae-calculator', 'vendor', 'kv-engine.bundle.js'));
  const workbench = read(path.join(ASSET_ROOT, 'kv-cache.html'));
  for (const marker of [
    '0.2.0',
    'resolvePartition',
    'evaluateFromConfig',
    'pp_stages',
    'checkpoint_weight_gb_per_npu',
  ]) {
    assert.ok(bundle.includes(marker), `KV bundle missing ${marker}`);
    assert.ok(workbench.includes(marker), `KV workbench missing ${marker}`);
  }
});

test('vendor snapshots remain pinned in manifest/vendor-lock.json', () => {
  const lockPath = path.join(ROOT, 'manifest', 'vendor-lock.json');
  const lock = JSON.parse(read(lockPath));
  for (const [relativePath, expected] of Object.entries(lock)) {
    const content = fs.readFileSync(path.join(ROOT, relativePath));
    const actual = crypto.createHash('sha256').update(content).digest('hex');
    assert.equal(actual, expected, `${relativePath} changed without updating vendor-lock.json`);
  }
});

test('workbench messages are source-checked and accept scheduler bundles', () => {
  const template = read(path.join(SKILL_ROOT, 'templates', 'workbench.html'));
  assert.match(template, /function postToFrame\(frame, message\)/);
  assert.match(template, /var frames = document\.querySelectorAll\('iframe'\)/);
  assert.match(template, /frames\[i\]\.contentWindow === event\.source/);
  for (const asset of ['kv-cache.html', 'host-base.html', 'scheduler-base.html']) {
    assert.match(read(path.join(ASSET_ROOT, asset)), /event\.source !== window\.parent/);
  }
  assert.match(read(path.join(ASSET_ROOT, 'scheduler-base.html')), /applyHostBundle: applyHostBundle/);
});
