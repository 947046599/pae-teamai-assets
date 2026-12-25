#!/usr/bin/env node
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { listInputRanks, readInputFile } from './lib/input.mjs';
import { loadValidationEngine, preflightInput } from './lib/engine-loader.mjs';

const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));
const SKILL_ROOT = path.resolve(SCRIPT_DIR, '..');
const TEMPLATE_PATH = path.join(SKILL_ROOT, 'templates', 'workload.html');
const MODEL_INDEX_PATH = path.join(SKILL_ROOT, 'vendor', 'models', 'index.json');
const SEMANTICS_PATH = path.join(SKILL_ROOT, 'vendor', 'models', 'semantics.json');
const ENGINE_META_PATH = path.join(SKILL_ROOT, 'vendor', 'engine-meta.json');
const MODELS_RUNTIME_PATH = path.join(SKILL_ROOT, 'vendor', 'models-runtime.js');
const ENGINE_BUNDLE_PATH = path.join(SKILL_ROOT, 'vendor', 'workload-engine.bundle.js');
const UI_PATH = path.join(SKILL_ROOT, 'vendor', 'workload-ui.js');
const STYLE_PATH = path.join(SKILL_ROOT, 'vendor', 'workload-style.css');
const OFFLINE_RUNTIME_PATH = path.join(SKILL_ROOT, 'vendor', 'offline-runtime.js');
const TEMPLATE_TOKENS = [
  '__PAE_TITLE__',
  '__PAE_WORKLOAD_STYLE__',
  '__PAE_MODEL_CATALOG_JSON__',
  '__PAE_MODELS_RUNTIME__',
  '__PAE_WORKLOAD_ENGINE_BUNDLE__',
  '__PAE_WORKLOAD_UI__',
  '__PAE_PAYLOAD_JSON__',
  '__PAE_BOOTSTRAP_META_JSON__',
  '__PAE_OFFLINE_RUNTIME__',
];

const HELP = `pae-html-workload 1.0.0

用法:
  node scripts/generate.mjs --input <data.json|data.zip|data.csv> --out <report.html>
  node scripts/generate.mjs --input <data.zip> --list-ranks
  node scripts/generate.mjs --list-models

参数:
  --input <path>        kernel_details CSV、JSON 数据或 Profiling ZIP（必需）
  --out <path>          输出单文件 HTML（默认 workload-analysis.html）
  --title <text>        HTML 标题与数据集标题
  --name <text>         数据集显示名
  --model <id|slug>     只内嵌指定模型定义；未指定时内嵌全部轻量模型定义以自动识别
  --rank <selector>     ZIP/多 rank 输入只取一个 rank（key、目录名、rn 或 #序号）
  --no-compress         数据载荷不压缩（调试用）
  --list-models         输出轻量模型目录 JSON
  --list-ranks          输出输入中的 rank 元数据 JSON
  --help, -h            显示帮助

JSON 支持:
  {"ranks":[{"dir":"...","csv":"..."}]}
  {"csv":"Name,Start Time(us),Duration(us)\\n..."}
  {"columns":["Name","Start Time(us)","Duration(us)"],"rows":[["Op",1,2]]}
  [{"Name":"Op","Start Time(us)":1,"Duration(us)":2}]
`;

function parseArgs(argv) {
  const options = {
    out: 'workload-analysis.html',
    compress: true,
  };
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
    if (token === '--list-ranks') {
      options.listRanks = true;
      continue;
    }
    if (token === '--no-compress') {
      options.compress = false;
      continue;
    }
    if (!token.startsWith('--')) throw new Error(`未知参数: ${token}`);
    const key = token.slice(2);
    if (!['input', 'out', 'title', 'name', 'model', 'rank'].includes(key)) {
      throw new Error(`未知参数: ${token}`);
    }
    const value = argv[index + 1];
    if (value === undefined || value.startsWith('--')) {
      throw new Error(`参数缺少值: ${token}`);
    }
    options[key] = value;
    index += 1;
  }
  return options;
}

function readJson(filePath, label) {
  let text;
  try {
    text = fs.readFileSync(filePath, 'utf8');
  } catch (error) {
    throw new Error(`无法读取${label}`, { cause: error });
  }
  try {
    return JSON.parse(text);
  } catch (error) {
    throw new Error(`${label}不是合法 JSON`, { cause: error });
  }
}

function readText(filePath, label) {
  try {
    return fs.readFileSync(filePath, 'utf8');
  } catch (error) {
    throw new Error(`无法读取${label}`, { cause: error });
  }
}

