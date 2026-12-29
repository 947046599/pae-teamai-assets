import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import vm from 'node:vm';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { isDeepStrictEqual } from 'node:util';
import { loadKvRuntime } from '../skills/inference/pae-calculator/scripts/kv-runtime.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const INFERENCE_ROOT = path.join(ROOT, 'skills', 'inference');
const TEMPLATE_ROOT = path.join(INFERENCE_ROOT, 'pae-calculator', 'catalog', 'templates');
const WEIGHT_ROOT = path.join(INFERENCE_ROOT, 'pae-calculator', 'catalog', 'weights');
const WORKBENCH_HTML = path.join(
  INFERENCE_ROOT,
  'pae-html-workbench',
  'assets',
  'kv-cache.html',
);

function loadWorkbenchKvc() {
  const html = fs.readFileSync(WORKBENCH_HTML, 'utf8');
  const scripts = [...html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)];
  const engine = scripts.find((match) => (
    !/\b(?:src|type)\s*=/i.test(match[1])
    && match[2].includes('KVC.evaluate = {')
  ));
  assert.ok(engine, 'kv-cache.html 未找到内嵌 KV 引擎脚本');

  const context = vm.createContext({ console, setTimeout, clearTimeout, URL });
  vm.runInContext(engine[2], context, {
    filename: 'kv-cache.html.inline-engine.js',
    timeout: 10_000,
  });
  assert.equal(typeof context.KVC?.evaluate?.evaluateFromConfig, 'function');
  return context.KVC;
}

const CLI_RUNTIME = loadKvRuntime();
const CLI_KVC = CLI_RUNTIME.kvc;
const WORKBENCH_KVC = loadWorkbenchKvc();

function readTemplate(id) {
  return JSON.parse(fs.readFileSync(path.join(TEMPLATE_ROOT, `${id}.json`), 'utf8'));
}

function readWeightProfile(id) {
  return JSON.parse(zlib.gunzipSync(
    fs.readFileSync(path.join(WEIGHT_ROOT, `${id}.json.gz`)),
  ).toString('utf8'));
}

function checkpointWeightPerRank(input, profile, kvc) {
  const config = kvc.util.innerConfig(input.model_config || {});
  const serving = input.serving || {};
  const rows = kvc.checkpoint.rowsFromTensors(profile.groups, {
    tp: Math.max(1, Math.trunc(Number(serving.tp) || 1)),
    ep: Math.max(1, Math.trunc(Number(serving.ep) || Number(serving.tp) || 1)),
    isMoe: kvc.util.isMoeConfig(config),
    mainLayers: Math.trunc(Number(config.num_hidden_layers) || 0),
    enableMtp: Number(serving.num_speculative_tokens) > 0,
    modelType: String(config.model_type || ''),
    dsaCp: input.enable_dsa_cp !== false,
    useSequenceParallelMoe: Boolean(serving.use_sequence_parallel_moe),
  }).rows;
  const bytes = rows.reduce((sum, row) => sum + (Number(row.per_bytes) || 0), 0);
  assert.ok(bytes > 0, 'checkpoint 权重摘要未算出每卡权重');
  return bytes / 1024 ** 3;
}

function makeConfig(templateId, modify) {
  const template = readTemplate(templateId);
  const input = structuredClone(template.input);
  if (modify) modify(input);
  return input;
}

function makeInput(templateId, modify) {
  const input = makeConfig(templateId, modify);
  input.checkpoint_weight_gb_per_npu = checkpointWeightPerRank(
    input,
    readWeightProfile(templateId),
    WORKBENCH_KVC,
  );
  return input;
}

