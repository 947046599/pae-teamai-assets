import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const SKILL_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ENGINE_PATH = path.join(SKILL_ROOT, 'vendor', 'kv-engine.bundle.js');
const STYLE_PATH = path.join(SKILL_ROOT, 'vendor', 'kv-style.css');

export function loadKvRuntime() {
  const bundle = fs.readFileSync(ENGINE_PATH, 'utf8');
  const context = vm.createContext({ console, setTimeout, clearTimeout, URL });
  vm.runInContext(bundle, context, {
    filename: 'kv-engine.bundle.js',
    timeout: 10_000,
  });
  if (!context.PAEKV || typeof context.PAEKV.evaluate !== 'function') {
    throw new Error('KV 引擎 bundle 未导出 PAEKV');
  }
  return {
    api: context.PAEKV,
    kvc: context.KVC,
    bundle,
    style: fs.readFileSync(STYLE_PATH, 'utf8'),
    hash: crypto.createHash('sha256').update(bundle).digest('hex'),
  };
}
