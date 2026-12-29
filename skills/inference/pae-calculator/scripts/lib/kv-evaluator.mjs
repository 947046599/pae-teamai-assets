import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { loadKvRuntime } from '../kv-runtime.mjs';

const SKILL_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const CATALOG_INDEX_PATH = path.join(SKILL_ROOT, 'catalog', 'index.json');
const CATALOG_VARIANTS_PATH = path.join(SKILL_ROOT, 'catalog', 'variants.json.gz');
const CATALOG_TEMPLATE_ROOT = path.join(SKILL_ROOT, 'catalog', 'templates');
const CATALOG_WEIGHTS_ROOT = path.join(SKILL_ROOT, 'catalog', 'weights');
const DEFAULT_INTERACTIVE_TEMPLATE = 'deepseek-v4-flash-0731';
const SITE_TITLE = 'PAE KV Cache 容量计算';

export const SITE_OVERRIDE_GROUPS = Object.freeze({
  hardware: Object.freeze([
    'device_type',
    'npu_hbm_gb',
    'hbm_is_visible',
    'aclgraph_count',
    'cann_gb',
  ]),
  topology: Object.freeze([
    'num_npus',
    'tp',
    'dp',
    'ep',
    'pp',
    'pipeline_parallel_size',
    'pp_layer_partition',
  ]),
  memoryKv: Object.freeze([
    'gpu_memory_utilization',
    'kv_cache_memory_gb',
    'kv_cache_dtype',
    'indexer_kv_dtype',
    'block_size',
    'enable_dsa_cp',
  ]),
  workload: Object.freeze([
    'input_len',
    'output_len',
    'max_model_len',
    'max_num_batched_tokens',
    'chat_mode',
    'thinking_mode',
  ]),
  speculative: Object.freeze([
    'spec_type',
    'num_speculative_tokens',
  ]),
});

const SITE_OVERRIDE_KEYS = new Set(Object.values(SITE_OVERRIDE_GROUPS).flat());
const STRING_OVERRIDE_KEYS = new Set([
  'device_type', 'kv_cache_dtype', 'indexer_kv_dtype',
  'chat_mode', 'thinking_mode', 'spec_type',
]);
const BOOLEAN_OVERRIDE_KEYS = new Set(['hbm_is_visible', 'enable_dsa_cp']);

const DEFAULT_CONTROLS = [
  'device_type',
  'num_npus',
  'tp',
  'dp',
  'pp',
  'ep',
  'input_len',
  'output_len',
  'max_model_len',
  'max_num_seqs',
  'max_num_batched_tokens',
  'gpu_memory_utilization',
  'num_speculative_tokens',
  'enable_dsa_cp',
  'kv_cache_dtype',
  'block_size',
  'checkpoint_weight_gb_per_npu',
];

const DEFAULT_CARDS = [
  'available_kv',
  'budget_per_rank',
  'weight_per_rank',
  'peak_activation',
  'effective_concurrency',
  'memory_concurrency',
  'kv_pool_tokens',
  'max_model_len',
];

function parseArgs(argv) {
  const options = { out: 'kv-cache.html' };
  for (let index = 0; index < argv.length; index += 1) {
    const token = argv[index];
    if (token === '--help' || token === '-h') {
      options.help = true;
      continue;
    }
    if (token === '--list-presets') {
      options.listPresets = true;
      continue;
    }
    if (token === '--list-templates') {
      options.listTemplates = true;
      continue;
    }
    if (token === '--interactive') {
      options.interactive = true;
      continue;
    }
    if (!token.startsWith('--')) throw new Error(`未知参数: ${token}`);
    const key = token.slice(2);
    const value = argv[index + 1];
    if (value === undefined || value.startsWith('--')) throw new Error(`参数缺少值: ${token}`);
    options[key] = value;
    index += 1;
  }
  return options;
}

function readJsonFile(filePath, label) {
  let text;
  try {
    text = fs.readFileSync(path.resolve(filePath), 'utf8');
  } catch (error) {
    throw new Error(`无法读取${label}: ${filePath}`, { cause: error });
  }
  try {
    return JSON.parse(text);
  } catch (error) {
    throw new Error(`${label}不是合法 JSON: ${filePath}`, { cause: error });
  }
}

