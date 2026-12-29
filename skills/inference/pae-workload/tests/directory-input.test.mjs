import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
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
].join('\n');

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
  const directory = mkdtempSync(path.join(tmpdir(), 'pae-workload-directory-'));
  try {
    return fn(directory);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
}

function writeProfilerOutput(parent, options = {}) {
  const outputDir = path.join(parent, 'ASCEND_PROFILER_OUTPUT');
  mkdirSync(outputDir, { recursive: true });
  if (options.kernel !== false) {
    writeFileSync(path.join(outputDir, options.kernelName || 'kernel_details.csv'), KERNEL_CSV);
  }
  if (options.api !== false) {
    writeFileSync(path.join(outputDir, 'api_statistic.csv'), options.apiText || API_CSV);
  }
  return outputDir;
}

test('目录输入支持根目录的 overview 和 Host API 查询', () => {
  withTempDir((directory) => {
    const inputDir = path.join(directory, 'profiling');
    writeProfilerOutput(inputDir);

    const overview = runAnalyze([
      '--input', inputDir,
      '--action', 'overview',
    ]);
    assert.equal(overview.status, 0);
    assert.equal(overview.json.ok, true);
    assert.equal(overview.json.input.kind, 'directory');
    assert.equal(overview.json.input.form, 'whole');
    assert.equal(overview.json.input.ranks, 1);

    const host = runAnalyze([
      '--input', inputDir,
      '--action', 'get-host-apis',
      '--top', '1',
    ]);
    assert.equal(host.status, 0);
    assert.equal(host.json.ok, true);
    assert.equal(host.json.result.source, 'api_statistic.csv');
    assert.equal(host.json.result.totalUs, 1300);
    assert.equal(host.json.result.ops[0].name, 'aclnnMatMul');
  });
});

test('目录输入递归识别多 rank 并联动 Host API 对比', () => {
  withTempDir((directory) => {
    const inputDir = path.join(directory, 'profiling');
    const groupDir = path.join(inputDir, 'nested');
    writeProfilerOutput(
      path.join(groupDir, 'dp0_pp0_tp0_dcp0_ep0_rank0_demo_ascend_pt'),
    );
    writeProfilerOutput(
      path.join(groupDir, 'dp0_pp0_tp1_dcp0_ep0_rank1_demo_ascend_pt'),
      { apiText: API_CSV.replace('1000', '700') },
    );

    const compared = runAnalyze([
      '--input', inputDir,
      '--action', 'compare-host-apis',
      '--q', 'aclnnMatMul',
    ]);
    assert.equal(compared.status, 0);
    assert.equal(compared.json.ok, true);
    assert.equal(compared.json.input.kind, 'directory');
    assert.equal(compared.json.input.form, 'run');
    assert.equal(compared.json.input.ranks, 2);
    assert.equal(compared.json.result.cards.length, 2);
    assert.deepEqual(
      compared.json.result.cards.map((card) => card.totalUs).sort((a, b) => a - b),
      [700, 1000],
    );
  });
});

test('目录输入支持 --rank 过滤单个 rank', () => {
  withTempDir((directory) => {
    const inputDir = path.join(directory, 'profiling');
    writeProfilerOutput(
      path.join(inputDir, 'dp0_pp0_tp0_dcp0_ep0_rank0_demo_ascend_pt'),
    );
    writeProfilerOutput(
      path.join(inputDir, 'dp0_pp0_tp1_dcp0_ep0_rank1_demo_ascend_pt'),
      { apiText: API_CSV.replace('1000', '700') },
    );

    const result = runAnalyze([
      '--input', inputDir,
      '--rank', '#2',
      '--action', 'get-host-apis',
    ]);
    assert.equal(result.status, 0);
    assert.equal(result.json.ok, true);
    assert.equal(result.json.input.ranks, 1);
    assert.match(result.json.input.selectedRank, /rank1_demo_ascend_pt$/);
    assert.equal(result.json.result.totalUs, 1000);
  });
});

test('目录缺少 ASCEND_PROFILER_OUTPUT 时明确报错', () => {
  withTempDir((directory) => {
    const inputDir = path.join(directory, 'profiling');
    mkdirSync(path.join(inputDir, 'unrelated'), { recursive: true });
    const result = runAnalyze([
      '--input', inputDir,
      '--action', 'snapshot',
    ]);
    assert.equal(result.status, 1);
    assert.equal(result.json.ok, false);
    assert.match(result.json.error, /ASCEND_PROFILER_OUTPUT/);
  });
});

test('ASCEND_PROFILER_OUTPUT 缺少 kernel 文件时沿用既有错误', () => {
  withTempDir((directory) => {
    const inputDir = path.join(directory, 'profiling');
    writeProfilerOutput(inputDir, { kernel: false });
    const result = runAnalyze([
      '--input', inputDir,
      '--action', 'snapshot',
    ]);
    assert.equal(result.status, 1);
    assert.equal(result.json.ok, false);
    assert.match(result.json.error, /该目录缺少 kernel_detail\*\.csv，无法解析/);
  });
});
