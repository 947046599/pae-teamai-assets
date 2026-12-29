#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { readInputFile } from './lib/input.mjs';
import { buildAnalysisState, loadValidationEngine } from './lib/engine-loader.mjs';

const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));
const SKILL_ROOT = path.resolve(SCRIPT_DIR, '..');
const MODEL_INDEX_PATH = path.join(SKILL_ROOT, 'vendor', 'models', 'index.json');
const SEMANTICS_PATH = path.join(SKILL_ROOT, 'vendor', 'models', 'semantics.json');

const ACTION_METHODS = {
  overview: 'get_overview',
  phases: 'get_phase_timings',
  modules: 'get_module_breakdown',
  hot: 'get_hot_ops',
  search: 'search_ops',
  comm: 'get_comm',
  cards: 'list_cards',
  chunks: 'compare_chunks',
  'compare-cards': 'compare_cards',
  'compare-card-chunks': 'compare_card_chunks',
  instances: 'get_op_instances',
  align: 'align_op',
  'get-host-apis': 'get_host_apis',
  'search-host-apis': 'search_host_apis',
  'compare-host-apis': 'compare_host_apis',
};

const HELP = `pae-workload 直接分析

用法:
  node scripts/analyze.mjs --input <data.json|data.zip|data.csv|dir> --action snapshot
  node scripts/analyze.mjs --input <data> --action <查询> [选项]

动作:
  snapshot             一次返回 overview、phase、modules、hot_ops
  overview             模型、层数、置信度、卡列表和概览
  phases               Prefill / Decode 相位耗时
  modules              模块耗时、占比和出现次数
  hot                  Top N 热算子
  search               按算子名或 shape 子串搜索
  comm                 通信算子汇总
  cards                卡列表和默认卡
  chunks               比较两个 chunk
  compare-cards        比较多张卡
  compare-card-chunks  按 chunk 跨卡比较快慢
  instances            查询某算子的实例
  align                对齐某算子在多张卡上的实例
  get-host-apis        查看某张卡 Host API 的 Top N 汇总
  search-host-apis     按 API 名子串搜索某张卡的 Host 接口
  compare-host-apis    对比多张卡的 Host API

选项:
  --input <path>        kernel_details CSV、JSON、Profiling ZIP 或目录（必需）
  --action <name>       查询动作，默认 snapshot
  --rank <selector>     多 rank ZIP/目录只分析一个 rank
  --model <id|slug>     指定模型定义；未指定时自动识别
  --card <name|key>     指定卡
  --chunk <n>           modules 查询指定 chunk
  --a <n> --b <n>       chunks / compare-cards 的比较参数
  --top <n>             Top N，默认由查询动作决定
  --q <text>            search 的算子名或 shape 子串
  --scope <current|file> hot/search 的统计范围
  --phase <prefill|decode> compare-card-chunks 的相位过滤
  --cards <a,b,c>       compare-cards / compare-card-chunks 的卡列表
  --level <name>        Host API 层级过滤：acl / node / communication
  --index <n>           align 选择各卡按执行顺序的第 n 次调用（从 1 开始）
  --t0 <us>             instances 起始时间下界（含）
  --t1 <us>             instances 结束时间上界（含）
  --args <json>         直接传原查询 API 参数
  --list-actions        输出动作列表 JSON
`;

function readJson(filePath, label) {
  try {
    return JSON.parse(fs.readFileSync(filePath, 'utf8'));
  } catch (error) {
    throw new Error(`无法读取${label}: ${path.relative(process.cwd(), filePath)}`, { cause: error });
  }
}

