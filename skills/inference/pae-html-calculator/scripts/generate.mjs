#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { loadKvRuntime } from './kv-runtime.mjs';

const SKILL_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const HTML_TEMPLATE_PATH = path.join(SKILL_ROOT, 'templates', 'kv-cache.html');
const LEGACY_HTML_TEMPLATE_PATH = path.join(SKILL_ROOT, 'templates', 'kv-cache-legacy.html');
const OFFLINE_APP_PATH = path.join(SKILL_ROOT, 'vendor', 'kv-offline-app.bundle.js');
const CATALOG_INDEX_PATH = path.join(SKILL_ROOT, 'catalog', 'index.json');
const CATALOG_VARIANTS_PATH = path.join(SKILL_ROOT, 'catalog', 'variants.json.gz');
const CATALOG_TEMPLATE_ROOT = path.join(SKILL_ROOT, 'catalog', 'templates');
const CATALOG_WEIGHTS_ROOT = path.join(SKILL_ROOT, 'catalog', 'weights');
const DEFAULT_INTERACTIVE_TEMPLATE = 'deepseek-v4-flash-0731';
const SITE_TITLE = 'KV Cache 容量计算器 · 昇腾 NPU';

const SITE_OVERRIDE_KEYS = new Set([
  'device_type',
  'npu_hbm_gb',
  'hbm_is_visible',
  'tp',
  'ep',
  'dp',
  'max_model_len',
  'max_num_batched_tokens',
  'gpu_memory_utilization',
  'block_size',
  'spec_type',
  'num_speculative_tokens',
  'kv_cache_dtype',
  'indexer_kv_dtype',
  'enable_dsa_cp',
  'input_len',
  'output_len',
  'chat_mode',
  'thinking_mode',
  'kv_cache_memory_gb',
  'aclgraph_count',
  'cann_gb',
]);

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

const HELP = `pae-html-calculator 0.2.0

用法:
  node generate.mjs --list-presets
  node generate.mjs --list-templates
  node generate.mjs --interactive [--template <id>] [--out kv-cache.html]
  node generate.mjs --template <id> [--overrides '<json>'] [--out kv-cache.html]
  node generate.mjs --preset <id> [--overrides '<json>'] [--out kv-cache.html]
  node generate.mjs --config <config.json> [--overrides '<json>'] [--out kv-cache.html]
  node generate.mjs --spec <spec.json> --out <output.html>

spec 支持字段:
  title, subtitle, interactive, template, preset, config, overrides, controls, cards
`;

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
    return JSON.parse(value);
  } catch (error) {
    throw new Error(`${label}不是合法 JSON`, { cause: error });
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
  if (options.title) spec.title = options.title;
  if (options.subtitle) spec.subtitle = options.subtitle;
  if (options.controls) spec.controls = options.controls;
  if (options.cards) spec.cards = options.cards;
  if (!spec.preset && !spec.config) {
    throw new Error('spec 必须提供 template、preset 或 config');
  }
  const unsupportedSiteOverrides = Object.keys(spec.overrides || {})
    .some((key) => !SITE_OVERRIDE_KEYS.has(key));
  const aligned = Boolean(spec.template && !spec.preset && !unsupportedSiteOverrides);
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

function compactOfflineVariants(document) {
  const configs = [];
  const configIndexes = new Map();
  const variants = {};
  for (const [key, item] of Object.entries(document.variants || {})) {
    const config = item && item.config ? item.config : null;
    const configText = JSON.stringify(config);
    let configIndex = configIndexes.get(configText);
    if (configIndex === undefined) {
      configIndex = configs.length;
      configIndexes.set(configText, configIndex);
      configs.push(config);
    }
    const compact = {
      configIndex,
      weightProfile: item ? item.weightProfile : null,
    };
    if (item && item.unavailableReason) compact.unavailableReason = item.unavailableReason;
    variants[key] = compact;
  }
  return {
    schemaVersion: document.schemaVersion || 1,
    count: document.count || Object.keys(variants).length,
    configs,
    variants,
  };
}

function renderHtml(bootstrap, bundle, style, offlineVariants, aligned) {
  const templatePath = aligned ? HTML_TEMPLATE_PATH : LEGACY_HTML_TEMPLATE_PATH;
  const template = fs.readFileSync(templatePath, 'utf8');
  const title = escapeHtml(bootstrap.meta.title);
  const bootstrapJson = scriptSafeJson(bootstrap);
  const engineBundle = scriptSafeBundle(bundle);
  let html = template
    .replace('__PAGE_TITLE__', () => title)
    .replace('__PAE_BOOTSTRAP_JSON__', () => bootstrapJson)
    .replace('__PAE_ENGINE_BUNDLE__', () => engineBundle)
    .replace('__PAE_KV_STYLE__', () => style);
  if (aligned) {
    const offlineApp = scriptSafeBundle(fs.readFileSync(OFFLINE_APP_PATH, 'utf8'));
    const offlineData = zlib.gzipSync(
      Buffer.from(JSON.stringify(compactOfflineVariants(offlineVariants)), 'utf8'),
    ).toString('base64');
    html = html
      .replace('__PAE_OFFLINE_APP_BUNDLE__', () => offlineApp)
      .replace('__PAE_OFFLINE_DATA__', () => offlineData);
  }
  return html;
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

function main() {
  const options = parseArgs(process.argv.slice(2));
  if (options.help) {
    process.stdout.write(HELP);
    return;
  }
  if (options.listTemplates) {
    const index = readCatalogIndex();
    process.stdout.write(`${JSON.stringify(index.templates || [], null, 2)}\n`);
    return;
  }
  if (options.listPresets) {
    const runtime = loadKvRuntime();
    process.stdout.write(JSON.stringify(runtime.api.listPresets(), null, 2) + '\n');
    return;
  }
  const evaluated = evaluateOptions(options);
  const { bootstrap, bundle, style, offlineVariants, aligned, hash } = evaluated;
  const html = renderHtml(bootstrap, bundle, style, offlineVariants, aligned);
  const outputPath = path.resolve(options.out || 'kv-cache.html');
  fs.mkdirSync(path.dirname(outputPath), { recursive: true });
  fs.writeFileSync(outputPath, html, 'utf8');
  process.stdout.write(`generated ${outputPath}\n`);
  process.stdout.write(`engine=${bootstrap.meta.engineVersion} hash=${hash.slice(0, 12)} bytes=${Buffer.byteLength(html)}\n`);
  const result = bootstrap.initialResult.result;
  process.stdout.write(`available_kv=${result.gib.available_kv} GiB concurrency=${result.concurrency.effective}\n`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    main();
  } catch (error) {
    process.stderr.write(`pae-html-calculator: ${error && error.message ? error.message : error}\n`);
    process.exitCode = 1;
  }
}
