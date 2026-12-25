#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));
const SKILL_ROOT = path.resolve(SCRIPT_DIR, '..');
const DEFAULT_CATALOG_ROOT = path.join(SKILL_ROOT, 'catalog');
const TEMPLATE_FILE = path.join(SKILL_ROOT, 'templates', 'model-structure.html');
const VERSION = '0.1.0';

const HELP = `pae-html-model-structure ${VERSION}

用法:
  node scripts/generate.mjs --list-models
  node scripts/generate.mjs --model <模型ID> [--out model-structure.html]
  node scripts/generate.mjs --help
`;

function parseArgs(argv) {
  const options = { out: null };
  for (let index = 0; index < argv.length; index += 1) {
    const token = argv[index];
    if (token === '--help' || token === '-h') {
      options.help = true;
      continue;
    }
    if (token === '--list-models') {
      options.listModels = true;
      continue;
    }
    if (token !== '--model' && token !== '--out') throw new Error(`未知参数: ${token}`);
    const value = argv[index + 1];
    if (!value || value.startsWith('--')) throw new Error(`参数缺少值: ${token}`);
    options[token.slice(2)] = value;
    index += 1;
  }
  return options;
}

function readJsonFile(file, label) {
  let text;
  try {
    text = fs.readFileSync(file, 'utf8');
  } catch (error) {
    throw new Error(`无法读取${label}`, { cause: error });
  }
  try {
    return JSON.parse(text);
  } catch (error) {
    throw new Error(`${label}不是合法 JSON`, { cause: error });
  }
}

function readCatalogIndex(catalogRoot) {
  const index = readJsonFile(path.join(catalogRoot, 'index.json'), '模型目录索引');
  if (!index || index.schemaVersion !== 1 || !Array.isArray(index.models)) {
    throw new Error('模型目录索引格式不受支持');
  }
  if (index.count !== index.models.length) {
    throw new Error('模型目录索引数量与模型列表不一致');
  }
  return index;
}

export function listCatalogModels(options = {}) {
  const catalogRoot = options.catalogRoot || DEFAULT_CATALOG_ROOT;
  return readCatalogIndex(catalogRoot).models;
}

function findModelEntry(modelId, catalogRoot) {
  const entry = listCatalogModels({ catalogRoot }).find((item) => item.id === modelId);
  if (!entry) throw new Error(`未知模型: ${modelId}；使用 --list-models 查看可用模型`);
  return entry;
}

function loadModelData(entry, catalogRoot) {
  if (!/^[A-Za-z0-9._-]+$/.test(entry.id)) throw new Error(`非法模型 ID: ${entry.id}`);
  if (!entry.stats || typeof entry.stats !== 'object') {
    throw new Error(`模型 ${entry.id} 缺少索引统计信息`);
  }
  const relativeFile = `catalog/models/${entry.id}.json`;
  const file = path.join(catalogRoot, 'models', `${entry.id}.json`);
  if (!fs.existsSync(file)) {
    throw new Error(`模型 ${entry.id} 缺少模型数据: ${relativeFile}`);
  }
  const data = readJsonFile(file, `模型 ${entry.id} 数据`);
  if (!data || data.schemaVersion !== 1 || data.id !== entry.id || !data.model) {
    throw new Error(`模型 ${entry.id} 的数据文件格式无效: ${relativeFile}`);
  }
  if (!data.source || typeof data.source.modelFile !== 'string') {
    throw new Error(`模型 ${entry.id} 缺少来源信息: ${relativeFile}`);
  }
  if (data.model.id !== entry.id) throw new Error(`模型 ${entry.id} 与模型定义 ID 不一致`);
  const unavailable =
    data.structure === null && data.source && data.source.structureMode === 'unavailable';
  if (!unavailable && (!data.structure || data.structure.id !== entry.id)) {
    throw new Error(`模型 ${entry.id} 缺少模型结构数据`);
  }
  return data;
}