function parseArgs(argv) {
  const options = { action: 'snapshot' };
  const valueKeys = new Set([
    'input', 'action', 'rank', 'model', 'title', 'name', 'card', 'chunk',
    'a', 'b', 'top', 'q', 'scope', 'phase', 'cards', 'level', 'index',
    't0', 't1', 'args',
  ]);
  for (let index = 0; index < argv.length; index += 1) {
    const token = argv[index];
    if (token === '--help' || token === '-h') {
      options.help = true;
      continue;
    }
    if (token === '--list-actions') {
      options.listActions = true;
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

function parseJsonObject(value, label) {
  if (!value) return {};
  try {
    const parsed = JSON.parse(value);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      throw new Error('必须是 JSON 对象');
    }
    return parsed;
  } catch (error) {
    throw new Error(`${label}不是合法 JSON 对象: ${error.message}`);
  }
}

function scalar(value) {
  if (typeof value !== 'string') return value;
  const text = value.trim();
  return /^-?\d+(?:\.\d+)?$/.test(text) ? Number(text) : text;
}

function numberArg(value, flag) {
  const text = String(value).trim();
  const number = Number(text);
  if (!text || !Number.isFinite(number)) throw new Error(`${flag} 必须是数值`);
  return number;
}

function positiveIntArg(value, flag) {
  const text = String(value).trim();
  if (!/^[1-9]\d*$/.test(text) || !Number.isSafeInteger(Number(text))) {
    throw new Error(`${flag} 必须是正整数`);
  }
  return Number(text);
}

function buildQueryArgs(options) {
  const args = parseJsonObject(options.args, '--args');
  if (options.card !== undefined) args.card = options.card;
  if (options.chunk !== undefined) args.chunkK = scalar(options.chunk);
  if (options.a !== undefined) args.a = scalar(options.a);
  if (options.b !== undefined) args.b = scalar(options.b);
  if (options.top !== undefined) args.topN = scalar(options.top);
  if (options.q !== undefined) args.q = options.q;
  if (options.scope !== undefined) args.scope = options.scope;
  if (options.phase !== undefined) args.phase = options.phase;
  if (options.level !== undefined) args.level = options.level;
  if (options.index !== undefined) args.index = options.index;
  if (options.t0 !== undefined) args.t0 = options.t0;
  if (options.t1 !== undefined) args.t1 = options.t1;
  if (options.cards !== undefined) {
    args.cards = options.cards.split(',').map((item) => item.trim()).filter(Boolean);
  }
  if (args.index != null && args.index !== '') args.index = positiveIntArg(args.index, '--index');
  if (args.t0 != null && args.t0 !== '') args.t0 = numberArg(args.t0, '--t0');
  if (args.t1 != null && args.t1 !== '') args.t1 = numberArg(args.t1, '--t1');
  if (args.t0 != null && args.t1 != null && args.t0 > args.t1) {
    throw new Error('--t0 不能大于 --t1');
  }
  return args;
}

function selectModels(index, selector) {
  if (!selector) {
    return {
      entries: index.models,
      definitions: index.models.map((entry) =>
        readJson(path.join(SKILL_ROOT, entry.file), `模型 ${entry.id}`)),
    };
  }
  const needle = String(selector).toLowerCase();
  const entry = index.models.find((item) =>
    item.id.toLowerCase() === needle || item.slug.toLowerCase() === needle);
  if (!entry) {
    throw new Error(`未知模型 "${selector}"，可选: ${index.models.map((item) => item.id).join(', ')}`);
  }
  return {
    entries: [entry],
    definitions: [readJson(path.join(SKILL_ROOT, entry.file), `模型 ${entry.id}`)],
  };
}

function buildSnapshot(api, args) {
  const base = args.card ? { card: args.card } : {};
  const modulesArgs = { ...base };
  if (args.chunkK !== undefined) modulesArgs.chunkK = args.chunkK;
  const hotArgs = { ...args, scope: args.scope || 'file', topN: args.topN || 10 };
  return {
    overview: api.get_overview(base),
    phases: api.get_phase_timings(base),
    modules: api.get_module_breakdown(modulesArgs),
    hot_ops: api.get_hot_ops(hotArgs),
  };
}

function executeAction(api, action, args) {
  if (action === 'snapshot') return buildSnapshot(api, args);
  const method = ACTION_METHODS[action];
  if (!method) throw new Error(`未知动作 "${action}"，可用: snapshot, ${Object.keys(ACTION_METHODS).join(', ')}`);
  return api[method](args);
}

function firstQueryError(action, result) {
  if (!result || typeof result !== 'object') return null;
  if (result.error) return String(result.error);
  if (action !== 'snapshot') return null;
  for (const key of ['overview', 'phases', 'modules', 'hot_ops']) {
    if (result[key] && result[key].error) return String(result[key].error);
  }
  return null;
}

async function run(options) {
  const modelIndex = readJson(MODEL_INDEX_PATH, '模型索引');
  const semantics = readJson(SEMANTICS_PATH, '模型语义');
  const models = selectModels(modelIndex, options.model);
  const PA = loadValidationEngine(SKILL_ROOT, models.definitions, semantics, { withQuery: true });
  const input = await readInputFile(options.input, options, PA.scanner);
  const { rec, state } = buildAnalysisState(PA, input, models.definitions, semantics);
  const api = {
    ...PA.profiling.withState(state),
    ...PA.hostApi.withState(state),
  };
  const action = options.action || 'snapshot';
  const args = buildQueryArgs(options);
  const result = executeAction(api, action, args);
  const error = firstQueryError(action, result);
  const payload = {
    ok: !error,
    action,
    input: {
      file: input.source.file,
      kind: input.source.kind,
      bytes: input.source.bytes,
      form: rec.form,
      ranks: input.ranks.length,
      selectedRank: state.sel && state.sel.rk ? state.sel.rk : null,
      model: rec.model ? rec.model.id : null,
      layers: rec.layers || null,
      confidence: rec.confidence || null,
    },
    result,
  };
  if (error) payload.error = error;
  process.stdout.write(`${JSON.stringify(payload, null, 2)}\n`);
  if (error) process.exitCode = 1;
}

let action = 'analyze';
try {
  const options = parseArgs(process.argv.slice(2));
  action = options.action || 'snapshot';
  if (options.help) {
    process.stdout.write(HELP);
  } else if (options.listActions) {
    process.stdout.write(`${JSON.stringify(['snapshot', ...Object.keys(ACTION_METHODS)], null, 2)}\n`);
  } else {
    if (!options.input) throw new Error('必须提供 --input <data.json|data.zip|data.csv|dir>');
    await run(options);
  }
} catch (error) {
  const message = error && error.message ? error.message : String(error);
  process.stdout.write(`${JSON.stringify({ ok: false, action, error: message }, null, 2)}\n`);
  process.exitCode = 1;
}
