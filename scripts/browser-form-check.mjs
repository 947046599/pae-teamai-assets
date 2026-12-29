#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const GENERATE = path.join(
  ROOT, 'skills', 'inference', 'pae-html-workbench', 'scripts', 'generate.mjs',
);
const FTRACE = fs.readFileSync(
  path.join(ROOT, 'skills', 'inference', 'pae-host', 'tests', 'fixtures', 'sample.ftrace'),
  'utf8',
);
const KERNEL_CSV = [
  'Name,Start Time(us),Duration(us)',
  'KernelA,100,10',
  'KernelB,120,5',
].join('\n');
const SERVICE_LOG = [
  'max_num_batched_tokens=4096',
  'max_num_seqs=128',
  'max_model_len=8192',
].join('\n');
const STATS = 'TTFT(ms): mean=100 p50=90 p90=120\nTPOT(ms): mean=10 p50=9 p90=12';
const PLOT_HTML = [
  '<script>Plotly.newPlot("plot",[',
  '{"hovertext":[',
  '"TTFT(s): 0.00→0.10=0.10<br>Decode(s): 0.10→1.10=1.00<br>E2E(s): 0.00→1.10=1.10",',
  '"TTFT(s): 0.05→0.15=0.10<br>Decode(s): 0.15→1.45=1.30<br>E2E(s): 0.05→1.45=1.40"',
  ']},{"hovertext":["Concurrency"],"x":[0,1],"y":[2,4]}',
  '],{},{});</script>',
].join('');

function findBrowser() {
  const candidates = [
    process.env.BROWSER_PATH,
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
    '/usr/bin/google-chrome',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  ].filter(Boolean);
  const found = candidates.find((candidate) => fs.existsSync(candidate));
  if (!found) throw new Error('未找到 Edge / Chrome，可设置 BROWSER_PATH');
  return found;
}

function freePort() {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.on('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      server.close(() => resolve(port));
    });
  });
}

async function waitForDebugTarget(port, timeoutMs = 15000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const response = await fetch(`http://127.0.0.1:${port}/json/list`);
      const targets = await response.json();
      const page = targets.find((target) => target.type === 'page' && target.webSocketDebuggerUrl);
      if (page) return page;
    } catch {
      // Browser is still starting.
    }
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error('浏览器调试端口启动超时');
}