function readGzipJsonFile(filePath, label) {
  let payload;
  try {
    payload = zlib.gunzipSync(fs.readFileSync(filePath)).toString('utf8');
  } catch (error) {
    throw new Error(`无法读取${label}: ${filePath}`, { cause: error });
  }
  try {
    return JSON.parse(payload);
  } catch (error) {
    throw new Error(`${label}不是合法 JSON: ${filePath}`, { cause: error });
  }
}

function parseInlineJson(value, label) {
  if (value === undefined) return undefined;
  try {
    const parsed = JSON.parse(value);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      throw new Error('必须是 JSON 对象');
    }
    return parsed;
  } catch (error) {
    throw new Error(`${label}不是合法 JSON 对象: ${error.message}`, { cause: error });
  }
}

function validateSize(value, label) {
  if (value === null || value === '') return;
  if (!Array.isArray(value) && typeof value !== 'string') {
    throw new Error(`overrides.${label} 必须是整数数组或逗号分隔字符串`);
  }
  const parts = Array.isArray(value) ? value : value.split(',');
  if (!parts.length || parts.some((item) => !/^[1-9]\d*$/.test(String(item).trim()))) {
    throw new Error(`overrides.${label} 必须全部是正整数`);
  }
}

function validateOverrides(overrides) {
  if (overrides === undefined || overrides === null) return;
  if (typeof overrides !== 'object' || Array.isArray(overrides)) {
    throw new Error('overrides 必须是 JSON 对象');
  }
  for (const [key, value] of Object.entries(overrides)) {
    if (!SITE_OVERRIDE_KEYS.has(key)) throw new Error(`未知 overrides 键: ${key}`);
    if (key === 'pp_layer_partition') {
      validateSize(value, key);
      continue;
    }
    if (STRING_OVERRIDE_KEYS.has(key)) {
      if (typeof value !== 'string' || !value.trim()) {
        throw new Error(`overrides.${key} 必须是非空字符串`);
      }
      if (key === 'thinking_mode' && !['on', 'off'].includes(value)) {
        throw new Error('overrides.thinking_mode 只能是 on 或 off');
      }
      if (key === 'spec_type' && !['none', 'mtp', 'dspark'].includes(value)) {
        throw new Error('overrides.spec_type 只能是 none、mtp 或 dspark');
      }
      continue;
    }
    if (BOOLEAN_OVERRIDE_KEYS.has(key)) {
      const text = typeof value === 'string' ? value.trim().toLowerCase() : value;
      if (!(typeof text === 'boolean' || text === 0 || text === 1
          || ['0', '1', 'true', 'false', 'on', 'off', 'yes', 'no'].includes(text))) {
        throw new Error(`overrides.${key} 必须是布尔值或 0/1`);
      }
      continue;
    }
    if (value === null || value === '') continue;
    const number = typeof value === 'number'
      ? value
      : (typeof value === 'string' && value.trim() ? Number(value) : NaN);
    if (!Number.isFinite(number)) throw new Error(`overrides.${key} 必须是数值`);
  }
}

function stringList(value, fallback) {
  if (Array.isArray(value)) {
    const list = value.map((item) => String(item).trim()).filter(Boolean);
    return list.length ? list : fallback.slice();
  }
  if (typeof value === 'string' && value.trim()) {
    return value.split(',').map((item) => item.trim()).filter(Boolean);
  }
  return fallback.slice();
}

