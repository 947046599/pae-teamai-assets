#!/usr/bin/env node
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const SKILL_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const TEMPLATE_FILE = path.join(SKILL_ROOT, 'templates', 'scheduler.html');
const VENDOR_ROOT = path.join(SKILL_ROOT, 'vendor');

const VENDOR_SCRIPTS = {
  '__PAE_SCHEDULER_PARSER__': 'parser.js',
  '__PAE_SCHEDULER_ENGINE__': 'engine.js',
  '__PAE_SCHEDULER_CHARTS__': 'charts.js',
  '__PAE_SCHEDULER_APP__': 'app.js',
  '__PAE_SCHEDULER_QUERY_BRIDGE__': 'query-bridge.js',
};

const OVERRIDE_ALIASES = new Map([
  ['mnbt', 'mnbt'],
  ['max_num_batched_tokens', 'mnbt'],
  ['mns', 'mns'],
  ['max_num_seqs', 'mns'],
  ['mml', 'mml'],
  ['max_model_len', 'mml'],
  ['kvTokens', 'kvTokens'],
  ['kv_tokens', 'kvTokens'],
  ['kv_cache_tokens', 'kvTokens'],
  ['blockSize', 'blockSize'],
  ['block_size', 'blockSize'],
  ['chunked', 'chunked'],
  ['chunked_prefill', 'chunked'],
  ['enable_chunked_prefill', 'chunked'],
  ['longTh', 'longTh'],
  ['long_prefill_token_threshold', 'longTh'],
  ['maxPP', 'maxPP'],
  ['max_num_partial_prefills', 'maxPP'],
  ['policy', 'policy'],
  ['scheduling_policy', 'policy'],
  ['srfTh', 'srfTh'],
  ['srf_threshold', 'srfTh'],
  ['longMaxWaitMs', 'longMaxWaitMs'],
  ['long_max_wait_ms', 'longMaxWaitMs'],
  ['prefixCache', 'prefixCache'],
  ['prefix_cache', 'prefixCache'],
  ['enable_prefix_caching', 'prefixCache'],
  ['prefixHit', 'prefixHit'],
  ['prefix_cache_hit', 'prefixHit'],
  ['mode', 'mode'],
  ['arrivalMode', 'mode'],
  ['rate', 'rate'],
  ['requestRate', 'rate'],
  ['clientC', 'clientC'],
  ['maxConcurrency', 'clientC'],
  ['max_concurrency', 'clientC'],
  ['reqNum', 'reqNum'],
  ['requestNum', 'reqNum'],
  ['totalRequests', 'reqNum'],
  ['pdMode', 'pdMode'],
  ['pParallel', 'pParallel'],
  ['p_parallel', 'pParallel'],
  ['dParallel', 'dParallel'],
  ['d_parallel', 'dParallel'],
  ['isl', 'isl'],
  ['inputLength', 'isl'],
  ['osl', 'osl'],
  ['outputLength', 'osl'],
  ['islCv', 'islCv'],
  ['inputLengthCv', 'islCv'],
  ['tpot', 'tpot'],
  ['tpotMs', 'tpot'],
  ['fixedRatio', 'fixedRatio'],
  ['fixedOverheadRatio', 'fixedRatio'],
]);

const CANONICAL_KEYS = [
  'mnbt', 'mns', 'mml', 'kvTokens', 'blockSize', 'chunked', 'longTh', 'maxPP',
  'policy', 'srfTh', 'longMaxWaitMs', 'prefixCache', 'prefixHit', 'mode', 'rate',
  'clientC', 'reqNum', 'pdMode', 'pParallel', 'dParallel',
  'isl', 'osl', 'islCv', 'tpot', 'fixedRatio',
];