function buildBootstrap(entry, data, loadedModels) {
  return {
    schemaVersion: 1,
    modelId: entry.id,
    meta: {
      generator: 'pae-html-model-structure',
      generatorVersion: VERSION,
      sourceModelFile: data.source.modelFile,
      sourceStructureFile: data.source.structureFile,
      structureMode: data.source.structureMode,
    },
    models: loadedModels.map((item) => item.data.model),
    model: data.model,
    structure: data.structure,
    stats: entry.stats,
  };
}

function scriptSafeJson(value) {
  return JSON.stringify(value)
    .replace(/</g, '\\u003c')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');
}

function scriptSafeInline(value) {
  return value.replace(/<\/script/gi, '<\\/script');
}

function readAsset(file, label) {
  try {
    return fs.readFileSync(file, 'utf8');
  } catch (error) {
    throw new Error(`缺少${label}`, { cause: error });
  }
}

function renderHtml(bootstrap) {
  const template = readAsset(TEMPLATE_FILE, ' HTML 模板');
  const style = readAsset(path.join(SKILL_ROOT, 'vendor', 'visualize.css'), '可视化样式');
  const x6 = readAsset(path.join(SKILL_ROOT, 'vendor', 'x6.js'), ' X6 脚本');
  const visualize = readAsset(
    path.join(SKILL_ROOT, 'vendor', 'visualize.js'),
    '可视化脚本',
  );
  return template
    .replace('__PAE_MODEL_STYLE__', () => style)
    .replace('__PAE_MODEL_BOOTSTRAP_JSON__', () => scriptSafeJson(bootstrap))
    .replace('__PAE_X6_VENDOR__', () => scriptSafeInline(x6))
    .replace('__PAE_VISUALIZE_SCRIPT__', () => scriptSafeInline(visualize));
}

export function generateHtmlForModel(modelId, options = {}) {
  if (!modelId) throw new Error('缺少 --model；使用 --list-models 查看可用模型');
  const catalogRoot = options.catalogRoot || DEFAULT_CATALOG_ROOT;
  const entry = findModelEntry(modelId, catalogRoot);
  const loadedModels = listCatalogModels({ catalogRoot }).map((item) => ({
    entry: item,
    data: loadModelData(item, catalogRoot),
  }));
  const selected = loadedModels.find((item) => item.entry.id === modelId);
  if (!selected) throw new Error(`未知模型: ${modelId}`);
  const bootstrap = buildBootstrap(entry, selected.data, loadedModels);
  return { html: renderHtml(bootstrap), bootstrap, entry };
}

function defaultOutputName(modelId) {
  return `model-structure-${modelId}.html`;
}

function writeHtml(modelId, options) {
  const result = generateHtmlForModel(modelId, options);
  const requestedPath = options.out || defaultOutputName(modelId);
  const outputPath = path.resolve(requestedPath);
  fs.mkdirSync(path.dirname(outputPath), { recursive: true });
  fs.writeFileSync(outputPath, result.html, 'utf8');
  process.stdout.write(`generated model=${modelId} out=${requestedPath}\n`);
  process.stdout.write(
    `bytes=${Buffer.byteLength(result.html)} nodes=${sumNodes(result.entry.stats)} edges=${sumEdges(result.entry.stats)}\n`,
  );
}

function sumNodes(stats) {
  return Object.values(stats || {}).reduce((total, item) => total + item.nodes, 0);
}

function sumEdges(stats) {
  return Object.values(stats || {}).reduce((total, item) => total + item.edges, 0);
}

function main() {
  const options = parseArgs(process.argv.slice(2));
  if (options.help) {
    process.stdout.write(HELP);
    return;
  }
  if (options.listModels) {
    process.stdout.write(`${JSON.stringify(listCatalogModels(), null, 2)}\n`);
    return;
  }
  writeHtml(options.model, options);
}

const executedDirectly =
  process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (executedDirectly) {
  try {
    main();
  } catch (error) {
    process.stderr.write(
      `pae-html-model-structure: ${error && error.message ? error.message : error}\n`,
    );
    process.exitCode = 1;
  }
}