async function main() {
  const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'pae-browser-form-'));
  const workbenchPath = path.join(tempRoot, 'workbench.html');
  const generated = spawnSync(process.execPath, [GENERATE, '--out', workbenchPath], {
    encoding: 'utf8',
  });
  assert.equal(generated.status, 0, generated.stderr);
  const html = fs.readFileSync(workbenchPath, 'utf8');

  const server = http.createServer((request, response) => {
    if (request.url === '/') {
      response.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      response.end(html);
    } else {
      response.writeHead(204);
      response.end();
    }
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const appPort = server.address().port;
  const debugPort = await freePort();
  const browser = spawn(findBrowser(), [
    '--headless=new',
    '--disable-gpu',
    '--no-first-run',
    '--no-default-browser-check',
    '--disable-background-networking',
    '--disable-extensions',
    `--remote-debugging-port=${debugPort}`,
    `--user-data-dir=${path.join(tempRoot, 'profile')}`,
    'about:blank',
  ], { stdio: 'ignore', windowsHide: true });

  let socket;
  try {
    const target = await waitForDebugTarget(debugPort);
    socket = new WebSocket(target.webSocketDebuggerUrl);
    await new Promise((resolve, reject) => {
      socket.addEventListener('open', resolve, { once: true });
      socket.addEventListener('error', reject, { once: true });
    });
    let sequence = 0;
    const pending = new Map();
    const exceptions = [];
    socket.addEventListener('message', (event) => {
      const message = JSON.parse(String(event.data));
      if (message.id && pending.has(message.id)) {
        const { resolve, reject } = pending.get(message.id);
        pending.delete(message.id);
        if (message.error) reject(new Error(message.error.message));
        else resolve(message.result);
      } else if (message.method === 'Runtime.exceptionThrown') {
        exceptions.push(message.params.exceptionDetails.text);
      }
    });
    function call(method, params = {}) {
      const id = ++sequence;
      return new Promise((resolve, reject) => {
        pending.set(id, { resolve, reject });
        socket.send(JSON.stringify({ id, method, params }));
      });
    }
    async function value(expression) {
      const result = await call('Runtime.evaluate', {
        expression,
        awaitPromise: true,
        returnByValue: true,
      });
      if (result.exceptionDetails) {
        throw new Error(result.exceptionDetails.exception?.description || result.exceptionDetails.text);
      }
      return result.result.value;
    }
    async function waitFor(expression, timeoutMs = 15000) {
      const deadline = Date.now() + timeoutMs;
      while (Date.now() < deadline) {
        try {
          if (await value(expression)) return;
        } catch {
          // Page is navigating or iframe is not ready.
        }
        await new Promise((resolve) => setTimeout(resolve, 100));
      }
      throw new Error(`等待条件超时: ${expression}`);
    }

    await call('Page.enable');
    await call('Runtime.enable');
    await call('Page.navigate', { url: `http://127.0.0.1:${appPort}/` });
    await waitFor("document.readyState === 'complete' && document.querySelectorAll('[data-feature]').length === 5");
    assert.equal(await value("document.querySelectorAll('.new-group').length"), 1);
    await waitFor("document.querySelectorAll('.group-card').length === 1");

    async function addSource(label, name, text, relativePath = '') {
      const before = await value("document.querySelectorAll('body > input[type=file]').length");
      await value("document.querySelector('.group-card.active .add-source').click()");
      await waitFor("document.querySelectorAll('#modalBody .choice').length === 5");
      assert.equal(await value(`(() => {
        const button = [...document.querySelectorAll('#modalBody .choice')]
          .find((item) => item.querySelector('b').textContent === ${JSON.stringify(label)});
        if (!button) return false;
        button.click();
        return true;
      })()`), true);
      await waitFor(`document.querySelectorAll('body > input[type=file]').length > ${before}`);
      const attached = await value(`(() => {
        const inputs = document.querySelectorAll('body > input[type=file]');
        const input = inputs[inputs.length - 1];
        const transfer = new DataTransfer();
        const file = new File([${JSON.stringify(text)}], ${JSON.stringify(name)}, { type: 'text/plain' });
        if (${JSON.stringify(relativePath)}) {
          Object.defineProperty(file, 'webkitRelativePath', { value: ${JSON.stringify(relativePath)} });
        }
        transfer.items.add(file);
        Object.defineProperty(input, 'files', { value: transfer.files, configurable: true });
        input.dispatchEvent(new Event('change', { bubbles: true }));
        return true;
      })()`);
      assert.equal(attached, true);
    }

    await addSource('Host CPU 文件', 'sample.ftrace', FTRACE);
    await addSource(
      'Profiling 目录',
      'kernel_details.csv',
      KERNEL_CSV,
      'demo/dp0_pp0_tp0_dcp0_ep0_rank0_demo_ascend_pt/ASCEND_PROFILER_OUTPUT/kernel_details.csv',
    );
    await addSource('服务化日志', 'service.log', SERVICE_LOG);
    await addSource('请求分布图', 'plot.html', PLOT_HTML);
    await addSource('实测结果', 'stats.txt', STATS);
    await waitFor("document.querySelectorAll('.group-card.active .source-row').length === 5");

    await value("document.querySelector('[data-feature=\"kv\"]').click()");
    await waitFor("document.getElementById('viewer').hidden === false");
    await waitFor("document.querySelector('.group-summary') && document.querySelector('.group-summary').textContent.includes('已识别模型')");
    await waitFor("document.getElementById('viewerFrame').contentDocument?.getElementById('model-select')");
    await waitFor("document.getElementById('viewerFrame').contentDocument.querySelectorAll('#form-parallel input, #form-parallel select').length > 0");
    await value(`(() => {
      document.getElementById('viewerFrame').contentWindow.postMessage(
        { type: 'wb-kv-prefill', data: { action: 'refresh', modelId: 'DeepSeek-V4-Flash', dp: 2, tp: 4 } },
        location.origin
      );
    })()`);
    await waitFor("document.getElementById('viewerFrame').contentDocument.getElementById('f-tp').value === '4'");
    assert.equal(await value("document.getElementById('viewerFrame').contentDocument.getElementById('f-dp').value"), '2');
    await value("document.getElementById('viewerBack').click()");

    await value("document.querySelector('[data-feature=\"host\"]').click()");
    await waitFor("document.getElementById('viewer').hidden === false");
    await waitFor("document.getElementById('viewerFrame').contentDocument?.getElementById('fileName')?.textContent.includes('sample.ftrace')");
    await waitFor("document.getElementById('viewerFrame').contentDocument.querySelectorAll('#threadList *').length > 0");
    await value("document.getElementById('viewerBack').click()");

    await value("document.querySelector('[data-feature=\"scheduler\"]').click()");
    await waitFor("document.getElementById('viewer').hidden === false");
    await waitFor("document.getElementById('viewerFrame').contentDocument?.getElementById('p_mnbt')");
    await waitFor("document.getElementById('viewerFrame').contentDocument.getElementById('p_mnbt').value === '4096'");
    await waitFor("document.getElementById('viewerFrame').contentDocument.getElementById('logSummary').textContent.includes('stats.txt')");
    await value("document.getElementById('viewerBack').click()");

    await value("document.querySelector('[data-feature=\"model\"]').click()");
    await waitFor("document.getElementById('viewer').hidden === false");
    await waitFor("document.getElementById('viewerFrame').contentDocument?.body?.innerText.length > 100");
    await value("document.getElementById('viewerBack').click()");

    await value("document.querySelector('[data-feature=\"workload\"]').click()");
    await waitFor("document.getElementById('viewer').hidden === false");
    await waitFor("document.getElementById('viewerFrame').contentDocument?.body?.innerText.length > 100");

    assert.deepEqual(exceptions, []);
    process.stdout.write('browser form check passed: sources=5, kv-prefill, scheduler, host, model, workload\n');
  } finally {
    try { socket?.close(); } catch {}
    try { browser.kill(); } catch {}
    await new Promise((resolve) => server.close(resolve));
    await new Promise((resolve) => setTimeout(resolve, 300));
    fs.rmSync(tempRoot, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  }
}

main().catch((error) => {
  process.stderr.write(`${error.stack || error}\n`);
  process.exitCode = 1;
});