const HELP = `pae-html-scheduler 0.1.0

用法:
  node generate.mjs --input <dataset.json|aisbench.html> [--overrides '<json>'] [--out <file.html>]
  node generate.mjs --demo [--overrides '<json>'] [--out <file.html>]

参数:
  --input <path>       本地请求数据集；JSON 或 aisbench Plotly HTML
  --demo               使用原页面内置示例数据（不使用 --input）
  --overrides <json>   初始参数覆盖对象，字段见 references/parameters-and-metrics.md
  --out <path>         输出单文件 HTML，默认 pae-vllm-scheduler.html
  --help, -h           显示帮助

不指定 --input 或 --demo 时不生成文件，并以非零状态退出。
`;

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function readAsset(relativePath) {
  const file = path.join(SKILL_ROOT, relativePath);
  try {
    return fs.readFileSync(file, 'utf8');
  } catch (error) {
    throw new Error(`TeamAI 资产不完整，缺少 ${relativePath}`, { cause: error });
  }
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

function parseArgs(argv) {
  const options = { out: 'pae-vllm-scheduler.html' };
  for (let index = 0; index < argv.length; index += 1) {
    const token = argv[index];
    if (token === '--help' || token === '-h') {
      options.help = true;
      continue;
    }
    if (token === '--demo') {
      options.demo = true;
      continue;
    }
    if (!token.startsWith('--')) {
      throw new Error(`多余的位置参数: ${token}`);
    }
    const equals = token.indexOf('=');
    const flag = equals >= 0 ? token.slice(0, equals) : token;
    if (!['--input', '--overrides', '--out'].includes(flag)) {
      throw new Error(`未知参数: ${flag}`);
    }
    const inlineValue = equals >= 0 ? token.slice(equals + 1) : undefined;
    const value = inlineValue !== undefined ? inlineValue : argv[index + 1];
    if (value === undefined || (inlineValue === undefined && value.startsWith('--'))) {
      throw new Error(`参数缺少值: ${flag}`);
    }
    if (value === '' && flag !== '--overrides') {
      throw new Error(`参数缺少值: ${flag}`);
    }
    if (inlineValue === undefined) index += 1;
    options[flag.slice(2)] = value;
  }
  return options;
}

function requireNumber(key, value, minimum, maximum) {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw new Error(`overrides.${key} 必须是有限数字`);
  }
  if (value < minimum || (maximum !== undefined && value > maximum)) {
    const range = maximum === undefined ? `>= ${minimum}` : `${minimum}..${maximum}`;
    throw new Error(`overrides.${key} 超出范围，要求 ${range}`);
  }
  return value;
}

function normalizeParallel(key, value) {
  if (!isPlainObject(value)) {
    throw new Error(`overrides.${key} 必须是对象，可包含 dp/tp/pp/ep`);
  }
  const out = {};
  for (const [field, raw] of Object.entries(value)) {
    if (!['dp', 'tp', 'pp', 'ep'].includes(field)) {
      throw new Error(`overrides.${key} 包含未知字段: ${field}`);
    }
    if (typeof raw !== 'number' || !Number.isInteger(raw) || raw < 1) {
      throw new Error(`overrides.${key}.${field} 必须是 >= 1 的整数`);
    }
    out[field] = raw;
  }
  if (!Object.keys(out).length) {
    throw new Error(`overrides.${key} 不能为空对象`);
  }
  return out;
}

function normalizeValue(key, value, sourceKey) {
  switch (key) {
    case 'mnbt':
      return requireNumber(key, value, 16);
    case 'mns':
    case 'blockSize':
    case 'srfTh':
    case 'clientC':
      return requireNumber(key, value, 1);
    case 'mml':
      return requireNumber(key, value, 64);
    case 'kvTokens':
      return requireNumber(key, value, 1024);
    case 'longTh':
    case 'longMaxWaitMs':
    case 'reqNum':
      return requireNumber(key, value, 0);
    case 'prefixHit':
      return requireNumber(key, value, 0, 1);
    case 'rate':
      return requireNumber(key, value, 0.0001);
    case 'isl':
      return requireNumber(key, value, 16);
    case 'islCv':
      return requireNumber(key, value, 0);
    case 'fixedRatio':
      return requireNumber(key, value, 0.05, 0.95);
    case 'chunked':
    case 'prefixCache':
      if (typeof value !== 'boolean') {
        throw new Error(`overrides.${sourceKey} 必须是布尔值`);
      }
      return value;
    case 'policy':
      if (!['fcfs', 'srf'].includes(value)) {
        throw new Error('overrides.policy 只支持 fcfs 或 srf');
      }
      return value;
    case 'mode':
      if (!['closed', 'open', 'rate'].includes(value)) {
        throw new Error('overrides.mode 只支持 closed、open 或 rate');
      }
      return value;
    case 'pdMode':
      if (!['colocated', 'disagg'].includes(value)) {
        throw new Error('overrides.pdMode 只支持 colocated 或 disagg');
      }
      return value;
    case 'maxPP':
      if (value !== 1) {
        throw new Error('overrides.maxPP 固定为 1（昇腾页面不支持调整）');
      }
      return 1;
    case 'pParallel':
    case 'dParallel':
      return normalizeParallel(key, value);
    case 'osl':
      if (value === null || value === 0 || value === '') return 0;
      return requireNumber(key, value, 0.0001);
    case 'tpot':
      if (value === null || value === 0) return null;
      if (sourceKey === 'tpotMs') return requireNumber('tpotMs', value, 0.0001) / 1000;
      return requireNumber(key, value, 0.0001);
    default:
      throw new Error(`未知覆盖参数: ${sourceKey}`);
  }
}

