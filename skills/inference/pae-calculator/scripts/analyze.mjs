#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { evaluateOptions, SITE_OVERRIDE_GROUPS } from './lib/kv-evaluator.mjs';

const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));
const SKILL_ROOT = path.resolve(SCRIPT_DIR, '..');
const INDEX_PATH = path.join(SKILL_ROOT, 'catalog', 'index.json');
const DEFAULT_TEMPLATE = 'deepseek-v4-flash-0731';

const OVERRIDE_HELP = [
  ['硬件', SITE_OVERRIDE_GROUPS.hardware],
  ['并行', SITE_OVERRIDE_GROUPS.topology],
  ['显存/KV', SITE_OVERRIDE_GROUPS.memoryKv],
  ['负载', SITE_OVERRIDE_GROUPS.workload],
  ['投机', SITE_OVERRIDE_GROUPS.speculative],
].map(([label, keys]) => `    ${label}: ${keys.join(', ')}`).join('\n');

const HELP = `PAE KV 直接计算

用法:
  node scripts/analyze.mjs
  node scripts/analyze.mjs --model <模型名|模板 ID> [--overrides '<json>']
  node scripts/analyze.mjs --template <模板 ID> [--overrides '<json>']
  node scripts/analyze.mjs --preset <preset ID> [--overrides '<json>']
  node scripts/analyze.mjs --config <config.json> [--overrides '<json>']

说明:
  不指定模型时使用网站默认模型 DeepSeek-V4-Flash-0731。
  直接返回结构化 JSON，不生成 HTML，不读取或写回页面状态。
  --overrides 支持的键（完整语义和输出字段见 references/capabilities.md）:
${OVERRIDE_HELP}
  只给 tp 时会按默认卡数 num_npus 推导 dp（如 8 卡、tp=4 -> dp=2）；
  同时给 tp 与 dp 时按给定值校验；模型默认设备为 950DT，A2 传 device_type:"A2"。
  pp_layer_partition 可传整数数组或逗号分隔字符串；分段数须等于 PP，
  各段层数总和须等于模型主干层数，结果看 result.pool.pp_stages。
  npu_hbm_gb 覆盖单卡 HBM GiB；hbm_is_visible 控制是否按整卡可见 HBM 口径。
  chat_mode / thinking_mode 影响 chat template token 折算，实际长度看
  assumptions.input_len_effective。
  输入长度会按站点口径校准，实际采用值见 assumptions.input_len_effective。
  回答“最大并发”时引用 result.concurrency.effective（每卡可用 KV 看 gib.available_kv）。

示例:
  node scripts/analyze.mjs --model Qwen3.5-27B --overrides '{"num_npus":4,"tp":2,"pp":2,"pp_layer_partition":[32,32]}'
  node scripts/analyze.mjs --model DeepSeek-V4-Flash --overrides '{"device_type":"A2","npu_hbm_gb":64,"input_len":8192}'
`;

function parseArgs(argv) {
  const options = {};
  const valueKeys = new Set(['model', 'template', 'preset', 'config', 'overrides']);
  for (let index = 0; index < argv.length; index += 1) {
    const token = argv[index];
    if (token === '--help' || token === '-h') {
      options.help = true;
      continue;
    }
    if (token === '--list-templates') {
      options.listTemplates = true;
      continue;
    }
    if (!token.startsWith('--')) throw new Error(`未知参数: ${token}`);
    const key = token.slice(2);
    if (!valueKeys.has(key)) throw new Error(`未知参数: ${token}`);
    const value = argv[index + 1];
    if (value === undefined || value.startsWith('--')) throw new Error(`参数缺少值: ${token}`);
    options[key] = value;
    index += 1;
  }
  return options;
}

function readJson(filePath) {
  try {
    return JSON.parse(fs.readFileSync(filePath, 'utf8'));
  } catch (error) {
    throw new Error(`无法读取模板索引: ${error.message}`, { cause: error });
  }
}

function resolveTemplate(model) {
  const index = readJson(INDEX_PATH);
  const templates = Array.isArray(index.templates) ? index.templates : [];
  const needle = String(model || '').trim().toLowerCase();
  const exact = templates.find((item) =>
    String(item.id).toLowerCase() === needle || String(item.name).toLowerCase() === needle);
  if (exact) return exact.id;
  const partial = templates.filter((item) =>
    String(item.id).toLowerCase().includes(needle)
    || String(item.name).toLowerCase().includes(needle));
  if (partial.length === 1) return partial[0].id;
  if (partial.length > 1) {
    throw new Error(`模型 "${model}" 匹配多个模板: ${partial.slice(0, 8).map((item) => item.name).join(', ')}`);
  }
  throw new Error(`未找到模型模板 "${model}"，可运行 --list-templates 查看全部模型`);
}

function parseOverrides(raw) {
  if (raw === undefined) return undefined;
  try {
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      throw new Error('必须是 JSON 对象');
    }
    return raw;
  } catch (error) {
    throw new Error(`overrides 不是合法 JSON 对象: ${error.message}`);
  }
}

function buildOptions(cli) {
  const options = {};
  if (cli.template) options.template = cli.template;
  if (cli.model) options.template = resolveTemplate(cli.model);
  if (!options.template && !cli.preset && !cli.config) options.template = DEFAULT_TEMPLATE;
  if (cli.preset) options.preset = cli.preset;
  if (cli.config) options.config = cli.config;
  const overrides = parseOverrides(cli.overrides);
  if (overrides !== undefined) options.overrides = overrides;
  return options;
}

function run(cli) {
  if (cli.listTemplates) {
    const index = readJson(INDEX_PATH);
    process.stdout.write(`${JSON.stringify(index.templates || [], null, 2)}\n`);
    return;
  }
  const evaluated = evaluateOptions(buildOptions(cli));
  const initial = evaluated.bootstrap.initialResult;
  const payload = {
    ok: Boolean(initial && initial.ok !== false && !initial.error),
    template: evaluated.bootstrap.spec.template || null,
    model: evaluated.bootstrap.spec.modelName || evaluated.bootstrap.spec.config?.model || null,
    variant: evaluated.bootstrap.spec.variantKey || null,
    engine: {
      version: evaluated.api.version,
      hash: evaluated.hash,
    },
    overrides: evaluated.bootstrap.spec.overrides || {},
    weight_source: initial && initial.weight_source ? initial.weight_source : null,
    result: initial && initial.result ? initial.result : null,
  };
  if (!payload.ok) payload.error = (initial && initial.error) || 'KV 引擎计算失败';
  process.stdout.write(`${JSON.stringify(payload, null, 2)}\n`);
  if (!payload.ok) process.exitCode = 1;
}

try {
  const cli = parseArgs(process.argv.slice(2));
  if (cli.help) process.stdout.write(HELP);
  else run(cli);
} catch (error) {
  process.stdout.write(`${JSON.stringify({
    ok: false,
    error: error && error.message ? error.message : String(error),
  }, null, 2)}\n`);
  process.exitCode = 1;
}
