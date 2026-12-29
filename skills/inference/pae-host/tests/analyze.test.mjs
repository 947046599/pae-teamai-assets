import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';

const TEST_DIR = path.dirname(fileURLToPath(import.meta.url));
const SKILL_ROOT = path.resolve(TEST_DIR, '..');
const ANALYZE_PATH = path.join(SKILL_ROOT, 'scripts', 'analyze.mjs');
const FIXTURE = path.join(TEST_DIR, 'fixtures', 'sample.ftrace');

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

function storedZip(files) {
  const localParts = [];
  const centralParts = [];
  let localOffset = 0;
  for (const file of files) {
    const name = Buffer.from(file.name);
    const data = Buffer.from(file.data);
    const checksum = crc32(data);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt32LE(checksum, 14);
    local.writeUInt32LE(data.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(name.length, 26);
    localParts.push(local, name, data);

    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt32LE(checksum, 16);
    central.writeUInt32LE(data.length, 20);
    central.writeUInt32LE(data.length, 24);
    central.writeUInt16LE(name.length, 28);
    central.writeUInt32LE(localOffset, 42);
    centralParts.push(central, name);
    localOffset += local.length + name.length + data.length;
  }
  const central = Buffer.concat(centralParts);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(files.length, 8);
  end.writeUInt16LE(files.length, 10);
  end.writeUInt32LE(central.length, 12);
  end.writeUInt32LE(localOffset, 16);
  return Buffer.concat([...localParts, central, end]);
}

function runAnalyze(args) {
  const completed = spawnSync(process.execPath, [ANALYZE_PATH, ...args], {
    encoding: 'utf8',
  });
  let json;
  try {
    json = JSON.parse(completed.stdout);
  } catch {
    assert.fail(`analyze.mjs did not return JSON: stdout=${completed.stdout}\nstderr=${completed.stderr}`);
  }
  return { status: completed.status, json };
}

function withTempFile(name, text, fn) {
  const directory = mkdtempSync(path.join(tmpdir(), 'pae-host-test-'));
  const filePath = path.join(directory, name);
  writeFileSync(filePath, text);
  try {
    return fn(filePath);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
}

test('summary parses the sample ftrace fixture', () => {
  const { status, json } = runAnalyze([
    '--input', FIXTURE,
    '--action', 'summary',
    '--top', '5',
  ]);

  assert.equal(status, 0);
  assert.equal(json.ok, true);
  assert.equal(json.action, 'summary');
  assert.equal(json.input.format, 'ftrace');
  assert.equal(json.result.summary.threadCount, 2);
  assert.equal(json.result.summary.taskCount, 3);
  assert.equal(json.result.topThreads.length, 2);
  assert.equal(json.result.topThreads[0].comm, 'python');
  assert.equal(json.result.topThreads[0].pidCount, 2);
  assert.equal(json.result.topThreads[0].runningUs, 38900);
});

test('threads sorts by preemptUs', () => {
  const { status, json } = runAnalyze([
    '--input', FIXTURE,
    '--action', 'threads',
    '--sort', 'preemptUs',
    '--top', '1',
  ]);

  assert.equal(status, 0);
  assert.equal(json.result.sort, 'preemptUs');
  assert.equal(json.result.threads.length, 1);
  assert.equal(json.result.threads[0].comm, 'python');
  assert.equal(json.result.threads[0].preemptUs, 5000);
});

test('thread returns pid details with byCpu, preemptBy and irqBy', () => {
  const { status, json } = runAnalyze([
    '--input', FIXTURE,
    '--action', 'thread',
    '--name', 'python',
    '--pid-top', '1',
  ]);

  assert.equal(status, 0);
  assert.equal(json.result.matches.length, 1);
  assert.equal(json.result.matches[0].pids.length, 1);
  const pid = json.result.matches[0].pids[0];
  assert.equal(typeof pid.byCpu, 'object');
  assert.ok(Array.isArray(pid.preemptBy));
  assert.ok(Array.isArray(pid.irqBy));
  assert.equal(pid.irqBy[0].name, 'timer');
  assert.equal(pid.irqBy[0].us, 100);
});

test('pids filters by CPU and includes cpuMetrics', () => {
  const { status, json } = runAnalyze([
    '--input', FIXTURE,
    '--action', 'pids',
    '--cpu', '0',
    '--top', '5',
  ]);

  assert.equal(status, 0);
  assert.equal(json.result.cpu, 0);
  assert.equal(json.result.pids.length, 2);
  for (const row of json.result.pids) {
    assert.ok(row.cpuMetrics);
    assert.equal(row.cpu, 0);
  }
});

test('cpus aggregates per-CPU metrics with the requested sort', () => {
  const { status, json } = runAnalyze([
    '--input', FIXTURE,
    '--action', 'cpus',
    '--sort', 'irqUs',
    '--top', '5',
  ]);

  assert.equal(status, 0);
  assert.equal(json.result.sort, 'irqUs');
  assert.equal(json.result.cpus.length, 2);
  assert.equal(json.result.cpus[0].cpu, 0);
  assert.equal(json.result.cpus[0].irqUs, 100);
});

test('rejects malformed input and tables missing required columns', () => {
  withTempFile('invalid.ftrace', 'not a trace\n', (filePath) => {
    const { status, json } = runAnalyze(['--input', filePath]);
    assert.equal(status, 1);
    assert.equal(json.ok, false);
    assert.match(json.error, /分析失败/);
  });

  withTempFile('missing-columns.csv', 'foo,bar\n1,2\n', (filePath) => {
    const { status, json } = runAnalyze(['--input', filePath]);
    assert.equal(status, 1);
    assert.equal(json.ok, false);
    assert.match(json.error, /分析失败/);
  });
});

test('rejects invalid CLI options', () => {
  const badTop = runAnalyze(['--input', FIXTURE, '--top', '0']);
  assert.equal(badTop.status, 1);
  assert.equal(badTop.json.ok, false);
  assert.match(badTop.json.error, /正整数/);

  const badCpu = runAnalyze([
    '--input', FIXTURE,
    '--action', 'summary',
    '--cpu', '0',
  ]);
  assert.equal(badCpu.status, 1);
  assert.equal(badCpu.json.ok, false);
  assert.match(badCpu.json.error, /只能用于/);

  const badSort = runAnalyze([
    '--input', FIXTURE,
    '--sort', 'notAMetric',
  ]);
  assert.equal(badSort.status, 1);
  assert.equal(badSort.json.ok, false);
  assert.match(badSort.json.error, /不适用于/);
});

test('supports gzip, perf script, Chrome trace JSON and csv inputs', () => {
  withTempFile('sample.ftrace.gz', gzipSync(readFileSync(FIXTURE)), (filePath) => {
    const { status, json } = runAnalyze(['--input', filePath, '--action', 'summary']);
    assert.equal(status, 0);
    assert.equal(json.ok, true);
    assert.equal(json.input.format, 'ftrace');
  });

  const perf = [
    '            python  100 [000] 1.000000: sched:sched_switch: prev_comm=python prev_pid=100 prev_prio=120 prev_state=S ==> next_comm=bash next_pid=7 next_prio=120',
    '              bash    7 [000] 1.005000: sched:sched_switch: prev_comm=bash prev_pid=7 prev_prio=120 prev_state=S ==> next_comm=swapper/0 next_pid=0 next_prio=120',
  ].join('\n');
  withTempFile('perf.txt', perf, (filePath) => {
    const { status, json } = runAnalyze(['--input', filePath, '--action', 'summary']);
    assert.equal(status, 0);
    assert.equal(json.input.format, 'perf-script');
    assert.equal(json.result.topThreads[0].comm, 'bash');
  });

  const chrome = {
    traceEvents: [
      {
        name: 'sched_switch', cat: 'sched', ph: 'i', ts: 0, pid: 1, tid: 1,
        args: { prev_comm: 'swapper/0', prev_pid: 0, prev_state: 'R', next_comm: 'worker', next_pid: 9 },
      },
      {
        name: 'sched_switch', cat: 'sched', ph: 'i', ts: 2000, pid: 9, tid: 9,
        args: { prev_comm: 'worker', prev_pid: 9, prev_state: 'S', next_comm: 'swapper/0', next_pid: 0 },
      },
    ],
  };
  withTempFile('trace.json', JSON.stringify(chrome), (filePath) => {
    const { status, json } = runAnalyze(['--input', filePath, '--action', 'summary']);
    assert.equal(status, 0);
    assert.equal(json.input.format, 'chrome-json');
    assert.equal(json.result.topThreads[0].comm, 'worker');
    assert.equal(json.result.topThreads[0].runningUs, 2000);
  });

  const csv = 'comm,pid,runningUs,preemptUs\npython,100,1000,100\n';
  withTempFile('host.csv', csv, (filePath) => {
    const { status, json } = runAnalyze(['--input', filePath, '--action', 'summary']);
    assert.equal(status, 0);
    assert.equal(json.input.format, 'csv');
    assert.equal(json.result.topThreads[0].comm, 'python');
    assert.equal(json.result.topThreads[0].runningUs, 1000);
  });
});

test('supports xlsx, zip and pre-parsed JSON inputs', () => {
  const sheet = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>',
    '<row r="1"><c r="A1" t="inlineStr"><is><t>comm</t></is></c><c r="B1" t="inlineStr"><is><t>pid</t></is></c><c r="C1" t="inlineStr"><is><t>runningUs</t></is></c></row>',
    '<row r="2"><c r="A2" t="inlineStr"><is><t>python</t></is></c><c r="B2"><v>100</v></c><c r="C2"><v>1000</v></c></row>',
    '</sheetData></worksheet>',
  ].join('');
  const xlsx = storedZip([{ name: 'xl/worksheets/sheet1.xml', data: sheet }]);
  withTempFile('host.xlsx', xlsx, (filePath) => {
    const { status, json } = runAnalyze(['--input', filePath, '--action', 'summary']);
    assert.equal(status, 0);
    assert.equal(json.input.format, 'xlsx');
    assert.equal(json.result.topThreads[0].comm, 'python');
    assert.equal(json.result.topThreads[0].runningUs, 1000);
  });

  const zip = storedZip([{ name: 'sample.ftrace', data: readFileSync(FIXTURE) }]);
  withTempFile('trace.zip', zip, (filePath) => {
    const { status, json } = runAnalyze(['--input', filePath, '--action', 'summary']);
    assert.equal(status, 0);
    assert.equal(json.input.format, 'ftrace');
    assert.equal(json.result.topThreads[0].comm, 'python');
  });

  const preparsed = {
    ok: true,
    format: 'preparsed',
    summary: { threadCount: 1, taskCount: 1, warnings: [] },
    threads: [{
      comm: 'worker',
      runningUs: 1234,
      sleepingUs: 0,
      runnableUs: 0,
      preemptUs: 0,
      preemptCount: 0,
      resourceUs: 0,
      resourceCount: 0,
      irqUs: 0,
      irqCount: 0,
      switches: 1,
      migrations: 0,
      pidCount: 1,
      pids: [],
    }],
  };
  withTempFile('preparsed.json', JSON.stringify(preparsed), (filePath) => {
    const { status, json } = runAnalyze(['--input', filePath, '--action', 'summary']);
    assert.equal(status, 0);
    assert.equal(json.input.format, 'preparsed');
    assert.equal(json.result.topThreads[0].comm, 'worker');
    assert.equal(json.result.topThreads[0].runningUs, 1234);
  });
});
