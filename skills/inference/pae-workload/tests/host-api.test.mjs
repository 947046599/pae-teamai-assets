import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const TEST_DIR = path.dirname(fileURLToPath(import.meta.url));
const SKILL_ROOT = path.resolve(TEST_DIR, '..');
const ANALYZE_PATH = path.join(SKILL_ROOT, 'scripts', 'analyze.mjs');

const KERNEL_CSV = [
  'Name,Start Time(us),Duration(us)',
  'KernelA,100,10',
  'KernelB,120,5',
].join('\n');

const API_CSV = [
  'API Name,Level,Time(us),Count,Avg(us),Min(us),Max(us)',
  'aclnnMatMul,acl,1000,10,100,80,150',
  'aclnnCast,acl,300,3,100,50,140',
  'HcclAllReduce,communication,500,5,100,90,110',
].join('\n');

const CRC_TABLE = new Uint32Array(256);
for (let index = 0; index < CRC_TABLE.length; index += 1) {
  let value = index;
  for (let bit = 0; bit < 8; bit += 1) {
    value = value & 1 ? 0xedb88320 ^ (value >>> 1) : value >>> 1;
  }
  CRC_TABLE[index] = value >>> 0;
}

function crc32(buffer) {
  let value = 0xffffffff;
  for (const byte of buffer) {
    value = CRC_TABLE[(value ^ byte) & 0xff] ^ (value >>> 8);
  }
  return (value ^ 0xffffffff) >>> 0;
}

function buildStoredZip(files) {
  const localParts = [];
  const centralParts = [];
  let localOffset = 0;
  for (const file of files) {
    const name = Buffer.from(file.name.replaceAll('\\', '/'));
    const data = Buffer.isBuffer(file.data) ? file.data : Buffer.from(file.data);
    const checksum = crc32(data);

    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0, 6);
    local.writeUInt16LE(0, 8);
    local.writeUInt16LE(0, 10);
    local.writeUInt16LE(0, 12);
    local.writeUInt32LE(checksum, 14);
    local.writeUInt32LE(data.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(name.length, 26);
    local.writeUInt16LE(0, 28);
    localParts.push(local, name, data);

    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(0, 8);
    central.writeUInt16LE(0, 10);
    central.writeUInt16LE(0, 12);
    central.writeUInt16LE(0, 14);
    central.writeUInt32LE(checksum, 16);
    central.writeUInt32LE(data.length, 20);
    central.writeUInt32LE(data.length, 24);
    central.writeUInt16LE(name.length, 28);
    central.writeUInt16LE(0, 30);
    central.writeUInt16LE(0, 32);
    central.writeUInt16LE(0, 34);
    central.writeUInt16LE(0, 36);
    central.writeUInt32LE(0, 38);
    central.writeUInt32LE(localOffset, 42);
    centralParts.push(central, name);
    localOffset += local.length + name.length + data.length;
  }

  const centralSize = centralParts.reduce((total, part) => total + part.length, 0);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(0, 4);
  eocd.writeUInt16LE(0, 6);
  eocd.writeUInt16LE(files.length, 8);
  eocd.writeUInt16LE(files.length, 10);
  eocd.writeUInt32LE(centralSize, 12);
  eocd.writeUInt32LE(localOffset, 16);
  eocd.writeUInt16LE(0, 20);
  return Buffer.concat([...localParts, ...centralParts, eocd]);
}

function runAnalyze(args) {
  const completed = spawnSync(process.execPath, [ANALYZE_PATH, ...args], {
    encoding: 'utf8',
  });
  let json;
  try {
    json = JSON.parse(completed.stdout);
  } catch {
    assert.fail(`analyze.mjs 未返回 JSON: stdout=${completed.stdout}\nstderr=${completed.stderr}`);
  }
  return { status: completed.status, json, stderr: completed.stderr };
}

