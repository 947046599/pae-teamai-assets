#!/usr/bin/env node
import path from 'node:path';
import {
  SKILL_ROOT,
  readUtf8,
  scriptSafeJson,
  writeUtf8,
} from './shared.mjs';

const SOURCE_ROOT = path.join(SKILL_ROOT, 'vendor', 'community-daily');
const HELP = `pae-html-community-guide / generate-daily

用法:
  node scripts/generate-daily.mjs --snapshot <snapshot.json> [--out community-daily.html]
  node scripts/generate-daily.mjs --snapshot-url <url> [--out community-daily.html]

说明:
  --snapshot-url 只在生成时读取一次快照；生成后的 HTML 不再发起网络请求。
`;

function parseArgs(argv) {
  const options = { out: 'community-daily.html' };
  for (let index = 0; index < argv.length; index += 1) {
    const token = argv[index];
    if (token === '--help' || token === '-h') {
      options.help = true;
      continue;
    }
    if (!token.startsWith('--')) throw new Error(`未知参数: ${token}`);
    const value = argv[index + 1];
    if (value === undefined || value.startsWith('--')) {
      throw new Error(`参数缺少值: ${token}`);
    }
    const key = token.slice(2);
    if (!['snapshot', 'snapshot-url', 'out'].includes(key)) {
      throw new Error(`未知参数: ${token}`);
    }
    options[key] = value;
    index += 1;
  }
  return options;
}

function displayUrl(target) {
  return `${target.origin}${target.pathname}`;
}

function assertSafeLink(value, keyPath) {
  const text = String(value).trim();
  if (!text) return value;
  let parsed;
  try {
    parsed = new URL(text);
  } catch (error) {
    throw new Error(`快照中的 ${keyPath} 不是合法绝对 URL`, { cause: error });
  }
  if (!['http:', 'https:'].includes(parsed.protocol)) {
    throw new Error(`快照中的 ${keyPath} 使用了不允许的协议: ${parsed.protocol}`);
  }
  return value;
}

function sanitizeSnapshotUrls(value, trail = '$', depth = 0) {
  if (depth > 100) throw new Error(`快照嵌套层级过深: ${trail}`);
  if (Array.isArray(value)) {
    return value.map((item, index) => sanitizeSnapshotUrls(item, `${trail}[${index}]`, depth + 1));
  }
  if (!value || typeof value !== 'object') return value;

  const clean = {};
  for (const [key, child] of Object.entries(value)) {
    const keyPath = `${trail}.${key}`;
    let normalized;
    if (/^(?:url|href|doc)$/i.test(key) && typeof child === 'string') {
      normalized = assertSafeLink(child, keyPath);
    } else {
      normalized = sanitizeSnapshotUrls(child, keyPath, depth + 1);
    }
    Object.defineProperty(clean, key, {
      value: normalized,
      enumerable: true,
      configurable: true,
      writable: true,
    });
  }
  return clean;
}

function validateSnapshot(value, label) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error(`${label}必须是 JSON 对象`);
  }
  if (value.error) {
    throw new Error(`快照不可用: ${String(value.error).slice(0, 160)}`);
  }
  if (value.pending) {
    throw new Error('快照尚未生成（pending）');
  }
  if (typeof value.generatedAt !== 'string' || Number.isNaN(Date.parse(value.generatedAt))) {
    throw new Error('快照缺少有效的 generatedAt');
  }
  return sanitizeSnapshotUrls(value);
}

function parseSnapshotText(text, label) {
  let parsed;
  try {
    parsed = JSON.parse(text.replace(/^\uFEFF/, ''));
  } catch (error) {
    throw new Error(`${label}不是合法 JSON`, { cause: error });
  }
  return validateSnapshot(parsed, label);
}

function loadSnapshotFile(filePath) {
  const text = readUtf8(path.resolve(filePath), '快照文件');
  return parseSnapshotText(text, '快照文件');
}

async function loadSnapshotUrl(rawUrl) {
  let target;
  try {
    target = new URL(rawUrl);
  } catch (error) {
    throw new Error('--snapshot-url 不是合法 URL', { cause: error });
  }
  if (!['http:', 'https:'].includes(target.protocol)) {
    throw new Error(`--snapshot-url 只支持 http/https: ${target.protocol}`);
  }

  let response;
  try {
    response = await fetch(target, {
      cache: 'no-store',
      headers: { Accept: 'application/json', 'User-Agent': 'pae-html-community-guide' },
      signal: AbortSignal.timeout(20_000),
    });
  } catch (error) {
    throw new Error(`无法获取快照: ${displayUrl(target)} 请求失败`, { cause: error });
  }
  if (!response.ok) {
    throw new Error(`无法获取快照: HTTP ${response.status}`);
  }

  let text;
  try {
    text = await response.text();
  } catch (error) {
    throw new Error(`无法读取快照响应: ${displayUrl(target)}`, { cause: error });
  }
  return parseSnapshotText(text, '快照响应');
}