export function normalizeOverrides(raw) {
  if (raw === undefined || raw === null) return {};
  if (!isPlainObject(raw)) {
    throw new Error('overrides 必须是 JSON 对象');
  }
  const out = {};
  for (const [sourceKey, value] of Object.entries(raw)) {
    const canonical = OVERRIDE_ALIASES.get(sourceKey);
    if (!canonical) {
      throw new Error(
        `未知覆盖参数: ${sourceKey}（可用参数: ${CANONICAL_KEYS.join(', ')}）`,
      );
    }
    const normalized = normalizeValue(canonical, value, sourceKey);
    if (Object.prototype.hasOwnProperty.call(out, canonical)) {
      const same = typeof normalized === 'object' && normalized !== null
        ? JSON.stringify(normalized) === JSON.stringify(out[canonical])
        : normalized === out[canonical] || (canonical === 'tpot' && normalized === null && out[canonical] === null);
      if (!same) {
        throw new Error(`overrides 中 ${sourceKey} 与已设置的 ${canonical} 冲突`);
      }
    } else {
      out[canonical] = normalized;
    }
  }
  return out;
}

export function normalizeDataset(raw, label) {
  if (!isPlainObject(raw)) {
    throw new Error('数据集必须是包含 requests 数组的 JSON 对象');
  }
  if (!Array.isArray(raw.requests) || !raw.requests.length) {
    throw new Error('数据集必须包含非空 requests 数组');
  }
  const requests = raw.requests.map((row, index) => {
    if (!Array.isArray(row) || row.length < 3
      || !row.slice(0, 3).every((item) => typeof item === 'number' && Number.isFinite(item))) {
      throw new Error(`requests[${index}] 必须是 [arrival, ttft, decode] 三个有限数字`);
    }
    if (row[1] < 0 || row[2] < 0) {
      throw new Error(`requests[${index}] 的 ttft 和 decode 不能为负数`);
    }
    return [row[0], row[1], row[2]];
  });
  requests.sort((a, b) => a[0] - b[0]);
  const dataset = {
    name: typeof raw.name === 'string' && raw.name.trim()
      ? raw.name.trim()
      : `自定义数据集 · ${label}`,
    requests,
  };
  if (raw.conc !== undefined && raw.conc !== null) {
    if (!Array.isArray(raw.conc)) {
      throw new Error('conc 必须是 [[time, concurrency], ...] 数组');
    }
    dataset.conc = raw.conc.map((row, index) => {
      if (!Array.isArray(row) || row.length < 2
        || !row.slice(0, 2).every((item) => typeof item === 'number' && Number.isFinite(item))) {
        throw new Error(`conc[${index}] 必须是 [time, concurrency] 两个有限数字`);
      }
      return [row[0], row[1]];
    });
  }
  return dataset;
}

function loadInputDataset(inputPath) {
  const file = path.resolve(inputPath);
  const label = path.basename(file);
  let text;
  try {
    text = fs.readFileSync(file, 'utf8');
  } catch (error) {
    throw new Error(`无法读取输入数据集: ${label}`, { cause: error });
  }
  const extension = path.extname(file).toLowerCase();
  if (extension === '.html' || extension === '.htm') {
    const require = createRequire(import.meta.url);
    const parser = require(path.join(VENDOR_ROOT, 'parser.js'));
    try {
      return normalizeDataset(parser.parseAisbenchHtml(text), label);
    } catch (error) {
      throw new Error(`aisbench HTML 解析失败: ${label}: ${error.message}`, { cause: error });
    }
  }
  let raw;
  try {
    raw = JSON.parse(text);
  } catch (error) {
    throw new Error(`输入数据集不是合法 JSON: ${label}`, { cause: error });
  }
  return normalizeDataset(raw, label);
}