function withTempDir(fn) {
  const directory = mkdtempSync(path.join(tmpdir(), 'pae-workload-host-api-'));
  try {
    return fn(directory);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
}

function writeMultiRankJson(directory, withApi = true) {
  const filePath = path.join(directory, 'multi-rank.json');
  const ranks = [
    {
      key: 'rank0',
      dir: 'dp0_pp0_tp0_dcp0_ep0_rank0_demo_ascend_pt',
      pp: 0,
      tp: 0,
      ep: 0,
      rn: 0,
      csv: KERNEL_CSV,
    },
    {
      key: 'rank1',
      dir: 'dp0_pp0_tp1_dcp0_ep0_rank1_demo_ascend_pt',
      pp: 0,
      tp: 1,
      ep: 0,
      rn: 1,
      csv: KERNEL_CSV,
    },
  ];
  if (withApi) {
    ranks[0].api_text = API_CSV;
    ranks[1].api_text = API_CSV.replace('1000', '700');
  }
  writeFileSync(filePath, JSON.stringify({
    title: 'Host API 测试',
    name: 'Host API 测试',
    form: 'run',
    ranks,
  }));
  return filePath;
}

test('动作列表包含三个 Host API 查询', () => {
  const { status, json } = runAnalyze(['--list-actions']);
  assert.equal(status, 0);
  assert.ok(json.includes('get-host-apis'));
  assert.ok(json.includes('search-host-apis'));
  assert.ok(json.includes('compare-host-apis'));
});

test('JSON 输入支持 Host API 汇总、过滤、搜索与跨卡比较', () => {
  withTempDir((directory) => {
    const input = writeMultiRankJson(directory);

    const top = runAnalyze([
      '--input', input,
      '--action', 'get-host-apis',
      '--card', 'rank0',
      '--top', '2',
    ]);
    assert.equal(top.status, 0);
    assert.equal(top.json.ok, true);
    assert.equal(top.json.result.source, 'api_statistic.csv');
    assert.equal(top.json.result.totalUs, 1800);
    assert.equal(top.json.result.ops.length, 2);
    assert.equal(top.json.result.ops[0].name, 'aclnnMatMul');
    assert.equal(top.json.result.ops[0].durUs, 1000);

    const filtered = runAnalyze([
      '--input', input,
      '--action', 'get-host-apis',
      '--card', 'rank0',
      '--level', 'communication',
    ]);
    assert.equal(filtered.status, 0);
    assert.equal(filtered.json.result.totalUs, 500);
    assert.equal(filtered.json.result.ops[0].name, 'HcclAllReduce');

    const searched = runAnalyze([
      '--input', input,
      '--action', 'search-host-apis',
      '--card', 'rank0',
      '--q', 'cast',
    ]);
    assert.equal(searched.status, 0);
    assert.equal(searched.json.result.n, 1);
    assert.equal(searched.json.result.ops[0].name, 'aclnnCast');
    assert.equal(searched.json.result.ops[0].avgUs, 100);

    const compared = runAnalyze([
      '--input', input,
      '--action', 'compare-host-apis',
      '--cards', 'rank0,rank1',
      '--q', 'aclnnMatMul',
    ]);
    assert.equal(compared.status, 0);
    assert.equal(compared.json.result.cards.length, 2);
    const totals = Object.fromEntries(
      compared.json.result.cards.map((card) => [card.cardKey, card.totalUs]),
    );
    assert.deepEqual(totals, { rank0: 1000, rank1: 700 });
  });
});

test('ZIP 输入会自动读取同 rank 的 api_statistic.csv', () => {
  withTempDir((directory) => {
    const zipPath = path.join(directory, 'profiling.zip');
    const zip = buildStoredZip([
      {
        name: 'run0/ASCEND_PROFILER_OUTPUT/kernel_details.csv',
        data: KERNEL_CSV,
      },
      {
        name: 'run0/ASCEND_PROFILER_OUTPUT/api_statistic.csv',
        data: API_CSV,
      },
    ]);
    writeFileSync(zipPath, zip);
    const result = runAnalyze([
      '--input', zipPath,
      '--action', 'get-host-apis',
      '--card', 'run0',
      '--top', '1',
    ]);
    assert.equal(result.status, 0);
    assert.equal(result.json.ok, true);
    assert.equal(result.json.result.source, 'api_statistic.csv');
    assert.equal(result.json.result.totalUs, 1800);
    assert.equal(result.json.result.ops[0].name, 'aclnnMatMul');
  });
});

test('缺少 api_statistic.csv 时只让 Host API 查询报错', () => {
  withTempDir((directory) => {
    const input = writeMultiRankJson(directory, false);
    const overview = runAnalyze([
      '--input', input,
      '--action', 'overview',
      '--card', 'rank0',
    ]);
    assert.equal(overview.status, 0);
    assert.equal(overview.json.ok, true);

    const result = runAnalyze([
      '--input', input,
      '--action', 'get-host-apis',
      '--card', 'rank0',
    ]);
    assert.equal(result.status, 1);
    assert.equal(result.json.ok, false);
    assert.match(result.json.error, /api_statistic\.csv/);
  });
});
