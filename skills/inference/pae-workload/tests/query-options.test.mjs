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

const RANK0_CSV = [
  'Name,Start Time(us),Duration(us)',
  'KernelA,100,10',
  'KernelA,200,20',
  'KernelA,300,30',
].join('\n');

const RANK1_CSV = [
  'Name,Start Time(us),Duration(us)',
  'KernelA,150,15',
  'KernelA,200,25',
].join('\n');

function runAnalyze(args, parseJson = true) {
  const completed = spawnSync(process.execPath, [ANALYZE_PATH, ...args], {
    encoding: 'utf8',
  });
  let json = null;
  if (parseJson) {
    try {
      json = JSON.parse(completed.stdout);
    } catch {
      assert.fail(`analyze.mjs did not return JSON: stdout=${completed.stdout}\nstderr=${completed.stderr}`);
    }
  }
  return { status: completed.status, json, stdout: completed.stdout, stderr: completed.stderr };
}

function withQueryInput(fn) {
  const directory = mkdtempSync(path.join(tmpdir(), 'pae-workload-query-options-'));
  const input = path.join(directory, 'query.json');
  writeFileSync(input, JSON.stringify({
    title: 'Query option test',
    name: 'Query option test',
    form: 'run',
    ranks: [
      {
        key: 'rank0',
        dir: 'dp0_pp0_tp0_dcp0_ep0_rank0_demo_ascend_pt',
        pp: 0,
        tp: 0,
        ep: 0,
        rn: 0,
        csv: RANK0_CSV,
      },
      {
        key: 'rank1',
        dir: 'dp0_pp0_tp1_dcp0_ep0_rank1_demo_ascend_pt',
        pp: 0,
        tp: 1,
        ep: 0,
        rn: 1,
        csv: RANK1_CSV,
      },
    ],
  }));
  try {
    return fn(input);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
}

test('help lists first-class index, t0 and t1 options', () => {
  const result = runAnalyze(['--help'], false);
  assert.equal(result.status, 0);
  assert.match(result.stdout, /--index <n>/);
  assert.match(result.stdout, /--t0 <us>/);
  assert.match(result.stdout, /--t1 <us>/);
});

test('instances applies t0 and t1 to the selected cards', () => {
  withQueryInput((input) => {
    const result = runAnalyze([
      '--input', input,
      '--action', 'instances',
      '--q', 'KernelA',
      '--cards', 'rank0,rank1',
      '--t0', '180',
      '--t1', '220',
    ]);

    assert.equal(result.status, 0);
    assert.equal(result.json.ok, true);
    assert.equal(result.json.result.t0, 180);
    assert.equal(result.json.result.t1, 220);
    assert.equal(result.json.result.cards.length, 2);
    assert.deepEqual(
      result.json.result.cards.map((card) => card.n),
      [1, 1],
    );
    assert.deepEqual(
      result.json.result.cards.map((card) => card.instances[0].startUs),
      [200, 200],
    );
  });
});

test('align sends index to align_op and returns only the selected invocation', () => {
  withQueryInput((input) => {
    const result = runAnalyze([
      '--input', input,
      '--action', 'align',
      '--q', 'KernelA',
      '--index', '2',
    ]);

    assert.equal(result.status, 0);
    assert.equal(result.json.ok, true);
    assert.equal(result.json.result.by, 'index');
    assert.equal(result.json.result.index, 2);
    assert.equal(result.json.result.names.length, 1);
    assert.equal(result.json.result.names[0].groups.length, 1);
    const group = result.json.result.names[0].groups[0];
    assert.equal(group.index, 2);
    assert.equal(group.n, 2);
    assert.deepEqual(
      group.cards.map((card) => card.startUs),
      [200, 200],
    );
  });
});

test('invalid index and time-window options fail instead of being ignored', () => {
  withQueryInput((input) => {
    const badIndex = runAnalyze([
      '--input', input,
      '--action', 'align',
      '--q', 'KernelA',
      '--index', 'abc',
    ]);
    assert.equal(badIndex.status, 1);
    assert.equal(badIndex.json.ok, false);
    assert.match(badIndex.json.error, /--index/);

    const badTime = runAnalyze([
      '--input', input,
      '--action', 'instances',
      '--q', 'KernelA',
      '--t0', 'not-a-number',
    ]);
    assert.equal(badTime.status, 1);
    assert.equal(badTime.json.ok, false);
    assert.match(badTime.json.error, /--t0/);

    const reversed = runAnalyze([
      '--input', input,
      '--action', 'instances',
      '--q', 'KernelA',
      '--t0', '200',
      '--t1', '100',
    ]);
    assert.equal(reversed.status, 1);
    assert.equal(reversed.json.ok, false);
    assert.match(reversed.json.error, /--t0.*--t1/);
  });
});
