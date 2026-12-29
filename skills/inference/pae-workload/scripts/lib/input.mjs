import fs from 'node:fs';
import path from 'node:path';
import { inspectZip, inspectZipFile } from './zip.mjs';

const MAX_TOTAL_ZIP_BYTES = (() => {
  const megabytes = Number(process.env.PAE_MAX_ZIP_UNCOMPRESSED_MB);
  return Number.isFinite(megabytes) && megabytes > 0
    ? Math.floor(megabytes * 1024 * 1024)
    : 1024 * 1024 * 1024;
})();

function isPlainObject(value) {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

function csvCell(value) {
  if (value === null || value === undefined) return '';
  const text = typeof value === 'object' ? JSON.stringify(value) : String(value);
  if (/[",\r\n]/.test(text)) return `"${text.replace(/"/g, '""')}"`;
  return text;
}

function columnsOfRows(rows) {
  const columns = [];
  const seen = new Set();
  for (const row of rows) {
    if (!isPlainObject(row)) continue;
    for (const key of Object.keys(row)) {
      if (seen.has(key)) continue;
      seen.add(key);
      columns.push(key);
    }
  }
  return columns;
}

function arraysEqual(a, b) {
  return a.length === b.length && a.every((value, index) => String(value) === String(b[index]));
}

export function rowsToCsv(rows, columns) {
  if (!Array.isArray(rows) || !rows.length) throw new Error('rows 必须是非空数组');
  let header = Array.isArray(columns) ? columns.map(String) : null;
  let dataRows = rows;
  if (isPlainObject(rows[0])) {
    header = header || columnsOfRows(rows);
    dataRows = rows.map((row) => header.map((key) => row[key]));
  } else if (Array.isArray(rows[0])) {
    const first = rows[0].map(String);
    if (header && arraysEqual(first, header)) {
      dataRows = rows.slice(1);
    } else if (!header) {
      const hasName = first.some((value) => value.trim().toLowerCase() === 'name');
      if (!hasName) {
        throw new Error('二维 rows 缺少 columns，且首行未包含 Name 表头');
      }
      header = first;
      dataRows = rows.slice(1);
    }
  } else {
    throw new Error('rows 仅支持对象数组或二维数组');
  }
  if (!header || !header.length) throw new Error('无法从 rows 推导列名');
  const lines = [header.map(csvCell).join(',')];
  for (const row of dataRows) {
    if (Array.isArray(row)) {
      lines.push(header.map((_, index) => csvCell(row[index])).join(','));
    } else if (isPlainObject(row)) {
      lines.push(header.map((key) => csvCell(row[key])).join(','));
    } else {
      throw new Error('rows 中混入了不支持的条目类型');
    }
  }
  return `${lines.join('\n')}\n`;
}

function apiTextFromRecord(record) {
  if (!isPlainObject(record)) return null;
  for (const key of ['api_text', 'apiText', 'api_csv', 'apiCsv']) {
    if (typeof record[key] === 'string') return record[key];
  }
  return null;
}

function rankCsv(raw, index) {
  if (typeof raw.csv === 'string') return raw.csv;
  if (typeof raw.text === 'string') return raw.text;
  if (typeof raw.content === 'string') return raw.content;
  if (Array.isArray(raw.rows)) return rowsToCsv(raw.rows, raw.columns);
  if (raw.data && Array.isArray(raw.data.rows)) {
    return rowsToCsv(raw.data.rows, raw.data.columns || raw.columns);
  }
  throw new Error(`第 ${index + 1} 个 rank 缺少 csv/text/rows`);
}

function rankCoordinates(raw, scanner) {
  const parsed = scanner.parseRankName(raw.dir || raw.name || raw.key) || {};
  const value = (key) => {
    const n = Number(raw[key]);
    return Number.isFinite(n) ? n : (parsed[key] || 0);
  };
  return {
    dp: value('dp'),
    pp: value('pp'),
    tp: value('tp'),
    dcp: value('dcp'),
    ep: value('ep'),
    rn: value('rn'),
  };
}

function uniqueKey(candidate, seen) {
  let key = String(candidate || '').trim() || 'rank';
  if (!seen.has(key)) {
    seen.add(key);
    return key;
  }
  let suffix = 2;
  while (seen.has(`${key}-${suffix}`)) suffix += 1;
  key = `${key}-${suffix}`;
  seen.add(key);
  return key;
}

function normalizeRanks(rawRanks, options, scanner, defaultName) {
  if (!Array.isArray(rawRanks) || !rawRanks.length) throw new Error('ranks 必须是非空数组');
  const seen = new Set();
  return rawRanks.map((raw, index) => {
    if (!isPlainObject(raw)) throw new Error(`第 ${index + 1} 个 rank 不是对象`);
    const dir = String(raw.dir || raw.name || raw.key || `rank-${index + 1}`);
    const key = uniqueKey(raw.key || dir, seen);
    const coordinates = rankCoordinates({ ...raw, dir }, scanner);
    if (raw.error) {
      return {
        key,
        dir,
        ...coordinates,
        error: String(raw.error),
      };
    }
    const normalized = {
      key,
      dir,
      ...coordinates,
      csv: rankCsv(raw, index),
    };
    const apiText = apiTextFromRecord(raw);
    if (apiText !== null) normalized.apiText = apiText;
    return normalized;
  });
}

function normalizeJsonPayload(data, options, scanner, fallbackName) {
  if (Array.isArray(data)) {
    const csv = rowsToCsv(data, options.columns);
    return {
      title: options.title || fallbackName || '离线负载分析',
      name: options.name || fallbackName || '离线负载分析',
      form: 'whole',
      ranks: [
        {
          key: options.rank || 'rank-1',
          dir: options.rank || fallbackName || 'rank-1',
          dp: 0,
          pp: 0,
          tp: 0,
          dcp: 0,
          ep: 0,
          rn: 0,
          csv,
        },
      ],
    };
  }
  if (!isPlainObject(data)) throw new Error('JSON 输入必须是对象或行数组');

  if (Array.isArray(data.ranks)) {
    const ranks = normalizeRanks(data.ranks, options, scanner, fallbackName);
    const form = data.form === 'run' ? 'run' : (data.form === 'whole' ? 'whole' : (ranks.length > 1 ? 'run' : 'whole'));
    return {
      title: options.title || data.title || data.name || fallbackName || '离线负载分析',
      name: options.name || data.name || fallbackName || '离线负载分析',
      form,
      ranks,
    };
  }

  let csv = null;
  if (typeof data.csv === 'string') csv = data.csv;
  else if (typeof data.text === 'string') csv = data.text;
  else if (typeof data.content === 'string') csv = data.content;
  else if (Array.isArray(data.rows)) csv = rowsToCsv(data.rows, data.columns);
  if (csv === null) {
    throw new Error('JSON 需要包含 ranks、csv/text/content 或 rows');
  }
  const rankName = options.rank || data.rankKey || data.dir || fallbackName || 'rank-1';
  const rank = {
    key: String(rankName),
    dir: String(data.dir || rankName),
    ...rankCoordinates(data, scanner),
    csv,
  };
  const apiText = apiTextFromRecord(data);
  if (apiText !== null) rank.apiText = apiText;
  return {
    title: options.title || data.title || data.name || fallbackName || '离线负载分析',
    name: options.name || data.name || fallbackName || '离线负载分析',
    form: 'whole',
    ranks: [rank],
  };
}

function zipGroups(zip) {
  const groups = new Map();
  for (const entry of zip.entries) {
    const parts = entry.name.split('/').filter(Boolean);
    const ascendIndex = parts.indexOf('ASCEND_PROFILER_OUTPUT');
    if (ascendIndex < 0) continue;
    const prefixParts = parts.slice(0, ascendIndex);
    const prefix = prefixParts.join('/');
    const groupKey = `${prefix}|ASCEND_PROFILER_OUTPUT`;
    if (!groups.has(groupKey)) {
      groups.set(groupKey, {
        prefix,
        dirName: prefixParts[prefixParts.length - 1] || 'profiler',
        files: [],
        fileEntries: new Map(),
      });
    }
    if (ascendIndex === parts.length - 2 && !entry.isDirectory) {
      const group = groups.get(groupKey);
      group.files.push(parts[parts.length - 1]);
      group.fileEntries.set(parts[parts.length - 1], entry);
    }
  }
  return [...groups.values()].sort((a, b) => a.prefix.localeCompare(b.prefix));
}

function rankFromZipGroup(group, scanner) {
  const rankInfo = scanner.parseRankName(group.dirName) || {};
  return {
    key: group.prefix || group.dirName,
    dir: group.dirName,
    dp: rankInfo.dp || 0,
    pp: rankInfo.pp || 0,
    tp: rankInfo.tp || 0,
    dcp: rankInfo.dcp || 0,
    ep: rankInfo.ep || 0,
    rn: rankInfo.rn || 0,
    kernel: scanner.pickKernelName(group.files),
  };
}

function apiStatisticName(group) {
  return [...group.fileEntries.keys()]
    .find((name) => name.toLowerCase() === 'api_statistic.csv');
}

function rankMatches(candidate, selector, index) {
  const value = String(selector);
  if (value === `#${index + 1}` || value === String(index + 1)) return true;
  if (value === candidate.key || value === candidate.dir) return true;
  return value === String(candidate.rn) && candidate.rn > 0;
}

async function loadZipInput(filePath, options, scanner, fallbackName) {
  const zip = inspectZipFile(filePath);
  const groups = zipGroups(zip);
  if (!groups.length) {
    throw new Error('ZIP 中缺少 ASCEND_PROFILER_OUTPUT，无法识别 Profiling 数据');
  }
  const candidates = groups.map((group) => {
    const rank = rankFromZipGroup(group, scanner);
    return {
      ...rank,
      error: rank.kernel ? null : scanner.ERR_MSG.noKernelCsv,
      group,
    };
  });
  let selected = candidates;
  let form = candidates.length > 1 ? 'run' : 'whole';
  if (options.rank) {
    selected = candidates.filter((candidate, index) => rankMatches(candidate, options.rank, index));
    if (!selected.length) {
      throw new Error(
        `未找到 rank "${options.rank}"，可选值: ${candidates.map((item) => item.key).join(', ')}`,
      );
    }
    form = 'whole';
  }
  if (form === 'whole' && selected[0].error) {
    throw new Error(`${selected[0].dir}: ${selected[0].error}`);
  }
  let plannedBytes = 0;
  for (const candidate of selected) {
    if (candidate.error) continue;
    const entries = candidate.group.fileEntries;
    plannedBytes += entries.get(candidate.kernel).uncompressedSize;
    const apiName = apiStatisticName(candidate.group);
    if (apiName) plannedBytes += entries.get(apiName).uncompressedSize;
  }
  if (plannedBytes > MAX_TOTAL_ZIP_BYTES) {
    throw new Error(
      `ZIP 选中条目解压总量超过上限 ${Math.floor(MAX_TOTAL_ZIP_BYTES / 1024 / 1024)} MB`,
    );
  }
  const seen = new Set();
  const ranks = [];
  for (const candidate of selected) {
    const key = uniqueKey(candidate.key, seen);
    const base = {
      key,
      dir: candidate.dir,
      dp: candidate.dp,
      pp: candidate.pp,
      tp: candidate.tp,
      dcp: candidate.dcp,
      ep: candidate.ep,
      rn: candidate.rn,
    };
    if (candidate.error) {
      ranks.push({ ...base, error: candidate.error });
      continue;
    }
    const csv = await zip.readText(candidate.group.fileEntries.get(candidate.kernel));
    const rank = { ...base, csv };
    const apiName = apiStatisticName(candidate.group);
    if (apiName) {
      rank.apiText = await zip.readText(candidate.group.fileEntries.get(apiName));
    }
    ranks.push(rank);
  }
  return {
    title: options.title || options.name || fallbackName || '离线负载分析',
    name: options.name || fallbackName || '离线负载分析',
    form,
    ranks,
  };
}

function readDirectoryEntries(directory) {
  try {
    return fs.readdirSync(directory, { withFileTypes: true });
  } catch (error) {
    throw new Error(`无法读取目录: ${path.basename(directory)}`, { cause: error });
  }
}

function directoryProfilerGroups(rootDirectory) {
  const groups = [];
  const pending = [rootDirectory];
  while (pending.length) {
    const current = pending.pop();
    const entries = readDirectoryEntries(current);
    const outputEntry = entries.find((entry) =>
      entry.isDirectory()
      && !entry.isSymbolicLink()
      && entry.name === 'ASCEND_PROFILER_OUTPUT');
    if (outputEntry) {
      const outputDirectory = path.join(current, outputEntry.name);
      const files = readDirectoryEntries(outputDirectory)
        .filter((entry) => entry.isFile() && !entry.isSymbolicLink())
        .map((entry) => entry.name);
      const relative = path.relative(rootDirectory, current).split(path.sep).join('/');
      groups.push({
        prefix: relative,
        dirName: path.basename(current) || path.basename(rootDirectory) || 'profiler',
        outputDirectory,
        files,
      });
      continue;
    }
    const childDirectories = entries
      .filter((entry) => entry.isDirectory() && !entry.isSymbolicLink())
      .sort((left, right) => right.name.localeCompare(left.name));
    for (const entry of childDirectories) {
      pending.push(path.join(current, entry.name));
    }
  }
  return groups.sort((left, right) => left.prefix.localeCompare(right.prefix));
}

function rankFromDirectoryGroup(group, scanner) {
  const rankInfo = scanner.parseRankName(group.dirName) || {};
  return {
    key: group.prefix || group.dirName,
    dir: group.dirName,
    dp: rankInfo.dp || 0,
    pp: rankInfo.pp || 0,
    tp: rankInfo.tp || 0,
    dcp: rankInfo.dcp || 0,
    ep: rankInfo.ep || 0,
    rn: rankInfo.rn || 0,
    kernel: scanner.pickKernelName(group.files),
    group,
  };
}

function readDirectoryText(filePath) {
  let buffer;
  try {
    buffer = fs.readFileSync(filePath);
  } catch (error) {
    throw new Error(`无法读取输入文件: ${path.basename(filePath)}`, { cause: error });
  }
  let text = buffer.toString('utf8');
  if (text.charCodeAt(0) === 0xfeff) text = text.slice(1);
  return { text, bytes: buffer.length };
}

function selectDirectoryCandidates(groups, options, scanner) {
  const candidates = groups.map((group) => {
    const rank = rankFromDirectoryGroup(group, scanner);
    return {
      ...rank,
      error: rank.kernel ? null : scanner.ERR_MSG.noKernelCsv,
    };
  });
  let selected = candidates;
  let form = candidates.length > 1 ? 'run' : 'whole';
  if (options.rank) {
    selected = candidates.filter((candidate, index) => rankMatches(candidate, options.rank, index));
    if (!selected.length) {
      throw new Error(
        `未找到 rank "${options.rank}"，可选值: ${candidates.map((item) => item.key).join(', ')}`,
      );
    }
    form = 'whole';
  }
  if (form === 'whole' && selected[0].error) {
    throw new Error(`${selected[0].dir}: ${selected[0].error}`);
  }
  return { selected, form };
}

function readDirectoryRank(candidate, seen) {
  const key = uniqueKey(candidate.key, seen);
  const base = {
    key,
    dir: candidate.dir,
    dp: candidate.dp,
    pp: candidate.pp,
    tp: candidate.tp,
    dcp: candidate.dcp,
    ep: candidate.ep,
    rn: candidate.rn,
  };
  if (candidate.error) return { rank: { ...base, error: candidate.error }, bytes: 0 };
  const kernel = readDirectoryText(path.join(candidate.group.outputDirectory, candidate.kernel));
  let bytes = kernel.bytes;
  const rank = { ...base, csv: kernel.text };
  const apiName = candidate.group.files
    .find((name) => name.toLowerCase() === 'api_statistic.csv');
  if (apiName) {
    const api = readDirectoryText(path.join(candidate.group.outputDirectory, apiName));
    bytes += api.bytes;
    rank.apiText = api.text;
  }
  return { rank, bytes };
}

function loadDirectoryInput(rootDirectory, options, scanner, fallbackName) {
  const groups = directoryProfilerGroups(rootDirectory);
  if (!groups.length) {
    throw new Error(`目录中未找到 ASCEND_PROFILER_OUTPUT: ${fallbackName}`);
  }
  const { selected, form } = selectDirectoryCandidates(groups, options, scanner);
  const seen = new Set();
  let bytes = 0;
  const ranks = selected.map((candidate) => {
    const read = readDirectoryRank(candidate, seen);
    bytes += read.bytes;
    return read.rank;
  });
  return {
    payload: {
      title: options.title || options.name || fallbackName || '离线负载分析',
      name: options.name || fallbackName || '离线负载分析',
      form,
      ranks,
    },
    bytes,
  };
}

function listDirectoryRanks(rootDirectory, scanner) {
  const groups = directoryProfilerGroups(rootDirectory);
  if (!groups.length) {
    const fallbackName = path.basename(rootDirectory) || 'profiling';
    throw new Error(`目录中未找到 ASCEND_PROFILER_OUTPUT: ${fallbackName}`);
  }
  return groups.map((group, index) => {
    const rank = rankFromDirectoryGroup(group, scanner);
    return {
      index: index + 1,
      key: rank.key,
      dir: rank.dir,
      dp: rank.dp,
      pp: rank.pp,
      tp: rank.tp,
      dcp: rank.dcp,
      ep: rank.ep,
      rn: rank.rn,
      kernel: rank.kernel,
      error: rank.kernel ? null : scanner.ERR_MSG.noKernelCsv,
    };
  });
}

function readUtf8(filePath) {
  let text;
  try {
    text = fs.readFileSync(filePath, 'utf8');
  } catch (error) {
    throw new Error(`无法读取输入文件: ${path.basename(filePath)}`, { cause: error });
  }
  if (text.charCodeAt(0) === 0xfeff) text = text.slice(1);
  return text;
}

function parseJsonFile(filePath) {
  const text = readUtf8(filePath);
  try {
    return JSON.parse(text);
  } catch (error) {
    throw new Error(`输入 JSON 无法解析: ${path.basename(filePath)}`, { cause: error });
  }
}

function loadBuffer(filePath) {
  try {
    return fs.readFileSync(filePath);
  } catch (error) {
    throw new Error(`无法读取输入文件: ${path.basename(filePath)}`, { cause: error });
  }
}

function detectKind(filePath, buffer) {
  const ext = path.extname(filePath).toLowerCase();
  if (ext === '.zip') return 'zip';
  if (ext === '.json') return 'json';
  if (ext === '.csv') return 'csv';
  if (buffer.length >= 4 && buffer.readUInt32LE(0) === 0x04034b50) return 'zip';
  const head = buffer.subarray(0, Math.min(buffer.length, 64)).toString('utf8').trimStart();
  if (head.startsWith('{') || head.startsWith('[')) return 'json';
  return 'csv';
}

function detectFileKind(filePath) {
  const fd = fs.openSync(filePath, 'r');
  try {
    const head = Buffer.alloc(64);
    const count = fs.readSync(fd, head, 0, head.length, 0);
    return detectKind(filePath, head.subarray(0, count));
  } finally {
    fs.closeSync(fd);
  }
}

export async function readInputFile(filePath, options, scanner) {
  let stat;
  try {
    stat = fs.statSync(filePath);
  } catch (error) {
    throw new Error(`无法读取输入文件: ${path.basename(filePath)}`, { cause: error });
  }
  if (stat.isDirectory()) {
    const fallbackName = path.basename(path.resolve(filePath)) || 'profiling';
    const normalized = loadDirectoryInput(filePath, options, scanner, fallbackName);
    return {
      ...normalized.payload,
      source: {
        kind: 'directory',
        file: path.basename(filePath) || fallbackName,
        bytes: normalized.bytes,
      },
    };
  }
  const fallbackName = path.basename(filePath, path.extname(filePath));
  const kind = detectFileKind(filePath);
  if (kind === 'zip') {
    const normalized = await loadZipInput(filePath, options, scanner, fallbackName);
    return {
      ...normalized,
      source: {
        kind,
        file: path.basename(filePath),
        bytes: stat.size,
      },
    };
  }
  const buffer = loadBuffer(filePath);
  let normalized;
  if (kind === 'json') {
    let data;
    try {
      data = JSON.parse(buffer.toString('utf8').replace(/^\uFEFF/, ''));
    } catch (error) {
      throw new Error(`输入 JSON 无法解析: ${path.basename(filePath)}`, { cause: error });
    }
    normalized = normalizeJsonPayload(data, options, scanner, fallbackName);
  } else {
    const csv = buffer.toString('utf8').replace(/^\uFEFF/, '');
    const rankName = options.rank || fallbackName || 'rank-1';
    normalized = {
      title: options.title || options.name || fallbackName || '离线负载分析',
      name: options.name || fallbackName || '离线负载分析',
      form: 'whole',
      ranks: [
        {
          key: String(rankName),
          dir: String(rankName),
          dp: 0,
          pp: 0,
          tp: 0,
          dcp: 0,
          ep: 0,
          rn: 0,
          csv,
        },
      ],
    };
  }
  return {
    ...normalized,
    source: {
      kind,
      file: path.basename(filePath),
      bytes: buffer.length,
    },
  };
}

export function listInputRanks(filePath, options, scanner) {
  let stat;
  try {
    stat = fs.statSync(filePath);
  } catch (error) {
    throw new Error(`无法读取输入文件: ${path.basename(filePath)}`, { cause: error });
  }
  if (stat.isDirectory()) return listDirectoryRanks(filePath, scanner);
  const buffer = loadBuffer(filePath);
  const kind = detectKind(filePath, buffer);
  if (kind === 'zip') {
    const zip = inspectZip(buffer);
    const groups = zipGroups(zip);
    if (!groups.length) throw new Error('ZIP 中缺少 ASCEND_PROFILER_OUTPUT');
    return groups.map((group, index) => {
      const info = rankFromZipGroup(group, scanner);
      return {
        index: index + 1,
        ...info,
        error: info.kernel ? null : scanner.ERR_MSG.noKernelCsv,
      };
    });
  }
  if (kind === 'json') {
    const data = parseJsonFile(filePath);
    const fallbackName = path.basename(filePath, path.extname(filePath));
    const normalized = normalizeJsonPayload(data, options, scanner, fallbackName);
    return normalized.ranks.map((rank, index) => ({
      index: index + 1,
      key: rank.key,
      dir: rank.dir,
      dp: rank.dp,
      pp: rank.pp,
      tp: rank.tp,
      dcp: rank.dcp,
      ep: rank.ep,
      rn: rank.rn,
      kernel: rank.error ? null : 'embedded-csv',
      error: rank.error || null,
    }));
  }
  const fallbackName = path.basename(filePath, path.extname(filePath));
  return [
    {
      index: 1,
      key: options.rank || fallbackName,
      dir: options.rank || fallbackName,
      dp: 0,
      pp: 0,
      tp: 0,
      dcp: 0,
      ep: 0,
      rn: 0,
      kernel: path.basename(filePath),
      error: null,
    },
  ];
}