function escapeHtml(value) {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function scriptSafeJson(value) {
  return JSON.stringify(value)
    .replace(/</g, '\\u003c')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');
}

function scriptSafeBundle(value) {
  return value.replace(/<\/script/gi, '<\\/script');
}

function presetLabel(api, preset) {
  const found = api.listPresets().find((item) => item.id === preset);
  return found ? found.label : preset;
}

function readCatalogIndex() {
  return readJsonFile(CATALOG_INDEX_PATH, '模板索引');
}

function loadTemplate(id) {
  if (!/^[a-z0-9][a-z0-9._-]*$/.test(id)) throw new Error(`非法模板 ID: ${id}`);
  const filePath = path.join(CATALOG_TEMPLATE_ROOT, `${id}.json`);
  const template = readJsonFile(filePath, `模板 ${id}`);
  if (template.id !== id) throw new Error(`模板 ID 不匹配: ${id}`);
  if (template.status !== 'verified') {
    throw new Error(`模板 ${id} 当前状态为 ${template.status}: ${template.error || '不可计算'}`);
  }
  if (!template.input || typeof template.input !== 'object') {
    throw new Error(`模板 ${id} 缺少默认输入`);
  }
  const weightFile = path.join(CATALOG_WEIGHTS_ROOT, `${id}.json.gz`);
  const weightProfile = readGzipJsonFile(weightFile, `模板 ${id} 权重摘要`);
  if (!weightProfile || !Array.isArray(weightProfile.groups)) {
    throw new Error(`模板 ${id} 的权重摘要无效`);
  }
  template.weightProfile = weightProfile;
  return template;
}

function loadCatalogMetadata() {
  const index = readCatalogIndex();
  return (index.templates || [])
    .filter((entry) => entry.status === 'verified')
    .map((entry) => ({
      id: entry.id,
      name: entry.name,
      family: entry.family,
      model: entry.model,
      quant: entry.quant,
      device: entry.device,
    }));
}

function readOfflineVariants() {
  const payload = readGzipJsonFile(CATALOG_VARIANTS_PATH, '权重变体目录');
  if (!payload || !payload.variants || typeof payload.variants !== 'object') {
    throw new Error('权重变体目录格式无效');
  }
  return payload;
}

function hasOwn(value, key) {
  return Object.prototype.hasOwnProperty.call(value || {}, key);
}

function toFiniteNumber(value, fallback = null) {
  if (value === null || value === undefined || value === '') return fallback;
  const number = Number(value);
  return Number.isFinite(number) ? number : fallback;
}

function siteBoolean(value) {
  if (value === false || value === 0 || value === '0') return false;
  const text = String(value == null ? '' : value).trim().toLowerCase();
  return !['false', 'off', 'no', 'none', ''].includes(text);
}

function applySiteMemoryDefaults(kvc, input, overrides) {
  const inner = kvc.util.innerConfig(input.model_config || {});
  const serving = input.serving || {};
  const nExp = inner.n_routed_experts || inner.num_experts
    || inner.num_local_experts || inner.moe_num_experts || 0;
  const topk = inner.num_experts_per_tok || inner.moe_topk
    || inner.num_experts_per_token || inner.moe_top_k || 0;
  const isMoe = kvc.util.isMoeConfig(inner);
  const extra = kvc.memModel.extractActivationDims(input.model_config || inner, null);
  const epRaw = Number(serving.ep)
    || (Number(serving.dp) || 1) * (Number(serving.tp) || 1);
  const ep = isMoe ? epRaw : 1;
  const graphCount = hasOwn(overrides, 'aclgraph_count')
    ? toFiniteNumber(overrides.aclgraph_count, 5)
    : toFiniteNumber(input.defaults && input.defaults.npu_graph_count, 5);
  const cannGb = hasOwn(overrides, 'cann_gb')
    ? toFiniteNumber(overrides.cann_gb, 1)
    : toFiniteNumber(input.defaults && input.defaults.cann_gb, 1);
  const memory = kvc.memModel.compute({
    hidden: inner.hidden_size,
    topk,
    nExp,
    dp: toFiniteNumber(serving.dp, 1),
    tp: toFiniteNumber(serving.tp, 1),
    ep,
    isMoe,
    enableEp: isMoe && serving.enable_expert_parallel !== false,
    osGB: input.hbm_is_visible ? 0 : undefined,
    deviceType: input.device_type,
    mnbts: toFiniteNumber(serving.max_num_batched_tokens, 8192),
    graphCount,
    cannGB: cannGb,
    intermediateSize: extra.intermediateSize || 0,
    visionHidden: extra.visionHidden || 0,
    visionInter: extra.visionInter || 0,
    visionHeads: extra.visionHeads || 0,
    visionTokens: extra.visionTokens || 0,
  });
  input.defaults = Object.assign({}, input.defaults || {}, {
    npu_graph_gb: memory.aclgraph,
    npu_graph_count: graphCount,
    cann_gb: cannGb,
    os_reserved_gb: input.hbm_is_visible ? 0 : memory.os,
  });
}

function prepareSiteConfig(kvc, spec) {
  const input = JSON.parse(JSON.stringify(spec.config));
  const overrides = spec.overrides && typeof spec.overrides === 'object'
    ? spec.overrides
    : {};
  const serving = input.serving || (input.serving = {});
  const originalServing = (spec.config && spec.config.serving) || {};
  const inner = kvc.util.innerConfig(input.model_config || {});
  const modelType = String(inner.model_type || (input.model_config && input.model_config.model_type) || '');
  const chatMode = hasOwn(overrides, 'chat_mode') ? String(overrides.chat_mode) : 'chat';
  const thinkingMode = hasOwn(overrides, 'thinking_mode') ? String(overrides.thinking_mode) : 'on';
  const templateMode = chatMode === 'chat'
    ? (thinkingMode === 'on' ? 'chat-thinking' : 'chat-no-thinking')
    : 'none';
  const incrementValue = kvc.evaluate.chatTemplateTokens(templateMode, modelType);
  const increment = incrementValue === null ? 0 : incrementValue;
  const defaultIncrementValue = kvc.evaluate.chatTemplateTokens('chat-thinking', modelType);
  const defaultIncrement = defaultIncrementValue === null ? 0 : defaultIncrementValue;
  const rawInput = hasOwn(overrides, 'input_len')
    ? toFiniteNumber(overrides.input_len, 0)
    : toFiniteNumber(input.input_len, 0) - defaultIncrement;
  input.input_len = rawInput + increment;

  for (const key of ['tp', 'dp', 'max_model_len', 'max_num_batched_tokens', 'gpu_memory_utilization', 'block_size']) {
    if (!hasOwn(overrides, key) || overrides[key] === null || overrides[key] === '') continue;
    const value = toFiniteNumber(overrides[key], null);
    if (value !== null) serving[key] = value;
  }
  if (hasOwn(overrides, 'device_type')) input.device_type = String(overrides.device_type);
  if (hasOwn(overrides, 'num_npus')) {
    const numNpus = toFiniteNumber(overrides.num_npus, null);
    if (numNpus !== null) input.num_npus = numNpus;
  }
  const ppOverride = hasOwn(overrides, 'pp') ? overrides.pp : overrides.pipeline_parallel_size;
  const ppSize = toFiniteNumber(ppOverride, toFiniteNumber(serving.pipeline_parallel_size ?? serving.pp, 1));
  const previousPp = toFiniteNumber(originalServing.pipeline_parallel_size ?? originalServing.pp, 1);
  delete serving.pp;
  serving.pipeline_parallel_size = ppSize;
  if (hasOwn(overrides, 'pp_layer_partition')) {
    serving.pp_layer_partition = overrides.pp_layer_partition;
  } else if (ppSize !== previousPp) {
    delete serving.pp_layer_partition;
  }
  const topologyKeys = ['tp', 'dp', 'ep', 'pp', 'pipeline_parallel_size', 'pp_layer_partition', 'num_npus', 'device_type'];
  if (topologyKeys.some((key) => hasOwn(overrides, key))) {
    const dev = kvc.device;
    const dies = dev.diesPerCard(dev.normalizeDeviceFamily(input.device_type));
    const explicitDp = hasOwn(overrides, 'dp') && overrides.dp !== null && overrides.dp !== ''
      ? toFiniteNumber(overrides.dp, null)
      : null;
    const tp = toFiniteNumber(serving.tp, 1);
    const numNpus = toFiniteNumber(input.num_npus, null);
    if (!Number.isSafeInteger(tp) || tp < 1 || !Number.isSafeInteger(ppSize) || ppSize < 1) {
      throw new Error('TP、PP 须为正整数');
    }
    if (explicitDp != null) {
      if (!Number.isSafeInteger(explicitDp) || explicitDp < 1) throw new Error('DP 须为正整数');
      serving.dp = explicitDp;
      serving.tp = tp;
      serving.pipeline_parallel_size = ppSize;
      const cards = explicitDp * tp * ppSize / dies;
      if (Number.isFinite(cards)) input.num_npus = cards;
    } else {
      if (!Number.isSafeInteger(numNpus) || numNpus < 1) throw new Error('num_npus 须为正整数');
      const world = numNpus * dies;
      if (world % (tp * ppSize) !== 0) {
        throw new Error(`DP×TP×PP=${tp * ppSize} 与 world_size=${world} 不匹配`);
      }
      serving.dp = world / (tp * ppSize);
      serving.tp = tp;
      serving.pipeline_parallel_size = ppSize;
    }
  }
  if (!hasOwn(overrides, 'ep')
      && (hasOwn(overrides, 'tp') || hasOwn(overrides, 'dp'))
      && Number(originalServing.ep) === Math.max(1, (Number(originalServing.dp) || 1) * (Number(originalServing.tp) || 1))) {
    serving.ep = Math.max(1, (Number(serving.dp) || 1) * (Number(serving.tp) || 1));
  }
  if (hasOwn(overrides, 'ep')) {
    const epValue = toFiniteNumber(overrides.ep, null);
    if (epValue === 0) {
      serving.enable_expert_parallel = false;
      serving.ep = Math.max(1, toFiniteNumber(serving.tp, 1));
    } else if (epValue !== null) {
      serving.enable_expert_parallel = true;
      serving.ep = epValue;
    }
  }

  if (hasOwn(overrides, 'spec_type')) {
    const specType = String(overrides.spec_type);
    if (specType === 'none') {
      serving.num_speculative_tokens = 0;
      input.spec_method = null;
    } else {
      input.spec_method = specType === 'dspark' ? 'dspark' : 'mtp';
      if (!hasOwn(overrides, 'num_speculative_tokens')
          && !(Number(serving.num_speculative_tokens) > 0)) {
        serving.num_speculative_tokens = specType === 'dspark' ? 3 : 1;
      }
    }
  }
  if (String(overrides.spec_type || '') !== 'none' && hasOwn(overrides, 'num_speculative_tokens')) {
    const specTokens = toFiniteNumber(overrides.num_speculative_tokens, 0);
    serving.num_speculative_tokens = Math.max(0, Math.trunc(specTokens));
  }

  if (hasOwn(overrides, 'device_type')) {
    input.device_type = String(overrides.device_type);
    if (!hasOwn(overrides, 'npu_hbm_gb')) {
      const deviceKey = kvc.device.deviceHbmKey(input.device_type);
      const hbm = kvc.common.DEVICE_HBM_GB[deviceKey];
      if (Number.isFinite(Number(hbm))) input.npu_hbm_override_gb = Number(hbm);
      input.manual_hbm = false;
    }
  }
  if (hasOwn(overrides, 'npu_hbm_gb')) {
    const hbm = toFiniteNumber(overrides.npu_hbm_gb, null);
    if (hbm !== null) input.npu_hbm_override_gb = hbm;
    input.manual_hbm = true;
  }
  if (hasOwn(overrides, 'hbm_is_visible')) input.hbm_is_visible = siteBoolean(overrides.hbm_is_visible);
  if (hasOwn(overrides, 'output_len')) {
    input.output_len = toFiniteNumber(overrides.output_len, input.output_len);
  }
  if (hasOwn(overrides, 'kv_cache_memory_gb')) {
    input.kv_cache_memory_gb = overrides.kv_cache_memory_gb === '' || overrides.kv_cache_memory_gb == null
      ? null
      : toFiniteNumber(overrides.kv_cache_memory_gb, null);
  }
  if (hasOwn(overrides, 'kv_cache_dtype')) {
    const dtype = String(overrides.kv_cache_dtype);
    input.kv_cache_dtype = dtype === 'auto' ? null : dtype;
  }
  if (hasOwn(overrides, 'indexer_kv_dtype') && kvc.common.hasLightningIndexer(inner)) {
    input.indexer_kv_dtype = String(overrides.indexer_kv_dtype);
  }
  if (hasOwn(overrides, 'enable_dsa_cp')) {
    input.enable_dsa_cp = siteBoolean(overrides.enable_dsa_cp);
  }

  const memoryInputs = [
    'tp', 'dp', 'ep', 'device_type', 'max_num_batched_tokens',
    'aclgraph_count', 'cann_gb', 'hbm_is_visible',
  ];
  if (memoryInputs.some((key) => hasOwn(overrides, key))) {
    applySiteMemoryDefaults(kvc, input, overrides);
  }
  return input;
}

function resolveSpec(options) {
  const base = options.spec ? readJsonFile(options.spec, 'spec') : {};
  const spec = { ...base };
  const interactive = Boolean(options.interactive || spec.interactive);
  let template = null;
  if (options.preset) {
    spec.preset = options.preset;
    delete spec.config;
    delete spec.template;
  }
  if (options.config) {
    spec.config = readJsonFile(options.config, 'KV config');
    delete spec.preset;
    delete spec.template;
  }
  if (options.template) {
    template = loadTemplate(options.template);
    spec.template = template.id;
    spec.config = JSON.parse(JSON.stringify(template.input));
    spec.weightProfile = template.weightProfile;
    delete spec.preset;
  }
  if (!spec.config && !spec.preset && spec.template) {
    template = loadTemplate(spec.template);
    spec.config = JSON.parse(JSON.stringify(template.input));
    spec.weightProfile = template.weightProfile;
  }
  if (interactive && !spec.config && !spec.preset) {
    const templateId = spec.template || DEFAULT_INTERACTIVE_TEMPLATE;
    template = loadTemplate(templateId);
    spec.template = template.id;
    spec.config = JSON.parse(JSON.stringify(template.input));
    spec.weightProfile = template.weightProfile;
  }
  const inlineOverrides = parseInlineJson(options.overrides, 'overrides');
  if (inlineOverrides !== undefined) {
    spec.overrides = { ...(spec.overrides || {}), ...inlineOverrides };
  }
  validateOverrides(spec.overrides);
  if (options.title) spec.title = options.title;
  if (options.subtitle) spec.subtitle = options.subtitle;
  if (options.controls) spec.controls = options.controls;
  if (options.cards) spec.cards = options.cards;
  if (!spec.preset && !spec.config) {
    throw new Error('spec 必须提供 template、preset 或 config');
  }
  const aligned = Boolean(spec.template && !spec.preset);
  const catalog = aligned ? loadCatalogMetadata() : null;
  const offlineVariants = aligned ? readOfflineVariants() : null;
  if (interactive) spec.interactive = true;
  return { spec, template, catalog, offlineVariants, aligned };
}

function buildBootstrap(api, kvc, engineHash, spec, template, catalog, aligned) {
  const evaluation = aligned
    ? api.evaluate({
      config: prepareSiteConfig(kvc, spec),
      weightProfile: spec.weightProfile,
    })
    : api.evaluate({
      preset: spec.preset,
      config: spec.config,
      overrides: spec.overrides || {},
      weightProfile: spec.weightProfile,
    });
  if (!evaluation.ok) throw new Error(evaluation.error || 'KV 引擎计算失败');
  const initialResult = { ...evaluation };
  delete initialResult.chart;
  const presetText = template
    ? template.name
    : (spec.preset ? presetLabel(api, spec.preset) : spec.config.model || '自定义配置');
  const title = spec.title || (aligned ? SITE_TITLE : 'PAE KV Cache 计算器');
  const subtitle = spec.subtitle || presetText;
  return {
    spec: {
      interactive: Boolean(spec.interactive),
      template: spec.template || null,
      modelName: template ? template.name : null,
      variantKey: aligned && spec.config ? (spec.config.weight_repo || null) : null,
      preset: spec.preset || null,
      config: spec.config || null,
      weightProfile: spec.weightProfile || null,
      overrides: spec.overrides || {},
      controls: stringList(spec.controls, DEFAULT_CONTROLS),
      cards: stringList(spec.cards, DEFAULT_CARDS),
    },
    catalog: catalog || null,
    meta: {
      title,
      subtitle,
      engine: 'paekv',
      engineVersion: api.version,
      engineHash,
      generatedAt: new Date().toISOString(),
    },
    initialResult,
  };
}

export function evaluateOptions(options = {}) {
  const runtime = loadKvRuntime();
  const resolved = resolveSpec(options);
  const bootstrap = buildBootstrap(
    runtime.api,
    runtime.kvc,
    runtime.hash,
    resolved.spec,
    resolved.template,
    resolved.catalog,
    resolved.aligned,
  );
  return { ...runtime, ...resolved, bootstrap };
}

