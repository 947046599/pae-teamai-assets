#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { Readable } from 'node:stream';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const SKILL_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const VENDOR_ROOT = path.join(SKILL_ROOT, 'vendor');
const DEFAULT_TOP = 10;
const MAX_TOP = 200;
const ACTIONS = ['summary', 'threads', 'thread', 'pids', 'cpus'];
const METRIC_FIELDS = [
  'runningUs', 'sleepingUs', 'runnableUs',
  'preemptUs', 'preemptCount', 'preemptPct',
  'resourceUs', 'resourceCount', 'resourcePct',
  'irqUs', 'irqCount', 'irqPct',
  'switches', 'migrations',
];
const RAW_METRIC_FIELDS = [
  'runningUs', 'sleepingUs', 'runnableUs',
  'preemptUs', 'preemptCount',
  'resourceUs', 'resourceCount',
  'irqUs', 'irqCount',
  'switches', 'migrations',
];
const THREAD_SORT_FIELDS = [...METRIC_FIELDS, 'pidCount'];
const PID_SORT_FIELDS = [...METRIC_FIELDS];
const CPU_SORT_FIELDS = [...RAW_METRIC_FIELDS];

const HELP = `pae-html-host 直接分析

用法:
  node scripts/analyze.mjs --input <trace> [--action summary]
  node scripts/analyze.mjs --input <trace> --action <查询> [选项]

动作:
  summary   总体摘要 + Top N 线程（默认）
  threads   Top N 线程聚合，可按指标排序或按线程名过滤
  thread    指定线程/线程名的详细指标与 PID 明细（含抢占来源、中断来源、分核）
  pids      Top N PID 明细，可按线程名、PID 或 CPU 过滤
  cpus      按 CPU 核聚合运行/等待/抢占/中断/迁移指标

选项:
  --input <path>       ftrace / perf script / Chrome JSON / xlsx / csv / gz / zip（必需）
  --action <name>      summary | threads | thread | pids | cpus，默认 summary
  --top <n>            返回条数，1..${MAX_TOP}，默认 ${DEFAULT_TOP}
  --pid-top <n>        thread 动作返回的 PID 明细条数，1..${MAX_TOP}，默认 ${DEFAULT_TOP}
  --sort <field>       排序字段，默认 runningUs
                       线程: ${THREAD_SORT_FIELDS.join(', ')}
                       PID:  ${PID_SORT_FIELDS.join(', ')}
                       CPU:  ${CPU_SORT_FIELDS.join(', ')}
  --q <text>           按线程/PID 名子串过滤（不区分大小写）
  --name <text>        同 --q
  --pid <n[,n...]>     按 PID/TID 精确过滤
  --cpu <n>            pids/cpus 动作查看指定 CPU 核
  --list-actions       输出动作列表 JSON
  --help, -h           查看帮助
`;

function parsePositiveInt(value, flag, max) {
  if (!/^[1-9]\d*$/.test(String(value))) throw new Error(`${flag} 必须是正整数`);
  const parsed = Number(value);
  if (!Number.isSafeInteger(parsed) || parsed > max) {
    throw new Error(`${flag} 必须在 1 到 ${max} 之间`);
  }
  return parsed;
}