function replaceOnce(html, search, replacement, label) {
  const first = html.indexOf(search);
  if (first < 0) throw new Error(`源页面缺少预期片段: ${label}`);
  if (html.indexOf(search, first + search.length) >= 0) {
    throw new Error(`源页面包含重复片段: ${label}`);
  }
  return `${html.slice(0, first)}${replacement}${html.slice(first + search.length)}`;
}

function inlineScript(source) {
  return source.replace(/<\/script/gi, '<\\/script');
}

function inlineStyle(source) {
  return source.replace(/<\/style/gi, '<\\/style');
}

function assertInlineCss(css) {
  if (/@import\b/i.test(css)) throw new Error('离线 HTML 样式中不允许 @import');
  for (const match of css.matchAll(/url\(\s*(["']?)(.*?)\1\s*\)/gi)) {
    if (!/^data:/i.test(match[2].trim())) {
      throw new Error(`离线 HTML 样式仍引用外部资源: ${match[2].slice(0, 80)}`);
    }
  }
}

function buildOfflineShim() {
  return `<script>
(function () {
  var snapshotNode = document.getElementById("pae-community-snapshot");
  if (!snapshotNode) throw new Error("缺少离线快照");
  var snapshotText = snapshotNode.textContent;
  JSON.parse(snapshotText);
  var snapshotUrl = "pae-offline://community-daily/snapshot";
  window.COMMUNITY_DAILY_SNAPSHOT = snapshotUrl;
  window.fetch = function (input) {
    var url = typeof input === "string" ? input : input && input.url;
    if (url === snapshotUrl || url === snapshotUrl + "?refresh=1") {
      return Promise.resolve({
        ok: true,
        status: 200,
        json: function () {
          return Promise.resolve(JSON.parse(snapshotText));
        }
      });
    }
    return Promise.reject(new Error("离线页面禁止网络请求"));
  };
})();
</script>`;
}

function renderDaily(snapshot, source) {
  const titleMatch = source.indexHtml.match(/<title>([\s\S]*?)<\/title>/i);
  if (!titleMatch) throw new Error('源页面缺少 title');
  assertInlineCss(source.stylesCss);

  let html = source.indexHtml;
  html = replaceOnce(
    html,
    '<link rel="stylesheet" href="styles.css">',
    `<style data-pae-source="styles.css">${inlineStyle(source.stylesCss)}</style>`,
    'styles.css',
  );
  html = replaceOnce(
    html,
    '<script src="../shell/pae-base.js"></script>',
    '',
    'pae-base.js',
  );
  html = replaceOnce(
    html,
    '<script>window.COMMUNITY_DAILY_SNAPSHOT = window.paeUrl("/api/v1/community-daily/snapshot");</script>',
    `<script id="pae-community-snapshot" type="application/json">${scriptSafeJson(snapshot)}</script>\n${buildOfflineShim()}`,
    'snapshot 地址初始化',
  );
  for (const name of ['features.js', 'principles.js', 'app.js']) {
    const script = source[name === 'features.js' ? 'featuresJs'
      : name === 'principles.js' ? 'principlesJs' : 'appJs'];
    html = replaceOnce(
      html,
      `<script src="${name}"></script>`,
      `<script data-pae-source="${name}">${inlineScript(script)}</script>`,
      name,
    );
  }

  if (/<script\b[^>]*\bsrc=/i.test(html)) throw new Error('离线 HTML 仍包含外链脚本');
  if (/<link\b[^>]*\brel=["']?stylesheet/i.test(html)) {
    throw new Error('离线 HTML 仍包含外链样式');
  }
  return {
    html,
    title: titleMatch[1].replace(/<[^>]+>/g, '').trim(),
    scripts: 4,
    bytes: Buffer.byteLength(html),
  };
}

function readSources() {
  return {
    indexHtml: readUtf8(path.join(SOURCE_ROOT, 'index.html'), '社区日报页面'),
    stylesCss: readUtf8(path.join(SOURCE_ROOT, 'styles.css'), '社区日报样式'),
    featuresJs: readUtf8(path.join(SOURCE_ROOT, 'features.js'), '特性目录脚本'),
    principlesJs: readUtf8(path.join(SOURCE_ROOT, 'principles.js'), '原理解读脚本'),
    appJs: readUtf8(path.join(SOURCE_ROOT, 'app.js'), '社区日报应用脚本'),
  };
}

async function main() {
  const options = parseArgs(process.argv.slice(2));
  if (options.help) {
    process.stdout.write(HELP);
    return;
  }
  if (Boolean(options.snapshot) === Boolean(options['snapshot-url'])) {
    throw new Error('必须且只能提供 --snapshot 或 --snapshot-url 之一');
  }

  const snapshot = options.snapshot
    ? loadSnapshotFile(options.snapshot)
    : await loadSnapshotUrl(options['snapshot-url']);
  const rendered = renderDaily(snapshot, readSources());
  const outputPath = writeUtf8(options.out, rendered.html);
  process.stdout.write(`generated ${outputPath}\n`);
  process.stdout.write(`title=${rendered.title} bytes=${rendered.bytes} modules=4\n`);
}

try {
  await main();
} catch (error) {
  process.stderr.write(`generate-daily: ${error?.message || error}\n`);
  process.exitCode = 1;
}