function parseOverridesOption(value) {
  if (value === undefined) return {};
  let raw;
  try {
    raw = JSON.parse(value);
  } catch (error) {
    throw new Error('--overrides 不是合法 JSON', { cause: error });
  }
  return normalizeOverrides(raw);
}

function vendorHash(extraContents) {
  const hash = crypto.createHash('sha256');
  for (const name of ['demo-data.js', 'parser.js', 'engine.js', 'charts.js', 'app.js', 'query-bridge.js']) {
    hash.update(name).update('\0').update(readAsset(`vendor/${name}`));
  }
  for (const content of extraContents) {
    hash.update('\0').update(content);
  }
  return hash.digest('hex');
}

function renderHtml(datasetScript, overrides) {
  let html = readAsset('templates/scheduler.html');
  const replacements = {
    '__PAE_SCHEDULER_DATASET__': datasetScript,
    '__PAE_SCHEDULER_BOOTSTRAP_CONFIG__':
      `window.PAE_SCHEDULER_OVERRIDES = ${scriptSafeJson(overrides)};`,
    '__PAE_SCHEDULER_BOOTSTRAP__': scriptSafeBundle(readAsset('templates/bootstrap.js')),
  };
  for (const [placeholder, vendorName] of Object.entries(VENDOR_SCRIPTS)) {
    replacements[placeholder] = scriptSafeBundle(readAsset(`vendor/${vendorName}`));
  }
  for (const placeholder of Object.keys(replacements)) {
    const pieces = html.split(placeholder);
    if (pieces.length !== 2) throw new Error(`HTML 模板占位符数量异常: ${placeholder}`);
  }
  for (const placeholder of html.match(/__PAE_SCHEDULER_[A-Z_]+__/g) || []) {
    if (!Object.prototype.hasOwnProperty.call(replacements, placeholder)) {
      throw new Error(`HTML 模板包含未知占位符: ${placeholder}`);
    }
  }
  html = html.replace(
    /__PAE_SCHEDULER_[A-Z_]+__/g,
    (placeholder) => {
      return replacements[placeholder];
    },
  );
  return html;
}

function displayPath(filePath) {
  const relative = path.relative(process.cwd(), filePath);
  if (relative && !relative.startsWith('..') && !path.isAbsolute(relative)) return relative;
  return path.basename(filePath);
}

export function main(argv = process.argv.slice(2)) {
  const options = parseArgs(argv);
  if (options.help) {
    process.stdout.write(HELP);
    return;
  }
  if (options.demo && options.input) {
    throw new Error('--demo 与 --input 不能同时使用');
  }
  if (!options.demo && !options.input) {
    throw new Error('必须指定 --input <dataset.json> 或 --demo；使用 --help 查看用法');
  }
  const overrides = parseOverridesOption(options.overrides);

  let datasetScript;
  let mode;
  let datasetSummary;
  if (options.demo) {
    mode = 'demo';
    datasetScript = scriptSafeBundle(readAsset('vendor/demo-data.js'));
    datasetSummary = '内置示例数据（2 个数据集）';
  } else {
    mode = 'input';
    const dataset = loadInputDataset(options.input);
    datasetScript = `window.DEMO_DATASETS = ${scriptSafeJson([dataset])};`;
    datasetSummary = `${dataset.name}（${dataset.requests.length} 个请求）`;
    const inputPath = path.resolve(options.input);
    const outputPath = path.resolve(options.out);
    if (inputPath.toLowerCase() === outputPath.toLowerCase()) {
      throw new Error('--out 不能覆盖输入数据集');
    }
  }

  const html = renderHtml(datasetScript, overrides);
  const hash = vendorHash([html]);
  const outputPath = path.resolve(options.out);
  try {
    fs.mkdirSync(path.dirname(outputPath), { recursive: true });
    fs.writeFileSync(outputPath, html, 'utf8');
  } catch (error) {
    throw new Error(`无法写入输出文件: ${path.basename(outputPath)}`, { cause: error });
  }
  process.stdout.write(`generated ${displayPath(outputPath)}\n`);
  process.stdout.write(
    `mode=${mode} dataset=${JSON.stringify(datasetSummary)} overrides=${Object.keys(overrides).length} bytes=${Buffer.byteLength(html)} vendor=${hash.slice(0, 12)}\n`,
  );
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    main();
  } catch (error) {
    process.stderr.write(`pae-html-scheduler: ${error && error.message ? error.message : error}\n`);
    process.exitCode = 1;
  }
}
