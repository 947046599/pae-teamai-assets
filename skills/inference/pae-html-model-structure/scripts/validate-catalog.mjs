#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { generateHtmlForModel, listCatalogModels } from './generate.mjs';

const SKILL_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const VENDOR_FILES = [
  'vendor/x6.js',
  'vendor/visualize.js',
  'vendor/visualize.css',
  'templates/model-structure.html',
];

function validateOffline(html, modelId) {
  if (/<script[^>]+src=/.test(html)) throw new Error(`${modelId} 生成了外链脚本`);
  if (/<link[^>]+rel=["']stylesheet/.test(html)) throw new Error(`${modelId} 生成了外链样式`);
  if (/(?:src|href)=["']https?:\/\//.test(html)) throw new Error(`${modelId} 引用了外网资源`);
}

function main() {
  for (const relativeFile of VENDOR_FILES) {
    if (!fs.existsSync(path.join(SKILL_ROOT, relativeFile))) {
      throw new Error(`缺少 TeamAI 资产文件: ${relativeFile}`);
    }
  }
  const models = listCatalogModels();
  for (const entry of models) {
    const generated = generateHtmlForModel(entry.id);
    if (generated.bootstrap.modelId !== entry.id) {
      throw new Error(`${entry.id} bootstrap 的模型 ID 不匹配`);
    }
    const unavailable =
      generated.bootstrap.structure === null
      && generated.bootstrap.meta.structureMode === 'unavailable';
    if (
      !unavailable
      && (!generated.bootstrap.structure || generated.bootstrap.structure.id !== entry.id)
    ) {
      throw new Error(`${entry.id} bootstrap 缺少结构数据`);
    }
    validateOffline(generated.html, entry.id);
  }
  process.stdout.write(`catalog ok models=${models.length}\n`);
}

try {
  main();
} catch (error) {
  process.stderr.write(
    `pae-html-model-structure: ${error && error.message ? error.message : error}\n`,
  );
  process.exitCode = 1;
}