function keyNumbers(result) {
  const combo = result.combinations?.[0];
  assert.ok(combo, '引擎未返回 combinations[0]');
  const sweep = combo.effective_concurrency?.sweep?.[0] || {};
  return {
    combo: {
      dp: combo.dp,
      tp: combo.tp,
      ep: combo.ep,
      pp: combo.pp ?? combo.pipeline_parallel_size ?? 1,
      label: combo.label,
    },
    memory: {
      weight_per_npu_gb: combo.weight_per_npu_gb,
      budget_per_npu_gb: combo.budget_per_npu_gb,
      available_kv_gb: combo.available_kv_gb,
    },
    pool: {
      kv_bytes_per_token: combo.kv_bytes_per_token,
      block_size: combo.block_size,
      bytes_per_block: combo.bytes_per_block,
      num_blocks: combo.num_blocks,
      num_blocks_per_request: combo.num_blocks_per_request,
      typical_num_blocks_per_request: combo.typical_num_blocks_per_request,
      nbpr_vllm: combo.nbpr_vllm,
      kv_cache_size: combo.kv_cache_size,
    },
    concurrency: {
      effective: sweep.effective_concurrency,
      steady_end: sweep.steady_end_concurrency,
      admission_wave1: sweep.admission_wave1_concurrency,
      max_memory: combo.max_concurrency_memory,
      max_typical: combo.max_concurrency_typical,
      max_vllm: combo.max_concurrency_vllm,
    },
    pp_stages: Array.isArray(combo.pp_stages)
      ? Array.from(combo.pp_stages, (stage) => ({
        index: stage.index,
        layers: stage.layers,
            layer_range: Array.from(stage.layer_range || []),
        weight_per_npu_gb: stage.weight_per_npu_gb,
        available_kv_gb: stage.available_kv_gb,
        num_blocks: stage.num_blocks,
        kv_cache_size: stage.kv_cache_size,
        effective_concurrency: stage.max_concurrency_memory,
      }))
      : null,
  };
}

function evaluatePair(input) {
  const cliRaw = CLI_KVC.evaluate.evaluateFromConfig(structuredClone(input), {});
  const workbenchRaw = WORKBENCH_KVC.evaluate.evaluateFromConfig(structuredClone(input), {});
  return {
    cli: keyNumbers(cliRaw),
    workbench: keyNumbers(workbenchRaw),
    workbenchRaw,
  };
}

function publicKeyNumbersFromWorkbench(result) {
  const combo = result.combinations[0];
  const sweep = combo.effective_concurrency?.sweep?.[0] || {};
  return {
    combo: {
      dp: combo.dp,
      tp: combo.tp,
      ep: combo.ep,
      label: combo.label,
    },
    memory: {
      weight_per_npu_gb: combo.weight_per_npu_gb,
      budget_per_npu_gb: combo.budget_per_npu_gb,
      available_kv_gb: combo.available_kv_gb,
    },
    pool: {
      tokens: combo.kv_cache_size,
      num_blocks: combo.num_blocks,
      block_size: combo.block_size,
      bytes_per_block: combo.bytes_per_block,
      kv_bytes_per_token: combo.bytes_per_block / combo.block_size,
    },
    concurrency: {
      effective: sweep.effective_concurrency,
      steady_end: sweep.steady_end_concurrency,
      admission_wave1: sweep.admission_wave1_concurrency,
      memory: combo.max_concurrency_memory,
      typical: combo.max_concurrency_typical,
      vllm: combo.max_concurrency_vllm,
    },
    pp_stages: Array.isArray(combo.pp_stages)
      ? Array.from(combo.pp_stages, (stage) => ({
        index: stage.index,
        layers: stage.layers,
        layer_range: Array.from(stage.layer_range || []),
        weight_per_npu_gb: stage.weight_per_npu_gb,
        available_kv_gb: stage.available_kv_gb,
        num_blocks: stage.num_blocks,
        kv_cache_size: stage.kv_cache_size,
        max_concurrency_memory: stage.max_concurrency_memory,
      }))
      : null,
  };
}

function publicKeyNumbersFromCli(evaluation) {
  assert.equal(evaluation.ok, true, evaluation.error || 'CLI PAEKV 计算失败');
  const result = evaluation.result;
  return {
    combo: {
      dp: result.combo.dp,
      tp: result.combo.tp,
      ep: result.combo.ep,
      label: result.combo.label,
    },
    memory: {
      weight_per_npu_gb: result.gib.weight_per_rank,
      budget_per_npu_gb: result.gib.budget_per_rank,
      available_kv_gb: result.gib.available_kv,
    },
    pool: {
      tokens: result.pool.tokens,
      num_blocks: result.pool.num_blocks,
      block_size: result.pool.block_size,
      bytes_per_block: result.pool.bytes_per_block,
      kv_bytes_per_token: result.pool.kv_bytes_per_token,
    },
    concurrency: {
      effective: result.concurrency.effective,
      steady_end: result.concurrency.steady_end,
      admission_wave1: result.concurrency.admission_wave1,
      memory: result.concurrency.memory,
      typical: result.concurrency.typical,
      vllm: result.concurrency.vllm,
    },
    pp_stages: Array.isArray(result.pool.pp_stages)
      ? Array.from(result.pool.pp_stages, (stage) => ({
        index: stage.index,
        layers: stage.layers,
        layer_range: Array.from(stage.layer_range || []),
        weight_per_npu_gb: stage.weight_per_npu_gb,
        available_kv_gb: stage.available_kv_gb,
        num_blocks: stage.num_blocks,
        kv_cache_size: stage.kv_cache_size,
        max_concurrency_memory: stage.max_concurrency_memory,
      }))
      : null,
  };
}

