#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const SKILL_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const INDEX_FILE = path.join(SKILL_ROOT, 'catalog', 'index.json');
const FILTERS = ['family', 'model', 'quant', 'device', 'status'];

const HELP = `pae-html-calculator 模板索引

用法:
  node list-templates.mjs [--family <名称>] [--model <关键字>]
                          [--quant <量化>] [--device <设备>]
                          [--status verified|needs_config] [--limit <数量>]

输出为 JSON 数组，只包含轻量索引字段，不加载完整模型配置。
`;

function parseArgs(argv) {
  const options = {};
  for (let index = 0; index < argv.length; index += 1) {
    const token = argv[index];
    if (token === '--help' || token === '-h') {
      options.help = true;
      continue;
    }
    if (!token.startsWith('--')) throw new Error(`未知参数: ${token}`);
    const key = token.slice(2);
    if (![...FILTERS, 'limit'].includes(key)) throw new Error(`未知选项: ${token}`);
    const value = argv[index + 1];
    if (value === undefined || value.startsWith('--')) throw new Error(`参数缺少值: ${token}`);
    options[key] = value;
    index += 1;
  }
  return options;
}

function matches(entry, options) {
  for (const key of ['family', 'quant', 'device', 'status']) {
    if (options[key] && String(entry[key]).toLowerCase() !== options[key].toLowerCase()) {
      return false;
    }
  }
  if (options.model) {
    const keyword = options.model.toLowerCase();
    const haystack = `${entry.name} ${entry.model}`.toLowerCase();
    if (!haystack.includes(keyword)) return false;
  }
  return true;
}

function parseLimit(raw) {
  if (raw === undefined) return null;
  const limit = Number(raw);
  if (!Number.isSafeInteger(limit) || limit <= 0) throw new Error('--limit 必须是正整数');
  return limit;
}

function main() {
  const options = parseArgs(process.argv.slice(2));
  if (options.help) {
    process.stdout.write(HELP);
    return;
  }
  const index = JSON.parse(fs.readFileSync(INDEX_FILE, 'utf8'));
  if (!Array.isArray(index.templates)) throw new Error('模板索引格式无效');
  const limit = parseLimit(options.limit);
  const entries = index.templates.filter((entry) => matches(entry, options));
  process.stdout.write(`${JSON.stringify(limit ? entries.slice(0, limit) : entries, null, 2)}\n`);
}

try {
  main();
} catch (error) {
  process.stderr.write(`pae-html-calculator: ${error.message || error}\n`);
  process.exitCode = 1;
}
