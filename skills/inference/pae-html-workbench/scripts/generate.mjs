#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const SKILL_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const TEMPLATE_PATH = path.join(SKILL_ROOT, 'templates', 'workbench.html');
const ASSET_ROOT = path.join(SKILL_ROOT, 'assets');

const HELP = `PAE 离线工作台

用法:
  node scripts/generate.mjs [--out workbench.html]

参数:
  --out <html>   输出的单文件离线 HTML，默认 workbench.html
  --help, -h     查看帮助
`;

function parseArgs(argv) {
  const options = { out: 'workbench.html' };
  for (let index = 0; index < argv.length; index += 1) {
    const token = argv[index];
    if (token === '--help' || token === '-h') {
      options.help = true;
      continue;
    }
    if (!token.startsWith('--')) throw new Error(`未知参数: ${token}`);
    const key = token.slice(2);
    if (key !== 'out') throw new Error(`未知参数: ${token}`);
    const value = argv[index + 1];
    if (value === undefined || value.startsWith('--')) throw new Error(`参数缺少值: ${token}`);
    options.out = value;
    index += 1;
  }
  return options;
}

function readAsset(relativePath) {
  const filePath = path.join(ASSET_ROOT, relativePath);
  try {
    return fs.readFileSync(filePath, 'utf8');
  } catch (error) {
    throw new Error(`缺少工作台资源 assets/${relativePath}`, { cause: error });
  }
}

function base64Of(relativePath) {
  return Buffer.from(readAsset(relativePath), 'utf8').toString('base64');
}

function scriptSafeInline(value) {
  return String(value).replace(/<\/script/gi, '<\\/script');
}

function renderWorkbench() {
  const template = readAsset('../templates/workbench.html');
  const replacements = {
    '__WB_WORKLOAD_B64__': base64Of('workload-base.html'),
    '__WB_KV_B64__': base64Of('kv-cache.html'),
    '__WB_SCHEDULER_B64__': base64Of('scheduler-base.html'),
    '__WB_HOST_B64__': base64Of('host-base.html'),
    '__WB_MODEL_B64__': base64Of('model-structure.html'),
    '__WB_SCHEDULER_PARSER_JS__': scriptSafeInline(readAsset('scheduler-parser.js')),
    '__WB_GENERATED_AT__': new Date().toISOString(),
  };
  let html = template;
  for (const [token, value] of Object.entries(replacements)) {
    if (!html.includes(token)) throw new Error(`工作台模板缺少占位符 ${token}`);
    html = html.split(token).join(value);
  }
  const unresolved = html.match(/__WB_[A-Z0-9_]+__/g);
  if (unresolved) throw new Error(`工作台模板仍含未替换占位符: ${[...new Set(unresolved)].join(', ')}`);
  return html;
}

function main() {
  const options = parseArgs(process.argv.slice(2));
  if (options.help) {
    process.stdout.write(HELP);
    return;
  }
  const outputPath = path.resolve(options.out);
  const html = renderWorkbench();
  fs.mkdirSync(path.dirname(outputPath), { recursive: true });
  fs.writeFileSync(outputPath, html, 'utf8');
  const preview = path.relative(process.cwd(), outputPath) || path.basename(outputPath);
  process.stdout.write(`generated ${preview}\n`);
  process.stdout.write(`mode=offline-workbench bytes=${Buffer.byteLength(html)}\n`);
}

try {
  main();
} catch (error) {
  process.stderr.write(`pae-html-workbench: ${error && error.message ? error.message : error}\n`);
  process.exitCode = 1;
}