function selectModels(index, selector) {
  if (!selector) {
    return {
      entries: index.models,
      definitions: index.models.map((entry) => readJson(path.join(SKILL_ROOT, entry.file), `模型 ${entry.id}`)),
      mode: 'auto',
    };
  }
  const needle = String(selector).toLowerCase();
  const entry = index.models.find(
    (item) => item.id.toLowerCase() === needle || item.slug.toLowerCase() === needle,
  );
  if (!entry) {
    throw new Error(
      `未知模型 "${selector}"，可选: ${index.models.map((item) => item.id).join(', ')}`,
    );
  }
  return {
    entries: [entry],
    definitions: [readJson(path.join(SKILL_ROOT, entry.file), `模型 ${entry.id}`)],
    mode: 'explicit',
  };
}

function narrowOutputModels(index, validationSelection, preflight) {
  if (validationSelection.mode === 'explicit' || !preflight.model || !preflight.model.chain) {
    return validationSelection;
  }
  const entries = index.models.filter((entry) => entry.chain === preflight.model.chain);
  if (!entries.length) return validationSelection;
  return {
    entries,
    definitions: entries.map((entry) =>
      readJson(path.join(SKILL_ROOT, entry.file), `模型 ${entry.id}`),
    ),
    mode: 'auto-chain',
  };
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
    .replace(/>/g, '\\u003e')
    .replace(/&/g, '\\u0026')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');
}

function scriptSafeCode(value) {
  return String(value).replace(/<\/script/gi, '<\\/script');
}

function replaceToken(template, token, value) {
  if (!template.includes(token)) throw new Error(`模板缺少占位符 ${token}`);
  return template.split(token).join(value);
}

function buildPayload(input, options) {
  const sourceJson = {
    schema: 'pae-workload-offline/v1',
    id: '',
    title: options.title || input.title,
    name: options.name || input.name,
    form: input.form,
    createdAt: new Date().toISOString(),
    ranks: input.ranks.map((rank) => {
      const item = {
        key: rank.key,
        dir: rank.dir,
        dp: rank.dp,
        pp: rank.pp,
        tp: rank.tp,
        dcp: rank.dcp,
        ep: rank.ep,
        rn: rank.rn,
      };
      if (rank.error) item.error = rank.error;
      else item.csv = rank.csv;
      return item;
    }),
  };
  const idDigest = crypto
    .createHash('sha256')
    .update(JSON.stringify({ name: sourceJson.name, form: sourceJson.form, ranks: sourceJson.ranks }))
    .digest('hex')
    .slice(0, 12);
  sourceJson.id = `pae-${idDigest}`;
  const payloadJson = JSON.stringify(sourceJson);
  if (!options.compress) {
    return {
      wrapper: { encoding: 'raw', data: sourceJson },
      payload: sourceJson,
      rawBytes: Buffer.byteLength(payloadJson, 'utf8'),
      storedBytes: Buffer.byteLength(payloadJson, 'utf8'),
    };
  }
  const compressed = zlib.gzipSync(Buffer.from(payloadJson, 'utf8'), { level: 9 });
  const encoded = compressed.toString('base64');
  return {
    wrapper: { encoding: 'gzip+base64', data: encoded },
    payload: sourceJson,
    rawBytes: Buffer.byteLength(payloadJson, 'utf8'),
    storedBytes: encoded.length,
  };
}

function buildBootstrapMeta(options, input, modelSelection, engineMeta, payloadInfo) {
  return {
    schema: 'pae-workload-bootstrap/v1',
    title: options.title || input.title,
    generatedAt: payloadInfo.payload.createdAt,
    engineVersion: engineMeta.engineVersion,
    engineBundleSha256: engineMeta.output.engineBundleSha256,
    modelSelection: {
      mode: modelSelection.mode,
      count: modelSelection.entries.length,
      ids: modelSelection.entries.map((item) => item.id),
    },
    input: {
      file: input.source.file,
      kind: input.source.kind,
      bytes: input.source.bytes,
      form: input.form,
      rankCount: input.ranks.length,
      compressed: options.compress,
      payloadRawBytes: payloadInfo.rawBytes,
      payloadStoredBytes: payloadInfo.storedBytes,
    },
  };
}

function loadInputOrList(options, PA) {
  if (!options.input) {
    throw new Error('必须提供 --input <data.json|data.zip|data.csv>；不生成空壳页面');
  }
  if (options.listRanks) {
    const ranks = listInputRanks(options.input, options, PA.scanner);
    process.stdout.write(`${JSON.stringify(ranks, null, 2)}\n`);
    return null;
  }
  return readInputFile(options.input, options, PA.scanner);
}

