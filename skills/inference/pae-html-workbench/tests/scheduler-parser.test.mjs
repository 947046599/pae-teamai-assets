import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const skillRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const parser = require(path.join(skillRoot, 'assets', 'scheduler-parser.js'));

test('parseServiceLog extracts PP partition and enforce_eager from log lines', () => {
  const result = parser.parseServiceLog([
    'VLLM_PP_LAYER_PARTITION=30,48',
    'enforce_eager=True',
  ].join('\n'));

  assert.deepEqual(result.found.pp_layer_partition, [30, 48]);
  assert.equal(result.found.enforceEager, true);
});

test('parseServiceLog extracts PP partition and enforce_eager from non-default args', () => {
  const result = parser.parseServiceLog(
    "non-default args: {'pp_layer_partition': [31, 47], 'enforce_eager': False}",
  );

  assert.deepEqual(result.found.pp_layer_partition, [31, 47]);
  assert.equal(result.found.enforceEager, false);
});

test('generated workbench embeds updated scheduler parser in both payloads', () => {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pae-workbench-test-'));
  const outputPath = path.join(tempDir, 'workbench.html');
  try {
    execFileSync(process.execPath, [
      path.join(skillRoot, 'scripts', 'generate.mjs'),
      '--out',
      outputPath,
    ], { stdio: 'pipe' });

    const html = fs.readFileSync(outputPath, 'utf8');
    assert.match(html, /VLLM_PP_LAYER_PARTITION/);
    assert.match(html, /found\.enforceEager/);

    const assetMatch = html.match(
      /var ASSETS_B64 = \{[\s\S]*?scheduler:\s*'([A-Za-z0-9+/=]+)'/,
    );
    assert.ok(assetMatch, 'generated workbench should contain scheduler base64 asset');
    const schedulerHtml = Buffer.from(assetMatch[1], 'base64').toString('utf8');
    assert.match(schedulerHtml, /VLLM_PP_LAYER_PARTITION/);
    assert.match(schedulerHtml, /found\.enforceEager/);
  } finally {
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
});
