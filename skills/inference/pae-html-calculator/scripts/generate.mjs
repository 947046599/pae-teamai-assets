#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { loadKvRuntime } from './kv-runtime.mjs';

const SKILL_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const HTML_TEMPLATE_PATH = path.join(SKILL_ROOT, 'templates', 'kv-cache.html');
const CATALOG_INDEX_PATH = path.join(SKILL_ROOT, 'catalog', 'index.json');
const CATALOG_TEMPLATE_ROOT = path.join(SKILL_ROOT, 'catalog', 'templates');
const CATALOG_WEIGHTS_ROOT = path.join(SKILL_ROOT, 'catalog', 'weights');
const DEFAULT_INTERACTIVE_TEMPLATE = 'deepseek-v4-flash-0731';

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

function loadInteractiveCatalog() {
  const index = readCatalogIndex();
  return (index.templates || [])
    .filter((entry) => entry.status === 'verified')
    .map((entry) => {
      const template = loadTemplate(entry.id);
      return {
        id: entry.id,
        name: entry.name,
        family: entry.family,
        quant: entry.quant,
        device: entry.device,
        input: template.input,
        weightProfile: template.weightProfile,
      };
    });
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
  const catalog = interactive ? loadInteractiveCatalog() : null;
  if (interactive) spec.interactive = true;
  return { spec, template, catalog };
}

function buildBootstrap(api, engineHash, spec, template, catalog) {
  const evaluation = api.evaluate({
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
  const title = spec.title || 'PAE KV Cache 计算器';
  const subtitle = spec.subtitle || presetText;
  return {
    spec: {
      interactive: Boolean(spec.interactive),
      template: spec.template || null,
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

function renderHtml(bootstrap, bundle, style) {
  const template = fs.readFileSync(HTML_TEMPLATE_PATH, 'utf8');
  const title = escapeHtml(bootstrap.meta.title);
  const bootstrapJson = scriptSafeJson(bootstrap);
  const engineBundle = scriptSafeBundle(bundle);
  return template
    .replace('__PAGE_TITLE__', () => title)
    .replace('__PAE_BOOTSTRAP_JSON__', () => bootstrapJson)
    .replace('__PAE_ENGINE_BUNDLE__', () => engineBundle)
    .replace('__PAE_KV_STYLE__', () => style);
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
  const { api, bundle, style, hash } = loadKvRuntime();
  if (options.listPresets) {
    process.stdout.write(JSON.stringify(api.listPresets(), null, 2) + '\n');
    return;
  }
  const { spec, template, catalog } = resolveSpec(options);
  const bootstrap = buildBootstrap(api, hash, spec, template, catalog);
  const html = renderHtml(bootstrap, bundle, style);
  const outputPath = path.resolve(options.out || 'kv-cache.html');
  fs.mkdirSync(path.dirname(outputPath), { recursive: true });
  fs.writeFileSync(outputPath, html, 'utf8');
  process.stdout.write(`generated ${outputPath}\n`);
  process.stdout.write(`engine=${bootstrap.meta.engineVersion} hash=${hash.slice(0, 12)} bytes=${Buffer.byteLength(html)}\n`);
  const result = bootstrap.initialResult.result;
  process.stdout.write(`available_kv=${result.gib.available_kv} GiB concurrency=${result.concurrency.effective}\n`);
}

try {
  main();
} catch (error) {
  process.stderr.write(`pae-html-calculator: ${error && error.message ? error.message : error}\n`);
  process.exitCode = 1;
}