function renderHtml(input, options, modelSelection, semantics, engineMeta, preflight) {
  const template = readText(TEMPLATE_PATH, 'HTML 模板');
  const payloadInfo = buildPayload(input, options);
  const bootstrapMeta = buildBootstrapMeta(options, input, modelSelection, engineMeta, payloadInfo);
  const catalog = {
    schema: 'pae-workload-model-catalog/v1',
    models: modelSelection.definitions,
    semantics,
  };
  const title = options.title || input.title || '离线负载分析';
  const html = replaceToken(template, '__PAE_TITLE__', escapeHtml(title))
    .split('__PAE_WORKLOAD_STYLE__').join(readText(STYLE_PATH, '页面样式'))
    .split('__PAE_MODEL_CATALOG_JSON__').join(scriptSafeJson(catalog))
    .split('__PAE_MODELS_RUNTIME__').join(scriptSafeCode(readText(MODELS_RUNTIME_PATH, '模型运行时')))
    .split('__PAE_WORKLOAD_ENGINE_BUNDLE__').join(
      scriptSafeCode(readText(ENGINE_BUNDLE_PATH, '计算引擎')),
    )
    .split('__PAE_WORKLOAD_UI__').join(scriptSafeCode(readText(UI_PATH, '页面渲染器')))
    .split('__PAE_PAYLOAD_JSON__').join(scriptSafeJson(payloadInfo.wrapper))
    .split('__PAE_BOOTSTRAP_META_JSON__').join(scriptSafeJson(bootstrapMeta))
    .split('__PAE_OFFLINE_RUNTIME__').join(
      scriptSafeCode(readText(OFFLINE_RUNTIME_PATH, '离线启动器')),
    );
  const unresolved = TEMPLATE_TOKENS.filter((token) => html.includes(token));
  if (unresolved.length) throw new Error(`模板仍含未替换占位符: ${unresolved.join(', ')}`);
  return {
    html,
    payloadInfo,
    bootstrapMeta,
    preflight,
  };
}

function main() {
  const options = parseArgs(process.argv.slice(2));
  if (options.help) {
    process.stdout.write(HELP);
    return;
  }

  const modelIndex = readJson(MODEL_INDEX_PATH, '模型索引');
  if (options.listModels) {
    process.stdout.write(`${JSON.stringify(modelIndex, null, 2)}\n`);
    return;
  }

  const semantics = readJson(SEMANTICS_PATH, '模型语义');
  const engineMeta = readJson(ENGINE_META_PATH, '引擎元数据');
  const modelSelection = selectModels(modelIndex, options.model);
  const PA = loadValidationEngine(SKILL_ROOT, modelSelection.definitions, semantics);
  const input = loadInputOrList(options, PA);
  if (!input) return;

  if (!input.ranks.some((rank) => !rank.error)) {
    throw new Error('输入中没有任何可解析的 rank');
  }
  const preflight = preflightInput(PA, input, modelSelection.definitions, semantics);
  if (
    options.model &&
    preflight.model &&
    preflight.model.id.toLowerCase() !== modelSelection.entries[0].id.toLowerCase()
  ) {
    process.stderr.write(
      `提示: 指定模型 ${modelSelection.entries[0].id}，但预检命中 ${preflight.model.id}\n`,
    );
  }

  const outputSelection = narrowOutputModels(modelIndex, modelSelection, preflight);
  const rendered = renderHtml(
    input,
    options,
    outputSelection,
    semantics,
    engineMeta,
    preflight,
  );
  const outputPath = path.resolve(options.out || 'workload-analysis.html');
  try {
    fs.mkdirSync(path.dirname(outputPath), { recursive: true });
    fs.writeFileSync(outputPath, rendered.html, 'utf8');
  } catch (error) {
    throw new Error(`无法写入输出文件: ${path.basename(outputPath)}`, { cause: error });
  }

  const displayOut = path.relative(process.cwd(), outputPath) || path.basename(outputPath);
  process.stdout.write(`generated ${displayOut}\n`);
  process.stdout.write(
    `engine=${engineMeta.engineVersion} model=${preflight.model ? preflight.model.id : 'unknown'} layers=${preflight.layers} confidence=${preflight.confidence}\n`,
  );
  process.stdout.write(
    `ranks=${input.ranks.length} form=${input.form} modelDefs=${outputSelection.definitions.length} bytes=${Buffer.byteLength(rendered.html)}\n`,
  );
}

try {
  main();
} catch (error) {
  process.stderr.write(
    `pae-html-workload: ${error && error.message ? error.message : error}\n`,
  );
  process.exitCode = 1;
}