const scenarios = [
  {
    name: '默认 DeepSeek-V4-Flash DSPARK',
    templateId: 'deepseek-v4-flash-0731',
  },
  {
    name: 'PP 层分配',
    templateId: 'qwen3-5-27b',
    modify: (input) => {
      input.num_npus = 4;
      input.serving.tp = 2;
      input.serving.dp = 1;
      input.serving.ep = 2;
      input.serving.pipeline_parallel_size = 2;
      input.serving.pp_layer_partition = [32, 32];
    },
  },
  {
    name: 'A2 显存口径',
    templateId: 'deepseek-v4-flash',
    modify: (input) => {
      input.device_type = 'A2';
      input.npu_hbm_override_gb = 64;
      input.input_len = 8192;
      input.output_len = 512;
    },
  },
  {
    name: '量化 W8A8',
    templateId: 'deepseek-v3',
  },
  {
    name: '量化 W4A8',
    templateId: 'deepseek-v3-0324',
  },
  {
    name: '量化 FP8',
    templateId: 'deepseek-r1',
  },
  {
    name: '关闭投机解码',
    templateId: 'deepseek-v4-flash-0731',
    modify: (input) => {
      input.spec_method = null;
      input.serving.num_speculative_tokens = 0;
    },
  },
];

for (const scenario of scenarios) {
  test(`CLI 与工作台 KV 引擎算法一致：${scenario.name}`, () => {
    const actual = evaluatePair(makeInput(scenario.templateId, scenario.modify));
    assert.deepEqual(
      actual.cli,
      actual.workbench,
      `${scenario.name} 的 CLI 结果偏离权威工作台引擎`,
    );
    const cliPublic = CLI_RUNTIME.api.evaluate({
      config: makeConfig(scenario.templateId, scenario.modify),
      weightProfile: readWeightProfile(scenario.templateId),
    });
    assert.deepEqual(
      publicKeyNumbersFromCli(cliPublic),
      publicKeyNumbersFromWorkbench(actual.workbenchRaw),
      `${scenario.name} 的 CLI Skill 结果偏离权威工作台引擎`,
    );
  });
}

test('投机解码开关确实改变 KV 资源结果', () => {
  const on = evaluatePair(makeInput('deepseek-v4-flash-0731'));
  const off = evaluatePair(makeInput('deepseek-v4-flash-0731', (input) => {
    input.spec_method = null;
    input.serving.num_speculative_tokens = 0;
  }));
  assert.notEqual(
    on.workbench.memory.available_kv_gb,
    off.workbench.memory.available_kv_gb,
  );
  assert.notEqual(
    on.workbench.pool.kv_bytes_per_token,
    off.workbench.pool.kv_bytes_per_token,
  );
});

test('全部 catalog 模板与工作台 KV 引擎一致', () => {
  const templateIds = fs.readdirSync(TEMPLATE_ROOT)
    .filter((name) => name.endsWith('.json'))
    .map((name) => name.slice(0, -'.json'.length))
    .sort();
  const failures = [];

  for (const templateId of templateIds) {
    try {
      const input = makeInput(templateId);
      const pair = evaluatePair(input);
      if (!isDeepStrictEqual(pair.cli, pair.workbench)) {
        failures.push({
          templateId,
          scope: 'evaluateFromConfig',
          cli: pair.cli,
          workbench: pair.workbench,
        });
      }
      const cliPublic = CLI_RUNTIME.api.evaluate({
        config: makeConfig(templateId),
        weightProfile: readWeightProfile(templateId),
      });
      const cliNumbers = publicKeyNumbersFromCli(cliPublic);
      const workbenchNumbers = publicKeyNumbersFromWorkbench(pair.workbenchRaw);
      if (!isDeepStrictEqual(cliNumbers, workbenchNumbers)) {
        failures.push({
          templateId,
          scope: 'PAEKV.evaluate',
          cli: cliNumbers,
          workbench: workbenchNumbers,
        });
      }
    } catch (error) {
      failures.push({
        templateId,
        scope: 'error',
        error: error?.message || String(error),
      });
    }
  }

  assert.deepEqual(failures, [], `发现 ${failures.length} 个模板与工作台不一致`);
});
