import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { SITE_OVERRIDE_GROUPS } from '../scripts/lib/kv-evaluator.mjs';

const skillRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const analyzeScript = path.join(skillRoot, 'scripts', 'analyze.mjs');
const validateScript = path.join(skillRoot, 'scripts', 'validate-catalog.mjs');

function runAnalyze(args) {
  const output = execFileSync(process.execPath, [analyzeScript, ...args], {
    encoding: 'utf8',
  });
  return JSON.parse(output);
}

function runAnalyzeRaw(args) {
  const completed = spawnSync(process.execPath, [analyzeScript, ...args], {
    encoding: 'utf8',
  });
  return { status: completed.status, json: JSON.parse(completed.stdout) };
}

const overrideKeys = Object.values(SITE_OVERRIDE_GROUPS).flat();

test('help and reference document every supported override key', () => {
  const help = execFileSync(process.execPath, [analyzeScript, '--help'], {
    encoding: 'utf8',
  });
  const reference = fs.readFileSync(
    path.join(skillRoot, 'references', 'capabilities.md'),
    'utf8',
  );

  for (const key of overrideKeys) {
    assert.match(help, new RegExp(`\\b${key}\\b`), `help missing ${key}`);
    assert.match(reference, new RegExp(`\`${key}\``), `reference missing ${key}`);
  }
});

test('PP layer partition returns per-stage fields documented by the skill', () => {
  const payload = runAnalyze([
    '--model',
    'Qwen3.5-27B',
    '--overrides',
    JSON.stringify({
      num_npus: 4,
      tp: 2,
      pp: 2,
      pp_layer_partition: [32, 32],
    }),
  ]);

  assert.equal(payload.ok, true);
  assert.equal(payload.result.combo.label, 'DP1TP2PP2');
  assert.equal(payload.result.pool.pp_stages.length, 2);
  assert.deepEqual(
    payload.result.pool.pp_stages.map((stage) => stage.layers),
    [32, 32],
  );
  assert.deepEqual(
    payload.result.pool.pp_stages.map((stage) => stage.layer_range),
    [[0, 32], [32, 64]],
  );
  assert.ok(payload.result.concurrency.prefill.total > 0);
  assert.ok(payload.result.concurrency.decode.total > 0);
  for (const field of [
    'index',
    'layers',
    'layer_range',
    'weight_per_npu_gb',
    'available_kv_gb',
    'num_blocks',
    'max_concurrency_memory',
    'max_concurrency_vllm',
    'kv_cache_size',
  ]) {
    assert.ok(Object.hasOwn(payload.result.pool.pp_stages[0], field), field);
  }
  assert.ok(Number.isInteger(payload.result.pool.pp_binding_stage));
});

test('advanced hardware and workload overrides surface documented assumptions', () => {
  const payload = runAnalyze([
    '--model',
    'DeepSeek-V4-Flash',
    '--overrides',
    JSON.stringify({
      device_type: 'A2',
      npu_hbm_gb: 64,
      hbm_is_visible: true,
      aclgraph_count: 3,
      cann_gb: 2,
      chat_mode: 'chat',
      thinking_mode: 'off',
      input_len: 8192,
      output_len: 512,
      gpu_memory_utilization: 0.88,
      block_size: 128,
      kv_cache_dtype: 'auto',
      enable_dsa_cp: true,
      indexer_kv_dtype: 'auto',
      spec_type: 'mtp',
      num_speculative_tokens: 1,
      max_model_len: 32768,
      max_num_batched_tokens: 8192,
    }),
  ]);

  assert.equal(payload.ok, true);
  assert.equal(payload.result.assumptions.device_type, 'A2');
  assert.equal(payload.result.gib.npu_hbm, 64);
  assert.equal(payload.result.assumptions.input_len_effective, 8196);
  assert.equal(payload.result.assumptions.output_len, 512);
  assert.equal(payload.result.assumptions.max_model_len, 32768);
  assert.equal(payload.result.assumptions.gpu_memory_utilization, 0.88);
  assert.ok(Number.isFinite(payload.result.gib.npu_graph));
  assert.ok(Number.isFinite(payload.result.gib.non_torch));
});

test('unknown and invalid overrides fail instead of silently using defaults', () => {
  const unknown = runAnalyzeRaw([
    '--model', 'Qwen3.5-27B',
    '--overrides', '{"unknown_key":1}',
  ]);
  assert.equal(unknown.status, 1);
  assert.equal(unknown.json.ok, false);
  assert.match(unknown.json.error, /未知 overrides 键/);

  const badNumber = runAnalyzeRaw([
    '--model', 'Qwen3.5-27B',
    '--overrides', '{"gpu_memory_utilization":"not-a-number"}',
  ]);
  assert.equal(badNumber.status, 1);
  assert.equal(badNumber.json.ok, false);
  assert.match(badNumber.json.error, /必须是数值/);

  const badMode = runAnalyzeRaw([
    '--model', 'Qwen3.5-27B',
    '--overrides', '{"thinking_mode":"maybe"}',
  ]);
  assert.equal(badMode.status, 1);
  assert.equal(badMode.json.ok, false);
  assert.match(badMode.json.error, /thinking_mode/);

  const emptyDevice = runAnalyzeRaw([
    '--model', 'Qwen3.5-27B',
    '--overrides', '{"device_type":""}',
  ]);
  assert.equal(emptyDevice.status, 1);
  assert.equal(emptyDevice.json.ok, false);
  assert.match(emptyDevice.json.error, /非空字符串/);
});

test('catalog validator checks variants and engine version', () => {
  const output = execFileSync(process.execPath, [validateScript], {
    encoding: 'utf8',
  });
  assert.match(output, /validated templates=85 verified=85 needs_config=0/);
});

test('representative calculator outputs match golden values', () => {
  const baseline = runAnalyze([]);
  assert.equal(baseline.result.gib.available_kv, 41.0018);
  assert.equal(baseline.result.gib.weight_per_rank, 39.5986);
  assert.equal(baseline.result.concurrency.effective, 64);
  assert.equal(baseline.result.concurrency.memory, 3);
  assert.equal(baseline.result.concurrency.prefill.total, 305);
  assert.equal(baseline.result.concurrency.decode.total, 315);

  const pp = runAnalyze([
    '--model', 'Qwen3.5-27B',
    '--overrides', '{"num_npus":4,"tp":2,"pp":2,"pp_layer_partition":[32,32]}',
  ]);
  assert.equal(pp.result.gib.available_kv, 72.587);
  assert.equal(pp.result.gib.weight_per_rank, 8.4802);
  assert.equal(pp.result.concurrency.effective, 64);
  assert.equal(pp.result.concurrency.memory, 230);
  assert.equal(pp.result.concurrency.prefill.total, 241);
  assert.equal(pp.result.concurrency.decode.total, 230);

  const a2 = runAnalyze([
    '--model', 'DeepSeek-V4-Flash',
    '--overrides', '{"device_type":"A2","npu_hbm_gb":64,"input_len":8192,"output_len":512}',
  ]);
  assert.equal(a2.result.gib.available_kv, 12.9487);
  assert.equal(a2.result.gib.npu_hbm, 64);
  assert.equal(a2.result.concurrency.effective, 64);
  assert.equal(a2.result.concurrency.memory, 0);
  assert.equal(a2.result.assumptions.input_len_effective, 8275);
});