function parseArgs(argv) {
  const options = { action: 'summary' };
  const valueKeys = new Set(['input', 'action', 'top', 'pid-top', 'sort', 'q', 'name', 'pid', 'cpu']);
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

function normalizeOptions(cli) {
  if (!ACTIONS.includes(cli.action)) {
    throw new Error(`未知动作 "${cli.action}"，可用: ${ACTIONS.join(', ')}`);
  }
  const options = { action: cli.action, input: cli.input };
  options.top = cli.top === undefined ? DEFAULT_TOP : parsePositiveInt(cli.top, '--top', MAX_TOP);
  options.pidTop = cli['pid-top'] === undefined ? DEFAULT_TOP : parsePositiveInt(cli['pid-top'], '--pid-top', MAX_TOP);
  if (cli.q !== undefined && cli.name !== undefined && cli.q !== cli.name) {
    throw new Error('--q 与 --name 同时提供时必须相同');
  }
  options.query = cli.q !== undefined ? cli.q : cli.name;
  if (cli.pid !== undefined) {
    const parts = String(cli.pid).split(',').map((item) => item.trim()).filter(Boolean);
    if (!parts.length || parts.some((item) => !/^\d+$/.test(item))) {
      throw new Error('--pid 必须是数字，或逗号分隔的数字列表');
    }
    options.pidSet = new Set(parts);
  }
  if (cli.cpu !== undefined) {
    if (!/^\d+$/.test(String(cli.cpu))) throw new Error('--cpu 必须是非负整数');
    options.cpu = Number(cli.cpu);
    if (!Number.isSafeInteger(options.cpu)) throw new Error('--cpu 超出可用范围');
  }
  if (options.cpu !== undefined && options.action !== 'pids' && options.action !== 'cpus') {
    throw new Error('--cpu 只能用于 pids 或 cpus 动作');
  }
  const fields = options.action === 'cpus'
    ? CPU_SORT_FIELDS
    : (options.action === 'pids' ? PID_SORT_FIELDS : THREAD_SORT_FIELDS);
  options.sort = cli.sort === undefined ? 'runningUs' : cli.sort;
  if (!fields.includes(options.sort)) {
    throw new Error(`--sort "${options.sort}" 不适用于 ${options.action}；可用: ${fields.join(', ')}`);
  }
  return options;
}

function resolveInput(inputPath) {
  const absolute = path.resolve(inputPath);
  const name = path.basename(absolute);
  let stat;
  try {
    stat = fs.statSync(absolute);
  } catch (error) {
    if (error && error.code === 'ENOENT') throw new Error(`输入文件不存在: ${name}`);
    if (error && error.code === 'EACCES') throw new Error(`没有权限读取输入文件: ${name}`);
    throw new Error(`无法读取输入文件: ${name}`, { cause: error });
  }
  if (!stat.isFile()) throw new Error(`输入路径不是普通文件: ${name}`);
  return { absolute, name, size: stat.size };
}

function toArrayBuffer(buffer) {
  return buffer.buffer.slice(buffer.byteOffset, buffer.byteOffset + buffer.byteLength);
}

function makePathFile(filePath, name, size) {
  return {
    name,
    size,
    async arrayBuffer() {
      return toArrayBuffer(fs.readFileSync(filePath));
    },
    slice(start, end) {
      const from = Math.max(0, Number(start) || 0);
      const to = end == null ? size : Math.min(size, Math.max(from, Number(end) || 0));
      return {
        async arrayBuffer() {
          const length = Math.max(0, to - from);
          const buffer = Buffer.alloc(length);
          const fd = fs.openSync(filePath, 'r');
          try {
            const read = fs.readSync(fd, buffer, 0, length, from);
            return toArrayBuffer(buffer.subarray(0, read));
          } finally {
            fs.closeSync(fd);
          }
        },
      };
    },
    stream() {
      return Readable.toWeb(fs.createReadStream(filePath));
    },
  };
}

function loadAnalyzer() {
  const vendorPath = path.join(VENDOR_ROOT, 'host-analyzer.js');
  try {
    return require(vendorPath);
  } catch (error) {
    throw new Error('无法加载离线 Host 分析器 vendor/host-analyzer.js', { cause: error });
  }
}

async function analyzeInput(input, top) {
  const analyzer = loadAnalyzer();
  const file = makePathFile(input.absolute, input.name, input.size);
  let result;
  try {
    result = await analyzer.analyzeFile(file, { topN: Math.max(50, top) });
  } catch (error) {
    const rawMessage = error && error.message ? error.message : String(error);
    const message = String(rawMessage).split(input.absolute).join(input.name);
    throw new Error(`分析失败: ${message}`, { cause: error });
  }
  if (!result || result.ok !== true || !Array.isArray(result.threads)) {
    throw new Error('分析结果格式不正确');
  }
  if (!result.threads.length) throw new Error('没有解析到可展示的线程');
  return result;
}

function metricsOf(source, fields = METRIC_FIELDS) {
  const out = {};
  for (const field of fields) {
    if (source && source[field] !== undefined) out[field] = source[field];
  }
  return out;
}

function numeric(value) {
  const n = Number(value);
  return Number.isFinite(n) ? n : 0;
}

function sortRows(rows, sort, label) {
  return rows.slice().sort((left, right) => {
    const delta = numeric(right[sort]) - numeric(left[sort]);
    if (delta !== 0) return delta;
    return String(left.comm || left[label] || '').localeCompare(String(right.comm || right[label] || ''));
  });
}

function textMatches(haystack, needle) {
  if (!needle) return true;
  return String(haystack || '').toLowerCase().includes(String(needle).toLowerCase());
}

function pidMatches(pidRow, pidSet) {
  if (!pidSet) return true;
  return pidSet.has(String(pidRow.pid)) || pidSet.has(String(pidRow.tid));
}

function threadRow(thread) {
  return {
    rank: thread.rank,
    comm: thread.comm,
    pidCount: thread.pidCount,
    ...metricsOf(thread),
  };
}

function pidRow(pidRecord, threadComm, options = {}) {
  const row = {
    pid: pidRecord.pid,
    tid: pidRecord.tid,
    comm: pidRecord.comm,
    thread: threadComm,
    cpus: Array.isArray(pidRecord.cpus) ? pidRecord.cpus : [],
  };
  if (options.cpu !== undefined) {
    const perCpu = pidRecord.byCpu && pidRecord.byCpu[String(options.cpu)];
    row.cpu = options.cpu;
    row.cpuMetrics = perCpu ? metricsOf(perCpu) : null;
    return row;
  }
  Object.assign(row, metricsOf(pidRecord));
  if (options.detail) {
    row.byCpu = pidRecord.byCpu || {};
    row.preemptBy = pidRecord.preemptBy || [];
    row.irqBy = pidRecord.irqBy || [];
  }
  return row;
}

function summarize(result, options) {
  let rows = result.threads.map(threadRow);
  if (options.query) rows = rows.filter((row) => textMatches(row.comm, options.query));
  rows = sortRows(rows, options.sort, 'comm').slice(0, options.top);
  return {
    summary: result.summary || {},
    sort: options.sort,
    top: options.top,
    topThreads: rows,
  };
}

function listThreads(result, options) {
  let rows = result.threads.map(threadRow);
  if (options.query) rows = rows.filter((row) => textMatches(row.comm, options.query));
  const matched = rows.length;
  rows = sortRows(rows, options.sort, 'comm').slice(0, options.top);
  return {
    sort: options.sort,
    top: options.top,
    totalThreads: result.threads.length,
    matchedThreads: matched,
    threads: rows,
  };
}

function threadDetails(result, options) {
  let matchedThreads = result.threads.filter((thread) => {
    if (options.query && !textMatches(thread.comm, options.query)) return false;
    if (options.pidSet && !thread.pids.some((pidRecord) => pidMatches(pidRecord, options.pidSet))) return false;
    return true;
  });
  const matched = matchedThreads.length;
  const threadSort = options.sort;
  const pidSort = PID_SORT_FIELDS.includes(options.sort) ? options.sort : 'runningUs';
  matchedThreads = sortRows(matchedThreads, threadSort, 'comm').slice(0, options.top);
  const matches = matchedThreads.map((thread) => {
    let pids = thread.pids || [];
    if (options.pidSet) pids = pids.filter((pidRecord) => pidMatches(pidRecord, options.pidSet));
    pids = sortRows(pids.map((pidRecord) => ({ ...pidRecord, comm: pidRecord.comm || thread.comm })), pidSort, 'comm')
      .slice(0, options.pidTop)
      .map((pidRecord) => pidRow(pidRecord, thread.comm, { detail: true }));
    return {
      ...threadRow(thread),
      pidsSort: pidSort,
      pids: pids,
    };
  });
  return {
    sort: threadSort,
    pidSort,
    top: options.top,
    pidTop: options.pidTop,
    matchedThreads: matched,
    matches,
  };
}

function listPids(result, options) {
  const all = [];
  for (const thread of result.threads) {
    for (const pidRecord of (thread.pids || [])) all.push({ pidRecord, thread });
  }
  let rows = all.filter(({ pidRecord, thread }) => {
    if (options.query && !textMatches(pidRecord.comm, options.query) && !textMatches(thread.comm, options.query)) return false;
    if (!pidMatches(pidRecord, options.pidSet)) return false;
    if (options.cpu !== undefined) {
      if (!pidRecord.byCpu || pidRecord.byCpu[String(options.cpu)] == null) return false;
    }
    return true;
  });
  const matched = rows.length;
  if (options.cpu !== undefined) {
    rows = rows.map(({ pidRecord, thread }) => ({
      ...pidRow(pidRecord, thread.comm, { cpu: options.cpu }),
      _sort: numeric(pidRecord.byCpu[String(options.cpu)][options.sort]),
    }));
    rows = rows.sort((left, right) => right._sort - left._sort || String(left.comm).localeCompare(String(right.comm)))
      .map(({ _sort, ...row }) => row);
  } else {
    rows = sortRows(rows.map(({ pidRecord, thread }) => pidRow(pidRecord, thread.comm)), options.sort, 'comm');
  }
  return {
    sort: options.cpu !== undefined ? `cpu:${options.cpu}:${options.sort}` : options.sort,
    top: options.top,
    cpu: options.cpu !== undefined ? options.cpu : null,
    totalPids: all.length,
    matchedPids: matched,
    pids: rows.slice(0, options.top),
  };
}

function listCpus(result, options) {
  const byCpu = {};
  const seenCpus = new Set();
  for (const thread of result.threads) {
    for (const pidRecord of (thread.pids || [])) {
      for (const [cpuKey, bucket] of Object.entries(pidRecord.byCpu || {})) {
        seenCpus.add(cpuKey);
        if (options.cpu !== undefined && String(options.cpu) !== cpuKey) continue;
        if (!byCpu[cpuKey]) {
          byCpu[cpuKey] = { cpu: Number(cpuKey), pidSet: new Set() };
          for (const field of RAW_METRIC_FIELDS) byCpu[cpuKey][field] = 0;
        }
        byCpu[cpuKey].pidSet.add(pidRecord.pid);
        for (const field of RAW_METRIC_FIELDS) {
          byCpu[cpuKey][field] += numeric(bucket && bucket[field]);
        }
      }
    }
  }
  const rows = Object.values(byCpu).map((entry) => {
    const row = { cpu: entry.cpu, pidCount: entry.pidSet.size };
    for (const field of RAW_METRIC_FIELDS) row[field] = entry[field];
    return row;
  });
  const matched = rows.length;
  const sorted = sortRows(rows, options.sort, 'cpu').slice(0, options.top);
  return {
    sort: options.sort,
    top: options.top,
    cpu: options.cpu !== undefined ? options.cpu : null,
    totalCpus: seenCpus.size,
    matchedCpus: matched,
    cpus: sorted,
  };
}

function buildResult(result, options) {
  if (options.action === 'summary') return summarize(result, options);
  if (options.action === 'threads') return listThreads(result, options);
  if (options.action === 'thread') return threadDetails(result, options);
  if (options.action === 'pids') return listPids(result, options);
  return listCpus(result, options);
}

async function run(options) {
  const input = resolveInput(options.input);
  const analysis = await analyzeInput(input, options.top);
  const payload = {
    ok: true,
    action: options.action,
    input: {
      file: input.name,
      bytes: input.size,
      format: analysis.format || 'unknown',
    },
    result: buildResult(analysis, options),
  };
  process.stdout.write(`${JSON.stringify(payload, null, 2)}\n`);
}

let action = 'summary';
try {
  const cli = parseArgs(process.argv.slice(2));
  if (cli.action) action = cli.action;
  if (cli.help) {
    process.stdout.write(HELP);
  } else if (cli.listActions) {
    process.stdout.write(`${JSON.stringify(ACTIONS, null, 2)}\n`);
  } else {
    if (cli.input === undefined) throw new Error('必须提供 --input <trace>');
    const options = normalizeOptions(cli);
    action = options.action;
    await run(options);
  }
} catch (error) {
  const message = error && error.message ? error.message : String(error);
  process.stdout.write(`${JSON.stringify({ ok: false, action, error: message }, null, 2)}\n`);
  process.exitCode = 1;
}
