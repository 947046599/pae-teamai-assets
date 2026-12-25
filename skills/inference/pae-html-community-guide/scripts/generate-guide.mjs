#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { SKILL_ROOT, readUtf8, writeUtf8 } from './shared.mjs';

const SOURCE_ROOT = path.join(SKILL_ROOT, 'vendor', 'guide');
const IMAGE_ROOT = path.join(SOURCE_ROOT, 'img');
const HELP = `pae-html-community-guide / generate-guide

用法:
  node scripts/generate-guide.mjs [--out guide.html]
`;
const MIME_TYPES = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
};

function parseArgs(argv) {
  const options = { out: 'guide.html' };
  for (let index = 0; index < argv.length; index += 1) {
    const token = argv[index];
    if (token === '--help' || token === '-h') {
      options.help = true;
      continue;
    }
    if (token !== '--out') throw new Error(`未知参数: ${token}`);
    const value = argv[index + 1];
    if (value === undefined || value.startsWith('--')) {
      throw new Error(`参数缺少值: ${token}`);
    }
    options.out = value;
    index += 1;
  }
  return options;
}

function replaceOnce(html, search, replacement, label) {
  const first = html.indexOf(search);
  if (first < 0) throw new Error(`源页面缺少预期片段: ${label}`);
  if (html.indexOf(search, first + search.length) >= 0) {
    throw new Error(`源页面包含重复片段: ${label}`);
  }
  return `${html.slice(0, first)}${replacement}${html.slice(first + search.length)}`;
}

function inlineStyle(source) {
  return source.replace(/<\/style/gi, '<\\/style');
}

function assertInlineCss(css) {
  if (/@import\b/i.test(css)) throw new Error('离线指南样式中不允许 @import');
  for (const match of css.matchAll(/url\(\s*(["']?)(.*?)\1\s*\)/gi)) {
    if (!/^data:/i.test(match[2].trim())) {
      throw new Error(`离线指南样式仍引用外部资源: ${match[2].slice(0, 80)}`);
    }
  }
}

function imageDataUri(reference) {
  const normalized = reference.replaceAll('\\', '/');
  if (!/^img\/[A-Za-z0-9._-]+$/.test(normalized)) {
    throw new Error(`不支持的图片路径: ${reference}`);
  }
  const name = normalized.slice(4);
  const imagePath = path.resolve(IMAGE_ROOT, name);
  const imageRoot = path.resolve(IMAGE_ROOT) + path.sep;
  if (!imagePath.startsWith(imageRoot)) {
    throw new Error(`图片路径越界: ${reference}`);
  }
  const mime = MIME_TYPES[path.extname(name).toLowerCase()];
  if (!mime) throw new Error(`不支持的图片格式: ${reference}`);
  let bytes;
  try {
    bytes = fs.readFileSync(imagePath);
  } catch (error) {
    throw new Error(`无法读取指南图片: ${reference}`, { cause: error });
  }
  if (!bytes.length) throw new Error(`指南图片为空: ${reference}`);
  return `data:${mime};base64,${bytes.toString('base64')}`;
}

function assertOffline(html, css) {
  if (/<link\b[^>]*\brel=["']?stylesheet/i.test(html)) {
    throw new Error('离线指南仍包含外链样式');
  }
  if (/<script\b[^>]*\bsrc=/i.test(html)) {
    throw new Error('离线指南仍包含外链脚本');
  }
  assertInlineCss(css);
  for (const match of html.matchAll(/<img\b[^>]*\bsrc=(["'])(.*?)\1/gi)) {
    if (!match[2].startsWith('data:image/')) {
      throw new Error(`指南图片未内联: ${match[2]}`);
    }
  }
}

function renderGuide() {
  const indexPath = path.join(SOURCE_ROOT, 'index.html');
  const cssPath = path.join(SOURCE_ROOT, 'guide.css');
  const sourceHtml = readUtf8(indexPath, '使用说明页面');
  const css = readUtf8(cssPath, '使用说明样式');
  const titleMatch = sourceHtml.match(/<title>([\s\S]*?)<\/title>/i);
  if (!titleMatch) throw new Error('使用说明页面缺少 title');
  assertInlineCss(css);

  let html = replaceOnce(
    sourceHtml,
    '<link rel="stylesheet" href="guide.css">',
    `<style data-pae-source="guide.css">${inlineStyle(css)}</style>`,
    'guide.css',
  );

  let imageCount = 0;
  html = html.replace(
    /(<img\b[^>]*\bsrc=["'])img\/([^"']+)(["'][^>]*>)/gi,
    (_match, prefix, name, suffix) => {
      const uri = imageDataUri(`img/${name}`);
      imageCount += 1;
      return `${prefix}${uri}${suffix}`;
    },
  );

  assertOffline(html, css);
  const sections = (html.match(/<section\b/gi) || []).length;
  if (!imageCount) throw new Error('使用说明页面没有发现可内联的图片');
  return {
    html,
    title: titleMatch[1].replace(/<[^>]+>/g, '').trim(),
    images: imageCount,
    sections,
    bytes: Buffer.byteLength(html),
  };
}

function main() {
  const options = parseArgs(process.argv.slice(2));
  if (options.help) {
    process.stdout.write(HELP);
    return;
  }
  const rendered = renderGuide();
  const outputPath = writeUtf8(options.out, rendered.html);
  process.stdout.write(`generated ${outputPath}\n`);
  process.stdout.write(
    `title=${rendered.title} sections=${rendered.sections} images=${rendered.images} bytes=${rendered.bytes}\n`,
  );
}

try {
  main();
} catch (error) {
  process.stderr.write(`generate-guide: ${error?.message || error}\n`);
  process.exitCode = 1;
}
