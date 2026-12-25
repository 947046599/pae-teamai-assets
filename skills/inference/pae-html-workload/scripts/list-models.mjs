#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const SKILL_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const INDEX_PATH = path.join(SKILL_ROOT, 'vendor', 'models', 'index.json');

function parseArgs(argv) {
  const options = {};
  for (let index = 0; index < argv.length; index += 1) {
    const token = argv[index];
    if (token === '--help' || token === '-h') {
      options.help = true;
      continue;
    }
    if (!['--query', '--chain'].includes(token)) throw new Error(`未知参数: ${token}`);
    const value = argv[index + 1];
    if (value === undefined || value.startsWith('--')) throw new Error(`参数缺少值: ${token}`);
    options[token.slice(2)] = value;
    index += 1;
  }
  return options;
}

function main() {
  const options = parseArgs(process.argv.slice(2));
  if (options.help) {
    process.stdout.write(
      '用法: node scripts/list-models.mjs [--query <关键字>] [--chain <hc|glm|qwen|mm3|step>]\n',
    );
    return;
  }
  const index = JSON.parse(fs.readFileSync(INDEX_PATH, 'utf8'));
  let models = index.models || [];
  if (options.query) {
    const needle = options.query.toLowerCase();
    models = models.filter(
      (item) =>
        item.id.toLowerCase().includes(needle) || item.slug.toLowerCase().includes(needle),
    );
  }
  if (options.chain) {
    models = models.filter((item) => item.chain === options.chain);
  }
  process.stdout.write(
    `${JSON.stringify({ schema: index.schema, engineVersion: index.engineVersion, models }, null, 2)}\n`,
  );
}

try {
  main();
} catch (error) {
  process.stderr.write(`pae-html-workload: ${error && error.message ? error.message : error}\n`);
  process.exitCode = 1;
}
