#!/usr/bin/env node
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { Readable } from 'node:stream';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const SKILL_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const TEMPLATE_PATH = path.join(SKILL_ROOT, 'templates', 'host-analysis.html');
const VENDOR_ROOT = path.join(SKILL_ROOT, 'vendor');
const GENERATOR_VERSION = '1.0.0';
const DEFAULT_TOP = 10;
const MAX_TOP = 1_000_000;

const HELP = `pae-html-host ${GENERATOR_VERSION}

用法:
  node scripts/generate.mjs --input <trace> --out <html> [--top N]

参数:
  --input <path>   Linux ftrace / perf script / Chrome tracing JSON，
                   或 .gz / .zip / .xlsx / .xlsm / .csv；可无扩展名
  --out <html>     输出的单文件离线 HTML，默认 host-analysis.html
  --top N          初始显示的线程 Top N，正整数，默认 ${DEFAULT_TOP}
  --help, -h       查看帮助
`;

function parseArgs(argv) {
  const options = { out: 'host-analysis.html', top: DEFAULT_TOP };
  for (let index = 0; index < argv.length; index += 1) {
    const token = argv[index];
    if (token === '--help' || token === '-h') {
      options.help = true;
      continue;
    }
    if (!token.startsWith('--')) throw new Error(`未知参数: ${token}`);
    const key = token.slice(2);
    if (!['input', 'out', 'top'].includes(key)) throw new Error(`未知参数: ${token}`);
    const value = argv[index + 1];
    if (value === undefined || value.startsWith('--')) throw new Error(`参数缺少值: ${token}`);
    options[key] = value;
    index += 1;
  }
  if (options.help) return options;
  if (!options.input) throw new Error('缺少必需参数 --input <trace>');
  if (!/^[1-9]\d*$/.test(String(options.top))) {
    throw new Error('--top 必须是正整数');
  }
  const top = Number(options.top);
  if (!Number.isSafeInteger(top) || top > MAX_TOP) {
    throw new Error(`--top 必须在 1 到 ${MAX_TOP} 之间`);
  }
  options.top = top;
  return options;
}

function readVendor(name) {
  try {
    return fs.readFileSync(path.join(VENDOR_ROOT, name), 'utf8');
  } catch (error) {
    throw new Error(`缺少离线资源 vendor/${name}，请先构建 pae-html-host 资产`);
  }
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

function readRange(filePath, start, end) {
  const length = Math.max(0, end - start);
  const buffer = Buffer.alloc(length);
  const fd = fs.openSync(filePath, 'r');
  try {
    const read = fs.readSync(fd, buffer, 0, length, start);
    return buffer.subarray(0, read);
  } finally {
    fs.closeSync(fd);
  }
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
          return toArrayBuffer(readRange(filePath, from, to));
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

async function analyzeInput(input, topN) {
  const analyzer = loadAnalyzer();
  const file = makePathFile(input.absolute, input.name, input.size);
  let result;
  try {
    result = await analyzer.analyzeFile(file, { topN });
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

function escapeScript(value) {
  return String(value).replace(/<\/script/gi, '<\\/script');
}

function scriptSafeJson(value) {
  return JSON.stringify(value)
    .replace(/</g, '\\u003c')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');
}

function renderHtml(bootstrap, assets) {
  const template = fs.readFileSync(TEMPLATE_PATH, 'utf8');
  const replacements = [
    ['__PAE_HOST_STYLE__', assets.style],
    ['__PAE_HOST_BOOTSTRAP_JSON__', scriptSafeJson(bootstrap)],
    ['__PAE_HOST_FORMAT_JS__', escapeScript(assets.format)],
    ['__PAE_HOST_ANALYZER_JS__', escapeScript(assets.analyzer)],
    ['__PAE_HOST_CHARTS_JS__', escapeScript(assets.charts)],
    ['__PAE_HOST_MD_JS__', escapeScript(assets.markdown)],
    ['__PAE_HOST_APP_JS__', escapeScript(assets.app)],
  ];
  let html = template;
  for (const [marker, value] of replacements) {
    if (!html.includes(marker)) throw new Error(`HTML 模板缺少占位符: ${marker}`);
    html = html.replace(marker, () => value);
  }
  return html;
}

function compactSummary(outputPath, result, top, bytes) {
  const summary = result.summary || {};
  return [
    `generated=${outputPath}`,
    `format=${result.format || 'unknown'}`,
    `threads=${summary.threadCount || result.threads.length}`,
    `tasks=${summary.taskCount || 0}`,
    `events=${summary.parsedEvents || summary.eventCount || 0}`,
    `top=${top}`,
    `bytes=${bytes}`,
  ].join(' ');
}

function writeOutput(outputPath, html) {
  try {
    fs.mkdirSync(path.dirname(outputPath), { recursive: true });
    fs.writeFileSync(outputPath, html, 'utf8');
  } catch (error) {
    throw new Error(`无法写入输出文件: ${path.basename(outputPath)}`, { cause: error });
  }
}

function isSamePath(left, right) {
  const normalize = (value) => process.platform === 'win32' ? value.toLowerCase() : value;
  return normalize(path.resolve(left)) === normalize(path.resolve(right));
}

async function main() {
  const options = parseArgs(process.argv.slice(2));
  if (options.help) {
    process.stdout.write(HELP);
    return;
  }
  const input = resolveInput(options.input);
  const outputPath = path.resolve(options.out);
  if (isSamePath(outputPath, input.absolute)) throw new Error('--out 不能覆盖 --input 文件');
  if (path.extname(outputPath).toLowerCase() !== '.html') {
    throw new Error('--out 必须是 .html 文件');
  }

  const result = await analyzeInput(input, options.top);
  const assets = {
    style: readVendor('host-style.css'),
    format: readVendor('host-format.js'),
    analyzer: readVendor('host-analyzer.js'),
    charts: readVendor('host-charts.js'),
    markdown: readVendor('host-md.js'),
    app: readVendor('host-app.js'),
  };
  const analyzerHash = crypto.createHash('sha256').update(assets.analyzer).digest('hex');
  const bootstrap = {
    file: input.name,
    top: options.top,
    result,
    meta: {
      generator: 'pae-html-host',
      version: GENERATOR_VERSION,
      generatedAt: new Date().toISOString(),
      analyzer: 'frontend/host-analysis/js/analyzer.js',
      analyzerSha256: analyzerHash,
      topN: options.top,
    },
  };
  const html = renderHtml(bootstrap, assets);
  writeOutput(outputPath, html);
  process.stdout.write(`${compactSummary(outputPath, result, options.top, Buffer.byteLength(html))}\n`);
}

main().catch((error) => {
  process.stderr.write(`pae-html-host: ${error && error.message ? error.message : error}\n`);
  process.exitCode = 1;
});
