#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { loadKvRuntime } from './kv-runtime.mjs';

const SKILL_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CATALOG_ROOT = path.join(SKILL_ROOT, 'catalog');
const INDEX_FILE = path.join(CATALOG_ROOT, 'index.json');
const VARIANTS_FILE = path.join(CATALOG_ROOT, 'variants.json.gz');
const TEMPLATE_ROOT = path.join(CATALOG_ROOT, 'templates');
const WEIGHTS_ROOT = path.join(CATALOG_ROOT, 'weights');
const INDEX_KEYS = ['device', 'family', 'id', 'model', 'name', 'quant', 'status'];

function readJson(file, label) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (error) {
    throw new Error(`${label}读取失败: ${path.basename(file)}`, { cause: error });
  }
}

function readGzipJson(file, label) {
  try {
    return JSON.parse(zlib.gunzipSync(fs.readFileSync(file)).toString('utf8'));
  } catch (error) {
    throw new Error(`${label}读取失败: ${path.basename(file)}`, { cause: error });
  }
}

function maxPosition(config) {
  if (!config) return null;
  let inner = config;
  for (const nestedKey of ['text_config', 'llm_config', 'language_config']) {
    if (inner && typeof inner[nestedKey] === 'object' && inner[nestedKey] !== null) {
      inner = inner[nestedKey];
      break;
    }
  }
  const value = Number(inner && inner.max_position_embeddings);
  return Number.isFinite(value) && value > 0 ? Math.trunc(value) : null;
}

function validateIndex(index) {
  if (index.schemaVersion !== 1) throw new Error('index.schemaVersion 必须为 1');
  if (!Array.isArray(index.templates) || index.templates.length !== index.count) {
    throw new Error('index.templates 数量与 count 不一致');
  }
  const ids = new Set();
  for (const entry of index.templates) {
    const keys = Object.keys(entry).sort();
    if (JSON.stringify(keys) !== JSON.stringify(INDEX_KEYS)) {
      throw new Error(`索引条目字段不合法: ${entry.id || '(无 id)'}`);
    }
    if (ids.has(entry.id)) throw new Error(`模板 ID 重复: ${entry.id}`);
    ids.add(entry.id);
  }
}

function validateVariants() {
  const payload = readGzipJson(VARIANTS_FILE, '权重变体目录');
  if (payload.schemaVersion !== 1
      || !payload.variants
      || typeof payload.variants !== 'object'
      || Array.isArray(payload.variants)) {
    throw new Error('权重变体目录格式无效');
  }
  const count = Object.keys(payload.variants).length;
  if (payload.count !== count) {
    throw new Error(`权重变体 count=${payload.count} 与实际 ${count} 不一致`);
  }
}

function fixedDefaultsError(input) {
  if (input?.serving?.gpu_memory_utilization !== 0.9) return 'gpu_memory_utilization 默认值不是 0.9';
  if (input?.defaults?.npu_graph_count !== 5) return 'npu_graph_count 默认值不是 5';
  if (input?.defaults?.cann_gb !== 1) return 'cann_gb 默认值不是 1';
  if (input?.enable_prefix_caching !== true) return 'enable_prefix_caching 默认未开启';
  if (input?.kv_cache_memory_gb !== null) return 'kv_cache_memory_gb 默认值不是空白';
  if (Object.prototype.hasOwnProperty.call(input?.serving || {}, 'max_num_seqs')) {
    return 'serving 不应保留网站已移除的 max_num_seqs';
  }
  const expectedMax = maxPosition(input?.model_config);
  if (expectedMax !== null && input?.serving?.max_model_len !== expectedMax) {
    return 'max_model_len 未来自 model_config 的 max_position_embeddings';
  }
  return null;
}

function validateTemplate(entry, api) {
  const template = readJson(path.join(TEMPLATE_ROOT, `${entry.id}.json`), `模板 ${entry.id}`);
  const weightProfile = readGzipJson(
    path.join(WEIGHTS_ROOT, `${entry.id}.json.gz`),
    `权重摘要 ${entry.id}`,
  );
  if (template.schemaVersion !== 1) return { entry, error: 'schemaVersion 必须为 1' };
  for (const key of INDEX_KEYS) {
    if (template[key] !== entry[key]) return { entry, error: `索引字段不一致: ${key}` };
  }
  if (!template.input || typeof template.input !== 'object') {
    return { entry, error: '缺少 input 默认配置' };
  }
  if (weightProfile.schemaVersion !== 1
      || !Array.isArray(weightProfile.groups)
      || !weightProfile.groups.length
      || !(weightProfile.fullBytes > 0)) {
    return { entry, error: '权重摘要格式无效' };
  }
  if (weightProfile.source !== template.input.weight_repo) {
    return { entry, error: '权重摘要来源与模板默认仓库不一致' };
  }
  const defaultsError = fixedDefaultsError(template.input);
  if (defaultsError) return { entry, error: defaultsError };
  const evaluation = api.evaluate({ config: template.input, weightProfile });
  if (template.status === 'verified') {
    return {
      entry,
      error: evaluation.ok ? null : (evaluation.error || 'KV 引擎计算失败'),
    };
  }
  if (template.status === 'needs_config') {
    if (evaluation.ok) return { entry, error: 'needs_config 模板实际可以计算，状态未同步' };
    if (!template.error) return { entry, error: 'needs_config 模板缺少 error 说明' };
    return { entry, error: null };
  }
  return { entry, error: `未知 status: ${template.status}` };
}

function main() {
  const index = readJson(INDEX_FILE, '模板索引');
  validateIndex(index);
  const { api } = loadKvRuntime();
  if (index.engine && index.engine.version && api.version !== index.engine.version) {
    throw new Error(`引擎版本不一致: index=${index.engine.version}, runtime=${api.version}`);
  }
  validateVariants();
  const results = index.templates.map((entry) => validateTemplate(entry, api));
  const failures = results.filter((item) => item.error);
  const needsConfig = results.filter((item) => item.entry.status === 'needs_config').length;
  const verified = results.length - needsConfig;
  process.stdout.write(
    `validated templates=${results.length} verified=${verified} needs_config=${needsConfig}\n`,
  );
  for (const failure of failures) {
    process.stderr.write(`${failure.entry.id}: ${failure.error}\n`);
  }
  if (failures.length) process.exitCode = 1;
}

try {
  main();
} catch (error) {
  process.stderr.write(`pae-calculator: ${error.message || error}\n`);
  process.exitCode = 1;
}
