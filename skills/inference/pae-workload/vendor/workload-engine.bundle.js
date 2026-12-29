/* ===== js/util.js ===== */
/* util.js — PA 命名空间初始化、格式化与通用工具
 * 双挂载：浏览器 window.PA.util / Node globalThis.PA.util（CommonJS require 亦可）
 * 加载顺序：util.js 必须最先加载 */
(function (root, factory) {
  var api = factory();
  root.PA = root.PA || {};
  root.PA.util = api;
  if (typeof module !== 'undefined' && module.exports) { module.exports = api; }
})(typeof globalThis !== 'undefined' ? globalThis
  : typeof window !== 'undefined' ? window
  : typeof self !== 'undefined' ? self
  : this,
function () {
  'use strict';

  // ---------------- 基础 ----------------
  function isNum(x) { return typeof x === 'number' && isFinite(x); }

  /** 时间格式化：µs -> "1.23 ms" / "345.6 µs" / "1.02 s" */
  function fmtUs(x) {
    if (!isNum(x)) return '-';
    var ax = Math.abs(x);
    if (ax >= 1e6) return (x / 1e6).toFixed(2) + ' s';
    if (ax >= 1000) return (x / 1000).toFixed(2) + ' ms';
    if (ax >= 1) return x.toFixed(1) + ' µs';
    return x.toFixed(3) + ' µs';
  }

  function fmtNum(x, digits) {
    if (!isNum(x)) return '-';
    digits = digits == null ? 2 : digits;
    return Number(x.toFixed(digits)).toLocaleString('en-US');
  }

  /** 百分比显示。实测 ratio 值域 [0,1]（probe 结论段）；兼容量纲偏移：>2 视为已是 0-100 */
  function fmtRatio(x) {
    if (!isNum(x)) return '-';
    var v = Math.abs(x) > 2 ? x : x * 100;
    return clamp(v, 0, 100).toFixed(1) + '%';
  }

  /** HTML 转义（UI 拼接 innerHTML 用） */
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  /** 短哈希（数据集 id 用） */
  function hash6(s) {
    var h = 0;
    for (var i = 0; i < s.length; i++) { h = ((h << 5) - h + s.charCodeAt(i)) | 0; }
    var v = (h >>> 0).toString(36);
    while (v.length < 6) v = '0' + v;
    return v.slice(0, 6);
  }

  function nowBase36() { return Date.now().toString(36); }

  // ---------------- 字符串驻留（kernel Name 高频复用） ----------------
  function makeIntern() {
    var map = Object.create(null);
    var n = 0;
    return {
      get: function (s) { return map[s] || (map[s] = s, s); },
      count: function () { return n; }
    };
  }

  // ---------------- 字符串匹配 ----------------
  /** 规范化列名：小写 + 去非字母数字 */
  function normName(s) {
    return String(s).toLowerCase().replace(/[^a-z0-9]/g, '');
  }
  function normLabel(s) {
    return String(s).toLowerCase().replace(/[^a-z0-9一-鿿]/g, '');
  }

  // ---------------- 数组工具 ----------------
  function sum(arr) {
    var s = 0;
    for (var i = 0; i < arr.length; i++) s += arr[i];
    return s;
  }
  function avg(arr) {
    if (!arr.length) return null;
    return sum(arr) / arr.length;
  }
  /** 变异系数（std/mean），评估一组窗口计数序列的均匀性 */
  function cv(arr) {
    var m = avg(arr);
    if (!m || arr.length < 2) return 0;
    var v = 0;
    for (var i = 0; i < arr.length; i++) { var d = arr[i] - m; v += d * d; }
    return Math.sqrt(v / (arr.length - 1)) / m;
  }

  function clamp(x, lo, hi) { return x < lo ? lo : (x > hi ? hi : x); }

  // ---------------- 简单进度事件（浏览器 worker 与主线程共用接口） ----------------
  function makeEmitter() {
    var cbs = [];
    return {
      on: function (fn) { cbs.push(fn); return fn; },
      off: function (fn) { var i = cbs.indexOf(fn); if (i >= 0) cbs.splice(i, 1); },
      emit: function (ev) { for (var i = 0; i < cbs.length; i++) { try { cbs[i](ev); } catch (e) { /* ignore */ } } }
    };
  }

  // ---------------- 日志（浏览器 console / Node stdout） ----------------
  function log(kind, msg) {
    var line = '[PA:' + kind + '] ' + msg;
    if (typeof console !== 'undefined' && console.log) console.log(line);
  }
  function warn(msg) { log('warn', msg); }

  return {
    isNum: isNum,
    fmtUs: fmtUs,
    fmtNum: fmtNum,
    fmtRatio: fmtRatio,
    hash6: hash6,
    esc: esc,
    nowBase36: nowBase36,
    makeIntern: makeIntern,
    normName: normName,
    normLabel: normLabel,
    sum: sum,
    avg: avg,
    cv: cv,
    clamp: clamp,
    makeEmitter: makeEmitter,
    log: log,
    warn: warn
  };
});

/* ===== js/csv.js ===== */
/* csv.js — RFC4180 稳健 CSV 解析 + 数值读取 + 列名别名映射
 * 双挂载：window.PA.csv / Node PA.csv
 *
 * 实测真实数据特征（kernel_details.csv）：
 *  - 数值字段带尾随制表符/空格（如 "1787644428925843.330 \t"）→ num() 必 trim
 *  - N/A、NA、空字符串表示缺值 → num() 返回 null
 *  - 引号字段内含逗号与 "" 双写转义（Input Shapes 等列）
 *  - 表头跨工具链版本有差异（Step Id / Model ID、Block Dim / Block Num 等）→ 列别名映射 */
(function (root, factory) {
  var api = factory();
  root.PA = root.PA || {};
  root.PA.csv = api;
  if (typeof module !== 'undefined' && module.exports) { module.exports = api; }
})(typeof globalThis !== 'undefined' ? globalThis
  : typeof window !== 'undefined' ? window
  : typeof self !== 'undefined' ? self
  : this,
function () {
  'use strict';

  var NA_RE = /^(N\/?A|na|nan|null|none|-)$/i;

  /** 数值读取：trim(\t/空格) → N/A/null 处理 → parseFloat */
  function num(v) {
    if (v === null || v === undefined) return null;
    if (typeof v === 'number') return isFinite(v) ? v : null;
    var t = String(v).trim();
    if (t === '' || NA_RE.test(t)) return null;
    var x = parseFloat(t);
    return isNaN(x) ? null : x;
  }

  /** 布尔读取（HF32 Eligible / OP State 等），返回 true/false/null */
  function bool(v) {
    if (v === null || v === undefined) return null;
    var t = String(v).trim().toLowerCase();
    if (t === 'yes' || t === 'true' || t === '1' || t === 'y') return true;
    if (t === 'no' || t === 'false' || t === '0' || t === 'n' || t === 'n/a' || t === 'na') return false;
    return null;
  }

  /** 稳健 CSV 解析。返回 rows[][]（含表头行）；引号行走状态机，无引号行走快速路径 */
  function parseCsvText(text) {
    if (text.charCodeAt(0) === 0xFEFF) text = text.slice(1); // 去 BOM
    var rows = [];
    // 快速路径：全文无引号
    if (text.indexOf('"') < 0) {
      var lines = text.split(/\r\n|\r|\n/);
      for (var li = 0; li < lines.length; li++) {
        var line = lines[li];
        if (line === '') continue;
        rows.push(line.split(','));
      }
      return rows;
    }
    // 慢路径：状态机
    var cur = [], field = '', inQ = false, n = text.length;
    for (var i = 0; i < n; i++) {
      var c = text[i];
      if (inQ) {
        if (c === '"') {
          if (i + 1 < n && text[i + 1] === '"') { field += '"'; i++; }
          else { inQ = false; }
        } else {
          field += c;
        }
      } else {
        if (c === '"') { inQ = true; }
        else if (c === ',') { cur.push(field); field = ''; }
        else if (c === '\n') { cur.push(field); if (cur.length > 1 || cur[0] !== '') rows.push(cur); cur = []; field = ''; }
        else if (c === '\r') {
          cur.push(field);
          if (cur.length > 1 || cur[0] !== '') rows.push(cur);
          cur = []; field = '';
          if (i + 1 < n && text[i + 1] === '\n') i++;
        }
        else { field += c; }
      }
    }
    if (field !== '' || cur.length > 0) { cur.push(field); rows.push(cur); }
    return rows;
  }

  /** 从原始文本中切掉 BOM（供分块解析对首个分块使用） */
  function stripBom(text) {
    return text.charCodeAt(0) === 0xFEFF ? text.slice(1) : text;
  }

  function normHeader(s) {
    return String(s).toLowerCase().replace(/[^a-z0-9]/g, '');
  }

  /**
   * 表头别名映射构建。
   * wanted: {canonicalKey: {exact: [列名...], fuzzy: 子串}} 顺序即优先级：
   *   exact 精确相等 → fuzzy 子串包含（不区分大小写，已 norm 后比较子串）。
   * 返回 { names, get(row,key), has(key), keys:Set, index:{key:col} }
   */
  function buildHeaderMap(headers, wanted) {
    var names = headers.map(function (h) { return String(h); });
    var normed = names.map(normHeader);
    var index = {}; // key -> col
    var keyOf = {};
    var order = [];
    var unknownKeys = 0;
    if (wanted) {
      // 先精确
      Object.keys(wanted).forEach(function (k) {
        var w = wanted[k];
        var ex = (w.exact || []).slice();
        for (var ci = 0; ci < names.length && ex.length; ci++) {
          if (ex.indexOf(names[ci]) >= 0 && keyOf[ci] === undefined) { bind(ci, k); ex.splice(ex.indexOf(names[ci]), 1); }
        }
      });
      // 再 fuzzy
      Object.keys(wanted).forEach(function (k) {
        if (index[k] !== undefined) return;
        var w = wanted[k];
        if (!w.fuzzy) return;
        var fz = normHeader(w.fuzzy);
        if (!fz) return;
        for (var ci = 0; ci < normed.length; ci++) {
          if (keyOf[ci] === undefined && normed[ci].indexOf(fz) >= 0) { bind(ci, k); break; }
        }
      });
    }
    function bind(ci, k) {
      index[k] = ci;
      keyOf[ci] = k;
      order.push(k);
    }
    // 计算哪些列没有任何 key（含 wanted 无定义时的全部列）
    var unkeyed = [];
    for (var ci2 = 0; ci2 < normed.length; ci2++) if (keyOf[ci2] === undefined) unkeyed.push(ci2);

    return {
      names: names,
      normed: normed,
      index: index,
      get: function (row, key) { var ci = index[key]; return ci === undefined ? undefined : row[ci]; },
      getTrim: function (row, key) { var ci = index[key]; return ci === undefined ? undefined : (row[ci] == null ? null : String(row[ci]).trim()); },
      has: function (key) { return index[key] !== undefined; },
      keys: Object.keys(index),
      unkeyed: unkeyed,
      order: order
    };
  }

  /** 便捷：给定表头行 + wanted 定义，直接得到 HeaderMap */
  function headerMap(headers, wanted) {
    return buildHeaderMap(headers, wanted);
  }

  return {
    num: num,
    bool: bool,
    parseCsvText: parseCsvText,
    stripBom: stripBom,
    normHeader: normHeader,
    buildHeaderMap: buildHeaderMap,
    headerMap: headerMap
  };
});

/* ===== js/scanner.js ===== */
/* scanner.js — 导入目录识别与 rank 命名解析
 * 双挂载（window.PA.scanner / Node）；核心判定为纯函数，可在 Node 单测。
 *
 * 命名规范（需求 1.1）：dpX_ppX_tpX_dcpX_epX_rankX_<后缀>_ascend_pt
 * 形态判定：
 *   - 用户所选目录含 ≥2 个 rank 目录 → form 'run'（分卡 pp 对齐重建）
 *   - 直接子目录名为 ASCEND_PROFILER_OUTPUT → form 'whole'（目标是所选目录本身）
 *   - 否则看各子目录的直接子目录：任意一个是 ASCEND_PROFILER_OUTPUT 即可。
 *     恰好一个 → form 'whole'（目标是该子目录，不要求 rank 目录名）；
 *     多于一个 → form 'run'
 *   - 都不满足 → 错误（UI 原文提示「此份Profiling未解析，请解析后导入」）
 *
 * 浏览器文件句柄层：优先 File System Access API（HTTPS / localhost），
 * 否则回退 <input webkitdirectory>（普通 http://IP 部署也可用）。
 * Node 下仅纯函数可用。 */
(function (root, factory) {
  var api = factory();
  root.PA = root.PA || {};
  root.PA.scanner = api;
  if (typeof module !== 'undefined' && module.exports) { module.exports = api; }
})(typeof globalThis !== 'undefined' ? globalThis
  : typeof window !== 'undefined' ? window
  : typeof self !== 'undefined' ? self
  : this,
function () {
  'use strict';

  var RANK_RE = /^dp(\d+)_pp(\d+)_tp(\d+)_dcp(\d+)_ep(\d+)_rank(\d+)_/;
  var ASCEND_DIR = 'ASCEND_PROFILER_OUTPUT';

  /** 目录名 → rank 并行参数。返回 {dp,pp,tp,dcp,ep,rn} 或 null */
  function parseRankName(name) {
    var m = RANK_RE.exec(String(name || ''));
    if (!m) return null;
    return { dp: +m[1], pp: +m[2], tp: +m[3], dcp: +m[4], ep: +m[5], rn: +m[6] };
  }

  function childHasAscend(entry) {
    return !!(entry && Array.isArray(entry.ascend) && entry.ascend.indexOf(ASCEND_DIR) >= 0);
  }

  /** 分类输入：所选目录的直接子项 [{name, isDir, ascend?}]（扫描由调用方完成）。
   * ascend 由 scanDir 填入：该子目录的直接子目录里出现 ASCEND_PROFILER_OUTPUT。
   * 返回：
   *   { form:'run',  ranks:[{name,rank}], wholeTarget:null }
   *   { form:'whole', ranks:[...]|[], wholeTarget:'.'|子目录名 }
   *   { form:null } — 无关目录 → 调用方按 ERR_MSG.notParsed 提示 */
  function classify(entries) {
    var out = { form: null, ranks: [], wholeTarget: null };
    if (!Array.isArray(entries)) return out;
    var dirs = entries.filter(function (e) { return e && e.isDir; });
    var onlyDirs = entries.length > 0 && entries.every(function (e) { return e && e.isDir; });
    var directAscend = dirs.some(function (d) { return d.name === ASCEND_DIR; });
    var ascendDirs = [];
    for (var i = 0; i < dirs.length; i++) {
      var r = parseRankName(dirs[i].name);
      if (r) out.ranks.push({ name: dirs[i].name, rank: r });
      if (onlyDirs && childHasAscend(dirs[i])) ascendDirs.push(dirs[i]);
    }
    if (out.ranks.length >= 2) {
      out.form = 'run'; // 分卡：以所选目录为根，逐 rank 子目录解析
    } else if (directAscend) {
      out.form = 'whole';
      out.wholeTarget = '.'; // 所选目录自身即 ASCEND 输出所在
    } else if (ascendDirs.length === 1) {
      // 子目录全是文件夹时，下一层有 ASCEND_PROFILER_OUTPUT 即可，不要求 rank 目录名
      out.form = 'whole';
      out.wholeTarget = ascendDirs[0].name;
    } else if (ascendDirs.length >= 2) {
      out.form = 'run';
      out.ranks = ascendDirs.map(function (d) {
        return { name: d.name, rank: parseRankName(d.name) };
      });
    }
    return out;
  }

  /** kernel 明细 CSV 模糊匹配（用户可能重命名导出文件，如 kernel_details_1024.csv）：
   *  文件名含 "kernel_detail"（大小写不敏感）即候选；多个候选按
   *  0 = 精确名 kernel_details.csv > 1 = *.csv 后缀 > 2 = 其他 排序，
   *  同级取字典序最小（结果确定）。无候选 → null。 */
  var KERNEL_CSV_TOKEN = 'kernel_detail';
  var KERNEL_CSV_NAME = 'kernel_details.csv';
  function pickKernelName(names) {
    var best = null, bestRank = 9;
    (names || []).forEach(function (n) {
      if (!n) return;
      var lc = String(n).toLowerCase();
      if (lc.indexOf(KERNEL_CSV_TOKEN) < 0) return;
      var rank = n === KERNEL_CSV_NAME ? 0 : (lc.slice(-4) === '.csv' ? 1 : 2);
      if (rank < bestRank || (rank === bestRank && n < best)) { best = n; bestRank = rank; }
    });
    return best;
  }

  /** rank 并行维度汇总（平台 embed / KV 计算器预填上下文用，纯函数可单测）。
   *  输入 rec.ranks（dataset 组装后的 [{key,dir,dp,pp,tp,dcp,ep,rn,…}]，
   *  兼容 classify 输出的 [{name, rank}] 原始形态）。目录坐标为 0 起索引：
   *  某轴「不同取值个数」即该轴并行规模（run 目录通常含完整并行组）；
   *  全部同值（含单卡 whole）→ 该轴 null（消费方按未知处理，不预填）。 */
  function summarizeParallel(ranks) {
    var out = { dp: null, tp: null, pp: null, ep: null };
    if (!ranks || !ranks.length) return out;
    var vals = { dp: {}, tp: {}, pp: {}, ep: {} };
    for (var i = 0; i < ranks.length; i++) {
      var c = ranks[i] && ranks[i].rank ? ranks[i].rank : ranks[i];
      if (!c) continue;
      vals.dp[c.dp || 0] = true; vals.tp[c.tp || 0] = true;
      vals.pp[c.pp || 0] = true; vals.ep[c.ep || 0] = true;
    }
    ['dp', 'tp', 'pp', 'ep'].forEach(function (a) {
      var n = Object.keys(vals[a]).length;
      if (n > 1) out[a] = n;
    });
    return out;
  }

  /** 导入对象必含 ASCEND_PROFILER_OUTPUT；精确错误码文案（UI 使用原文） */
  var ERR_MSG = {
    notParsed: '此份Profiling未解析，请解析后导入',
    noKernelCsv: '该目录缺少 kernel_detail*.csv，无法解析',
    noPermission: '无法读取目录（无权限）'
  };

  /* ================= 浏览器文件句柄层 =================
   * 仅浏览器：scanDir(dirHandle) → 复用 classify 的 entries 结构（带 ascend 检测）
   * pickAndScan()：选目录后扫描并分类（一次调用完成导入入口）
   * HTTP 非安全上下文没有 showDirectoryPicker，用 webkitdirectory 拼出同样的 handle 接口。 */
  function isHandleApi() {
    return typeof window !== 'undefined' && typeof window.showDirectoryPicker === 'function';
  }
  function handleError(e) {
    if (!e) return '未知错误';
    if (e.name === 'AbortError') return null; // 用户取消
    if (e.name === 'NotAllowedError' || e.name === 'SecurityError') return ERR_MSG.noPermission;
    if (e.name === 'NotFoundError') return ERR_MSG.notParsed;
    return (e.message || String(e));
  }
  function notFoundErr() {
    var e = new Error('NotFoundError');
    e.name = 'NotFoundError';
    return e;
  }
  function makeFileHandle(name, file) {
    return {
      name: name,
      kind: 'file',
      getFile: function () { return Promise.resolve(file); }
    };
  }
  function makeDirHandle(node) {
    return {
      name: node.name,
      kind: 'directory',
      values: async function* () {
        var i, k;
        var dirs = Object.keys(node.dirs).sort();
        for (i = 0; i < dirs.length; i++) {
          k = dirs[i];
          yield makeDirHandle(node.dirs[k]);
        }
        var files = Object.keys(node.files).sort();
        for (i = 0; i < files.length; i++) {
          k = files[i];
          yield makeFileHandle(k, node.files[k]);
        }
      },
      getDirectoryHandle: function (name) {
        if (!node.dirs[name]) return Promise.reject(notFoundErr());
        return Promise.resolve(makeDirHandle(node.dirs[name]));
      },
      getFileHandle: function (name) {
        if (!node.files[name]) return Promise.reject(notFoundErr());
        return Promise.resolve(makeFileHandle(name, node.files[name]));
      }
    };
  }
  /** FileList / 伪文件数组（webkitRelativePath）→ 与 DirectoryHandle 同形的根句柄 */
  function virtualRootFromFiles(fileList) {
    var root = { name: '', dirs: {}, files: {} };
    var n = fileList && fileList.length ? fileList.length : 0;
    var i, j, f, rel, parts, start, node, d, fname;
    for (i = 0; i < n; i++) {
      f = fileList[i];
      rel = (f && (f.webkitRelativePath || f.name)) || '';
      parts = String(rel).split(/[/\\]/).filter(Boolean);
      if (!parts.length) continue;
      if (!root.name) root.name = parts[0];
      start = parts[0] === root.name ? 1 : 0;
      node = root;
      for (j = start; j < parts.length - 1; j++) {
        d = parts[j];
        if (!node.dirs[d]) node.dirs[d] = { name: d, dirs: {}, files: {} };
        node = node.dirs[d];
      }
      fname = parts[parts.length - 1];
      node.files[fname] = f;
    }
    if (!root.name) root.name = 'profiling';
    return makeDirHandle(root);
  }
  function pickRootViaInput() {
    return new Promise(function (resolve, reject) {
      if (typeof document === 'undefined') {
        reject(new Error('当前环境无法选择文件夹'));
        return;
      }
      var input = document.createElement('input');
      input.type = 'file';
      input.multiple = true;
      input.setAttribute('webkitdirectory', '');
      input.setAttribute('directory', '');
      input.style.display = 'none';
      var done = false;
      function finish(fn, val) {
        if (done) return;
        done = true;
        input.removeEventListener('change', onChange);
        input.removeEventListener('cancel', onCancel);
        if (input.parentNode) input.parentNode.removeChild(input);
        fn(val);
      }
      function onCancel() {
        var e = new Error('AbortError');
        e.name = 'AbortError';
        finish(reject, e);
      }
      function onChange() {
        var files = input.files;
        if (!files || !files.length) {
          onCancel();
          return;
        }
        try { finish(resolve, virtualRootFromFiles(files)); }
        catch (err) { finish(reject, err); }
      }
      input.addEventListener('change', onChange);
      input.addEventListener('cancel', onCancel);
      document.documentElement.appendChild(input);
      input.click();
    });
  }

  /** 扫描目录直接子项；每项附带 isDir/handle；对 rank 目录探测其内 ASCEND */
  async function scanDir(dirHandle, depth, out) {
    out = out || [];
    if (depth <= 0) return out;
    var names = [];
    for await (const entry of dirHandle.values()) {
      if (entry.kind === 'directory') {
        var item = { name: entry.name, isDir: true, handle: entry, ascend: [] };
        names.push(item);
        out.push(item);
      } else {
        out.push({ name: entry.name, isDir: false, handle: entry });
      }
    }
    // 对目录项探测 ASCEND_PROFILER_OUTPUT（深度 ≤2）
    for (var i = 0; i < names.length && depth > 1; i++) {
      try {
        for await (const sub of names[i].handle.values()) {
          if (sub.kind === 'directory' && sub.name === ASCEND_DIR) {
            names[i].ascend.push(ASCEND_DIR);
            break;
          }
        }
      } catch (e) { /* 忽略无权限子目录 */ }
    }
    return out;
  }

  function pickRoot() {
    if (isHandleApi()) {
      return window.showDirectoryPicker({ mode: 'read', id: 'pa-prof-root' });
    }
    return pickRootViaInput();
  }

  async function pickAndScan() {
    var dir = await pickRoot();
    var entries = await scanDir(dir, 2, []);
    var cls = classify(entries);
    return { rootName: dir.name, rootHandle: dir, entries: entries, cls: cls };
  }

  return {
    RANK_RE: RANK_RE,
    ASCEND_DIR: ASCEND_DIR,
    ERR_MSG: ERR_MSG,
    KERNEL_CSV_TOKEN: KERNEL_CSV_TOKEN,
    pickKernelName: pickKernelName,
    parseRankName: parseRankName,
    classify: classify,
    summarizeParallel: summarizeParallel,
    scanDir: scanDir,
    virtualRootFromFiles: virtualRootFromFiles,
    pickRoot: pickRoot,
    pickAndScan: pickAndScan,
    isHandleApi: isHandleApi,
    handleError: handleError
  };
});

/* ===== js/structure-path.js ===== */
/* structure-path.js — 由 build-structure-path.js 从 structure/*.json 生成。
 * 每个层段的 steps 保留顺序。p 是这一步的 profiling 名称，整段保留。
 * i 是融合拆开后的同一步。a 是 parallel 分支，分支之间不分先后。 */
(function (root) {
  'use strict';
  var PATHS = [{"id":"deepseek_v41_flash","modelId":"DeepSeek-V4.1-Flash","chain":"hc","layers":40,"segments":[{"from":1,"to":1,"attn":"swa","mlp":"moe","engram":false,"steps":[{"p":["hcpre"],"i":[{"p":["hcpreinvrms"]},{"p":["aclnnmatmul_matmulv3common_matmulv3","aclnnmatmul_matmulcommon_matmulv2"]},{"p":["hcpresinkhorn"]}]},{"p":["rmsnorm"]},{"a":[[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["rmsnorm"]},{"p":["inplacepartialrotarymul"]}],[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["rmsnorm","aclnndynamicquantv2_dynamicquant_dynamicquant","dynamicmxquant"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["inplacepartialrotarymul"]}]]},{"p":["sparseflashmla","mixed_quant_sparse_flash_mla"]},{"p":["inplacepartialrotarymul"]},{"p":["aclnntransposebatchmatmul_transposebatchmatmul_transposebatchmatmul","aclnntransposequantbatchmatmul_transposequantbatchmatmul_transposequantbatchmatmul"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["hcpost"]},{"p":["hcpre"],"i":[{"p":["hcpreinvrms"]},{"p":["aclnnmatmul_matmulv3common_matmulv3","aclnnmatmul_matmulcommon_matmulv2"]},{"p":["hcpresinkhorn"]}]},{"p":["rmsnormcast"]},{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]},{"p":["moegatingtopkhash"]},{"p":["dispatchffncombine"]},{"p":["hcpost"]}]},{"from":2,"to":2,"attn":"swa","mlp":"moe","engram":true,"steps":[{"p":["hcpre"],"i":[{"p":["hcpreinvrms"]},{"p":["aclnnmatmul_matmulv3common_matmulv3","aclnnmatmul_matmulcommon_matmulv2"]},{"p":["hcpresinkhorn"]}]},{"p":["rmsnorm"]},{"a":[[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["rmsnorm"]},{"p":["inplacepartialrotarymul"]}],[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["rmsnorm","aclnndynamicquantv2_dynamicquant_dynamicquant","dynamicmxquant"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["inplacepartialrotarymul"]}]]},{"p":["sparseflashmla","mixed_quant_sparse_flash_mla"]},{"p":["inplacepartialrotarymul"]},{"p":["aclnntransposebatchmatmul_transposebatchmatmul_transposebatchmatmul","aclnntransposequantbatchmatmul_transposequantbatchmatmul_transposequantbatchmatmul"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["hcpost"]},{"p":["hcpre"],"i":[{"p":["hcpreinvrms"]},{"p":["aclnnmatmul_matmulv3common_matmulv3","aclnnmatmul_matmulcommon_matmulv2"]},{"p":["hcpresinkhorn"]}]},{"p":["rmsnormcast"]},{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]},{"p":["moegatingtopkhash"]},{"p":["dispatchffncombine"]},{"p":["hcpost"]}]},{"from":3,"to":3,"attn":"c2","mlp":"moe","engram":false,"steps":[{"p":["hcpre"],"i":[{"p":["hcpreinvrms"]},{"p":["aclnnmatmul_matmulv3common_matmulv3","aclnnmatmul_matmulcommon_matmulv2"]},{"p":["hcpresinkhorn"]}]},{"p":["rmsnorm"]},{"a":[[{"i":[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]},{"p":["_pool_kernel","_cache_update_kernel"]}]}],[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["rmsnorm"]},{"p":["inplacepartialrotarymul"]}],[{"a":[[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["rmsnorm","aclnndynamicquantv2_dynamicquant_dynamicquant","dynamicmxquant"]},{"a":[[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["inplacepartialrotarymul"]}],[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["inplacepartialrotarymul"]}]]}],[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]}]]},{"p":["quantlightningindexerv2","quantlightningindexer"]}]]},{"p":["sparseflashmla","mixed_quant_sparse_flash_mla"]},{"p":["inplacepartialrotarymul"]},{"p":["aclnntransposebatchmatmul_transposebatchmatmul_transposebatchmatmul","aclnntransposequantbatchmatmul_transposequantbatchmatmul_transposequantbatchmatmul"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["hcpost"]},{"p":["hcpre"],"i":[{"p":["hcpreinvrms"]},{"p":["aclnnmatmul_matmulv3common_matmulv3","aclnnmatmul_matmulcommon_matmulv2"]},{"p":["hcpresinkhorn"]}]},{"p":["rmsnormcast"]},{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]},{"p":["moegatingtopkhash"]},{"p":["dispatchffncombine"]},{"p":["hcpost"]}]},{"from":4,"to":8,"attn":"c2c","mlp":"moe","engram":false,"steps":[{"p":["hcpre"],"i":[{"p":["hcpreinvrms"]},{"p":["aclnnmatmul_matmulv3common_matmulv3","aclnnmatmul_matmulcommon_matmulv2"]},{"p":["hcpresinkhorn"]}]},{"p":["rmsnorm"]},{"a":[[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["rmsnorm"]},{"p":["inplacepartialrotarymul"]}],[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["rmsnorm","aclnndynamicquantv2_dynamicquant_dynamicquant","dynamicmxquant"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["inplacepartialrotarymul"]}]]},{"p":["sparseflashmla","mixed_quant_sparse_flash_mla"]},{"p":["inplacepartialrotarymul"]},{"p":["aclnntransposebatchmatmul_transposebatchmatmul_transposebatchmatmul","aclnntransposequantbatchmatmul_transposequantbatchmatmul_transposequantbatchmatmul"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["hcpost"]},{"p":["hcpre"],"i":[{"p":["hcpreinvrms"]},{"p":["aclnnmatmul_matmulv3common_matmulv3","aclnnmatmul_matmulcommon_matmulv2"]},{"p":["hcpresinkhorn"]}]},{"p":["rmsnormcast"]},{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]},{"p":["moegatingtopkhash"]},{"p":["dispatchffncombine"]},{"p":["hcpost"]}]},{"from":9,"to":9,"attn":"c2","mlp":"moe","engram":false,"steps":[{"p":["hcpre"],"i":[{"p":["hcpreinvrms"]},{"p":["aclnnmatmul_matmulv3common_matmulv3","aclnnmatmul_matmulcommon_matmulv2"]},{"p":["hcpresinkhorn"]}]},{"p":["rmsnorm"]},{"a":[[{"i":[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]},{"p":["_pool_kernel","_cache_update_kernel"]}]}],[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["rmsnorm"]},{"p":["inplacepartialrotarymul"]}],[{"a":[[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["rmsnorm","aclnndynamicquantv2_dynamicquant_dynamicquant","dynamicmxquant"]},{"a":[[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["inplacepartialrotarymul"]}],[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["inplacepartialrotarymul"]}]]}],[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]}]]},{"p":["quantlightningindexerv2","quantlightningindexer"]}]]},{"p":["sparseflashmla","mixed_quant_sparse_flash_mla"]},{"p":["inplacepartialrotarymul"]},{"p":["aclnntransposebatchmatmul_transposebatchmatmul_transposebatchmatmul","aclnntransposequantbatchmatmul_transposequantbatchmatmul_transposequantbatchmatmul"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["hcpost"]},{"p":["hcpre"],"i":[{"p":["hcpreinvrms"]},{"p":["aclnnmatmul_matmulv3common_matmulv3","aclnnmatmul_matmulcommon_matmulv2"]},{"p":["hcpresinkhorn"]}]},{"p":["rmsnormcast"]},{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]},{"p":["moegatingtopkhash"]},{"p":["dispatchffncombine"]},{"p":["hcpost"]}]},{"from":10,"to":14,"attn":"c2c","mlp":"moe","engram":false,"steps":[{"p":["hcpre"],"i":[{"p":["hcpreinvrms"]},{"p":["aclnnmatmul_matmulv3common_matmulv3","aclnnmatmul_matmulcommon_matmulv2"]},{"p":["hcpresinkhorn"]}]},{"p":["rmsnorm"]},{"a":[[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["rmsnorm"]},{"p":["inplacepartialrotarymul"]}],[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["rmsnorm","aclnndynamicquantv2_dynamicquant_dynamicquant","dynamicmxquant"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["inplacepartialrotarymul"]}]]},{"p":["sparseflashmla","mixed_quant_sparse_flash_mla"]},{"p":["inplacepartialrotarymul"]},{"p":["aclnntransposebatchmatmul_transposebatchmatmul_transposebatchmatmul","aclnntransposequantbatchmatmul_transposequantbatchmatmul_transposequantbatchmatmul"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["hcpost"]},{"p":["hcpre"],"i":[{"p":["hcpreinvrms"]},{"p":["aclnnmatmul_matmulv3common_matmulv3","aclnnmatmul_matmulcommon_matmulv2"]},{"p":["hcpresinkhorn"]}]},{"p":["rmsnormcast"]},{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]},{"p":["moegatingtopkhash"]},{"p":["dispatchffncombine"]},{"p":["hcpost"]}]},{"from":15,"to":15,"attn":"c2","mlp":"moe","engram":true,"steps":[{"p":["hcpre"],"i":[{"p":["hcpreinvrms"]},{"p":["aclnnmatmul_matmulv3common_matmulv3","aclnnmatmul_matmulcommon_matmulv2"]},{"p":["hcpresinkhorn"]}]},{"p":["rmsnorm"]},{"a":[[{"i":[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]},{"p":["_pool_kernel","_cache_update_kernel"]}]}],[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["rmsnorm"]},{"p":["inplacepartialrotarymul"]}],[{"a":[[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["rmsnorm","aclnndynamicquantv2_dynamicquant_dynamicquant","dynamicmxquant"]},{"a":[[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["inplacepartialrotarymul"]}],[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["inplacepartialrotarymul"]}]]}],[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]}]]},{"p":["quantlightningindexerv2","quantlightningindexer"]}]]},{"p":["sparseflashmla","mixed_quant_sparse_flash_mla"]},{"p":["inplacepartialrotarymul"]},{"p":["aclnntransposebatchmatmul_transposebatchmatmul_transposebatchmatmul","aclnntransposequantbatchmatmul_transposequantbatchmatmul_transposequantbatchmatmul"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["hcpost"]},{"p":["hcpre"],"i":[{"p":["hcpreinvrms"]},{"p":["aclnnmatmul_matmulv3common_matmulv3","aclnnmatmul_matmulcommon_matmulv2"]},{"p":["hcpresinkhorn"]}]},{"p":["rmsnormcast"]},{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]},{"p":["moegatingtopkhash"]},{"p":["dispatchffncombine"]},{"p":["hcpost"]}]},{"from":16,"to":20,"attn":"c2c","mlp":"moe","engram":false,"steps":[{"p":["hcpre"],"i":[{"p":["hcpreinvrms"]},{"p":["aclnnmatmul_matmulv3common_matmulv3","aclnnmatmul_matmulcommon_matmulv2"]},{"p":["hcpresinkhorn"]}]},{"p":["rmsnorm"]},{"a":[[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["rmsnorm"]},{"p":["inplacepartialrotarymul"]}],[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["rmsnorm","aclnndynamicquantv2_dynamicquant_dynamicquant","dynamicmxquant"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["inplacepartialrotarymul"]}]]},{"p":["sparseflashmla","mixed_quant_sparse_flash_mla"]},{"p":["inplacepartialrotarymul"]},{"p":["aclnntransposebatchmatmul_transposebatchmatmul_transposebatchmatmul","aclnntransposequantbatchmatmul_transposequantbatchmatmul_transposequantbatchmatmul"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["hcpost"]},{"p":["hcpre"],"i":[{"p":["hcpreinvrms"]},{"p":["aclnnmatmul_matmulv3common_matmulv3","aclnnmatmul_matmulcommon_matmulv2"]},{"p":["hcpresinkhorn"]}]},{"p":["rmsnormcast"]},{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]},{"p":["moegatingtopkhash"]},{"p":["dispatchffncombine"]},{"p":["hcpost"]}]},{"from":21,"to":21,"attn":"c1","mlp":"moe","engram":false,"steps":[{"p":["hcpre"],"i":[{"p":["hcpreinvrms"]},{"p":["aclnnmatmul_matmulv3common_matmulv3","aclnnmatmul_matmulcommon_matmulv2"]},{"p":["hcpresinkhorn"]}]},{"p":["rmsnorm"]},{"a":[[{"i":[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]},{"p":["rmsnorm"]}]}],[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["rmsnorm"]},{"p":["inplacepartialrotarymul"]}],[{"a":[[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["rmsnorm","aclnndynamicquantv2_dynamicquant_dynamicquant","dynamicmxquant"]},{"a":[[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["inplacepartialrotarymul"]}],[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["inplacepartialrotarymul"]}]]}],[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]}]]},{"p":["quantlightningindexerv2","quantlightningindexer"]}]]},{"p":["sparseflashmla","mixed_quant_sparse_flash_mla"]},{"p":["inplacepartialrotarymul"]},{"p":["aclnntransposebatchmatmul_transposebatchmatmul_transposebatchmatmul","aclnntransposequantbatchmatmul_transposequantbatchmatmul_transposequantbatchmatmul"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["hcpost"]},{"p":["hcpre"],"i":[{"p":["hcpreinvrms"]},{"p":["aclnnmatmul_matmulv3common_matmulv3","aclnnmatmul_matmulcommon_matmulv2"]},{"p":["hcpresinkhorn"]}]},{"p":["rmsnormcast"]},{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]},{"p":["moegatingtopkhash"]},{"p":["dispatchffncombine"]},{"p":["hcpost"]}]},{"from":22,"to":24,"attn":"c1c","mlp":"moe","engram":false,"steps":[{"p":["hcpre"],"i":[{"p":["hcpreinvrms"]},{"p":["aclnnmatmul_matmulv3common_matmulv3","aclnnmatmul_matmulcommon_matmulv2"]},{"p":["hcpresinkhorn"]}]},{"p":["rmsnorm"]},{"a":[[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["rmsnorm"]},{"p":["inplacepartialrotarymul"]}],[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["rmsnorm","aclnndynamicquantv2_dynamicquant_dynamicquant","dynamicmxquant"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["inplacepartialrotarymul"]}]]},{"p":["sparseflashmla","mixed_quant_sparse_flash_mla"]},{"p":["inplacepartialrotarymul"]},{"p":["aclnntransposebatchmatmul_transposebatchmatmul_transposebatchmatmul","aclnntransposequantbatchmatmul_transposequantbatchmatmul_transposequantbatchmatmul"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["hcpost"]},{"p":["hcpre"],"i":[{"p":["hcpreinvrms"]},{"p":["aclnnmatmul_matmulv3common_matmulv3","aclnnmatmul_matmulcommon_matmulv2"]},{"p":["hcpresinkhorn"]}]},{"p":["rmsnormcast"]},{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]},{"p":["moegatingtopkhash"]},{"p":["dispatchffncombine"]},{"p":["hcpost"]}]},{"from":25,"to":25,"attn":"c1i","mlp":"moe","engram":false,"steps":[{"p":["hcpre"],"i":[{"p":["hcpreinvrms"]},{"p":["aclnnmatmul_matmulv3common_matmulv3","aclnnmatmul_matmulcommon_matmulv2"]},{"p":["hcpresinkhorn"]}]},{"p":["rmsnorm"]},{"a":[[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["rmsnorm"]},{"p":["inplacepartialrotarymul"]}],[{"a":[[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["rmsnorm","aclnndynamicquantv2_dynamicquant_dynamicquant","dynamicmxquant"]},{"a":[[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["inplacepartialrotarymul"]}],[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["inplacepartialrotarymul"]}]]}],[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]}]]},{"p":["quantlightningindexerv2","quantlightningindexer"]}]]},{"p":["sparseflashmla","mixed_quant_sparse_flash_mla"]},{"p":["inplacepartialrotarymul"]},{"p":["aclnntransposebatchmatmul_transposebatchmatmul_transposebatchmatmul","aclnntransposequantbatchmatmul_transposequantbatchmatmul_transposequantbatchmatmul"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["hcpost"]},{"p":["hcpre"],"i":[{"p":["hcpreinvrms"]},{"p":["aclnnmatmul_matmulv3common_matmulv3","aclnnmatmul_matmulcommon_matmulv2"]},{"p":["hcpresinkhorn"]}]},{"p":["rmsnormcast"]},{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]},{"p":["moegatingtopkhash"]},{"p":["dispatchffncombine"]},{"p":["hcpost"]}]},{"from":26,"to":28,"attn":"c1c","mlp":"moe","engram":false,"steps":[{"p":["hcpre"],"i":[{"p":["hcpreinvrms"]},{"p":["aclnnmatmul_matmulv3common_matmulv3","aclnnmatmul_matmulcommon_matmulv2"]},{"p":["hcpresinkhorn"]}]},{"p":["rmsnorm"]},{"a":[[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["rmsnorm"]},{"p":["inplacepartialrotarymul"]}],[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["rmsnorm","aclnndynamicquantv2_dynamicquant_dynamicquant","dynamicmxquant"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["inplacepartialrotarymul"]}]]},{"p":["sparseflashmla","mixed_quant_sparse_flash_mla"]},{"p":["inplacepartialrotarymul"]},{"p":["aclnntransposebatchmatmul_transposebatchmatmul_transposebatchmatmul","aclnntransposequantbatchmatmul_transposequantbatchmatmul_transposequantbatchmatmul"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["hcpost"]},{"p":["hcpre"],"i":[{"p":["hcpreinvrms"]},{"p":["aclnnmatmul_matmulv3common_matmulv3","aclnnmatmul_matmulcommon_matmulv2"]},{"p":["hcpresinkhorn"]}]},{"p":["rmsnormcast"]},{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]},{"p":["moegatingtopkhash"]},{"p":["dispatchffncombine"]},{"p":["hcpost"]}]},{"from":29,"to":29,"attn":"c1i","mlp":"moe","engram":false,"steps":[{"p":["hcpre"],"i":[{"p":["hcpreinvrms"]},{"p":["aclnnmatmul_matmulv3common_matmulv3","aclnnmatmul_matmulcommon_matmulv2"]},{"p":["hcpresinkhorn"]}]},{"p":["rmsnorm"]},{"a":[[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["rmsnorm"]},{"p":["inplacepartialrotarymul"]}],[{"a":[[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["rmsnorm","aclnndynamicquantv2_dynamicquant_dynamicquant","dynamicmxquant"]},{"a":[[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["inplacepartialrotarymul"]}],[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["inplacepartialrotarymul"]}]]}],[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]}]]},{"p":["quantlightningindexerv2","quantlightningindexer"]}]]},{"p":["sparseflashmla","mixed_quant_sparse_flash_mla"]},{"p":["inplacepartialrotarymul"]},{"p":["aclnntransposebatchmatmul_transposebatchmatmul_transposebatchmatmul","aclnntransposequantbatchmatmul_transposequantbatchmatmul_transposequantbatchmatmul"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["hcpost"]},{"p":["hcpre"],"i":[{"p":["hcpreinvrms"]},{"p":["aclnnmatmul_matmulv3common_matmulv3","aclnnmatmul_matmulcommon_matmulv2"]},{"p":["hcpresinkhorn"]}]},{"p":["rmsnormcast"]},{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]},{"p":["moegatingtopkhash"]},{"p":["dispatchffncombine"]},{"p":["hcpost"]}]},{"from":30,"to":32,"attn":"c1c","mlp":"moe","engram":false,"steps":[{"p":["hcpre"],"i":[{"p":["hcpreinvrms"]},{"p":["aclnnmatmul_matmulv3common_matmulv3","aclnnmatmul_matmulcommon_matmulv2"]},{"p":["hcpresinkhorn"]}]},{"p":["rmsnorm"]},{"a":[[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["rmsnorm"]},{"p":["inplacepartialrotarymul"]}],[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["rmsnorm","aclnndynamicquantv2_dynamicquant_dynamicquant","dynamicmxquant"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["inplacepartialrotarymul"]}]]},{"p":["sparseflashmla","mixed_quant_sparse_flash_mla"]},{"p":["inplacepartialrotarymul"]},{"p":["aclnntransposebatchmatmul_transposebatchmatmul_transposebatchmatmul","aclnntransposequantbatchmatmul_transposequantbatchmatmul_transposequantbatchmatmul"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["hcpost"]},{"p":["hcpre"],"i":[{"p":["hcpreinvrms"]},{"p":["aclnnmatmul_matmulv3common_matmulv3","aclnnmatmul_matmulcommon_matmulv2"]},{"p":["hcpresinkhorn"]}]},{"p":["rmsnormcast"]},{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]},{"p":["moegatingtopkhash"]},{"p":["dispatchffncombine"]},{"p":["hcpost"]}]},{"from":33,"to":33,"attn":"c1i","mlp":"moe","engram":false,"steps":[{"p":["hcpre"],"i":[{"p":["hcpreinvrms"]},{"p":["aclnnmatmul_matmulv3common_matmulv3","aclnnmatmul_matmulcommon_matmulv2"]},{"p":["hcpresinkhorn"]}]},{"p":["rmsnorm"]},{"a":[[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["rmsnorm"]},{"p":["inplacepartialrotarymul"]}],[{"a":[[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["rmsnorm","aclnndynamicquantv2_dynamicquant_dynamicquant","dynamicmxquant"]},{"a":[[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["inplacepartialrotarymul"]}],[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["inplacepartialrotarymul"]}]]}],[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]}]]},{"p":["quantlightningindexerv2","quantlightningindexer"]}]]},{"p":["sparseflashmla","mixed_quant_sparse_flash_mla"]},{"p":["inplacepartialrotarymul"]},{"p":["aclnntransposebatchmatmul_transposebatchmatmul_transposebatchmatmul","aclnntransposequantbatchmatmul_transposequantbatchmatmul_transposequantbatchmatmul"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["hcpost"]},{"p":["hcpre"],"i":[{"p":["hcpreinvrms"]},{"p":["aclnnmatmul_matmulv3common_matmulv3","aclnnmatmul_matmulcommon_matmulv2"]},{"p":["hcpresinkhorn"]}]},{"p":["rmsnormcast"]},{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]},{"p":["moegatingtopkhash"]},{"p":["dispatchffncombine"]},{"p":["hcpost"]}]},{"from":34,"to":36,"attn":"c1c","mlp":"moe","engram":false,"steps":[{"p":["hcpre"],"i":[{"p":["hcpreinvrms"]},{"p":["aclnnmatmul_matmulv3common_matmulv3","aclnnmatmul_matmulcommon_matmulv2"]},{"p":["hcpresinkhorn"]}]},{"p":["rmsnorm"]},{"a":[[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["rmsnorm"]},{"p":["inplacepartialrotarymul"]}],[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["rmsnorm","aclnndynamicquantv2_dynamicquant_dynamicquant","dynamicmxquant"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["inplacepartialrotarymul"]}]]},{"p":["sparseflashmla","mixed_quant_sparse_flash_mla"]},{"p":["inplacepartialrotarymul"]},{"p":["aclnntransposebatchmatmul_transposebatchmatmul_transposebatchmatmul","aclnntransposequantbatchmatmul_transposequantbatchmatmul_transposequantbatchmatmul"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["hcpost"]},{"p":["hcpre"],"i":[{"p":["hcpreinvrms"]},{"p":["aclnnmatmul_matmulv3common_matmulv3","aclnnmatmul_matmulcommon_matmulv2"]},{"p":["hcpresinkhorn"]}]},{"p":["rmsnormcast"]},{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]},{"p":["moegatingtopkhash"]},{"p":["dispatchffncombine"]},{"p":["hcpost"]}]},{"from":37,"to":37,"attn":"c1i","mlp":"moe","engram":false,"steps":[{"p":["hcpre"],"i":[{"p":["hcpreinvrms"]},{"p":["aclnnmatmul_matmulv3common_matmulv3","aclnnmatmul_matmulcommon_matmulv2"]},{"p":["hcpresinkhorn"]}]},{"p":["rmsnorm"]},{"a":[[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["rmsnorm"]},{"p":["inplacepartialrotarymul"]}],[{"a":[[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["rmsnorm","aclnndynamicquantv2_dynamicquant_dynamicquant","dynamicmxquant"]},{"a":[[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["inplacepartialrotarymul"]}],[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["inplacepartialrotarymul"]}]]}],[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]}]]},{"p":["quantlightningindexerv2","quantlightningindexer"]}]]},{"p":["sparseflashmla","mixed_quant_sparse_flash_mla"]},{"p":["inplacepartialrotarymul"]},{"p":["aclnntransposebatchmatmul_transposebatchmatmul_transposebatchmatmul","aclnntransposequantbatchmatmul_transposequantbatchmatmul_transposequantbatchmatmul"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["hcpost"]},{"p":["hcpre"],"i":[{"p":["hcpreinvrms"]},{"p":["aclnnmatmul_matmulv3common_matmulv3","aclnnmatmul_matmulcommon_matmulv2"]},{"p":["hcpresinkhorn"]}]},{"p":["rmsnormcast"]},{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]},{"p":["moegatingtopkhash"]},{"p":["dispatchffncombine"]},{"p":["hcpost"]}]},{"from":38,"to":40,"attn":"c1c","mlp":"moe","engram":false,"steps":[{"p":["hcpre"],"i":[{"p":["hcpreinvrms"]},{"p":["aclnnmatmul_matmulv3common_matmulv3","aclnnmatmul_matmulcommon_matmulv2"]},{"p":["hcpresinkhorn"]}]},{"p":["rmsnorm"]},{"a":[[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["rmsnorm"]},{"p":["inplacepartialrotarymul"]}],[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["rmsnorm","aclnndynamicquantv2_dynamicquant_dynamicquant","dynamicmxquant"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["inplacepartialrotarymul"]}]]},{"p":["sparseflashmla","mixed_quant_sparse_flash_mla"]},{"p":["inplacepartialrotarymul"]},{"p":["aclnntransposebatchmatmul_transposebatchmatmul_transposebatchmatmul","aclnntransposequantbatchmatmul_transposequantbatchmatmul_transposequantbatchmatmul"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["hcpost"]},{"p":["hcpre"],"i":[{"p":["hcpreinvrms"]},{"p":["aclnnmatmul_matmulv3common_matmulv3","aclnnmatmul_matmulcommon_matmulv2"]},{"p":["hcpresinkhorn"]}]},{"p":["rmsnormcast"]},{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]},{"p":["moegatingtopkhash"]},{"p":["dispatchffncombine"]},{"p":["hcpost"]}]}]},{"id":"deepseek_v4_flash","modelId":"DeepSeek-V4-Flash","chain":"hc","layers":43,"segments":[{"from":1,"to":2,"attn":"swa","mlp":"moe_hash","engram":false,"steps":[{"p":["hcpre"],"i":[{"p":["hcpreinvrms"]},{"p":["aclnnmatmul_matmulv3common_matmulv3","aclnnmatmul_matmulcommon_matmulv2"]},{"p":["hcpresinkhorn"]}]},{"p":["rmsnorm"]},{"a":[[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["rmsnorm"]},{"p":["inplacepartialrotarymul"]}],[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["rmsnormdynamicquant","dynamicmxquant"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["triton_rms_kernel"]},{"p":["inplacepartialrotarymul"]}]]},{"p":["sparseattnsharedkv","mixedquantsparseflashmla"]},{"p":["inplacepartialrotarymul"]},{"p":["aclnntransposebatchmatmul_transposebatchmatmul_transposebatchmatmul","aclnntransposequantbatchmatmul_transposequantbatchmatmul_transposequantbatchmatmul"]},{"p":["aclnnmatmul_matmulv3common_matmulv3","aclnnmatmul_matmulcommon_matmulv2"]},{"p":["hcpost"]},{"p":["hcpre"],"i":[{"p":["hcpreinvrms"]},{"p":["aclnnmatmul_matmulv3common_matmulv3","aclnnmatmul_matmulcommon_matmulv2"]},{"p":["hcpresinkhorn"]}]},{"p":["rmsnorm"]},{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]},{"p":["moegatingtopkhash"]},{"p":["dispatchffncombine","moedistributedispatchv3"]},{"p":["hcpost"]}]},{"from":3,"to":3,"attn":"c4","mlp":"moe_hash","engram":false,"steps":[{"p":["hcpre"],"i":[{"p":["hcpreinvrms"]},{"p":["aclnnmatmul_matmulv3common_matmulv3","aclnnmatmul_matmulcommon_matmulv2"]},{"p":["hcpresinkhorn"]}]},{"p":["rmsnorm"]},{"a":[[{"p":["compressor"],"i":[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]}]}],[{"a":[[{"p":["compressor"],"i":[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]}]}],[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["rmsnormdynamicquant","dynamicmxquant"]},{"a":[[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["triton_rms_kernel"]},{"p":["inplacepartialrotarymul"]}],[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["inplacepartialrotarymul"]}]]}],[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]}]]},{"p":["vllmquantlightningindexer","vllmascendquantlightningindexerv2","quantlightningindexer"]}],[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["rmsnorm"]},{"p":["inplacepartialrotarymul"]}]]},{"p":["sparseattnsharedkv","mixedquantsparseflashmla"]},{"p":["inplacepartialrotarymul"]},{"p":["aclnntransposebatchmatmul_transposebatchmatmul_transposebatchmatmul","aclnntransposequantbatchmatmul_transposequantbatchmatmul_transposequantbatchmatmul"]},{"p":["aclnnmatmul_matmulv3common_matmulv3","aclnnmatmul_matmulcommon_matmulv2"]},{"p":["hcpost"]},{"p":["hcpre"],"i":[{"p":["hcpreinvrms"]},{"p":["aclnnmatmul_matmulv3common_matmulv3","aclnnmatmul_matmulcommon_matmulv2"]},{"p":["hcpresinkhorn"]}]},{"p":["rmsnorm"]},{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]},{"p":["moegatingtopkhash"]},{"p":["dispatchffncombine","moedistributedispatchv3"]},{"p":["hcpost"]}]},{"from":4,"to":4,"attn":"c128","mlp":"moe","engram":false,"steps":[{"p":["hcpre"],"i":[{"p":["hcpreinvrms"]},{"p":["aclnnmatmul_matmulv3common_matmulv3","aclnnmatmul_matmulcommon_matmulv2"]},{"p":["hcpresinkhorn"]}]},{"p":["rmsnorm"]},{"a":[[{"p":["compressor"],"i":[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]}]}],[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["rmsnorm"]},{"p":["inplacepartialrotarymul"]}],[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["rmsnormdynamicquant","dynamicmxquant"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["triton_rms_kernel"]},{"p":["inplacepartialrotarymul"]}]]},{"p":["sparseattnsharedkv","mixedquantsparseflashmla"]},{"p":["inplacepartialrotarymul"]},{"p":["aclnntransposebatchmatmul_transposebatchmatmul_transposebatchmatmul","aclnntransposequantbatchmatmul_transposequantbatchmatmul_transposequantbatchmatmul"]},{"p":["aclnnmatmul_matmulv3common_matmulv3","aclnnmatmul_matmulcommon_matmulv2"]},{"p":["hcpost"]},{"p":["hcpre"],"i":[{"p":["hcpreinvrms"]},{"p":["aclnnmatmul_matmulv3common_matmulv3","aclnnmatmul_matmulcommon_matmulv2"]},{"p":["hcpresinkhorn"]}]},{"p":["rmsnorm"]},{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]},{"p":["moegatingtopk"]},{"p":["dispatchffncombine","moedistributedispatchv3"]},{"p":["hcpost"]}]},{"from":5,"to":5,"attn":"c4","mlp":"moe","engram":false,"steps":[{"p":["hcpre"],"i":[{"p":["hcpreinvrms"]},{"p":["aclnnmatmul_matmulv3common_matmulv3","aclnnmatmul_matmulcommon_matmulv2"]},{"p":["hcpresinkhorn"]}]},{"p":["rmsnorm"]},{"a":[[{"p":["compressor"],"i":[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]}]}],[{"a":[[{"p":["compressor"],"i":[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]}]}],[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["rmsnormdynamicquant","dynamicmxquant"]},{"a":[[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["triton_rms_kernel"]},{"p":["inplacepartialrotarymul"]}],[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["inplacepartialrotarymul"]}]]}],[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]}]]},{"p":["vllmquantlightningindexer","vllmascendquantlightningindexerv2","quantlightningindexer"]}],[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["rmsnorm"]},{"p":["inplacepartialrotarymul"]}]]},{"p":["sparseattnsharedkv","mixedquantsparseflashmla"]},{"p":["inplacepartialrotarymul"]},{"p":["aclnntransposebatchmatmul_transposebatchmatmul_transposebatchmatmul","aclnntransposequantbatchmatmul_transposequantbatchmatmul_transposequantbatchmatmul"]},{"p":["aclnnmatmul_matmulv3common_matmulv3","aclnnmatmul_matmulcommon_matmulv2"]},{"p":["hcpost"]},{"p":["hcpre"],"i":[{"p":["hcpreinvrms"]},{"p":["aclnnmatmul_matmulv3common_matmulv3","aclnnmatmul_matmulcommon_matmulv2"]},{"p":["hcpresinkhorn"]}]},{"p":["rmsnorm"]},{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]},{"p":["moegatingtopk"]},{"p":["dispatchffncombine","moedistributedispatchv3"]},{"p":["hcpost"]}]},{"from":6,"to":6,"attn":"c128","mlp":"moe","engram":false,"steps":[{"p":["hcpre"],"i":[{"p":["hcpreinvrms"]},{"p":["aclnnmatmul_matmulv3common_matmulv3","aclnnmatmul_matmulcommon_matmulv2"]},{"p":["hcpresinkhorn"]}]},{"p":["rmsnorm"]},{"a":[[{"p":["compressor"],"i":[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]}]}],[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["rmsnorm"]},{"p":["inplacepartialrotarymul"]}],[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["rmsnormdynamicquant","dynamicmxquant"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["triton_rms_kernel"]},{"p":["inplacepartialrotarymul"]}]]},{"p":["sparseattnsharedkv","mixedquantsparseflashmla"]},{"p":["inplacepartialrotarymul"]},{"p":["aclnntransposebatchmatmul_transposebatchmatmul_transposebatchmatmul","aclnntransposequantbatchmatmul_transposequantbatchmatmul_transposequantbatchmatmul"]},{"p":["aclnnmatmul_matmulv3common_matmulv3","aclnnmatmul_matmulcommon_matmulv2"]},{"p":["hcpost"]},{"p":["hcpre"],"i":[{"p":["hcpreinvrms"]},{"p":["aclnnmatmul_matmulv3common_matmulv3","aclnnmatmul_matmulcommon_matmulv2"]},{"p":["hcpresinkhorn"]}]},{"p":["rmsnorm"]},{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]},{"p":["moegatingtopk"]},{"p":["dispatchffncombine","moedistributedispatchv3"]},{"p":["hcpost"]}]},{"from":7,"to":7,"attn":"c4","mlp":"moe","engram":false,"steps":[{"p":["hcpre"],"i":[{"p":["hcpreinvrms"]},{"p":["aclnnmatmul_matmulv3common_matmulv3","aclnnmatmul_matmulcommon_matmulv2"]},{"p":["hcpresinkhorn"]}]},{"p":["rmsnorm"]},{"a":[[{"p":["compressor"],"i":[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]}]}],[{"a":[[{"p":["compressor"],"i":[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]}]}],[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["rmsnormdynamicquant","dynamicmxquant"]},{"a":[[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["triton_rms_kernel"]},{"p":["inplacepartialrotarymul"]}],[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["inplacepartialrotarymul"]}]]}],[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]}]]},{"p":["vllmquantlightningindexer","vllmascendquantlightningindexerv2","quantlightningindexer"]}],[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["rmsnorm"]},{"p":["inplacepartialrotarymul"]}]]},{"p":["sparseattnsharedkv","mixedquantsparseflashmla"]},{"p":["inplacepartialrotarymul"]},{"p":["aclnntransposebatchmatmul_transposebatchmatmul_transposebatchmatmul","aclnntransposequantbatchmatmul_transposequantbatchmatmul_transposequantbatchmatmul"]},{"p":["aclnnmatmul_matmulv3common_matmulv3","aclnnmatmul_matmulcommon_matmulv2"]},{"p":["hcpost"]},{"p":["hcpre"],"i":[{"p":["hcpreinvrms"]},{"p":["aclnnmatmul_matmulv3common_matmulv3","aclnnmatmul_matmulcommon_matmulv2"]},{"p":["hcpresinkhorn"]}]},{"p":["rmsnorm"]},{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]},{"p":["moegatingtopk"]},{"p":["dispatchffncombine","moedistributedispatchv3"]},{"p":["hcpost"]}]},{"from":8,"to":8,"attn":"c128","mlp":"moe","engram":false,"steps":[{"p":["hcpre"],"i":[{"p":["hcpreinvrms"]},{"p":["aclnnmatmul_matmulv3common_matmulv3","aclnnmatmul_matmulcommon_matmulv2"]},{"p":["hcpresinkhorn"]}]},{"p":["rmsnorm"]},{"a":[[{"p":["compressor"],"i":[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]}]}],[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["rmsnorm"]},{"p":["inplacepartialrotarymul"]}],[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["rmsnormdynamicquant","dynamicmxquant"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["triton_rms_kernel"]},{"p":["inplacepartialrotarymul"]}]]},{"p":["sparseattnsharedkv","mixedquantsparseflashmla"]},{"p":["inplacepartialrotarymul"]},{"p":["aclnntransposebatchmatmul_transposebatchmatmul_transposebatchmatmul","aclnntransposequantbatchmatmul_transposequantbatchmatmul_transposequantbatchmatmul"]},{"p":["aclnnmatmul_matmulv3common_matmulv3","aclnnmatmul_matmulcommon_matmulv2"]},{"p":["hcpost"]},{"p":["hcpre"],"i":[{"p":["hcpreinvrms"]},{"p":["aclnnmatmul_matmulv3common_matmulv3","aclnnmatmul_matmulcommon_matmulv2"]},{"p":["hcpresinkhorn"]}]},{"p":["rmsnorm"]},{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]},{"p":["moegatingtopk"]},{"p":["dispatchffncombine","moedistributedispatchv3"]},{"p":["hcpost"]}]},{"from":9,"to":9,"attn":"c4","mlp":"moe","engram":false,"steps":[{"p":["hcpre"],"i":[{"p":["hcpreinvrms"]},{"p":["aclnnmatmul_matmulv3common_matmulv3","aclnnmatmul_matmulcommon_matmulv2"]},{"p":["hcpresinkhorn"]}]},{"p":["rmsnorm"]},{"a":[[{"p":["compressor"],"i":[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]}]}],[{"a":[[{"p":["compressor"],"i":[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]}]}],[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["rmsnormdynamicquant","dynamicmxquant"]},{"a":[[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["triton_rms_kernel"]},{"p":["inplacepartialrotarymul"]}],[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["inplacepartialrotarymul"]}]]}],[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]}]]},{"p":["vllmquantlightningindexer","vllmascendquantlightningindexerv2","quantlightningindexer"]}],[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["rmsnorm"]},{"p":["inplacepartialrotarymul"]}]]},{"p":["sparseattnsharedkv","mixedquantsparseflashmla"]},{"p":["inplacepartialrotarymul"]},{"p":["aclnntransposebatchmatmul_transposebatchmatmul_transposebatchmatmul","aclnntransposequantbatchmatmul_transposequantbatchmatmul_transposequantbatchmatmul"]},{"p":["aclnnmatmul_matmulv3common_matmulv3","aclnnmatmul_matmulcommon_matmulv2"]},{"p":["hcpost"]},{"p":["hcpre"],"i":[{"p":["hcpreinvrms"]},{"p":["aclnnmatmul_matmulv3common_matmulv3","aclnnmatmul_matmulcommon_matmulv2"]},{"p":["hcpresinkhorn"]}]},{"p":["rmsnorm"]},{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]},{"p":["moegatingtopk"]},{"p":["dispatchffncombine","moedistributedispatchv3"]},{"p":["hcpost"]}]},{"from":10,"to":10,"attn":"c128","mlp":"moe","engram":false,"steps":[{"p":["hcpre"],"i":[{"p":["hcpreinvrms"]},{"p":["aclnnmatmul_matmulv3common_matmulv3","aclnnmatmul_matmulcommon_matmulv2"]},{"p":["hcpresinkhorn"]}]},{"p":["rmsnorm"]},{"a":[[{"p":["compressor"],"i":[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]}]}],[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["rmsnorm"]},{"p":["inplacepartialrotarymul"]}],[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["rmsnormdynamicquant","dynamicmxquant"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["triton_rms_kernel"]},{"p":["inplacepartialrotarymul"]}]]},{"p":["sparseattnsharedkv","mixedquantsparseflashmla"]},{"p":["inplacepartialrotarymul"]},{"p":["aclnntransposebatchmatmul_transposebatchmatmul_transposebatchmatmul","aclnntransposequantbatchmatmul_transposequantbatchmatmul_transposequantbatchmatmul"]},{"p":["aclnnmatmul_matmulv3common_matmulv3","aclnnmatmul_matmulcommon_matmulv2"]},{"p":["hcpost"]},{"p":["hcpre"],"i":[{"p":["hcpreinvrms"]},{"p":["aclnnmatmul_matmulv3common_matmulv3","aclnnmatmul_matmulcommon_matmulv2"]},{"p":["hcpresinkhorn"]}]},{"p":["rmsnorm"]},{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]},{"p":["moegatingtopk"]},{"p":["dispatchffncombine","moedistributedispatchv3"]},{"p":["hcpost"]}]},{"from":11,"to":11,"attn":"c4","mlp":"moe","engram":false,"steps":[{"p":["hcpre"],"i":[{"p":["hcpreinvrms"]},{"p":["aclnnmatmul_matmulv3common_matmulv3","aclnnmatmul_matmulcommon_matmulv2"]},{"p":["hcpresinkhorn"]}]},{"p":["rmsnorm"]},{"a":[[{"p":["compressor"],"i":[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]}]}],[{"a":[[{"p":["compressor"],"i":[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]}]}],[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["rmsnormdynamicquant","dynamicmxquant"]},{"a":[[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["triton_rms_kernel"]},{"p":["inplacepartialrotarymul"]}],[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["inplacepartialrotarymul"]}]]}],[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]}]]},{"p":["vllmquantlightningindexer","vllmascendquantlightningindexerv2","quantlightningindexer"]}],[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["rmsnorm"]},{"p":["inplacepartialrotarymul"]}]]},{"p":["sparseattnsharedkv","mixedquantsparseflashmla"]},{"p":["inplacepartialrotarymul"]},{"p":["aclnntransposebatchmatmul_transposebatchmatmul_transposebatchmatmul","aclnntransposequantbatchmatmul_transposequantbatchmatmul_transposequantbatchmatmul"]},{"p":["aclnnmatmul_matmulv3common_matmulv3","aclnnmatmul_matmulcommon_matmulv2"]},{"p":["hcpost"]},{"p":["hcpre"],"i":[{"p":["hcpreinvrms"]},{"p":["aclnnmatmul_matmulv3common_matmulv3","aclnnmatmul_matmulcommon_matmulv2"]},{"p":["hcpresinkhorn"]}]},{"p":["rmsnorm"]},{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]},{"p":["moegatingtopk"]},{"p":["dispatchffncombine","moedistributedispatchv3"]},{"p":["hcpost"]}]},{"from":12,"to":12,"attn":"c128","mlp":"moe","engram":false,"steps":[{"p":["hcpre"],"i":[{"p":["hcpreinvrms"]},{"p":["aclnnmatmul_matmulv3common_matmulv3","aclnnmatmul_matmulcommon_matmulv2"]},{"p":["hcpresinkhorn"]}]},{"p":["rmsnorm"]},{"a":[[{"p":["compressor"],"i":[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]}]}],[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["rmsnorm"]},{"p":["inplacepartialrotarymul"]}],[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["rmsnormdynamicquant","dynamicmxquant"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["triton_rms_kernel"]},{"p":["inplacepartialrotarymul"]}]]},{"p":["sparseattnsharedkv","mixedquantsparseflashmla"]},{"p":["inplacepartialrotarymul"]},{"p":["aclnntransposebatchmatmul_transposebatchmatmul_transposebatchmatmul","aclnntransposequantbatchmatmul_transposequantbatchmatmul_transposequantbatchmatmul"]},{"p":["aclnnmatmul_matmulv3common_matmulv3","aclnnmatmul_matmulcommon_matmulv2"]},{"p":["hcpost"]},{"p":["hcpre"],"i":[{"p":["hcpreinvrms"]},{"p":["aclnnmatmul_matmulv3common_matmulv3","aclnnmatmul_matmulcommon_matmulv2"]},{"p":["hcpresinkhorn"]}]},{"p":["rmsnorm"]},{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]},{"p":["moegatingtopk"]},{"p":["dispatchffncombine","moedistributedispatchv3"]},{"p":["hcpost"]}]},{"from":13,"to":13,"attn":"c4","mlp":"moe","engram":false,"steps":[{"p":["hcpre"],"i":[{"p":["hcpreinvrms"]},{"p":["aclnnmatmul_matmulv3common_matmulv3","aclnnmatmul_matmulcommon_matmulv2"]},{"p":["hcpresinkhorn"]}]},{"p":["rmsnorm"]},{"a":[[{"p":["compressor"],"i":[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]}]}],[{"a":[[{"p":["compressor"],"i":[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]}]}],[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["rmsnormdynamicquant","dynamicmxquant"]},{"a":[[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["triton_rms_kernel"]},{"p":["inplacepartialrotarymul"]}],[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["inplacepartialrotarymul"]}]]}],[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]}]]},{"p":["vllmquantlightningindexer","vllmascendquantlightningindexerv2","quantlightningindexer"]}],[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["rmsnorm"]},{"p":["inplacepartialrotarymul"]}]]},{"p":["sparseattnsharedkv","mixedquantsparseflashmla"]},{"p":["inplacepartialrotarymul"]},{"p":["aclnntransposebatchmatmul_transposebatchmatmul_transposebatchmatmul","aclnntransposequantbatchmatmul_transposequantbatchmatmul_transposequantbatchmatmul"]},{"p":["aclnnmatmul_matmulv3common_matmulv3","aclnnmatmul_matmulcommon_matmulv2"]},{"p":["hcpost"]},{"p":["hcpre"],"i":[{"p":["hcpreinvrms"]},{"p":["aclnnmatmul_matmulv3common_matmulv3","aclnnmatmul_matmulcommon_matmulv2"]},{"p":["hcpresinkhorn"]}]},{"p":["rmsnorm"]},{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]},{"p":["moegatingtopk"]},{"p":["dispatchffncombine","moedistributedispatchv3"]},{"p":["hcpost"]}]},{"from":14,"to":14,"attn":"c128","mlp":"moe","engram":false,"steps":[{"p":["hcpre"],"i":[{"p":["hcpreinvrms"]},{"p":["aclnnmatmul_matmulv3common_matmulv3","aclnnmatmul_matmulcommon_matmulv2"]},{"p":["hcpresinkhorn"]}]},{"p":["rmsnorm"]},{"a":[[{"p":["compressor"],"i":[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]}]}],[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["rmsnorm"]},{"p":["inplacepartialrotarymul"]}],[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["rmsnormdynamicquant","dynamicmxquant"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["triton_rms_kernel"]},{"p":["inplacepartialrotarymul"]}]]},{"p":["sparseattnsharedkv","mixedquantsparseflashmla"]},{"p":["inplacepartialrotarymul"]},{"p":["aclnntransposebatchmatmul_transposebatchmatmul_transposebatchmatmul","aclnntransposequantbatchmatmul_transposequantbatchmatmul_transposequantbatchmatmul"]},{"p":["aclnnmatmul_matmulv3common_matmulv3","aclnnmatmul_matmulcommon_matmulv2"]},{"p":["hcpost"]},{"p":["hcpre"],"i":[{"p":["hcpreinvrms"]},{"p":["aclnnmatmul_matmulv3common_matmulv3","aclnnmatmul_matmulcommon_matmulv2"]},{"p":["hcpresinkhorn"]}]},{"p":["rmsnorm"]},{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]},{"p":["moegatingtopk"]},{"p":["dispatchffncombine","moedistributedispatchv3"]},{"p":["hcpost"]}]},{"from":15,"to":15,"attn":"c4","mlp":"moe","engram":false,"steps":[{"p":["hcpre"],"i":[{"p":["hcpreinvrms"]},{"p":["aclnnmatmul_matmulv3common_matmulv3","aclnnmatmul_matmulcommon_matmulv2"]},{"p":["hcpresinkhorn"]}]},{"p":["rmsnorm"]},{"a":[[{"p":["compressor"],"i":[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]}]}],[{"a":[[{"p":["compressor"],"i":[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]}]}],[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["rmsnormdynamicquant","dynamicmxquant"]},{"a":[[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["triton_rms_kernel"]},{"p":["inplacepartialrotarymul"]}],[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["inplacepartialrotarymul"]}]]}],[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]}]]},{"p":["vllmquantlightningindexer","vllmascendquantlightningindexerv2","quantlightningindexer"]}],[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["rmsnorm"]},{"p":["inplacepartialrotarymul"]}]]},{"p":["sparseattnsharedkv","mixedquantsparseflashmla"]},{"p":["inplacepartialrotarymul"]},{"p":["aclnntransposebatchmatmul_transposebatchmatmul_transposebatchmatmul","aclnntransposequantbatchmatmul_transposequantbatchmatmul_transposequantbatchmatmul"]},{"p":["aclnnmatmul_matmulv3common_matmulv3","aclnnmatmul_matmulcommon_matmulv2"]},{"p":["hcpost"]},{"p":["hcpre"],"i":[{"p":["hcpreinvrms"]},{"p":["aclnnmatmul_matmulv3common_matmulv3","aclnnmatmul_matmulcommon_matmulv2"]},{"p":["hcpresinkhorn"]}]},{"p":["rmsnorm"]},{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]},{"p":["moegatingtopk"]},{"p":["dispatchffncombine","moedistributedispatchv3"]},{"p":["hcpost"]}]},{"from":16,"to":16,"attn":"c128","mlp":"moe","engram":false,"steps":[{"p":["hcpre"],"i":[{"p":["hcpreinvrms"]},{"p":["aclnnmatmul_matmulv3common_matmulv3","aclnnmatmul_matmulcommon_matmulv2"]},{"p":["hcpresinkhorn"]}]},{"p":["rmsnorm"]},{"a":[[{"p":["compressor"],"i":[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]}]}],[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["rmsnorm"]},{"p":["inplacepartialrotarymul"]}],[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["rmsnormdynamicquant","dynamicmxquant"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["triton_rms_kernel"]},{"p":["inplacepartialrotarymul"]}]]},{"p":["sparseattnsharedkv","mixedquantsparseflashmla"]},{"p":["inplacepartialrotarymul"]},{"p":["aclnntransposebatchmatmul_transposebatchmatmul_transposebatchmatmul","aclnntransposequantbatchmatmul_transposequantbatchmatmul_transposequantbatchmatmul"]},{"p":["aclnnmatmul_matmulv3common_matmulv3","aclnnmatmul_matmulcommon_matmulv2"]},{"p":["hcpost"]},{"p":["hcpre"],"i":[{"p":["hcpreinvrms"]},{"p":["aclnnmatmul_matmulv3common_matmulv3","aclnnmatmul_matmulcommon_matmulv2"]},{"p":["hcpresinkhorn"]}]},{"p":["rmsnorm"]},{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]},{"p":["moegatingtopk"]},{"p":["dispatchffncombine","moedistributedispatchv3"]},{"p":["hcpost"]}]},{"from":17,"to":17,"attn":"c4","mlp":"moe","engram":false,"steps":[{"p":["hcpre"],"i":[{"p":["hcpreinvrms"]},{"p":["aclnnmatmul_matmulv3common_matmulv3","aclnnmatmul_matmulcommon_matmulv2"]},{"p":["hcpresinkhorn"]}]},{"p":["rmsnorm"]},{"a":[[{"p":["compressor"],"i":[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]}]}],[{"a":[[{"p":["compressor"],"i":[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]}]}],[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["rmsnormdynamicquant","dynamicmxquant"]},{"a":[[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["triton_rms_kernel"]},{"p":["inplacepartialrotarymul"]}],[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["inplacepartialrotarymul"]}]]}],[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]}]]},{"p":["vllmquantlightningindexer","vllmascendquantlightningindexerv2","quantlightningindexer"]}],[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["rmsnorm"]},{"p":["inplacepartialrotarymul"]}]]},{"p":["sparseattnsharedkv","mixedquantsparseflashmla"]},{"p":["inplacepartialrotarymul"]},{"p":["aclnntransposebatchmatmul_transposebatchmatmul_transposebatchmatmul","aclnntransposequantbatchmatmul_transposequantbatchmatmul_transposequantbatchmatmul"]},{"p":["aclnnmatmul_matmulv3common_matmulv3","aclnnmatmul_matmulcommon_matmulv2"]},{"p":["hcpost"]},{"p":["hcpre"],"i":[{"p":["hcpreinvrms"]},{"p":["aclnnmatmul_matmulv3common_matmulv3","aclnnmatmul_matmulcommon_matmulv2"]},{"p":["hcpresinkhorn"]}]},{"p":["rmsnorm"]},{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]},{"p":["moegatingtopk"]},{"p":["dispatchffncombine","moedistributedispatchv3"]},{"p":["hcpost"]}]},{"from":18,"to":18,"attn":"c128","mlp":"moe","engram":false,"steps":[{"p":["hcpre"],"i":[{"p":["hcpreinvrms"]},{"p":["aclnnmatmul_matmulv3common_matmulv3","aclnnmatmul_matmulcommon_matmulv2"]},{"p":["hcpresinkhorn"]}]},{"p":["rmsnorm"]},{"a":[[{"p":["compressor"],"i":[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]}]}],[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["rmsnorm"]},{"p":["inplacepartialrotarymul"]}],[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["rmsnormdynamicquant","dynamicmxquant"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["triton_rms_kernel"]},{"p":["inplacepartialrotarymul"]}]]},{"p":["sparseattnsharedkv","mixedquantsparseflashmla"]},{"p":["inplacepartialrotarymul"]},{"p":["aclnntransposebatchmatmul_transposebatchmatmul_transposebatchmatmul","aclnntransposequantbatchmatmul_transposequantbatchmatmul_transposequantbatchmatmul"]},{"p":["aclnnmatmul_matmulv3common_matmulv3","aclnnmatmul_matmulcommon_matmulv2"]},{"p":["hcpost"]},{"p":["hcpre"],"i":[{"p":["hcpreinvrms"]},{"p":["aclnnmatmul_matmulv3common_matmulv3","aclnnmatmul_matmulcommon_matmulv2"]},{"p":["hcpresinkhorn"]}]},{"p":["rmsnorm"]},{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]},{"p":["moegatingtopk"]},{"p":["dispatchffncombine","moedistributedispatchv3"]},{"p":["hcpost"]}]},{"from":19,"to":19,"attn":"c4","mlp":"moe","engram":false,"steps":[{"p":["hcpre"],"i":[{"p":["hcpreinvrms"]},{"p":["aclnnmatmul_matmulv3common_matmulv3","aclnnmatmul_matmulcommon_matmulv2"]},{"p":["hcpresinkhorn"]}]},{"p":["rmsnorm"]},{"a":[[{"p":["compressor"],"i":[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]}]}],[{"a":[[{"p":["compressor"],"i":[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]}]}],[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["rmsnormdynamicquant","dynamicmxquant"]},{"a":[[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["triton_rms_kernel"]},{"p":["inplacepartialrotarymul"]}],[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["inplacepartialrotarymul"]}]]}],[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]}]]},{"p":["vllmquantlightningindexer","vllmascendquantlightningindexerv2","quantlightningindexer"]}],[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["rmsnorm"]},{"p":["inplacepartialrotarymul"]}]]},{"p":["sparseattnsharedkv","mixedquantsparseflashmla"]},{"p":["inplacepartialrotarymul"]},{"p":["aclnntransposebatchmatmul_transposebatchmatmul_transposebatchmatmul","aclnntransposequantbatchmatmul_transposequantbatchmatmul_transposequantbatchmatmul"]},{"p":["aclnnmatmul_matmulv3common_matmulv3","aclnnmatmul_matmulcommon_matmulv2"]},{"p":["hcpost"]},{"p":["hcpre"],"i":[{"p":["hcpreinvrms"]},{"p":["aclnnmatmul_matmulv3common_matmulv3","aclnnmatmul_matmulcommon_matmulv2"]},{"p":["hcpresinkhorn"]}]},{"p":["rmsnorm"]},{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]},{"p":["moegatingtopk"]},{"p":["dispatchffncombine","moedistributedispatchv3"]},{"p":["hcpost"]}]},{"from":20,"to":20,"attn":"c128","mlp":"moe","engram":false,"steps":[{"p":["hcpre"],"i":[{"p":["hcpreinvrms"]},{"p":["aclnnmatmul_matmulv3common_matmulv3","aclnnmatmul_matmulcommon_matmulv2"]},{"p":["hcpresinkhorn"]}]},{"p":["rmsnorm"]},{"a":[[{"p":["compressor"],"i":[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]}]}],[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["rmsnorm"]},{"p":["inplacepartialrotarymul"]}],[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["rmsnormdynamicquant","dynamicmxquant"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["triton_rms_kernel"]},{"p":["inplacepartialrotarymul"]}]]},{"p":["sparseattnsharedkv","mixedquantsparseflashmla"]},{"p":["inplacepartialrotarymul"]},{"p":["aclnntransposebatchmatmul_transposebatchmatmul_transposebatchmatmul","aclnntransposequantbatchmatmul_transposequantbatchmatmul_transposequantbatchmatmul"]},{"p":["aclnnmatmul_matmulv3common_matmulv3","aclnnmatmul_matmulcommon_matmulv2"]},{"p":["hcpost"]},{"p":["hcpre"],"i":[{"p":["hcpreinvrms"]},{"p":["aclnnmatmul_matmulv3common_matmulv3","aclnnmatmul_matmulcommon_matmulv2"]},{"p":["hcpresinkhorn"]}]},{"p":["rmsnorm"]},{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]},{"p":["moegatingtopk"]},{"p":["dispatchffncombine","moedistributedispatchv3"]},{"p":["hcpost"]}]},{"from":21,"to":21,"attn":"c4","mlp":"moe","engram":false,"steps":[{"p":["hcpre"],"i":[{"p":["hcpreinvrms"]},{"p":["aclnnmatmul_matmulv3common_matmulv3","aclnnmatmul_matmulcommon_matmulv2"]},{"p":["hcpresinkhorn"]}]},{"p":["rmsnorm"]},{"a":[[{"p":["compressor"],"i":[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]}]}],[{"a":[[{"p":["compressor"],"i":[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]}]}],[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["rmsnormdynamicquant","dynamicmxquant"]},{"a":[[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["triton_rms_kernel"]},{"p":["inplacepartialrotarymul"]}],[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["inplacepartialrotarymul"]}]]}],[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]}]]},{"p":["vllmquantlightningindexer","vllmascendquantlightningindexerv2","quantlightningindexer"]}],[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["rmsnorm"]},{"p":["inplacepartialrotarymul"]}]]},{"p":["sparseattnsharedkv","mixedquantsparseflashmla"]},{"p":["inplacepartialrotarymul"]},{"p":["aclnntransposebatchmatmul_transposebatchmatmul_transposebatchmatmul","aclnntransposequantbatchmatmul_transposequantbatchmatmul_transposequantbatchmatmul"]},{"p":["aclnnmatmul_matmulv3common_matmulv3","aclnnmatmul_matmulcommon_matmulv2"]},{"p":["hcpost"]},{"p":["hcpre"],"i":[{"p":["hcpreinvrms"]},{"p":["aclnnmatmul_matmulv3common_matmulv3","aclnnmatmul_matmulcommon_matmulv2"]},{"p":["hcpresinkhorn"]}]},{"p":["rmsnorm"]},{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]},{"p":["moegatingtopk"]},{"p":["dispatchffncombine","moedistributedispatchv3"]},{"p":["hcpost"]}]},{"from":22,"to":22,"attn":"c128","mlp":"moe","engram":false,"steps":[{"p":["hcpre"],"i":[{"p":["hcpreinvrms"]},{"p":["aclnnmatmul_matmulv3common_matmulv3","aclnnmatmul_matmulcommon_matmulv2"]},{"p":["hcpresinkhorn"]}]},{"p":["rmsnorm"]},{"a":[[{"p":["compressor"],"i":[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]}]}],[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["rmsnorm"]},{"p":["inplacepartialrotarymul"]}],[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["rmsnormdynamicquant","dynamicmxquant"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["triton_rms_kernel"]},{"p":["inplacepartialrotarymul"]}]]},{"p":["sparseattnsharedkv","mixedquantsparseflashmla"]},{"p":["inplacepartialrotarymul"]},{"p":["aclnntransposebatchmatmul_transposebatchmatmul_transposebatchmatmul","aclnntransposequantbatchmatmul_transposequantbatchmatmul_transposequantbatchmatmul"]},{"p":["aclnnmatmul_matmulv3common_matmulv3","aclnnmatmul_matmulcommon_matmulv2"]},{"p":["hcpost"]},{"p":["hcpre"],"i":[{"p":["hcpreinvrms"]},{"p":["aclnnmatmul_matmulv3common_matmulv3","aclnnmatmul_matmulcommon_matmulv2"]},{"p":["hcpresinkhorn"]}]},{"p":["rmsnorm"]},{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]},{"p":["moegatingtopk"]},{"p":["dispatchffncombine","moedistributedispatchv3"]},{"p":["hcpost"]}]},{"from":23,"to":23,"attn":"c4","mlp":"moe","engram":false,"steps":[{"p":["hcpre"],"i":[{"p":["hcpreinvrms"]},{"p":["aclnnmatmul_matmulv3common_matmulv3","aclnnmatmul_matmulcommon_matmulv2"]},{"p":["hcpresinkhorn"]}]},{"p":["rmsnorm"]},{"a":[[{"p":["compressor"],"i":[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]}]}],[{"a":[[{"p":["compressor"],"i":[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]}]}],[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["rmsnormdynamicquant","dynamicmxquant"]},{"a":[[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["triton_rms_kernel"]},{"p":["inplacepartialrotarymul"]}],[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["inplacepartialrotarymul"]}]]}],[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]}]]},{"p":["vllmquantlightningindexer","vllmascendquantlightningindexerv2","quantlightningindexer"]}],[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["rmsnorm"]},{"p":["inplacepartialrotarymul"]}]]},{"p":["sparseattnsharedkv","mixedquantsparseflashmla"]},{"p":["inplacepartialrotarymul"]},{"p":["aclnntransposebatchmatmul_transposebatchmatmul_transposebatchmatmul","aclnntransposequantbatchmatmul_transposequantbatchmatmul_transposequantbatchmatmul"]},{"p":["aclnnmatmul_matmulv3common_matmulv3","aclnnmatmul_matmulcommon_matmulv2"]},{"p":["hcpost"]},{"p":["hcpre"],"i":[{"p":["hcpreinvrms"]},{"p":["aclnnmatmul_matmulv3common_matmulv3","aclnnmatmul_matmulcommon_matmulv2"]},{"p":["hcpresinkhorn"]}]},{"p":["rmsnorm"]},{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]},{"p":["moegatingtopk"]},{"p":["dispatchffncombine","moedistributedispatchv3"]},{"p":["hcpost"]}]},{"from":24,"to":24,"attn":"c128","mlp":"moe","engram":false,"steps":[{"p":["hcpre"],"i":[{"p":["hcpreinvrms"]},{"p":["aclnnmatmul_matmulv3common_matmulv3","aclnnmatmul_matmulcommon_matmulv2"]},{"p":["hcpresinkhorn"]}]},{"p":["rmsnorm"]},{"a":[[{"p":["compressor"],"i":[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]}]}],[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["rmsnorm"]},{"p":["inplacepartialrotarymul"]}],[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["rmsnormdynamicquant","dynamicmxquant"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["triton_rms_kernel"]},{"p":["inplacepartialrotarymul"]}]]},{"p":["sparseattnsharedkv","mixedquantsparseflashmla"]},{"p":["inplacepartialrotarymul"]},{"p":["aclnntransposebatchmatmul_transposebatchmatmul_transposebatchmatmul","aclnntransposequantbatchmatmul_transposequantbatchmatmul_transposequantbatchmatmul"]},{"p":["aclnnmatmul_matmulv3common_matmulv3","aclnnmatmul_matmulcommon_matmulv2"]},{"p":["hcpost"]},{"p":["hcpre"],"i":[{"p":["hcpreinvrms"]},{"p":["aclnnmatmul_matmulv3common_matmulv3","aclnnmatmul_matmulcommon_matmulv2"]},{"p":["hcpresinkhorn"]}]},{"p":["rmsnorm"]},{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]},{"p":["moegatingtopk"]},{"p":["dispatchffncombine","moedistributedispatchv3"]},{"p":["hcpost"]}]},{"from":25,"to":25,"attn":"c4","mlp":"moe","engram":false,"steps":[{"p":["hcpre"],"i":[{"p":["hcpreinvrms"]},{"p":["aclnnmatmul_matmulv3common_matmulv3","aclnnmatmul_matmulcommon_matmulv2"]},{"p":["hcpresinkhorn"]}]},{"p":["rmsnorm"]},{"a":[[{"p":["compressor"],"i":[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]}]}],[{"a":[[{"p":["compressor"],"i":[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]}]}],[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["rmsnormdynamicquant","dynamicmxquant"]},{"a":[[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["triton_rms_kernel"]},{"p":["inplacepartialrotarymul"]}],[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["inplacepartialrotarymul"]}]]}],[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]}]]},{"p":["vllmquantlightningindexer","vllmascendquantlightningindexerv2","quantlightningindexer"]}],[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["rmsnorm"]},{"p":["inplacepartialrotarymul"]}]]},{"p":["sparseattnsharedkv","mixedquantsparseflashmla"]},{"p":["inplacepartialrotarymul"]},{"p":["aclnntransposebatchmatmul_transposebatchmatmul_transposebatchmatmul","aclnntransposequantbatchmatmul_transposequantbatchmatmul_transposequantbatchmatmul"]},{"p":["aclnnmatmul_matmulv3common_matmulv3","aclnnmatmul_matmulcommon_matmulv2"]},{"p":["hcpost"]},{"p":["hcpre"],"i":[{"p":["hcpreinvrms"]},{"p":["aclnnmatmul_matmulv3common_matmulv3","aclnnmatmul_matmulcommon_matmulv2"]},{"p":["hcpresinkhorn"]}]},{"p":["rmsnorm"]},{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]},{"p":["moegatingtopk"]},{"p":["dispatchffncombine","moedistributedispatchv3"]},{"p":["hcpost"]}]},{"from":26,"to":26,"attn":"c128","mlp":"moe","engram":false,"steps":[{"p":["hcpre"],"i":[{"p":["hcpreinvrms"]},{"p":["aclnnmatmul_matmulv3common_matmulv3","aclnnmatmul_matmulcommon_matmulv2"]},{"p":["hcpresinkhorn"]}]},{"p":["rmsnorm"]},{"a":[[{"p":["compressor"],"i":[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]}]}],[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["rmsnorm"]},{"p":["inplacepartialrotarymul"]}],[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["rmsnormdynamicquant","dynamicmxquant"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["triton_rms_kernel"]},{"p":["inplacepartialrotarymul"]}]]},{"p":["sparseattnsharedkv","mixedquantsparseflashmla"]},{"p":["inplacepartialrotarymul"]},{"p":["aclnntransposebatchmatmul_transposebatchmatmul_transposebatchmatmul","aclnntransposequantbatchmatmul_transposequantbatchmatmul_transposequantbatchmatmul"]},{"p":["aclnnmatmul_matmulv3common_matmulv3","aclnnmatmul_matmulcommon_matmulv2"]},{"p":["hcpost"]},{"p":["hcpre"],"i":[{"p":["hcpreinvrms"]},{"p":["aclnnmatmul_matmulv3common_matmulv3","aclnnmatmul_matmulcommon_matmulv2"]},{"p":["hcpresinkhorn"]}]},{"p":["rmsnorm"]},{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]},{"p":["moegatingtopk"]},{"p":["dispatchffncombine","moedistributedispatchv3"]},{"p":["hcpost"]}]},{"from":27,"to":27,"attn":"c4","mlp":"moe","engram":false,"steps":[{"p":["hcpre"],"i":[{"p":["hcpreinvrms"]},{"p":["aclnnmatmul_matmulv3common_matmulv3","aclnnmatmul_matmulcommon_matmulv2"]},{"p":["hcpresinkhorn"]}]},{"p":["rmsnorm"]},{"a":[[{"p":["compressor"],"i":[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]}]}],[{"a":[[{"p":["compressor"],"i":[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]}]}],[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["rmsnormdynamicquant","dynamicmxquant"]},{"a":[[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["triton_rms_kernel"]},{"p":["inplacepartialrotarymul"]}],[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["inplacepartialrotarymul"]}]]}],[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]}]]},{"p":["vllmquantlightningindexer","vllmascendquantlightningindexerv2","quantlightningindexer"]}],[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["rmsnorm"]},{"p":["inplacepartialrotarymul"]}]]},{"p":["sparseattnsharedkv","mixedquantsparseflashmla"]},{"p":["inplacepartialrotarymul"]},{"p":["aclnntransposebatchmatmul_transposebatchmatmul_transposebatchmatmul","aclnntransposequantbatchmatmul_transposequantbatchmatmul_transposequantbatchmatmul"]},{"p":["aclnnmatmul_matmulv3common_matmulv3","aclnnmatmul_matmulcommon_matmulv2"]},{"p":["hcpost"]},{"p":["hcpre"],"i":[{"p":["hcpreinvrms"]},{"p":["aclnnmatmul_matmulv3common_matmulv3","aclnnmatmul_matmulcommon_matmulv2"]},{"p":["hcpresinkhorn"]}]},{"p":["rmsnorm"]},{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]},{"p":["moegatingtopk"]},{"p":["dispatchffncombine","moedistributedispatchv3"]},{"p":["hcpost"]}]},{"from":28,"to":28,"attn":"c128","mlp":"moe","engram":false,"steps":[{"p":["hcpre"],"i":[{"p":["hcpreinvrms"]},{"p":["aclnnmatmul_matmulv3common_matmulv3","aclnnmatmul_matmulcommon_matmulv2"]},{"p":["hcpresinkhorn"]}]},{"p":["rmsnorm"]},{"a":[[{"p":["compressor"],"i":[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]}]}],[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["rmsnorm"]},{"p":["inplacepartialrotarymul"]}],[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["rmsnormdynamicquant","dynamicmxquant"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["triton_rms_kernel"]},{"p":["inplacepartialrotarymul"]}]]},{"p":["sparseattnsharedkv","mixedquantsparseflashmla"]},{"p":["inplacepartialrotarymul"]},{"p":["aclnntransposebatchmatmul_transposebatchmatmul_transposebatchmatmul","aclnntransposequantbatchmatmul_transposequantbatchmatmul_transposequantbatchmatmul"]},{"p":["aclnnmatmul_matmulv3common_matmulv3","aclnnmatmul_matmulcommon_matmulv2"]},{"p":["hcpost"]},{"p":["hcpre"],"i":[{"p":["hcpreinvrms"]},{"p":["aclnnmatmul_matmulv3common_matmulv3","aclnnmatmul_matmulcommon_matmulv2"]},{"p":["hcpresinkhorn"]}]},{"p":["rmsnorm"]},{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]},{"p":["moegatingtopk"]},{"p":["dispatchffncombine","moedistributedispatchv3"]},{"p":["hcpost"]}]},{"from":29,"to":29,"attn":"c4","mlp":"moe","engram":false,"steps":[{"p":["hcpre"],"i":[{"p":["hcpreinvrms"]},{"p":["aclnnmatmul_matmulv3common_matmulv3","aclnnmatmul_matmulcommon_matmulv2"]},{"p":["hcpresinkhorn"]}]},{"p":["rmsnorm"]},{"a":[[{"p":["compressor"],"i":[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]}]}],[{"a":[[{"p":["compressor"],"i":[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]}]}],[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["rmsnormdynamicquant","dynamicmxquant"]},{"a":[[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["triton_rms_kernel"]},{"p":["inplacepartialrotarymul"]}],[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["inplacepartialrotarymul"]}]]}],[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]}]]},{"p":["vllmquantlightningindexer","vllmascendquantlightningindexerv2","quantlightningindexer"]}],[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["rmsnorm"]},{"p":["inplacepartialrotarymul"]}]]},{"p":["sparseattnsharedkv","mixedquantsparseflashmla"]},{"p":["inplacepartialrotarymul"]},{"p":["aclnntransposebatchmatmul_transposebatchmatmul_transposebatchmatmul","aclnntransposequantbatchmatmul_transposequantbatchmatmul_transposequantbatchmatmul"]},{"p":["aclnnmatmul_matmulv3common_matmulv3","aclnnmatmul_matmulcommon_matmulv2"]},{"p":["hcpost"]},{"p":["hcpre"],"i":[{"p":["hcpreinvrms"]},{"p":["aclnnmatmul_matmulv3common_matmulv3","aclnnmatmul_matmulcommon_matmulv2"]},{"p":["hcpresinkhorn"]}]},{"p":["rmsnorm"]},{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]},{"p":["moegatingtopk"]},{"p":["dispatchffncombine","moedistributedispatchv3"]},{"p":["hcpost"]}]},{"from":30,"to":30,"attn":"c128","mlp":"moe","engram":false,"steps":[{"p":["hcpre"],"i":[{"p":["hcpreinvrms"]},{"p":["aclnnmatmul_matmulv3common_matmulv3","aclnnmatmul_matmulcommon_matmulv2"]},{"p":["hcpresinkhorn"]}]},{"p":["rmsnorm"]},{"a":[[{"p":["compressor"],"i":[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]}]}],[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["rmsnorm"]},{"p":["inplacepartialrotarymul"]}],[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["rmsnormdynamicquant","dynamicmxquant"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["triton_rms_kernel"]},{"p":["inplacepartialrotarymul"]}]]},{"p":["sparseattnsharedkv","mixedquantsparseflashmla"]},{"p":["inplacepartialrotarymul"]},{"p":["aclnntransposebatchmatmul_transposebatchmatmul_transposebatchmatmul","aclnntransposequantbatchmatmul_transposequantbatchmatmul_transposequantbatchmatmul"]},{"p":["aclnnmatmul_matmulv3common_matmulv3","aclnnmatmul_matmulcommon_matmulv2"]},{"p":["hcpost"]},{"p":["hcpre"],"i":[{"p":["hcpreinvrms"]},{"p":["aclnnmatmul_matmulv3common_matmulv3","aclnnmatmul_matmulcommon_matmulv2"]},{"p":["hcpresinkhorn"]}]},{"p":["rmsnorm"]},{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]},{"p":["moegatingtopk"]},{"p":["dispatchffncombine","moedistributedispatchv3"]},{"p":["hcpost"]}]},{"from":31,"to":31,"attn":"c4","mlp":"moe","engram":false,"steps":[{"p":["hcpre"],"i":[{"p":["hcpreinvrms"]},{"p":["aclnnmatmul_matmulv3common_matmulv3","aclnnmatmul_matmulcommon_matmulv2"]},{"p":["hcpresinkhorn"]}]},{"p":["rmsnorm"]},{"a":[[{"p":["compressor"],"i":[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]}]}],[{"a":[[{"p":["compressor"],"i":[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]}]}],[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["rmsnormdynamicquant","dynamicmxquant"]},{"a":[[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["triton_rms_kernel"]},{"p":["inplacepartialrotarymul"]}],[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["inplacepartialrotarymul"]}]]}],[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]}]]},{"p":["vllmquantlightningindexer","vllmascendquantlightningindexerv2","quantlightningindexer"]}],[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["rmsnorm"]},{"p":["inplacepartialrotarymul"]}]]},{"p":["sparseattnsharedkv","mixedquantsparseflashmla"]},{"p":["inplacepartialrotarymul"]},{"p":["aclnntransposebatchmatmul_transposebatchmatmul_transposebatchmatmul","aclnntransposequantbatchmatmul_transposequantbatchmatmul_transposequantbatchmatmul"]},{"p":["aclnnmatmul_matmulv3common_matmulv3","aclnnmatmul_matmulcommon_matmulv2"]},{"p":["hcpost"]},{"p":["hcpre"],"i":[{"p":["hcpreinvrms"]},{"p":["aclnnmatmul_matmulv3common_matmulv3","aclnnmatmul_matmulcommon_matmulv2"]},{"p":["hcpresinkhorn"]}]},{"p":["rmsnorm"]},{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]},{"p":["moegatingtopk"]},{"p":["dispatchffncombine","moedistributedispatchv3"]},{"p":["hcpost"]}]},{"from":32,"to":32,"attn":"c128","mlp":"moe","engram":false,"steps":[{"p":["hcpre"],"i":[{"p":["hcpreinvrms"]},{"p":["aclnnmatmul_matmulv3common_matmulv3","aclnnmatmul_matmulcommon_matmulv2"]},{"p":["hcpresinkhorn"]}]},{"p":["rmsnorm"]},{"a":[[{"p":["compressor"],"i":[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]}]}],[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["rmsnorm"]},{"p":["inplacepartialrotarymul"]}],[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["rmsnormdynamicquant","dynamicmxquant"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["triton_rms_kernel"]},{"p":["inplacepartialrotarymul"]}]]},{"p":["sparseattnsharedkv","mixedquantsparseflashmla"]},{"p":["inplacepartialrotarymul"]},{"p":["aclnntransposebatchmatmul_transposebatchmatmul_transposebatchmatmul","aclnntransposequantbatchmatmul_transposequantbatchmatmul_transposequantbatchmatmul"]},{"p":["aclnnmatmul_matmulv3common_matmulv3","aclnnmatmul_matmulcommon_matmulv2"]},{"p":["hcpost"]},{"p":["hcpre"],"i":[{"p":["hcpreinvrms"]},{"p":["aclnnmatmul_matmulv3common_matmulv3","aclnnmatmul_matmulcommon_matmulv2"]},{"p":["hcpresinkhorn"]}]},{"p":["rmsnorm"]},{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]},{"p":["moegatingtopk"]},{"p":["dispatchffncombine","moedistributedispatchv3"]},{"p":["hcpost"]}]},{"from":33,"to":33,"attn":"c4","mlp":"moe","engram":false,"steps":[{"p":["hcpre"],"i":[{"p":["hcpreinvrms"]},{"p":["aclnnmatmul_matmulv3common_matmulv3","aclnnmatmul_matmulcommon_matmulv2"]},{"p":["hcpresinkhorn"]}]},{"p":["rmsnorm"]},{"a":[[{"p":["compressor"],"i":[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]}]}],[{"a":[[{"p":["compressor"],"i":[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]}]}],[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["rmsnormdynamicquant","dynamicmxquant"]},{"a":[[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["triton_rms_kernel"]},{"p":["inplacepartialrotarymul"]}],[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["inplacepartialrotarymul"]}]]}],[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]}]]},{"p":["vllmquantlightningindexer","vllmascendquantlightningindexerv2","quantlightningindexer"]}],[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["rmsnorm"]},{"p":["inplacepartialrotarymul"]}]]},{"p":["sparseattnsharedkv","mixedquantsparseflashmla"]},{"p":["inplacepartialrotarymul"]},{"p":["aclnntransposebatchmatmul_transposebatchmatmul_transposebatchmatmul","aclnntransposequantbatchmatmul_transposequantbatchmatmul_transposequantbatchmatmul"]},{"p":["aclnnmatmul_matmulv3common_matmulv3","aclnnmatmul_matmulcommon_matmulv2"]},{"p":["hcpost"]},{"p":["hcpre"],"i":[{"p":["hcpreinvrms"]},{"p":["aclnnmatmul_matmulv3common_matmulv3","aclnnmatmul_matmulcommon_matmulv2"]},{"p":["hcpresinkhorn"]}]},{"p":["rmsnorm"]},{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]},{"p":["moegatingtopk"]},{"p":["dispatchffncombine","moedistributedispatchv3"]},{"p":["hcpost"]}]},{"from":34,"to":34,"attn":"c128","mlp":"moe","engram":false,"steps":[{"p":["hcpre"],"i":[{"p":["hcpreinvrms"]},{"p":["aclnnmatmul_matmulv3common_matmulv3","aclnnmatmul_matmulcommon_matmulv2"]},{"p":["hcpresinkhorn"]}]},{"p":["rmsnorm"]},{"a":[[{"p":["compressor"],"i":[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]}]}],[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["rmsnorm"]},{"p":["inplacepartialrotarymul"]}],[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["rmsnormdynamicquant","dynamicmxquant"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["triton_rms_kernel"]},{"p":["inplacepartialrotarymul"]}]]},{"p":["sparseattnsharedkv","mixedquantsparseflashmla"]},{"p":["inplacepartialrotarymul"]},{"p":["aclnntransposebatchmatmul_transposebatchmatmul_transposebatchmatmul","aclnntransposequantbatchmatmul_transposequantbatchmatmul_transposequantbatchmatmul"]},{"p":["aclnnmatmul_matmulv3common_matmulv3","aclnnmatmul_matmulcommon_matmulv2"]},{"p":["hcpost"]},{"p":["hcpre"],"i":[{"p":["hcpreinvrms"]},{"p":["aclnnmatmul_matmulv3common_matmulv3","aclnnmatmul_matmulcommon_matmulv2"]},{"p":["hcpresinkhorn"]}]},{"p":["rmsnorm"]},{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]},{"p":["moegatingtopk"]},{"p":["dispatchffncombine","moedistributedispatchv3"]},{"p":["hcpost"]}]},{"from":35,"to":35,"attn":"c4","mlp":"moe","engram":false,"steps":[{"p":["hcpre"],"i":[{"p":["hcpreinvrms"]},{"p":["aclnnmatmul_matmulv3common_matmulv3","aclnnmatmul_matmulcommon_matmulv2"]},{"p":["hcpresinkhorn"]}]},{"p":["rmsnorm"]},{"a":[[{"p":["compressor"],"i":[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]}]}],[{"a":[[{"p":["compressor"],"i":[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]}]}],[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["rmsnormdynamicquant","dynamicmxquant"]},{"a":[[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["triton_rms_kernel"]},{"p":["inplacepartialrotarymul"]}],[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["inplacepartialrotarymul"]}]]}],[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]}]]},{"p":["vllmquantlightningindexer","vllmascendquantlightningindexerv2","quantlightningindexer"]}],[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["rmsnorm"]},{"p":["inplacepartialrotarymul"]}]]},{"p":["sparseattnsharedkv","mixedquantsparseflashmla"]},{"p":["inplacepartialrotarymul"]},{"p":["aclnntransposebatchmatmul_transposebatchmatmul_transposebatchmatmul","aclnntransposequantbatchmatmul_transposequantbatchmatmul_transposequantbatchmatmul"]},{"p":["aclnnmatmul_matmulv3common_matmulv3","aclnnmatmul_matmulcommon_matmulv2"]},{"p":["hcpost"]},{"p":["hcpre"],"i":[{"p":["hcpreinvrms"]},{"p":["aclnnmatmul_matmulv3common_matmulv3","aclnnmatmul_matmulcommon_matmulv2"]},{"p":["hcpresinkhorn"]}]},{"p":["rmsnorm"]},{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]},{"p":["moegatingtopk"]},{"p":["dispatchffncombine","moedistributedispatchv3"]},{"p":["hcpost"]}]},{"from":36,"to":36,"attn":"c128","mlp":"moe","engram":false,"steps":[{"p":["hcpre"],"i":[{"p":["hcpreinvrms"]},{"p":["aclnnmatmul_matmulv3common_matmulv3","aclnnmatmul_matmulcommon_matmulv2"]},{"p":["hcpresinkhorn"]}]},{"p":["rmsnorm"]},{"a":[[{"p":["compressor"],"i":[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]}]}],[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["rmsnorm"]},{"p":["inplacepartialrotarymul"]}],[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["rmsnormdynamicquant","dynamicmxquant"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["triton_rms_kernel"]},{"p":["inplacepartialrotarymul"]}]]},{"p":["sparseattnsharedkv","mixedquantsparseflashmla"]},{"p":["inplacepartialrotarymul"]},{"p":["aclnntransposebatchmatmul_transposebatchmatmul_transposebatchmatmul","aclnntransposequantbatchmatmul_transposequantbatchmatmul_transposequantbatchmatmul"]},{"p":["aclnnmatmul_matmulv3common_matmulv3","aclnnmatmul_matmulcommon_matmulv2"]},{"p":["hcpost"]},{"p":["hcpre"],"i":[{"p":["hcpreinvrms"]},{"p":["aclnnmatmul_matmulv3common_matmulv3","aclnnmatmul_matmulcommon_matmulv2"]},{"p":["hcpresinkhorn"]}]},{"p":["rmsnorm"]},{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]},{"p":["moegatingtopk"]},{"p":["dispatchffncombine","moedistributedispatchv3"]},{"p":["hcpost"]}]},{"from":37,"to":37,"attn":"c4","mlp":"moe","engram":false,"steps":[{"p":["hcpre"],"i":[{"p":["hcpreinvrms"]},{"p":["aclnnmatmul_matmulv3common_matmulv3","aclnnmatmul_matmulcommon_matmulv2"]},{"p":["hcpresinkhorn"]}]},{"p":["rmsnorm"]},{"a":[[{"p":["compressor"],"i":[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]}]}],[{"a":[[{"p":["compressor"],"i":[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]}]}],[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["rmsnormdynamicquant","dynamicmxquant"]},{"a":[[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["triton_rms_kernel"]},{"p":["inplacepartialrotarymul"]}],[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["inplacepartialrotarymul"]}]]}],[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]}]]},{"p":["vllmquantlightningindexer","vllmascendquantlightningindexerv2","quantlightningindexer"]}],[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["rmsnorm"]},{"p":["inplacepartialrotarymul"]}]]},{"p":["sparseattnsharedkv","mixedquantsparseflashmla"]},{"p":["inplacepartialrotarymul"]},{"p":["aclnntransposebatchmatmul_transposebatchmatmul_transposebatchmatmul","aclnntransposequantbatchmatmul_transposequantbatchmatmul_transposequantbatchmatmul"]},{"p":["aclnnmatmul_matmulv3common_matmulv3","aclnnmatmul_matmulcommon_matmulv2"]},{"p":["hcpost"]},{"p":["hcpre"],"i":[{"p":["hcpreinvrms"]},{"p":["aclnnmatmul_matmulv3common_matmulv3","aclnnmatmul_matmulcommon_matmulv2"]},{"p":["hcpresinkhorn"]}]},{"p":["rmsnorm"]},{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]},{"p":["moegatingtopk"]},{"p":["dispatchffncombine","moedistributedispatchv3"]},{"p":["hcpost"]}]},{"from":38,"to":38,"attn":"c128","mlp":"moe","engram":false,"steps":[{"p":["hcpre"],"i":[{"p":["hcpreinvrms"]},{"p":["aclnnmatmul_matmulv3common_matmulv3","aclnnmatmul_matmulcommon_matmulv2"]},{"p":["hcpresinkhorn"]}]},{"p":["rmsnorm"]},{"a":[[{"p":["compressor"],"i":[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]}]}],[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["rmsnorm"]},{"p":["inplacepartialrotarymul"]}],[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["rmsnormdynamicquant","dynamicmxquant"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["triton_rms_kernel"]},{"p":["inplacepartialrotarymul"]}]]},{"p":["sparseattnsharedkv","mixedquantsparseflashmla"]},{"p":["inplacepartialrotarymul"]},{"p":["aclnntransposebatchmatmul_transposebatchmatmul_transposebatchmatmul","aclnntransposequantbatchmatmul_transposequantbatchmatmul_transposequantbatchmatmul"]},{"p":["aclnnmatmul_matmulv3common_matmulv3","aclnnmatmul_matmulcommon_matmulv2"]},{"p":["hcpost"]},{"p":["hcpre"],"i":[{"p":["hcpreinvrms"]},{"p":["aclnnmatmul_matmulv3common_matmulv3","aclnnmatmul_matmulcommon_matmulv2"]},{"p":["hcpresinkhorn"]}]},{"p":["rmsnorm"]},{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]},{"p":["moegatingtopk"]},{"p":["dispatchffncombine","moedistributedispatchv3"]},{"p":["hcpost"]}]},{"from":39,"to":39,"attn":"c4","mlp":"moe","engram":false,"steps":[{"p":["hcpre"],"i":[{"p":["hcpreinvrms"]},{"p":["aclnnmatmul_matmulv3common_matmulv3","aclnnmatmul_matmulcommon_matmulv2"]},{"p":["hcpresinkhorn"]}]},{"p":["rmsnorm"]},{"a":[[{"p":["compressor"],"i":[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]}]}],[{"a":[[{"p":["compressor"],"i":[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]}]}],[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["rmsnormdynamicquant","dynamicmxquant"]},{"a":[[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["triton_rms_kernel"]},{"p":["inplacepartialrotarymul"]}],[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["inplacepartialrotarymul"]}]]}],[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]}]]},{"p":["vllmquantlightningindexer","vllmascendquantlightningindexerv2","quantlightningindexer"]}],[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["rmsnorm"]},{"p":["inplacepartialrotarymul"]}]]},{"p":["sparseattnsharedkv","mixedquantsparseflashmla"]},{"p":["inplacepartialrotarymul"]},{"p":["aclnntransposebatchmatmul_transposebatchmatmul_transposebatchmatmul","aclnntransposequantbatchmatmul_transposequantbatchmatmul_transposequantbatchmatmul"]},{"p":["aclnnmatmul_matmulv3common_matmulv3","aclnnmatmul_matmulcommon_matmulv2"]},{"p":["hcpost"]},{"p":["hcpre"],"i":[{"p":["hcpreinvrms"]},{"p":["aclnnmatmul_matmulv3common_matmulv3","aclnnmatmul_matmulcommon_matmulv2"]},{"p":["hcpresinkhorn"]}]},{"p":["rmsnorm"]},{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]},{"p":["moegatingtopk"]},{"p":["dispatchffncombine","moedistributedispatchv3"]},{"p":["hcpost"]}]},{"from":40,"to":40,"attn":"c128","mlp":"moe","engram":false,"steps":[{"p":["hcpre"],"i":[{"p":["hcpreinvrms"]},{"p":["aclnnmatmul_matmulv3common_matmulv3","aclnnmatmul_matmulcommon_matmulv2"]},{"p":["hcpresinkhorn"]}]},{"p":["rmsnorm"]},{"a":[[{"p":["compressor"],"i":[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]}]}],[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["rmsnorm"]},{"p":["inplacepartialrotarymul"]}],[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["rmsnormdynamicquant","dynamicmxquant"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["triton_rms_kernel"]},{"p":["inplacepartialrotarymul"]}]]},{"p":["sparseattnsharedkv","mixedquantsparseflashmla"]},{"p":["inplacepartialrotarymul"]},{"p":["aclnntransposebatchmatmul_transposebatchmatmul_transposebatchmatmul","aclnntransposequantbatchmatmul_transposequantbatchmatmul_transposequantbatchmatmul"]},{"p":["aclnnmatmul_matmulv3common_matmulv3","aclnnmatmul_matmulcommon_matmulv2"]},{"p":["hcpost"]},{"p":["hcpre"],"i":[{"p":["hcpreinvrms"]},{"p":["aclnnmatmul_matmulv3common_matmulv3","aclnnmatmul_matmulcommon_matmulv2"]},{"p":["hcpresinkhorn"]}]},{"p":["rmsnorm"]},{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]},{"p":["moegatingtopk"]},{"p":["dispatchffncombine","moedistributedispatchv3"]},{"p":["hcpost"]}]},{"from":41,"to":41,"attn":"c4","mlp":"moe","engram":false,"steps":[{"p":["hcpre"],"i":[{"p":["hcpreinvrms"]},{"p":["aclnnmatmul_matmulv3common_matmulv3","aclnnmatmul_matmulcommon_matmulv2"]},{"p":["hcpresinkhorn"]}]},{"p":["rmsnorm"]},{"a":[[{"p":["compressor"],"i":[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]}]}],[{"a":[[{"p":["compressor"],"i":[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]}]}],[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["rmsnormdynamicquant","dynamicmxquant"]},{"a":[[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["triton_rms_kernel"]},{"p":["inplacepartialrotarymul"]}],[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["inplacepartialrotarymul"]}]]}],[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]}]]},{"p":["vllmquantlightningindexer","vllmascendquantlightningindexerv2","quantlightningindexer"]}],[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["rmsnorm"]},{"p":["inplacepartialrotarymul"]}]]},{"p":["sparseattnsharedkv","mixedquantsparseflashmla"]},{"p":["inplacepartialrotarymul"]},{"p":["aclnntransposebatchmatmul_transposebatchmatmul_transposebatchmatmul","aclnntransposequantbatchmatmul_transposequantbatchmatmul_transposequantbatchmatmul"]},{"p":["aclnnmatmul_matmulv3common_matmulv3","aclnnmatmul_matmulcommon_matmulv2"]},{"p":["hcpost"]},{"p":["hcpre"],"i":[{"p":["hcpreinvrms"]},{"p":["aclnnmatmul_matmulv3common_matmulv3","aclnnmatmul_matmulcommon_matmulv2"]},{"p":["hcpresinkhorn"]}]},{"p":["rmsnorm"]},{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]},{"p":["moegatingtopk"]},{"p":["dispatchffncombine","moedistributedispatchv3"]},{"p":["hcpost"]}]},{"from":42,"to":42,"attn":"c128","mlp":"moe","engram":false,"steps":[{"p":["hcpre"],"i":[{"p":["hcpreinvrms"]},{"p":["aclnnmatmul_matmulv3common_matmulv3","aclnnmatmul_matmulcommon_matmulv2"]},{"p":["hcpresinkhorn"]}]},{"p":["rmsnorm"]},{"a":[[{"p":["compressor"],"i":[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]}]}],[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["rmsnorm"]},{"p":["inplacepartialrotarymul"]}],[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["rmsnormdynamicquant","dynamicmxquant"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["triton_rms_kernel"]},{"p":["inplacepartialrotarymul"]}]]},{"p":["sparseattnsharedkv","mixedquantsparseflashmla"]},{"p":["inplacepartialrotarymul"]},{"p":["aclnntransposebatchmatmul_transposebatchmatmul_transposebatchmatmul","aclnntransposequantbatchmatmul_transposequantbatchmatmul_transposequantbatchmatmul"]},{"p":["aclnnmatmul_matmulv3common_matmulv3","aclnnmatmul_matmulcommon_matmulv2"]},{"p":["hcpost"]},{"p":["hcpre"],"i":[{"p":["hcpreinvrms"]},{"p":["aclnnmatmul_matmulv3common_matmulv3","aclnnmatmul_matmulcommon_matmulv2"]},{"p":["hcpresinkhorn"]}]},{"p":["rmsnorm"]},{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]},{"p":["moegatingtopk"]},{"p":["dispatchffncombine","moedistributedispatchv3"]},{"p":["hcpost"]}]},{"from":43,"to":43,"attn":"c4","mlp":"moe","engram":false,"steps":[{"p":["hcpre"],"i":[{"p":["hcpreinvrms"]},{"p":["aclnnmatmul_matmulv3common_matmulv3","aclnnmatmul_matmulcommon_matmulv2"]},{"p":["hcpresinkhorn"]}]},{"p":["rmsnorm"]},{"a":[[{"p":["compressor"],"i":[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]}]}],[{"a":[[{"p":["compressor"],"i":[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]}]}],[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["rmsnormdynamicquant","dynamicmxquant"]},{"a":[[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["triton_rms_kernel"]},{"p":["inplacepartialrotarymul"]}],[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["inplacepartialrotarymul"]}]]}],[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]}]]},{"p":["vllmquantlightningindexer","vllmascendquantlightningindexerv2","quantlightningindexer"]}],[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["rmsnorm"]},{"p":["inplacepartialrotarymul"]}]]},{"p":["sparseattnsharedkv","mixedquantsparseflashmla"]},{"p":["inplacepartialrotarymul"]},{"p":["aclnntransposebatchmatmul_transposebatchmatmul_transposebatchmatmul","aclnntransposequantbatchmatmul_transposequantbatchmatmul_transposequantbatchmatmul"]},{"p":["aclnnmatmul_matmulv3common_matmulv3","aclnnmatmul_matmulcommon_matmulv2"]},{"p":["hcpost"]},{"p":["hcpre"],"i":[{"p":["hcpreinvrms"]},{"p":["aclnnmatmul_matmulv3common_matmulv3","aclnnmatmul_matmulcommon_matmulv2"]},{"p":["hcpresinkhorn"]}]},{"p":["rmsnorm"]},{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]},{"p":["moegatingtopk"]},{"p":["dispatchffncombine","moedistributedispatchv3"]},{"p":["hcpost"]}]}]},{"id":"deepseek_v4_pro","modelId":"DeepSeek-V4-Pro","chain":"hc","layers":61,"segments":[{"from":1,"to":2,"attn":"c128","mlp":"moe_hash","engram":false,"steps":[{"p":["hcpre"],"i":[{"p":["hcpreinvrms"]},{"p":["aclnnmatmul_matmulv3common_matmulv3","aclnnmatmul_matmulcommon_matmulv2"]},{"p":["hcpresinkhorn"]}]},{"p":["rmsnorm"]},{"a":[[{"p":["compressor"],"i":[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]}]}],[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["rmsnorm"]},{"p":["inplacepartialrotarymul"]}],[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["rmsnormdynamicquant","dynamicmxquant"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["triton_rms_kernel"]},{"p":["inplacepartialrotarymul"]}]]},{"p":["sparseattnsharedkv","mixedquantsparseflashmla"]},{"p":["inplacepartialrotarymul"]},{"p":["aclnntransposebatchmatmul_transposebatchmatmul_transposebatchmatmul","aclnntransposequantbatchmatmul_transposequantbatchmatmul_transposequantbatchmatmul"]},{"p":["aclnnmatmul_matmulv3common_matmulv3","aclnnmatmul_matmulcommon_matmulv2"]},{"p":["hcpost"]},{"p":["hcpre"],"i":[{"p":["hcpreinvrms"]},{"p":["aclnnmatmul_matmulv3common_matmulv3","aclnnmatmul_matmulcommon_matmulv2"]},{"p":["hcpresinkhorn"]}]},{"p":["rmsnorm"]},{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]},{"p":["moegatingtopkhash"]},{"p":["dispatchffncombine","moedistributedispatchv3"]},{"p":["hcpost"]}]},{"from":3,"to":3,"attn":"c4","mlp":"moe_hash","engram":false,"steps":[{"p":["hcpre"],"i":[{"p":["hcpreinvrms"]},{"p":["aclnnmatmul_matmulv3common_matmulv3","aclnnmatmul_matmulcommon_matmulv2"]},{"p":["hcpresinkhorn"]}]},{"p":["rmsnorm"]},{"a":[[{"p":["compressor"],"i":[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]}]}],[{"a":[[{"p":["compressor"],"i":[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]}]}],[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["rmsnormdynamicquant","dynamicmxquant"]},{"a":[[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["triton_rms_kernel"]},{"p":["inplacepartialrotarymul"]}],[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["inplacepartialrotarymul"]}]]}],[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]}]]},{"p":["vllmquantlightningindexer","vllmascendquantlightningindexerv2","quantlightningindexer"]}],[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["rmsnorm"]},{"p":["inplacepartialrotarymul"]}]]},{"p":["sparseattnsharedkv","mixedquantsparseflashmla"]},{"p":["inplacepartialrotarymul"]},{"p":["aclnntransposebatchmatmul_transposebatchmatmul_transposebatchmatmul","aclnntransposequantbatchmatmul_transposequantbatchmatmul_transposequantbatchmatmul"]},{"p":["aclnnmatmul_matmulv3common_matmulv3","aclnnmatmul_matmulcommon_matmulv2"]},{"p":["hcpost"]},{"p":["hcpre"],"i":[{"p":["hcpreinvrms"]},{"p":["aclnnmatmul_matmulv3common_matmulv3","aclnnmatmul_matmulcommon_matmulv2"]},{"p":["hcpresinkhorn"]}]},{"p":["rmsnorm"]},{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]},{"p":["moegatingtopkhash"]},{"p":["dispatchffncombine","moedistributedispatchv3"]},{"p":["hcpost"]}]},{"from":4,"to":4,"attn":"c128","mlp":"moe","engram":false,"steps":[{"p":["hcpre"],"i":[{"p":["hcpreinvrms"]},{"p":["aclnnmatmul_matmulv3common_matmulv3","aclnnmatmul_matmulcommon_matmulv2"]},{"p":["hcpresinkhorn"]}]},{"p":["rmsnorm"]},{"a":[[{"p":["compressor"],"i":[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]}]}],[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["rmsnorm"]},{"p":["inplacepartialrotarymul"]}],[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["rmsnormdynamicquant","dynamicmxquant"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["triton_rms_kernel"]},{"p":["inplacepartialrotarymul"]}]]},{"p":["sparseattnsharedkv","mixedquantsparseflashmla"]},{"p":["inplacepartialrotarymul"]},{"p":["aclnntransposebatchmatmul_transposebatchmatmul_transposebatchmatmul","aclnntransposequantbatchmatmul_transposequantbatchmatmul_transposequantbatchmatmul"]},{"p":["aclnnmatmul_matmulv3common_matmulv3","aclnnmatmul_matmulcommon_matmulv2"]},{"p":["hcpost"]},{"p":["hcpre"],"i":[{"p":["hcpreinvrms"]},{"p":["aclnnmatmul_matmulv3common_matmulv3","aclnnmatmul_matmulcommon_matmulv2"]},{"p":["hcpresinkhorn"]}]},{"p":["rmsnorm"]},{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]},{"p":["moegatingtopk"]},{"p":["dispatchffncombine","moedistributedispatchv3"]},{"p":["hcpost"]}]},{"from":5,"to":5,"attn":"c4","mlp":"moe","engram":false,"steps":[{"p":["hcpre"],"i":[{"p":["hcpreinvrms"]},{"p":["aclnnmatmul_matmulv3common_matmulv3","aclnnmatmul_matmulcommon_matmulv2"]},{"p":["hcpresinkhorn"]}]},{"p":["rmsnorm"]},{"a":[[{"p":["compressor"],"i":[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]}]}],[{"a":[[{"p":["compressor"],"i":[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]}]}],[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["rmsnormdynamicquant","dynamicmxquant"]},{"a":[[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["triton_rms_kernel"]},{"p":["inplacepartialrotarymul"]}],[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["inplacepartialrotarymul"]}]]}],[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]}]]},{"p":["vllmquantlightningindexer","vllmascendquantlightningindexerv2","quantlightningindexer"]}],[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["rmsnorm"]},{"p":["inplacepartialrotarymul"]}]]},{"p":["sparseattnsharedkv","mixedquantsparseflashmla"]},{"p":["inplacepartialrotarymul"]},{"p":["aclnntransposebatchmatmul_transposebatchmatmul_transposebatchmatmul","aclnntransposequantbatchmatmul_transposequantbatchmatmul_transposequantbatchmatmul"]},{"p":["aclnnmatmul_matmulv3common_matmulv3","aclnnmatmul_matmulcommon_matmulv2"]},{"p":["hcpost"]},{"p":["hcpre"],"i":[{"p":["hcpreinvrms"]},{"p":["aclnnmatmul_matmulv3common_matmulv3","aclnnmatmul_matmulcommon_matmulv2"]},{"p":["hcpresinkhorn"]}]},{"p":["rmsnorm"]},{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]},{"p":["moegatingtopk"]},{"p":["dispatchffncombine","moedistributedispatchv3"]},{"p":["hcpost"]}]},{"from":6,"to":6,"attn":"c128","mlp":"moe","engram":false,"steps":[{"p":["hcpre"],"i":[{"p":["hcpreinvrms"]},{"p":["aclnnmatmul_matmulv3common_matmulv3","aclnnmatmul_matmulcommon_matmulv2"]},{"p":["hcpresinkhorn"]}]},{"p":["rmsnorm"]},{"a":[[{"p":["compressor"],"i":[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]}]}],[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["rmsnorm"]},{"p":["inplacepartialrotarymul"]}],[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["rmsnormdynamicquant","dynamicmxquant"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["triton_rms_kernel"]},{"p":["inplacepartialrotarymul"]}]]},{"p":["sparseattnsharedkv","mixedquantsparseflashmla"]},{"p":["inplacepartialrotarymul"]},{"p":["aclnntransposebatchmatmul_transposebatchmatmul_transposebatchmatmul","aclnntransposequantbatchmatmul_transposequantbatchmatmul_transposequantbatchmatmul"]},{"p":["aclnnmatmul_matmulv3common_matmulv3","aclnnmatmul_matmulcommon_matmulv2"]},{"p":["hcpost"]},{"p":["hcpre"],"i":[{"p":["hcpreinvrms"]},{"p":["aclnnmatmul_matmulv3common_matmulv3","aclnnmatmul_matmulcommon_matmulv2"]},{"p":["hcpresinkhorn"]}]},{"p":["rmsnorm"]},{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]},{"p":["moegatingtopk"]},{"p":["dispatchffncombine","moedistributedispatchv3"]},{"p":["hcpost"]}]},{"from":7,"to":7,"attn":"c4","mlp":"moe","engram":false,"steps":[{"p":["hcpre"],"i":[{"p":["hcpreinvrms"]},{"p":["aclnnmatmul_matmulv3common_matmulv3","aclnnmatmul_matmulcommon_matmulv2"]},{"p":["hcpresinkhorn"]}]},{"p":["rmsnorm"]},{"a":[[{"p":["compressor"],"i":[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]}]}],[{"a":[[{"p":["compressor"],"i":[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]}]}],[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["rmsnormdynamicquant","dynamicmxquant"]},{"a":[[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["triton_rms_kernel"]},{"p":["inplacepartialrotarymul"]}],[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["inplacepartialrotarymul"]}]]}],[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]}]]},{"p":["vllmquantlightningindexer","vllmascendquantlightningindexerv2","quantlightningindexer"]}],[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["rmsnorm"]},{"p":["inplacepartialrotarymul"]}]]},{"p":["sparseattnsharedkv","mixedquantsparseflashmla"]},{"p":["inplacepartialrotarymul"]},{"p":["aclnntransposebatchmatmul_transposebatchmatmul_transposebatchmatmul","aclnntransposequantbatchmatmul_transposequantbatchmatmul_transposequantbatchmatmul"]},{"p":["aclnnmatmul_matmulv3common_matmulv3","aclnnmatmul_matmulcommon_matmulv2"]},{"p":["hcpost"]},{"p":["hcpre"],"i":[{"p":["hcpreinvrms"]},{"p":["aclnnmatmul_matmulv3common_matmulv3","aclnnmatmul_matmulcommon_matmulv2"]},{"p":["hcpresinkhorn"]}]},{"p":["rmsnorm"]},{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]},{"p":["moegatingtopk"]},{"p":["dispatchffncombine","moedistributedispatchv3"]},{"p":["hcpost"]}]},{"from":8,"to":8,"attn":"c128","mlp":"moe","engram":false,"steps":[{"p":["hcpre"],"i":[{"p":["hcpreinvrms"]},{"p":["aclnnmatmul_matmulv3common_matmulv3","aclnnmatmul_matmulcommon_matmulv2"]},{"p":["hcpresinkhorn"]}]},{"p":["rmsnorm"]},{"a":[[{"p":["compressor"],"i":[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]}]}],[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["rmsnorm"]},{"p":["inplacepartialrotarymul"]}],[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["rmsnormdynamicquant","dynamicmxquant"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["triton_rms_kernel"]},{"p":["inplacepartialrotarymul"]}]]},{"p":["sparseattnsharedkv","mixedquantsparseflashmla"]},{"p":["inplacepartialrotarymul"]},{"p":["aclnntransposebatchmatmul_transposebatchmatmul_transposebatchmatmul","aclnntransposequantbatchmatmul_transposequantbatchmatmul_transposequantbatchmatmul"]},{"p":["aclnnmatmul_matmulv3common_matmulv3","aclnnmatmul_matmulcommon_matmulv2"]},{"p":["hcpost"]},{"p":["hcpre"],"i":[{"p":["hcpreinvrms"]},{"p":["aclnnmatmul_matmulv3common_matmulv3","aclnnmatmul_matmulcommon_matmulv2"]},{"p":["hcpresinkhorn"]}]},{"p":["rmsnorm"]},{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]},{"p":["moegatingtopk"]},{"p":["dispatchffncombine","moedistributedispatchv3"]},{"p":["hcpost"]}]},{"from":9,"to":9,"attn":"c4","mlp":"moe","engram":false,"steps":[{"p":["hcpre"],"i":[{"p":["hcpreinvrms"]},{"p":["aclnnmatmul_matmulv3common_matmulv3","aclnnmatmul_matmulcommon_matmulv2"]},{"p":["hcpresinkhorn"]}]},{"p":["rmsnorm"]},{"a":[[{"p":["compressor"],"i":[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]}]}],[{"a":[[{"p":["compressor"],"i":[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]}]}],[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["rmsnormdynamicquant","dynamicmxquant"]},{"a":[[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["triton_rms_kernel"]},{"p":["inplacepartialrotarymul"]}],[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["inplacepartialrotarymul"]}]]}],[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]}]]},{"p":["vllmquantlightningindexer","vllmascendquantlightningindexerv2","quantlightningindexer"]}],[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["rmsnorm"]},{"p":["inplacepartialrotarymul"]}]]},{"p":["sparseattnsharedkv","mixedquantsparseflashmla"]},{"p":["inplacepartialrotarymul"]},{"p":["aclnntransposebatchmatmul_transposebatchmatmul_transposebatchmatmul","aclnntransposequantbatchmatmul_transposequantbatchmatmul_transposequantbatchmatmul"]},{"p":["aclnnmatmul_matmulv3common_matmulv3","aclnnmatmul_matmulcommon_matmulv2"]},{"p":["hcpost"]},{"p":["hcpre"],"i":[{"p":["hcpreinvrms"]},{"p":["aclnnmatmul_matmulv3common_matmulv3","aclnnmatmul_matmulcommon_matmulv2"]},{"p":["hcpresinkhorn"]}]},{"p":["rmsnorm"]},{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]},{"p":["moegatingtopk"]},{"p":["dispatchffncombine","moedistributedispatchv3"]},{"p":["hcpost"]}]},{"from":10,"to":10,"attn":"c128","mlp":"moe","engram":false,"steps":[{"p":["hcpre"],"i":[{"p":["hcpreinvrms"]},{"p":["aclnnmatmul_matmulv3common_matmulv3","aclnnmatmul_matmulcommon_matmulv2"]},{"p":["hcpresinkhorn"]}]},{"p":["rmsnorm"]},{"a":[[{"p":["compressor"],"i":[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]}]}],[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["rmsnorm"]},{"p":["inplacepartialrotarymul"]}],[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["rmsnormdynamicquant","dynamicmxquant"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["triton_rms_kernel"]},{"p":["inplacepartialrotarymul"]}]]},{"p":["sparseattnsharedkv","mixedquantsparseflashmla"]},{"p":["inplacepartialrotarymul"]},{"p":["aclnntransposebatchmatmul_transposebatchmatmul_transposebatchmatmul","aclnntransposequantbatchmatmul_transposequantbatchmatmul_transposequantbatchmatmul"]},{"p":["aclnnmatmul_matmulv3common_matmulv3","aclnnmatmul_matmulcommon_matmulv2"]},{"p":["hcpost"]},{"p":["hcpre"],"i":[{"p":["hcpreinvrms"]},{"p":["aclnnmatmul_matmulv3common_matmulv3","aclnnmatmul_matmulcommon_matmulv2"]},{"p":["hcpresinkhorn"]}]},{"p":["rmsnorm"]},{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]},{"p":["moegatingtopk"]},{"p":["dispatchffncombine","moedistributedispatchv3"]},{"p":["hcpost"]}]},{"from":11,"to":11,"attn":"c4","mlp":"moe","engram":false,"steps":[{"p":["hcpre"],"i":[{"p":["hcpreinvrms"]},{"p":["aclnnmatmul_matmulv3common_matmulv3","aclnnmatmul_matmulcommon_matmulv2"]},{"p":["hcpresinkhorn"]}]},{"p":["rmsnorm"]},{"a":[[{"p":["compressor"],"i":[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]}]}],[{"a":[[{"p":["compressor"],"i":[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]}]}],[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["rmsnormdynamicquant","dynamicmxquant"]},{"a":[[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["triton_rms_kernel"]},{"p":["inplacepartialrotarymul"]}],[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["inplacepartialrotarymul"]}]]}],[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]}]]},{"p":["vllmquantlightningindexer","vllmascendquantlightningindexerv2","quantlightningindexer"]}],[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["rmsnorm"]},{"p":["inplacepartialrotarymul"]}]]},{"p":["sparseattnsharedkv","mixedquantsparseflashmla"]},{"p":["inplacepartialrotarymul"]},{"p":["aclnntransposebatchmatmul_transposebatchmatmul_transposebatchmatmul","aclnntransposequantbatchmatmul_transposequantbatchmatmul_transposequantbatchmatmul"]},{"p":["aclnnmatmul_matmulv3common_matmulv3","aclnnmatmul_matmulcommon_matmulv2"]},{"p":["hcpost"]},{"p":["hcpre"],"i":[{"p":["hcpreinvrms"]},{"p":["aclnnmatmul_matmulv3common_matmulv3","aclnnmatmul_matmulcommon_matmulv2"]},{"p":["hcpresinkhorn"]}]},{"p":["rmsnorm"]},{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]},{"p":["moegatingtopk"]},{"p":["dispatchffncombine","moedistributedispatchv3"]},{"p":["hcpost"]}]},{"from":12,"to":12,"attn":"c128","mlp":"moe","engram":false,"steps":[{"p":["hcpre"],"i":[{"p":["hcpreinvrms"]},{"p":["aclnnmatmul_matmulv3common_matmulv3","aclnnmatmul_matmulcommon_matmulv2"]},{"p":["hcpresinkhorn"]}]},{"p":["rmsnorm"]},{"a":[[{"p":["compressor"],"i":[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]}]}],[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["rmsnorm"]},{"p":["inplacepartialrotarymul"]}],[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["rmsnormdynamicquant","dynamicmxquant"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["triton_rms_kernel"]},{"p":["inplacepartialrotarymul"]}]]},{"p":["sparseattnsharedkv","mixedquantsparseflashmla"]},{"p":["inplacepartialrotarymul"]},{"p":["aclnntransposebatchmatmul_transposebatchmatmul_transposebatchmatmul","aclnntransposequantbatchmatmul_transposequantbatchmatmul_transposequantbatchmatmul"]},{"p":["aclnnmatmul_matmulv3common_matmulv3","aclnnmatmul_matmulcommon_matmulv2"]},{"p":["hcpost"]},{"p":["hcpre"],"i":[{"p":["hcpreinvrms"]},{"p":["aclnnmatmul_matmulv3common_matmulv3","aclnnmatmul_matmulcommon_matmulv2"]},{"p":["hcpresinkhorn"]}]},{"p":["rmsnorm"]},{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]},{"p":["moegatingtopk"]},{"p":["dispatchffncombine","moedistributedispatchv3"]},{"p":["hcpost"]}]},{"from":13,"to":13,"attn":"c4","mlp":"moe","engram":false,"steps":[{"p":["hcpre"],"i":[{"p":["hcpreinvrms"]},{"p":["aclnnmatmul_matmulv3common_matmulv3","aclnnmatmul_matmulcommon_matmulv2"]},{"p":["hcpresinkhorn"]}]},{"p":["rmsnorm"]},{"a":[[{"p":["compressor"],"i":[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]}]}],[{"a":[[{"p":["compressor"],"i":[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]}]}],[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["rmsnormdynamicquant","dynamicmxquant"]},{"a":[[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["triton_rms_kernel"]},{"p":["inplacepartialrotarymul"]}],[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["inplacepartialrotarymul"]}]]}],[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]}]]},{"p":["vllmquantlightningindexer","vllmascendquantlightningindexerv2","quantlightningindexer"]}],[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["rmsnorm"]},{"p":["inplacepartialrotarymul"]}]]},{"p":["sparseattnsharedkv","mixedquantsparseflashmla"]},{"p":["inplacepartialrotarymul"]},{"p":["aclnntransposebatchmatmul_transposebatchmatmul_transposebatchmatmul","aclnntransposequantbatchmatmul_transposequantbatchmatmul_transposequantbatchmatmul"]},{"p":["aclnnmatmul_matmulv3common_matmulv3","aclnnmatmul_matmulcommon_matmulv2"]},{"p":["hcpost"]},{"p":["hcpre"],"i":[{"p":["hcpreinvrms"]},{"p":["aclnnmatmul_matmulv3common_matmulv3","aclnnmatmul_matmulcommon_matmulv2"]},{"p":["hcpresinkhorn"]}]},{"p":["rmsnorm"]},{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]},{"p":["moegatingtopk"]},{"p":["dispatchffncombine","moedistributedispatchv3"]},{"p":["hcpost"]}]},{"from":14,"to":14,"attn":"c128","mlp":"moe","engram":false,"steps":[{"p":["hcpre"],"i":[{"p":["hcpreinvrms"]},{"p":["aclnnmatmul_matmulv3common_matmulv3","aclnnmatmul_matmulcommon_matmulv2"]},{"p":["hcpresinkhorn"]}]},{"p":["rmsnorm"]},{"a":[[{"p":["compressor"],"i":[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]}]}],[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["rmsnorm"]},{"p":["inplacepartialrotarymul"]}],[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["rmsnormdynamicquant","dynamicmxquant"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["triton_rms_kernel"]},{"p":["inplacepartialrotarymul"]}]]},{"p":["sparseattnsharedkv","mixedquantsparseflashmla"]},{"p":["inplacepartialrotarymul"]},{"p":["aclnntransposebatchmatmul_transposebatchmatmul_transposebatchmatmul","aclnntransposequantbatchmatmul_transposequantbatchmatmul_transposequantbatchmatmul"]},{"p":["aclnnmatmul_matmulv3common_matmulv3","aclnnmatmul_matmulcommon_matmulv2"]},{"p":["hcpost"]},{"p":["hcpre"],"i":[{"p":["hcpreinvrms"]},{"p":["aclnnmatmul_matmulv3common_matmulv3","aclnnmatmul_matmulcommon_matmulv2"]},{"p":["hcpresinkhorn"]}]},{"p":["rmsnorm"]},{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]},{"p":["moegatingtopk"]},{"p":["dispatchffncombine","moedistributedispatchv3"]},{"p":["hcpost"]}]},{"from":15,"to":15,"attn":"c4","mlp":"moe","engram":false,"steps":[{"p":["hcpre"],"i":[{"p":["hcpreinvrms"]},{"p":["aclnnmatmul_matmulv3common_matmulv3","aclnnmatmul_matmulcommon_matmulv2"]},{"p":["hcpresinkhorn"]}]},{"p":["rmsnorm"]},{"a":[[{"p":["compressor"],"i":[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]}]}],[{"a":[[{"p":["compressor"],"i":[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]}]}],[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["rmsnormdynamicquant","dynamicmxquant"]},{"a":[[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["triton_rms_kernel"]},{"p":["inplacepartialrotarymul"]}],[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["inplacepartialrotarymul"]}]]}],[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]}]]},{"p":["vllmquantlightningindexer","vllmascendquantlightningindexerv2","quantlightningindexer"]}],[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["rmsnorm"]},{"p":["inplacepartialrotarymul"]}]]},{"p":["sparseattnsharedkv","mixedquantsparseflashmla"]},{"p":["inplacepartialrotarymul"]},{"p":["aclnntransposebatchmatmul_transposebatchmatmul_transposebatchmatmul","aclnntransposequantbatchmatmul_transposequantbatchmatmul_transposequantbatchmatmul"]},{"p":["aclnnmatmul_matmulv3common_matmulv3","aclnnmatmul_matmulcommon_matmulv2"]},{"p":["hcpost"]},{"p":["hcpre"],"i":[{"p":["hcpreinvrms"]},{"p":["aclnnmatmul_matmulv3common_matmulv3","aclnnmatmul_matmulcommon_matmulv2"]},{"p":["hcpresinkhorn"]}]},{"p":["rmsnorm"]},{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]},{"p":["moegatingtopk"]},{"p":["dispatchffncombine","moedistributedispatchv3"]},{"p":["hcpost"]}]},{"from":16,"to":16,"attn":"c128","mlp":"moe","engram":false,"steps":[{"p":["hcpre"],"i":[{"p":["hcpreinvrms"]},{"p":["aclnnmatmul_matmulv3common_matmulv3","aclnnmatmul_matmulcommon_matmulv2"]},{"p":["hcpresinkhorn"]}]},{"p":["rmsnorm"]},{"a":[[{"p":["compressor"],"i":[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]}]}],[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["rmsnorm"]},{"p":["inplacepartialrotarymul"]}],[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["rmsnormdynamicquant","dynamicmxquant"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["triton_rms_kernel"]},{"p":["inplacepartialrotarymul"]}]]},{"p":["sparseattnsharedkv","mixedquantsparseflashmla"]},{"p":["inplacepartialrotarymul"]},{"p":["aclnntransposebatchmatmul_transposebatchmatmul_transposebatchmatmul","aclnntransposequantbatchmatmul_transposequantbatchmatmul_transposequantbatchmatmul"]},{"p":["aclnnmatmul_matmulv3common_matmulv3","aclnnmatmul_matmulcommon_matmulv2"]},{"p":["hcpost"]},{"p":["hcpre"],"i":[{"p":["hcpreinvrms"]},{"p":["aclnnmatmul_matmulv3common_matmulv3","aclnnmatmul_matmulcommon_matmulv2"]},{"p":["hcpresinkhorn"]}]},{"p":["rmsnorm"]},{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]},{"p":["moegatingtopk"]},{"p":["dispatchffncombine","moedistributedispatchv3"]},{"p":["hcpost"]}]},{"from":17,"to":17,"attn":"c4","mlp":"moe","engram":false,"steps":[{"p":["hcpre"],"i":[{"p":["hcpreinvrms"]},{"p":["aclnnmatmul_matmulv3common_matmulv3","aclnnmatmul_matmulcommon_matmulv2"]},{"p":["hcpresinkhorn"]}]},{"p":["rmsnorm"]},{"a":[[{"p":["compressor"],"i":[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]}]}],[{"a":[[{"p":["compressor"],"i":[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]}]}],[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["rmsnormdynamicquant","dynamicmxquant"]},{"a":[[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["triton_rms_kernel"]},{"p":["inplacepartialrotarymul"]}],[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["inplacepartialrotarymul"]}]]}],[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]}]]},{"p":["vllmquantlightningindexer","vllmascendquantlightningindexerv2","quantlightningindexer"]}],[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["rmsnorm"]},{"p":["inplacepartialrotarymul"]}]]},{"p":["sparseattnsharedkv","mixedquantsparseflashmla"]},{"p":["inplacepartialrotarymul"]},{"p":["aclnntransposebatchmatmul_transposebatchmatmul_transposebatchmatmul","aclnntransposequantbatchmatmul_transposequantbatchmatmul_transposequantbatchmatmul"]},{"p":["aclnnmatmul_matmulv3common_matmulv3","aclnnmatmul_matmulcommon_matmulv2"]},{"p":["hcpost"]},{"p":["hcpre"],"i":[{"p":["hcpreinvrms"]},{"p":["aclnnmatmul_matmulv3common_matmulv3","aclnnmatmul_matmulcommon_matmulv2"]},{"p":["hcpresinkhorn"]}]},{"p":["rmsnorm"]},{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]},{"p":["moegatingtopk"]},{"p":["dispatchffncombine","moedistributedispatchv3"]},{"p":["hcpost"]}]},{"from":18,"to":18,"attn":"c128","mlp":"moe","engram":false,"steps":[{"p":["hcpre"],"i":[{"p":["hcpreinvrms"]},{"p":["aclnnmatmul_matmulv3common_matmulv3","aclnnmatmul_matmulcommon_matmulv2"]},{"p":["hcpresinkhorn"]}]},{"p":["rmsnorm"]},{"a":[[{"p":["compressor"],"i":[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]}]}],[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["rmsnorm"]},{"p":["inplacepartialrotarymul"]}],[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["rmsnormdynamicquant","dynamicmxquant"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["triton_rms_kernel"]},{"p":["inplacepartialrotarymul"]}]]},{"p":["sparseattnsharedkv","mixedquantsparseflashmla"]},{"p":["inplacepartialrotarymul"]},{"p":["aclnntransposebatchmatmul_transposebatchmatmul_transposebatchmatmul","aclnntransposequantbatchmatmul_transposequantbatchmatmul_transposequantbatchmatmul"]},{"p":["aclnnmatmul_matmulv3common_matmulv3","aclnnmatmul_matmulcommon_matmulv2"]},{"p":["hcpost"]},{"p":["hcpre"],"i":[{"p":["hcpreinvrms"]},{"p":["aclnnmatmul_matmulv3common_matmulv3","aclnnmatmul_matmulcommon_matmulv2"]},{"p":["hcpresinkhorn"]}]},{"p":["rmsnorm"]},{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]},{"p":["moegatingtopk"]},{"p":["dispatchffncombine","moedistributedispatchv3"]},{"p":["hcpost"]}]},{"from":19,"to":19,"attn":"c4","mlp":"moe","engram":false,"steps":[{"p":["hcpre"],"i":[{"p":["hcpreinvrms"]},{"p":["aclnnmatmul_matmulv3common_matmulv3","aclnnmatmul_matmulcommon_matmulv2"]},{"p":["hcpresinkhorn"]}]},{"p":["rmsnorm"]},{"a":[[{"p":["compressor"],"i":[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]}]}],[{"a":[[{"p":["compressor"],"i":[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]}]}],[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["rmsnormdynamicquant","dynamicmxquant"]},{"a":[[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["triton_rms_kernel"]},{"p":["inplacepartialrotarymul"]}],[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["inplacepartialrotarymul"]}]]}],[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]}]]},{"p":["vllmquantlightningindexer","vllmascendquantlightningindexerv2","quantlightningindexer"]}],[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["rmsnorm"]},{"p":["inplacepartialrotarymul"]}]]},{"p":["sparseattnsharedkv","mixedquantsparseflashmla"]},{"p":["inplacepartialrotarymul"]},{"p":["aclnntransposebatchmatmul_transposebatchmatmul_transposebatchmatmul","aclnntransposequantbatchmatmul_transposequantbatchmatmul_transposequantbatchmatmul"]},{"p":["aclnnmatmul_matmulv3common_matmulv3","aclnnmatmul_matmulcommon_matmulv2"]},{"p":["hcpost"]},{"p":["hcpre"],"i":[{"p":["hcpreinvrms"]},{"p":["aclnnmatmul_matmulv3common_matmulv3","aclnnmatmul_matmulcommon_matmulv2"]},{"p":["hcpresinkhorn"]}]},{"p":["rmsnorm"]},{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]},{"p":["moegatingtopk"]},{"p":["dispatchffncombine","moedistributedispatchv3"]},{"p":["hcpost"]}]},{"from":20,"to":20,"attn":"c128","mlp":"moe","engram":false,"steps":[{"p":["hcpre"],"i":[{"p":["hcpreinvrms"]},{"p":["aclnnmatmul_matmulv3common_matmulv3","aclnnmatmul_matmulcommon_matmulv2"]},{"p":["hcpresinkhorn"]}]},{"p":["rmsnorm"]},{"a":[[{"p":["compressor"],"i":[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]}]}],[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["rmsnorm"]},{"p":["inplacepartialrotarymul"]}],[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["rmsnormdynamicquant","dynamicmxquant"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["triton_rms_kernel"]},{"p":["inplacepartialrotarymul"]}]]},{"p":["sparseattnsharedkv","mixedquantsparseflashmla"]},{"p":["inplacepartialrotarymul"]},{"p":["aclnntransposebatchmatmul_transposebatchmatmul_transposebatchmatmul","aclnntransposequantbatchmatmul_transposequantbatchmatmul_transposequantbatchmatmul"]},{"p":["aclnnmatmul_matmulv3common_matmulv3","aclnnmatmul_matmulcommon_matmulv2"]},{"p":["hcpost"]},{"p":["hcpre"],"i":[{"p":["hcpreinvrms"]},{"p":["aclnnmatmul_matmulv3common_matmulv3","aclnnmatmul_matmulcommon_matmulv2"]},{"p":["hcpresinkhorn"]}]},{"p":["rmsnorm"]},{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]},{"p":["moegatingtopk"]},{"p":["dispatchffncombine","moedistributedispatchv3"]},{"p":["hcpost"]}]},{"from":21,"to":21,"attn":"c4","mlp":"moe","engram":false,"steps":[{"p":["hcpre"],"i":[{"p":["hcpreinvrms"]},{"p":["aclnnmatmul_matmulv3common_matmulv3","aclnnmatmul_matmulcommon_matmulv2"]},{"p":["hcpresinkhorn"]}]},{"p":["rmsnorm"]},{"a":[[{"p":["compressor"],"i":[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]}]}],[{"a":[[{"p":["compressor"],"i":[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]}]}],[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["rmsnormdynamicquant","dynamicmxquant"]},{"a":[[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["triton_rms_kernel"]},{"p":["inplacepartialrotarymul"]}],[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["inplacepartialrotarymul"]}]]}],[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]}]]},{"p":["vllmquantlightningindexer","vllmascendquantlightningindexerv2","quantlightningindexer"]}],[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["rmsnorm"]},{"p":["inplacepartialrotarymul"]}]]},{"p":["sparseattnsharedkv","mixedquantsparseflashmla"]},{"p":["inplacepartialrotarymul"]},{"p":["aclnntransposebatchmatmul_transposebatchmatmul_transposebatchmatmul","aclnntransposequantbatchmatmul_transposequantbatchmatmul_transposequantbatchmatmul"]},{"p":["aclnnmatmul_matmulv3common_matmulv3","aclnnmatmul_matmulcommon_matmulv2"]},{"p":["hcpost"]},{"p":["hcpre"],"i":[{"p":["hcpreinvrms"]},{"p":["aclnnmatmul_matmulv3common_matmulv3","aclnnmatmul_matmulcommon_matmulv2"]},{"p":["hcpresinkhorn"]}]},{"p":["rmsnorm"]},{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]},{"p":["moegatingtopk"]},{"p":["dispatchffncombine","moedistributedispatchv3"]},{"p":["hcpost"]}]},{"from":22,"to":22,"attn":"c128","mlp":"moe","engram":false,"steps":[{"p":["hcpre"],"i":[{"p":["hcpreinvrms"]},{"p":["aclnnmatmul_matmulv3common_matmulv3","aclnnmatmul_matmulcommon_matmulv2"]},{"p":["hcpresinkhorn"]}]},{"p":["rmsnorm"]},{"a":[[{"p":["compressor"],"i":[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]}]}],[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["rmsnorm"]},{"p":["inplacepartialrotarymul"]}],[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["rmsnormdynamicquant","dynamicmxquant"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["triton_rms_kernel"]},{"p":["inplacepartialrotarymul"]}]]},{"p":["sparseattnsharedkv","mixedquantsparseflashmla"]},{"p":["inplacepartialrotarymul"]},{"p":["aclnntransposebatchmatmul_transposebatchmatmul_transposebatchmatmul","aclnntransposequantbatchmatmul_transposequantbatchmatmul_transposequantbatchmatmul"]},{"p":["aclnnmatmul_matmulv3common_matmulv3","aclnnmatmul_matmulcommon_matmulv2"]},{"p":["hcpost"]},{"p":["hcpre"],"i":[{"p":["hcpreinvrms"]},{"p":["aclnnmatmul_matmulv3common_matmulv3","aclnnmatmul_matmulcommon_matmulv2"]},{"p":["hcpresinkhorn"]}]},{"p":["rmsnorm"]},{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]},{"p":["moegatingtopk"]},{"p":["dispatchffncombine","moedistributedispatchv3"]},{"p":["hcpost"]}]},{"from":23,"to":23,"attn":"c4","mlp":"moe","engram":false,"steps":[{"p":["hcpre"],"i":[{"p":["hcpreinvrms"]},{"p":["aclnnmatmul_matmulv3common_matmulv3","aclnnmatmul_matmulcommon_matmulv2"]},{"p":["hcpresinkhorn"]}]},{"p":["rmsnorm"]},{"a":[[{"p":["compressor"],"i":[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]}]}],[{"a":[[{"p":["compressor"],"i":[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]}]}],[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["rmsnormdynamicquant","dynamicmxquant"]},{"a":[[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["triton_rms_kernel"]},{"p":["inplacepartialrotarymul"]}],[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["inplacepartialrotarymul"]}]]}],[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]}]]},{"p":["vllmquantlightningindexer","vllmascendquantlightningindexerv2","quantlightningindexer"]}],[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["rmsnorm"]},{"p":["inplacepartialrotarymul"]}]]},{"p":["sparseattnsharedkv","mixedquantsparseflashmla"]},{"p":["inplacepartialrotarymul"]},{"p":["aclnntransposebatchmatmul_transposebatchmatmul_transposebatchmatmul","aclnntransposequantbatchmatmul_transposequantbatchmatmul_transposequantbatchmatmul"]},{"p":["aclnnmatmul_matmulv3common_matmulv3","aclnnmatmul_matmulcommon_matmulv2"]},{"p":["hcpost"]},{"p":["hcpre"],"i":[{"p":["hcpreinvrms"]},{"p":["aclnnmatmul_matmulv3common_matmulv3","aclnnmatmul_matmulcommon_matmulv2"]},{"p":["hcpresinkhorn"]}]},{"p":["rmsnorm"]},{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]},{"p":["moegatingtopk"]},{"p":["dispatchffncombine","moedistributedispatchv3"]},{"p":["hcpost"]}]},{"from":24,"to":24,"attn":"c128","mlp":"moe","engram":false,"steps":[{"p":["hcpre"],"i":[{"p":["hcpreinvrms"]},{"p":["aclnnmatmul_matmulv3common_matmulv3","aclnnmatmul_matmulcommon_matmulv2"]},{"p":["hcpresinkhorn"]}]},{"p":["rmsnorm"]},{"a":[[{"p":["compressor"],"i":[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]}]}],[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["rmsnorm"]},{"p":["inplacepartialrotarymul"]}],[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["rmsnormdynamicquant","dynamicmxquant"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["triton_rms_kernel"]},{"p":["inplacepartialrotarymul"]}]]},{"p":["sparseattnsharedkv","mixedquantsparseflashmla"]},{"p":["inplacepartialrotarymul"]},{"p":["aclnntransposebatchmatmul_transposebatchmatmul_transposebatchmatmul","aclnntransposequantbatchmatmul_transposequantbatchmatmul_transposequantbatchmatmul"]},{"p":["aclnnmatmul_matmulv3common_matmulv3","aclnnmatmul_matmulcommon_matmulv2"]},{"p":["hcpost"]},{"p":["hcpre"],"i":[{"p":["hcpreinvrms"]},{"p":["aclnnmatmul_matmulv3common_matmulv3","aclnnmatmul_matmulcommon_matmulv2"]},{"p":["hcpresinkhorn"]}]},{"p":["rmsnorm"]},{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]},{"p":["moegatingtopk"]},{"p":["dispatchffncombine","moedistributedispatchv3"]},{"p":["hcpost"]}]},{"from":25,"to":25,"attn":"c4","mlp":"moe","engram":false,"steps":[{"p":["hcpre"],"i":[{"p":["hcpreinvrms"]},{"p":["aclnnmatmul_matmulv3common_matmulv3","aclnnmatmul_matmulcommon_matmulv2"]},{"p":["hcpresinkhorn"]}]},{"p":["rmsnorm"]},{"a":[[{"p":["compressor"],"i":[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]}]}],[{"a":[[{"p":["compressor"],"i":[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]}]}],[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["rmsnormdynamicquant","dynamicmxquant"]},{"a":[[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["triton_rms_kernel"]},{"p":["inplacepartialrotarymul"]}],[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["inplacepartialrotarymul"]}]]}],[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]}]]},{"p":["vllmquantlightningindexer","vllmascendquantlightningindexerv2","quantlightningindexer"]}],[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["rmsnorm"]},{"p":["inplacepartialrotarymul"]}]]},{"p":["sparseattnsharedkv","mixedquantsparseflashmla"]},{"p":["inplacepartialrotarymul"]},{"p":["aclnntransposebatchmatmul_transposebatchmatmul_transposebatchmatmul","aclnntransposequantbatchmatmul_transposequantbatchmatmul_transposequantbatchmatmul"]},{"p":["aclnnmatmul_matmulv3common_matmulv3","aclnnmatmul_matmulcommon_matmulv2"]},{"p":["hcpost"]},{"p":["hcpre"],"i":[{"p":["hcpreinvrms"]},{"p":["aclnnmatmul_matmulv3common_matmulv3","aclnnmatmul_matmulcommon_matmulv2"]},{"p":["hcpresinkhorn"]}]},{"p":["rmsnorm"]},{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]},{"p":["moegatingtopk"]},{"p":["dispatchffncombine","moedistributedispatchv3"]},{"p":["hcpost"]}]},{"from":26,"to":26,"attn":"c128","mlp":"moe","engram":false,"steps":[{"p":["hcpre"],"i":[{"p":["hcpreinvrms"]},{"p":["aclnnmatmul_matmulv3common_matmulv3","aclnnmatmul_matmulcommon_matmulv2"]},{"p":["hcpresinkhorn"]}]},{"p":["rmsnorm"]},{"a":[[{"p":["compressor"],"i":[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]}]}],[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["rmsnorm"]},{"p":["inplacepartialrotarymul"]}],[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["rmsnormdynamicquant","dynamicmxquant"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["triton_rms_kernel"]},{"p":["inplacepartialrotarymul"]}]]},{"p":["sparseattnsharedkv","mixedquantsparseflashmla"]},{"p":["inplacepartialrotarymul"]},{"p":["aclnntransposebatchmatmul_transposebatchmatmul_transposebatchmatmul","aclnntransposequantbatchmatmul_transposequantbatchmatmul_transposequantbatchmatmul"]},{"p":["aclnnmatmul_matmulv3common_matmulv3","aclnnmatmul_matmulcommon_matmulv2"]},{"p":["hcpost"]},{"p":["hcpre"],"i":[{"p":["hcpreinvrms"]},{"p":["aclnnmatmul_matmulv3common_matmulv3","aclnnmatmul_matmulcommon_matmulv2"]},{"p":["hcpresinkhorn"]}]},{"p":["rmsnorm"]},{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]},{"p":["moegatingtopk"]},{"p":["dispatchffncombine","moedistributedispatchv3"]},{"p":["hcpost"]}]},{"from":27,"to":27,"attn":"c4","mlp":"moe","engram":false,"steps":[{"p":["hcpre"],"i":[{"p":["hcpreinvrms"]},{"p":["aclnnmatmul_matmulv3common_matmulv3","aclnnmatmul_matmulcommon_matmulv2"]},{"p":["hcpresinkhorn"]}]},{"p":["rmsnorm"]},{"a":[[{"p":["compressor"],"i":[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]}]}],[{"a":[[{"p":["compressor"],"i":[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]}]}],[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["rmsnormdynamicquant","dynamicmxquant"]},{"a":[[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["triton_rms_kernel"]},{"p":["inplacepartialrotarymul"]}],[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["inplacepartialrotarymul"]}]]}],[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]}]]},{"p":["vllmquantlightningindexer","vllmascendquantlightningindexerv2","quantlightningindexer"]}],[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["rmsnorm"]},{"p":["inplacepartialrotarymul"]}]]},{"p":["sparseattnsharedkv","mixedquantsparseflashmla"]},{"p":["inplacepartialrotarymul"]},{"p":["aclnntransposebatchmatmul_transposebatchmatmul_transposebatchmatmul","aclnntransposequantbatchmatmul_transposequantbatchmatmul_transposequantbatchmatmul"]},{"p":["aclnnmatmul_matmulv3common_matmulv3","aclnnmatmul_matmulcommon_matmulv2"]},{"p":["hcpost"]},{"p":["hcpre"],"i":[{"p":["hcpreinvrms"]},{"p":["aclnnmatmul_matmulv3common_matmulv3","aclnnmatmul_matmulcommon_matmulv2"]},{"p":["hcpresinkhorn"]}]},{"p":["rmsnorm"]},{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]},{"p":["moegatingtopk"]},{"p":["dispatchffncombine","moedistributedispatchv3"]},{"p":["hcpost"]}]},{"from":28,"to":28,"attn":"c128","mlp":"moe","engram":false,"steps":[{"p":["hcpre"],"i":[{"p":["hcpreinvrms"]},{"p":["aclnnmatmul_matmulv3common_matmulv3","aclnnmatmul_matmulcommon_matmulv2"]},{"p":["hcpresinkhorn"]}]},{"p":["rmsnorm"]},{"a":[[{"p":["compressor"],"i":[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]}]}],[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["rmsnorm"]},{"p":["inplacepartialrotarymul"]}],[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["rmsnormdynamicquant","dynamicmxquant"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["triton_rms_kernel"]},{"p":["inplacepartialrotarymul"]}]]},{"p":["sparseattnsharedkv","mixedquantsparseflashmla"]},{"p":["inplacepartialrotarymul"]},{"p":["aclnntransposebatchmatmul_transposebatchmatmul_transposebatchmatmul","aclnntransposequantbatchmatmul_transposequantbatchmatmul_transposequantbatchmatmul"]},{"p":["aclnnmatmul_matmulv3common_matmulv3","aclnnmatmul_matmulcommon_matmulv2"]},{"p":["hcpost"]},{"p":["hcpre"],"i":[{"p":["hcpreinvrms"]},{"p":["aclnnmatmul_matmulv3common_matmulv3","aclnnmatmul_matmulcommon_matmulv2"]},{"p":["hcpresinkhorn"]}]},{"p":["rmsnorm"]},{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]},{"p":["moegatingtopk"]},{"p":["dispatchffncombine","moedistributedispatchv3"]},{"p":["hcpost"]}]},{"from":29,"to":29,"attn":"c4","mlp":"moe","engram":false,"steps":[{"p":["hcpre"],"i":[{"p":["hcpreinvrms"]},{"p":["aclnnmatmul_matmulv3common_matmulv3","aclnnmatmul_matmulcommon_matmulv2"]},{"p":["hcpresinkhorn"]}]},{"p":["rmsnorm"]},{"a":[[{"p":["compressor"],"i":[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]}]}],[{"a":[[{"p":["compressor"],"i":[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]}]}],[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["rmsnormdynamicquant","dynamicmxquant"]},{"a":[[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["triton_rms_kernel"]},{"p":["inplacepartialrotarymul"]}],[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["inplacepartialrotarymul"]}]]}],[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]}]]},{"p":["vllmquantlightningindexer","vllmascendquantlightningindexerv2","quantlightningindexer"]}],[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["rmsnorm"]},{"p":["inplacepartialrotarymul"]}]]},{"p":["sparseattnsharedkv","mixedquantsparseflashmla"]},{"p":["inplacepartialrotarymul"]},{"p":["aclnntransposebatchmatmul_transposebatchmatmul_transposebatchmatmul","aclnntransposequantbatchmatmul_transposequantbatchmatmul_transposequantbatchmatmul"]},{"p":["aclnnmatmul_matmulv3common_matmulv3","aclnnmatmul_matmulcommon_matmulv2"]},{"p":["hcpost"]},{"p":["hcpre"],"i":[{"p":["hcpreinvrms"]},{"p":["aclnnmatmul_matmulv3common_matmulv3","aclnnmatmul_matmulcommon_matmulv2"]},{"p":["hcpresinkhorn"]}]},{"p":["rmsnorm"]},{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]},{"p":["moegatingtopk"]},{"p":["dispatchffncombine","moedistributedispatchv3"]},{"p":["hcpost"]}]},{"from":30,"to":30,"attn":"c128","mlp":"moe","engram":false,"steps":[{"p":["hcpre"],"i":[{"p":["hcpreinvrms"]},{"p":["aclnnmatmul_matmulv3common_matmulv3","aclnnmatmul_matmulcommon_matmulv2"]},{"p":["hcpresinkhorn"]}]},{"p":["rmsnorm"]},{"a":[[{"p":["compressor"],"i":[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]}]}],[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["rmsnorm"]},{"p":["inplacepartialrotarymul"]}],[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["rmsnormdynamicquant","dynamicmxquant"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["triton_rms_kernel"]},{"p":["inplacepartialrotarymul"]}]]},{"p":["sparseattnsharedkv","mixedquantsparseflashmla"]},{"p":["inplacepartialrotarymul"]},{"p":["aclnntransposebatchmatmul_transposebatchmatmul_transposebatchmatmul","aclnntransposequantbatchmatmul_transposequantbatchmatmul_transposequantbatchmatmul"]},{"p":["aclnnmatmul_matmulv3common_matmulv3","aclnnmatmul_matmulcommon_matmulv2"]},{"p":["hcpost"]},{"p":["hcpre"],"i":[{"p":["hcpreinvrms"]},{"p":["aclnnmatmul_matmulv3common_matmulv3","aclnnmatmul_matmulcommon_matmulv2"]},{"p":["hcpresinkhorn"]}]},{"p":["rmsnorm"]},{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]},{"p":["moegatingtopk"]},{"p":["dispatchffncombine","moedistributedispatchv3"]},{"p":["hcpost"]}]},{"from":31,"to":31,"attn":"c4","mlp":"moe","engram":false,"steps":[{"p":["hcpre"],"i":[{"p":["hcpreinvrms"]},{"p":["aclnnmatmul_matmulv3common_matmulv3","aclnnmatmul_matmulcommon_matmulv2"]},{"p":["hcpresinkhorn"]}]},{"p":["rmsnorm"]},{"a":[[{"p":["compressor"],"i":[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]}]}],[{"a":[[{"p":["compressor"],"i":[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]}]}],[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["rmsnormdynamicquant","dynamicmxquant"]},{"a":[[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["triton_rms_kernel"]},{"p":["inplacepartialrotarymul"]}],[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["inplacepartialrotarymul"]}]]}],[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]}]]},{"p":["vllmquantlightningindexer","vllmascendquantlightningindexerv2","quantlightningindexer"]}],[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["rmsnorm"]},{"p":["inplacepartialrotarymul"]}]]},{"p":["sparseattnsharedkv","mixedquantsparseflashmla"]},{"p":["inplacepartialrotarymul"]},{"p":["aclnntransposebatchmatmul_transposebatchmatmul_transposebatchmatmul","aclnntransposequantbatchmatmul_transposequantbatchmatmul_transposequantbatchmatmul"]},{"p":["aclnnmatmul_matmulv3common_matmulv3","aclnnmatmul_matmulcommon_matmulv2"]},{"p":["hcpost"]},{"p":["hcpre"],"i":[{"p":["hcpreinvrms"]},{"p":["aclnnmatmul_matmulv3common_matmulv3","aclnnmatmul_matmulcommon_matmulv2"]},{"p":["hcpresinkhorn"]}]},{"p":["rmsnorm"]},{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]},{"p":["moegatingtopk"]},{"p":["dispatchffncombine","moedistributedispatchv3"]},{"p":["hcpost"]}]},{"from":32,"to":32,"attn":"c128","mlp":"moe","engram":false,"steps":[{"p":["hcpre"],"i":[{"p":["hcpreinvrms"]},{"p":["aclnnmatmul_matmulv3common_matmulv3","aclnnmatmul_matmulcommon_matmulv2"]},{"p":["hcpresinkhorn"]}]},{"p":["rmsnorm"]},{"a":[[{"p":["compressor"],"i":[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]}]}],[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["rmsnorm"]},{"p":["inplacepartialrotarymul"]}],[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["rmsnormdynamicquant","dynamicmxquant"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["triton_rms_kernel"]},{"p":["inplacepartialrotarymul"]}]]},{"p":["sparseattnsharedkv","mixedquantsparseflashmla"]},{"p":["inplacepartialrotarymul"]},{"p":["aclnntransposebatchmatmul_transposebatchmatmul_transposebatchmatmul","aclnntransposequantbatchmatmul_transposequantbatchmatmul_transposequantbatchmatmul"]},{"p":["aclnnmatmul_matmulv3common_matmulv3","aclnnmatmul_matmulcommon_matmulv2"]},{"p":["hcpost"]},{"p":["hcpre"],"i":[{"p":["hcpreinvrms"]},{"p":["aclnnmatmul_matmulv3common_matmulv3","aclnnmatmul_matmulcommon_matmulv2"]},{"p":["hcpresinkhorn"]}]},{"p":["rmsnorm"]},{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]},{"p":["moegatingtopk"]},{"p":["dispatchffncombine","moedistributedispatchv3"]},{"p":["hcpost"]}]},{"from":33,"to":33,"attn":"c4","mlp":"moe","engram":false,"steps":[{"p":["hcpre"],"i":[{"p":["hcpreinvrms"]},{"p":["aclnnmatmul_matmulv3common_matmulv3","aclnnmatmul_matmulcommon_matmulv2"]},{"p":["hcpresinkhorn"]}]},{"p":["rmsnorm"]},{"a":[[{"p":["compressor"],"i":[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]}]}],[{"a":[[{"p":["compressor"],"i":[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]}]}],[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["rmsnormdynamicquant","dynamicmxquant"]},{"a":[[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["triton_rms_kernel"]},{"p":["inplacepartialrotarymul"]}],[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["inplacepartialrotarymul"]}]]}],[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]}]]},{"p":["vllmquantlightningindexer","vllmascendquantlightningindexerv2","quantlightningindexer"]}],[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["rmsnorm"]},{"p":["inplacepartialrotarymul"]}]]},{"p":["sparseattnsharedkv","mixedquantsparseflashmla"]},{"p":["inplacepartialrotarymul"]},{"p":["aclnntransposebatchmatmul_transposebatchmatmul_transposebatchmatmul","aclnntransposequantbatchmatmul_transposequantbatchmatmul_transposequantbatchmatmul"]},{"p":["aclnnmatmul_matmulv3common_matmulv3","aclnnmatmul_matmulcommon_matmulv2"]},{"p":["hcpost"]},{"p":["hcpre"],"i":[{"p":["hcpreinvrms"]},{"p":["aclnnmatmul_matmulv3common_matmulv3","aclnnmatmul_matmulcommon_matmulv2"]},{"p":["hcpresinkhorn"]}]},{"p":["rmsnorm"]},{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]},{"p":["moegatingtopk"]},{"p":["dispatchffncombine","moedistributedispatchv3"]},{"p":["hcpost"]}]},{"from":34,"to":34,"attn":"c128","mlp":"moe","engram":false,"steps":[{"p":["hcpre"],"i":[{"p":["hcpreinvrms"]},{"p":["aclnnmatmul_matmulv3common_matmulv3","aclnnmatmul_matmulcommon_matmulv2"]},{"p":["hcpresinkhorn"]}]},{"p":["rmsnorm"]},{"a":[[{"p":["compressor"],"i":[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]}]}],[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["rmsnorm"]},{"p":["inplacepartialrotarymul"]}],[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["rmsnormdynamicquant","dynamicmxquant"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["triton_rms_kernel"]},{"p":["inplacepartialrotarymul"]}]]},{"p":["sparseattnsharedkv","mixedquantsparseflashmla"]},{"p":["inplacepartialrotarymul"]},{"p":["aclnntransposebatchmatmul_transposebatchmatmul_transposebatchmatmul","aclnntransposequantbatchmatmul_transposequantbatchmatmul_transposequantbatchmatmul"]},{"p":["aclnnmatmul_matmulv3common_matmulv3","aclnnmatmul_matmulcommon_matmulv2"]},{"p":["hcpost"]},{"p":["hcpre"],"i":[{"p":["hcpreinvrms"]},{"p":["aclnnmatmul_matmulv3common_matmulv3","aclnnmatmul_matmulcommon_matmulv2"]},{"p":["hcpresinkhorn"]}]},{"p":["rmsnorm"]},{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]},{"p":["moegatingtopk"]},{"p":["dispatchffncombine","moedistributedispatchv3"]},{"p":["hcpost"]}]},{"from":35,"to":35,"attn":"c4","mlp":"moe","engram":false,"steps":[{"p":["hcpre"],"i":[{"p":["hcpreinvrms"]},{"p":["aclnnmatmul_matmulv3common_matmulv3","aclnnmatmul_matmulcommon_matmulv2"]},{"p":["hcpresinkhorn"]}]},{"p":["rmsnorm"]},{"a":[[{"p":["compressor"],"i":[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]}]}],[{"a":[[{"p":["compressor"],"i":[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]}]}],[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["rmsnormdynamicquant","dynamicmxquant"]},{"a":[[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["triton_rms_kernel"]},{"p":["inplacepartialrotarymul"]}],[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["inplacepartialrotarymul"]}]]}],[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]}]]},{"p":["vllmquantlightningindexer","vllmascendquantlightningindexerv2","quantlightningindexer"]}],[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["rmsnorm"]},{"p":["inplacepartialrotarymul"]}]]},{"p":["sparseattnsharedkv","mixedquantsparseflashmla"]},{"p":["inplacepartialrotarymul"]},{"p":["aclnntransposebatchmatmul_transposebatchmatmul_transposebatchmatmul","aclnntransposequantbatchmatmul_transposequantbatchmatmul_transposequantbatchmatmul"]},{"p":["aclnnmatmul_matmulv3common_matmulv3","aclnnmatmul_matmulcommon_matmulv2"]},{"p":["hcpost"]},{"p":["hcpre"],"i":[{"p":["hcpreinvrms"]},{"p":["aclnnmatmul_matmulv3common_matmulv3","aclnnmatmul_matmulcommon_matmulv2"]},{"p":["hcpresinkhorn"]}]},{"p":["rmsnorm"]},{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]},{"p":["moegatingtopk"]},{"p":["dispatchffncombine","moedistributedispatchv3"]},{"p":["hcpost"]}]},{"from":36,"to":36,"attn":"c128","mlp":"moe","engram":false,"steps":[{"p":["hcpre"],"i":[{"p":["hcpreinvrms"]},{"p":["aclnnmatmul_matmulv3common_matmulv3","aclnnmatmul_matmulcommon_matmulv2"]},{"p":["hcpresinkhorn"]}]},{"p":["rmsnorm"]},{"a":[[{"p":["compressor"],"i":[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]}]}],[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["rmsnorm"]},{"p":["inplacepartialrotarymul"]}],[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["rmsnormdynamicquant","dynamicmxquant"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["triton_rms_kernel"]},{"p":["inplacepartialrotarymul"]}]]},{"p":["sparseattnsharedkv","mixedquantsparseflashmla"]},{"p":["inplacepartialrotarymul"]},{"p":["aclnntransposebatchmatmul_transposebatchmatmul_transposebatchmatmul","aclnntransposequantbatchmatmul_transposequantbatchmatmul_transposequantbatchmatmul"]},{"p":["aclnnmatmul_matmulv3common_matmulv3","aclnnmatmul_matmulcommon_matmulv2"]},{"p":["hcpost"]},{"p":["hcpre"],"i":[{"p":["hcpreinvrms"]},{"p":["aclnnmatmul_matmulv3common_matmulv3","aclnnmatmul_matmulcommon_matmulv2"]},{"p":["hcpresinkhorn"]}]},{"p":["rmsnorm"]},{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]},{"p":["moegatingtopk"]},{"p":["dispatchffncombine","moedistributedispatchv3"]},{"p":["hcpost"]}]},{"from":37,"to":37,"attn":"c4","mlp":"moe","engram":false,"steps":[{"p":["hcpre"],"i":[{"p":["hcpreinvrms"]},{"p":["aclnnmatmul_matmulv3common_matmulv3","aclnnmatmul_matmulcommon_matmulv2"]},{"p":["hcpresinkhorn"]}]},{"p":["rmsnorm"]},{"a":[[{"p":["compressor"],"i":[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]}]}],[{"a":[[{"p":["compressor"],"i":[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]}]}],[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["rmsnormdynamicquant","dynamicmxquant"]},{"a":[[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["triton_rms_kernel"]},{"p":["inplacepartialrotarymul"]}],[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["inplacepartialrotarymul"]}]]}],[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]}]]},{"p":["vllmquantlightningindexer","vllmascendquantlightningindexerv2","quantlightningindexer"]}],[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["rmsnorm"]},{"p":["inplacepartialrotarymul"]}]]},{"p":["sparseattnsharedkv","mixedquantsparseflashmla"]},{"p":["inplacepartialrotarymul"]},{"p":["aclnntransposebatchmatmul_transposebatchmatmul_transposebatchmatmul","aclnntransposequantbatchmatmul_transposequantbatchmatmul_transposequantbatchmatmul"]},{"p":["aclnnmatmul_matmulv3common_matmulv3","aclnnmatmul_matmulcommon_matmulv2"]},{"p":["hcpost"]},{"p":["hcpre"],"i":[{"p":["hcpreinvrms"]},{"p":["aclnnmatmul_matmulv3common_matmulv3","aclnnmatmul_matmulcommon_matmulv2"]},{"p":["hcpresinkhorn"]}]},{"p":["rmsnorm"]},{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]},{"p":["moegatingtopk"]},{"p":["dispatchffncombine","moedistributedispatchv3"]},{"p":["hcpost"]}]},{"from":38,"to":38,"attn":"c128","mlp":"moe","engram":false,"steps":[{"p":["hcpre"],"i":[{"p":["hcpreinvrms"]},{"p":["aclnnmatmul_matmulv3common_matmulv3","aclnnmatmul_matmulcommon_matmulv2"]},{"p":["hcpresinkhorn"]}]},{"p":["rmsnorm"]},{"a":[[{"p":["compressor"],"i":[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]}]}],[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["rmsnorm"]},{"p":["inplacepartialrotarymul"]}],[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["rmsnormdynamicquant","dynamicmxquant"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["triton_rms_kernel"]},{"p":["inplacepartialrotarymul"]}]]},{"p":["sparseattnsharedkv","mixedquantsparseflashmla"]},{"p":["inplacepartialrotarymul"]},{"p":["aclnntransposebatchmatmul_transposebatchmatmul_transposebatchmatmul","aclnntransposequantbatchmatmul_transposequantbatchmatmul_transposequantbatchmatmul"]},{"p":["aclnnmatmul_matmulv3common_matmulv3","aclnnmatmul_matmulcommon_matmulv2"]},{"p":["hcpost"]},{"p":["hcpre"],"i":[{"p":["hcpreinvrms"]},{"p":["aclnnmatmul_matmulv3common_matmulv3","aclnnmatmul_matmulcommon_matmulv2"]},{"p":["hcpresinkhorn"]}]},{"p":["rmsnorm"]},{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]},{"p":["moegatingtopk"]},{"p":["dispatchffncombine","moedistributedispatchv3"]},{"p":["hcpost"]}]},{"from":39,"to":39,"attn":"c4","mlp":"moe","engram":false,"steps":[{"p":["hcpre"],"i":[{"p":["hcpreinvrms"]},{"p":["aclnnmatmul_matmulv3common_matmulv3","aclnnmatmul_matmulcommon_matmulv2"]},{"p":["hcpresinkhorn"]}]},{"p":["rmsnorm"]},{"a":[[{"p":["compressor"],"i":[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]}]}],[{"a":[[{"p":["compressor"],"i":[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]}]}],[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["rmsnormdynamicquant","dynamicmxquant"]},{"a":[[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["triton_rms_kernel"]},{"p":["inplacepartialrotarymul"]}],[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["inplacepartialrotarymul"]}]]}],[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]}]]},{"p":["vllmquantlightningindexer","vllmascendquantlightningindexerv2","quantlightningindexer"]}],[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["rmsnorm"]},{"p":["inplacepartialrotarymul"]}]]},{"p":["sparseattnsharedkv","mixedquantsparseflashmla"]},{"p":["inplacepartialrotarymul"]},{"p":["aclnntransposebatchmatmul_transposebatchmatmul_transposebatchmatmul","aclnntransposequantbatchmatmul_transposequantbatchmatmul_transposequantbatchmatmul"]},{"p":["aclnnmatmul_matmulv3common_matmulv3","aclnnmatmul_matmulcommon_matmulv2"]},{"p":["hcpost"]},{"p":["hcpre"],"i":[{"p":["hcpreinvrms"]},{"p":["aclnnmatmul_matmulv3common_matmulv3","aclnnmatmul_matmulcommon_matmulv2"]},{"p":["hcpresinkhorn"]}]},{"p":["rmsnorm"]},{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]},{"p":["moegatingtopk"]},{"p":["dispatchffncombine","moedistributedispatchv3"]},{"p":["hcpost"]}]},{"from":40,"to":40,"attn":"c128","mlp":"moe","engram":false,"steps":[{"p":["hcpre"],"i":[{"p":["hcpreinvrms"]},{"p":["aclnnmatmul_matmulv3common_matmulv3","aclnnmatmul_matmulcommon_matmulv2"]},{"p":["hcpresinkhorn"]}]},{"p":["rmsnorm"]},{"a":[[{"p":["compressor"],"i":[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]}]}],[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["rmsnorm"]},{"p":["inplacepartialrotarymul"]}],[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["rmsnormdynamicquant","dynamicmxquant"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["triton_rms_kernel"]},{"p":["inplacepartialrotarymul"]}]]},{"p":["sparseattnsharedkv","mixedquantsparseflashmla"]},{"p":["inplacepartialrotarymul"]},{"p":["aclnntransposebatchmatmul_transposebatchmatmul_transposebatchmatmul","aclnntransposequantbatchmatmul_transposequantbatchmatmul_transposequantbatchmatmul"]},{"p":["aclnnmatmul_matmulv3common_matmulv3","aclnnmatmul_matmulcommon_matmulv2"]},{"p":["hcpost"]},{"p":["hcpre"],"i":[{"p":["hcpreinvrms"]},{"p":["aclnnmatmul_matmulv3common_matmulv3","aclnnmatmul_matmulcommon_matmulv2"]},{"p":["hcpresinkhorn"]}]},{"p":["rmsnorm"]},{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]},{"p":["moegatingtopk"]},{"p":["dispatchffncombine","moedistributedispatchv3"]},{"p":["hcpost"]}]},{"from":41,"to":41,"attn":"c4","mlp":"moe","engram":false,"steps":[{"p":["hcpre"],"i":[{"p":["hcpreinvrms"]},{"p":["aclnnmatmul_matmulv3common_matmulv3","aclnnmatmul_matmulcommon_matmulv2"]},{"p":["hcpresinkhorn"]}]},{"p":["rmsnorm"]},{"a":[[{"p":["compressor"],"i":[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]}]}],[{"a":[[{"p":["compressor"],"i":[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]}]}],[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["rmsnormdynamicquant","dynamicmxquant"]},{"a":[[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["triton_rms_kernel"]},{"p":["inplacepartialrotarymul"]}],[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["inplacepartialrotarymul"]}]]}],[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]}]]},{"p":["vllmquantlightningindexer","vllmascendquantlightningindexerv2","quantlightningindexer"]}],[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["rmsnorm"]},{"p":["inplacepartialrotarymul"]}]]},{"p":["sparseattnsharedkv","mixedquantsparseflashmla"]},{"p":["inplacepartialrotarymul"]},{"p":["aclnntransposebatchmatmul_transposebatchmatmul_transposebatchmatmul","aclnntransposequantbatchmatmul_transposequantbatchmatmul_transposequantbatchmatmul"]},{"p":["aclnnmatmul_matmulv3common_matmulv3","aclnnmatmul_matmulcommon_matmulv2"]},{"p":["hcpost"]},{"p":["hcpre"],"i":[{"p":["hcpreinvrms"]},{"p":["aclnnmatmul_matmulv3common_matmulv3","aclnnmatmul_matmulcommon_matmulv2"]},{"p":["hcpresinkhorn"]}]},{"p":["rmsnorm"]},{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]},{"p":["moegatingtopk"]},{"p":["dispatchffncombine","moedistributedispatchv3"]},{"p":["hcpost"]}]},{"from":42,"to":42,"attn":"c128","mlp":"moe","engram":false,"steps":[{"p":["hcpre"],"i":[{"p":["hcpreinvrms"]},{"p":["aclnnmatmul_matmulv3common_matmulv3","aclnnmatmul_matmulcommon_matmulv2"]},{"p":["hcpresinkhorn"]}]},{"p":["rmsnorm"]},{"a":[[{"p":["compressor"],"i":[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]}]}],[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["rmsnorm"]},{"p":["inplacepartialrotarymul"]}],[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["rmsnormdynamicquant","dynamicmxquant"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["triton_rms_kernel"]},{"p":["inplacepartialrotarymul"]}]]},{"p":["sparseattnsharedkv","mixedquantsparseflashmla"]},{"p":["inplacepartialrotarymul"]},{"p":["aclnntransposebatchmatmul_transposebatchmatmul_transposebatchmatmul","aclnntransposequantbatchmatmul_transposequantbatchmatmul_transposequantbatchmatmul"]},{"p":["aclnnmatmul_matmulv3common_matmulv3","aclnnmatmul_matmulcommon_matmulv2"]},{"p":["hcpost"]},{"p":["hcpre"],"i":[{"p":["hcpreinvrms"]},{"p":["aclnnmatmul_matmulv3common_matmulv3","aclnnmatmul_matmulcommon_matmulv2"]},{"p":["hcpresinkhorn"]}]},{"p":["rmsnorm"]},{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]},{"p":["moegatingtopk"]},{"p":["dispatchffncombine","moedistributedispatchv3"]},{"p":["hcpost"]}]},{"from":43,"to":43,"attn":"c4","mlp":"moe","engram":false,"steps":[{"p":["hcpre"],"i":[{"p":["hcpreinvrms"]},{"p":["aclnnmatmul_matmulv3common_matmulv3","aclnnmatmul_matmulcommon_matmulv2"]},{"p":["hcpresinkhorn"]}]},{"p":["rmsnorm"]},{"a":[[{"p":["compressor"],"i":[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]}]}],[{"a":[[{"p":["compressor"],"i":[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]}]}],[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["rmsnormdynamicquant","dynamicmxquant"]},{"a":[[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["triton_rms_kernel"]},{"p":["inplacepartialrotarymul"]}],[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["inplacepartialrotarymul"]}]]}],[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]}]]},{"p":["vllmquantlightningindexer","vllmascendquantlightningindexerv2","quantlightningindexer"]}],[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["rmsnorm"]},{"p":["inplacepartialrotarymul"]}]]},{"p":["sparseattnsharedkv","mixedquantsparseflashmla"]},{"p":["inplacepartialrotarymul"]},{"p":["aclnntransposebatchmatmul_transposebatchmatmul_transposebatchmatmul","aclnntransposequantbatchmatmul_transposequantbatchmatmul_transposequantbatchmatmul"]},{"p":["aclnnmatmul_matmulv3common_matmulv3","aclnnmatmul_matmulcommon_matmulv2"]},{"p":["hcpost"]},{"p":["hcpre"],"i":[{"p":["hcpreinvrms"]},{"p":["aclnnmatmul_matmulv3common_matmulv3","aclnnmatmul_matmulcommon_matmulv2"]},{"p":["hcpresinkhorn"]}]},{"p":["rmsnorm"]},{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]},{"p":["moegatingtopk"]},{"p":["dispatchffncombine","moedistributedispatchv3"]},{"p":["hcpost"]}]},{"from":44,"to":44,"attn":"c128","mlp":"moe","engram":false,"steps":[{"p":["hcpre"],"i":[{"p":["hcpreinvrms"]},{"p":["aclnnmatmul_matmulv3common_matmulv3","aclnnmatmul_matmulcommon_matmulv2"]},{"p":["hcpresinkhorn"]}]},{"p":["rmsnorm"]},{"a":[[{"p":["compressor"],"i":[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]}]}],[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["rmsnorm"]},{"p":["inplacepartialrotarymul"]}],[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["rmsnormdynamicquant","dynamicmxquant"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["triton_rms_kernel"]},{"p":["inplacepartialrotarymul"]}]]},{"p":["sparseattnsharedkv","mixedquantsparseflashmla"]},{"p":["inplacepartialrotarymul"]},{"p":["aclnntransposebatchmatmul_transposebatchmatmul_transposebatchmatmul","aclnntransposequantbatchmatmul_transposequantbatchmatmul_transposequantbatchmatmul"]},{"p":["aclnnmatmul_matmulv3common_matmulv3","aclnnmatmul_matmulcommon_matmulv2"]},{"p":["hcpost"]},{"p":["hcpre"],"i":[{"p":["hcpreinvrms"]},{"p":["aclnnmatmul_matmulv3common_matmulv3","aclnnmatmul_matmulcommon_matmulv2"]},{"p":["hcpresinkhorn"]}]},{"p":["rmsnorm"]},{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]},{"p":["moegatingtopk"]},{"p":["dispatchffncombine","moedistributedispatchv3"]},{"p":["hcpost"]}]},{"from":45,"to":45,"attn":"c4","mlp":"moe","engram":false,"steps":[{"p":["hcpre"],"i":[{"p":["hcpreinvrms"]},{"p":["aclnnmatmul_matmulv3common_matmulv3","aclnnmatmul_matmulcommon_matmulv2"]},{"p":["hcpresinkhorn"]}]},{"p":["rmsnorm"]},{"a":[[{"p":["compressor"],"i":[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]}]}],[{"a":[[{"p":["compressor"],"i":[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]}]}],[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["rmsnormdynamicquant","dynamicmxquant"]},{"a":[[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["triton_rms_kernel"]},{"p":["inplacepartialrotarymul"]}],[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["inplacepartialrotarymul"]}]]}],[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]}]]},{"p":["vllmquantlightningindexer","vllmascendquantlightningindexerv2","quantlightningindexer"]}],[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["rmsnorm"]},{"p":["inplacepartialrotarymul"]}]]},{"p":["sparseattnsharedkv","mixedquantsparseflashmla"]},{"p":["inplacepartialrotarymul"]},{"p":["aclnntransposebatchmatmul_transposebatchmatmul_transposebatchmatmul","aclnntransposequantbatchmatmul_transposequantbatchmatmul_transposequantbatchmatmul"]},{"p":["aclnnmatmul_matmulv3common_matmulv3","aclnnmatmul_matmulcommon_matmulv2"]},{"p":["hcpost"]},{"p":["hcpre"],"i":[{"p":["hcpreinvrms"]},{"p":["aclnnmatmul_matmulv3common_matmulv3","aclnnmatmul_matmulcommon_matmulv2"]},{"p":["hcpresinkhorn"]}]},{"p":["rmsnorm"]},{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]},{"p":["moegatingtopk"]},{"p":["dispatchffncombine","moedistributedispatchv3"]},{"p":["hcpost"]}]},{"from":46,"to":46,"attn":"c128","mlp":"moe","engram":false,"steps":[{"p":["hcpre"],"i":[{"p":["hcpreinvrms"]},{"p":["aclnnmatmul_matmulv3common_matmulv3","aclnnmatmul_matmulcommon_matmulv2"]},{"p":["hcpresinkhorn"]}]},{"p":["rmsnorm"]},{"a":[[{"p":["compressor"],"i":[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]}]}],[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["rmsnorm"]},{"p":["inplacepartialrotarymul"]}],[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["rmsnormdynamicquant","dynamicmxquant"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["triton_rms_kernel"]},{"p":["inplacepartialrotarymul"]}]]},{"p":["sparseattnsharedkv","mixedquantsparseflashmla"]},{"p":["inplacepartialrotarymul"]},{"p":["aclnntransposebatchmatmul_transposebatchmatmul_transposebatchmatmul","aclnntransposequantbatchmatmul_transposequantbatchmatmul_transposequantbatchmatmul"]},{"p":["aclnnmatmul_matmulv3common_matmulv3","aclnnmatmul_matmulcommon_matmulv2"]},{"p":["hcpost"]},{"p":["hcpre"],"i":[{"p":["hcpreinvrms"]},{"p":["aclnnmatmul_matmulv3common_matmulv3","aclnnmatmul_matmulcommon_matmulv2"]},{"p":["hcpresinkhorn"]}]},{"p":["rmsnorm"]},{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]},{"p":["moegatingtopk"]},{"p":["dispatchffncombine","moedistributedispatchv3"]},{"p":["hcpost"]}]},{"from":47,"to":47,"attn":"c4","mlp":"moe","engram":false,"steps":[{"p":["hcpre"],"i":[{"p":["hcpreinvrms"]},{"p":["aclnnmatmul_matmulv3common_matmulv3","aclnnmatmul_matmulcommon_matmulv2"]},{"p":["hcpresinkhorn"]}]},{"p":["rmsnorm"]},{"a":[[{"p":["compressor"],"i":[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]}]}],[{"a":[[{"p":["compressor"],"i":[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]}]}],[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["rmsnormdynamicquant","dynamicmxquant"]},{"a":[[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["triton_rms_kernel"]},{"p":["inplacepartialrotarymul"]}],[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["inplacepartialrotarymul"]}]]}],[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]}]]},{"p":["vllmquantlightningindexer","vllmascendquantlightningindexerv2","quantlightningindexer"]}],[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["rmsnorm"]},{"p":["inplacepartialrotarymul"]}]]},{"p":["sparseattnsharedkv","mixedquantsparseflashmla"]},{"p":["inplacepartialrotarymul"]},{"p":["aclnntransposebatchmatmul_transposebatchmatmul_transposebatchmatmul","aclnntransposequantbatchmatmul_transposequantbatchmatmul_transposequantbatchmatmul"]},{"p":["aclnnmatmul_matmulv3common_matmulv3","aclnnmatmul_matmulcommon_matmulv2"]},{"p":["hcpost"]},{"p":["hcpre"],"i":[{"p":["hcpreinvrms"]},{"p":["aclnnmatmul_matmulv3common_matmulv3","aclnnmatmul_matmulcommon_matmulv2"]},{"p":["hcpresinkhorn"]}]},{"p":["rmsnorm"]},{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]},{"p":["moegatingtopk"]},{"p":["dispatchffncombine","moedistributedispatchv3"]},{"p":["hcpost"]}]},{"from":48,"to":48,"attn":"c128","mlp":"moe","engram":false,"steps":[{"p":["hcpre"],"i":[{"p":["hcpreinvrms"]},{"p":["aclnnmatmul_matmulv3common_matmulv3","aclnnmatmul_matmulcommon_matmulv2"]},{"p":["hcpresinkhorn"]}]},{"p":["rmsnorm"]},{"a":[[{"p":["compressor"],"i":[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]}]}],[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["rmsnorm"]},{"p":["inplacepartialrotarymul"]}],[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["rmsnormdynamicquant","dynamicmxquant"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["triton_rms_kernel"]},{"p":["inplacepartialrotarymul"]}]]},{"p":["sparseattnsharedkv","mixedquantsparseflashmla"]},{"p":["inplacepartialrotarymul"]},{"p":["aclnntransposebatchmatmul_transposebatchmatmul_transposebatchmatmul","aclnntransposequantbatchmatmul_transposequantbatchmatmul_transposequantbatchmatmul"]},{"p":["aclnnmatmul_matmulv3common_matmulv3","aclnnmatmul_matmulcommon_matmulv2"]},{"p":["hcpost"]},{"p":["hcpre"],"i":[{"p":["hcpreinvrms"]},{"p":["aclnnmatmul_matmulv3common_matmulv3","aclnnmatmul_matmulcommon_matmulv2"]},{"p":["hcpresinkhorn"]}]},{"p":["rmsnorm"]},{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]},{"p":["moegatingtopk"]},{"p":["dispatchffncombine","moedistributedispatchv3"]},{"p":["hcpost"]}]},{"from":49,"to":49,"attn":"c4","mlp":"moe","engram":false,"steps":[{"p":["hcpre"],"i":[{"p":["hcpreinvrms"]},{"p":["aclnnmatmul_matmulv3common_matmulv3","aclnnmatmul_matmulcommon_matmulv2"]},{"p":["hcpresinkhorn"]}]},{"p":["rmsnorm"]},{"a":[[{"p":["compressor"],"i":[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]}]}],[{"a":[[{"p":["compressor"],"i":[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]}]}],[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["rmsnormdynamicquant","dynamicmxquant"]},{"a":[[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["triton_rms_kernel"]},{"p":["inplacepartialrotarymul"]}],[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["inplacepartialrotarymul"]}]]}],[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]}]]},{"p":["vllmquantlightningindexer","vllmascendquantlightningindexerv2","quantlightningindexer"]}],[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["rmsnorm"]},{"p":["inplacepartialrotarymul"]}]]},{"p":["sparseattnsharedkv","mixedquantsparseflashmla"]},{"p":["inplacepartialrotarymul"]},{"p":["aclnntransposebatchmatmul_transposebatchmatmul_transposebatchmatmul","aclnntransposequantbatchmatmul_transposequantbatchmatmul_transposequantbatchmatmul"]},{"p":["aclnnmatmul_matmulv3common_matmulv3","aclnnmatmul_matmulcommon_matmulv2"]},{"p":["hcpost"]},{"p":["hcpre"],"i":[{"p":["hcpreinvrms"]},{"p":["aclnnmatmul_matmulv3common_matmulv3","aclnnmatmul_matmulcommon_matmulv2"]},{"p":["hcpresinkhorn"]}]},{"p":["rmsnorm"]},{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]},{"p":["moegatingtopk"]},{"p":["dispatchffncombine","moedistributedispatchv3"]},{"p":["hcpost"]}]},{"from":50,"to":50,"attn":"c128","mlp":"moe","engram":false,"steps":[{"p":["hcpre"],"i":[{"p":["hcpreinvrms"]},{"p":["aclnnmatmul_matmulv3common_matmulv3","aclnnmatmul_matmulcommon_matmulv2"]},{"p":["hcpresinkhorn"]}]},{"p":["rmsnorm"]},{"a":[[{"p":["compressor"],"i":[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]}]}],[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["rmsnorm"]},{"p":["inplacepartialrotarymul"]}],[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["rmsnormdynamicquant","dynamicmxquant"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["triton_rms_kernel"]},{"p":["inplacepartialrotarymul"]}]]},{"p":["sparseattnsharedkv","mixedquantsparseflashmla"]},{"p":["inplacepartialrotarymul"]},{"p":["aclnntransposebatchmatmul_transposebatchmatmul_transposebatchmatmul","aclnntransposequantbatchmatmul_transposequantbatchmatmul_transposequantbatchmatmul"]},{"p":["aclnnmatmul_matmulv3common_matmulv3","aclnnmatmul_matmulcommon_matmulv2"]},{"p":["hcpost"]},{"p":["hcpre"],"i":[{"p":["hcpreinvrms"]},{"p":["aclnnmatmul_matmulv3common_matmulv3","aclnnmatmul_matmulcommon_matmulv2"]},{"p":["hcpresinkhorn"]}]},{"p":["rmsnorm"]},{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]},{"p":["moegatingtopk"]},{"p":["dispatchffncombine","moedistributedispatchv3"]},{"p":["hcpost"]}]},{"from":51,"to":51,"attn":"c4","mlp":"moe","engram":false,"steps":[{"p":["hcpre"],"i":[{"p":["hcpreinvrms"]},{"p":["aclnnmatmul_matmulv3common_matmulv3","aclnnmatmul_matmulcommon_matmulv2"]},{"p":["hcpresinkhorn"]}]},{"p":["rmsnorm"]},{"a":[[{"p":["compressor"],"i":[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]}]}],[{"a":[[{"p":["compressor"],"i":[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]}]}],[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["rmsnormdynamicquant","dynamicmxquant"]},{"a":[[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["triton_rms_kernel"]},{"p":["inplacepartialrotarymul"]}],[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["inplacepartialrotarymul"]}]]}],[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]}]]},{"p":["vllmquantlightningindexer","vllmascendquantlightningindexerv2","quantlightningindexer"]}],[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["rmsnorm"]},{"p":["inplacepartialrotarymul"]}]]},{"p":["sparseattnsharedkv","mixedquantsparseflashmla"]},{"p":["inplacepartialrotarymul"]},{"p":["aclnntransposebatchmatmul_transposebatchmatmul_transposebatchmatmul","aclnntransposequantbatchmatmul_transposequantbatchmatmul_transposequantbatchmatmul"]},{"p":["aclnnmatmul_matmulv3common_matmulv3","aclnnmatmul_matmulcommon_matmulv2"]},{"p":["hcpost"]},{"p":["hcpre"],"i":[{"p":["hcpreinvrms"]},{"p":["aclnnmatmul_matmulv3common_matmulv3","aclnnmatmul_matmulcommon_matmulv2"]},{"p":["hcpresinkhorn"]}]},{"p":["rmsnorm"]},{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]},{"p":["moegatingtopk"]},{"p":["dispatchffncombine","moedistributedispatchv3"]},{"p":["hcpost"]}]},{"from":52,"to":52,"attn":"c128","mlp":"moe","engram":false,"steps":[{"p":["hcpre"],"i":[{"p":["hcpreinvrms"]},{"p":["aclnnmatmul_matmulv3common_matmulv3","aclnnmatmul_matmulcommon_matmulv2"]},{"p":["hcpresinkhorn"]}]},{"p":["rmsnorm"]},{"a":[[{"p":["compressor"],"i":[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]}]}],[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["rmsnorm"]},{"p":["inplacepartialrotarymul"]}],[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["rmsnormdynamicquant","dynamicmxquant"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["triton_rms_kernel"]},{"p":["inplacepartialrotarymul"]}]]},{"p":["sparseattnsharedkv","mixedquantsparseflashmla"]},{"p":["inplacepartialrotarymul"]},{"p":["aclnntransposebatchmatmul_transposebatchmatmul_transposebatchmatmul","aclnntransposequantbatchmatmul_transposequantbatchmatmul_transposequantbatchmatmul"]},{"p":["aclnnmatmul_matmulv3common_matmulv3","aclnnmatmul_matmulcommon_matmulv2"]},{"p":["hcpost"]},{"p":["hcpre"],"i":[{"p":["hcpreinvrms"]},{"p":["aclnnmatmul_matmulv3common_matmulv3","aclnnmatmul_matmulcommon_matmulv2"]},{"p":["hcpresinkhorn"]}]},{"p":["rmsnorm"]},{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]},{"p":["moegatingtopk"]},{"p":["dispatchffncombine","moedistributedispatchv3"]},{"p":["hcpost"]}]},{"from":53,"to":53,"attn":"c4","mlp":"moe","engram":false,"steps":[{"p":["hcpre"],"i":[{"p":["hcpreinvrms"]},{"p":["aclnnmatmul_matmulv3common_matmulv3","aclnnmatmul_matmulcommon_matmulv2"]},{"p":["hcpresinkhorn"]}]},{"p":["rmsnorm"]},{"a":[[{"p":["compressor"],"i":[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]}]}],[{"a":[[{"p":["compressor"],"i":[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]}]}],[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["rmsnormdynamicquant","dynamicmxquant"]},{"a":[[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["triton_rms_kernel"]},{"p":["inplacepartialrotarymul"]}],[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["inplacepartialrotarymul"]}]]}],[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]}]]},{"p":["vllmquantlightningindexer","vllmascendquantlightningindexerv2","quantlightningindexer"]}],[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["rmsnorm"]},{"p":["inplacepartialrotarymul"]}]]},{"p":["sparseattnsharedkv","mixedquantsparseflashmla"]},{"p":["inplacepartialrotarymul"]},{"p":["aclnntransposebatchmatmul_transposebatchmatmul_transposebatchmatmul","aclnntransposequantbatchmatmul_transposequantbatchmatmul_transposequantbatchmatmul"]},{"p":["aclnnmatmul_matmulv3common_matmulv3","aclnnmatmul_matmulcommon_matmulv2"]},{"p":["hcpost"]},{"p":["hcpre"],"i":[{"p":["hcpreinvrms"]},{"p":["aclnnmatmul_matmulv3common_matmulv3","aclnnmatmul_matmulcommon_matmulv2"]},{"p":["hcpresinkhorn"]}]},{"p":["rmsnorm"]},{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]},{"p":["moegatingtopk"]},{"p":["dispatchffncombine","moedistributedispatchv3"]},{"p":["hcpost"]}]},{"from":54,"to":54,"attn":"c128","mlp":"moe","engram":false,"steps":[{"p":["hcpre"],"i":[{"p":["hcpreinvrms"]},{"p":["aclnnmatmul_matmulv3common_matmulv3","aclnnmatmul_matmulcommon_matmulv2"]},{"p":["hcpresinkhorn"]}]},{"p":["rmsnorm"]},{"a":[[{"p":["compressor"],"i":[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]}]}],[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["rmsnorm"]},{"p":["inplacepartialrotarymul"]}],[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["rmsnormdynamicquant","dynamicmxquant"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["triton_rms_kernel"]},{"p":["inplacepartialrotarymul"]}]]},{"p":["sparseattnsharedkv","mixedquantsparseflashmla"]},{"p":["inplacepartialrotarymul"]},{"p":["aclnntransposebatchmatmul_transposebatchmatmul_transposebatchmatmul","aclnntransposequantbatchmatmul_transposequantbatchmatmul_transposequantbatchmatmul"]},{"p":["aclnnmatmul_matmulv3common_matmulv3","aclnnmatmul_matmulcommon_matmulv2"]},{"p":["hcpost"]},{"p":["hcpre"],"i":[{"p":["hcpreinvrms"]},{"p":["aclnnmatmul_matmulv3common_matmulv3","aclnnmatmul_matmulcommon_matmulv2"]},{"p":["hcpresinkhorn"]}]},{"p":["rmsnorm"]},{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]},{"p":["moegatingtopk"]},{"p":["dispatchffncombine","moedistributedispatchv3"]},{"p":["hcpost"]}]},{"from":55,"to":55,"attn":"c4","mlp":"moe","engram":false,"steps":[{"p":["hcpre"],"i":[{"p":["hcpreinvrms"]},{"p":["aclnnmatmul_matmulv3common_matmulv3","aclnnmatmul_matmulcommon_matmulv2"]},{"p":["hcpresinkhorn"]}]},{"p":["rmsnorm"]},{"a":[[{"p":["compressor"],"i":[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]}]}],[{"a":[[{"p":["compressor"],"i":[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]}]}],[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["rmsnormdynamicquant","dynamicmxquant"]},{"a":[[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["triton_rms_kernel"]},{"p":["inplacepartialrotarymul"]}],[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["inplacepartialrotarymul"]}]]}],[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]}]]},{"p":["vllmquantlightningindexer","vllmascendquantlightningindexerv2","quantlightningindexer"]}],[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["rmsnorm"]},{"p":["inplacepartialrotarymul"]}]]},{"p":["sparseattnsharedkv","mixedquantsparseflashmla"]},{"p":["inplacepartialrotarymul"]},{"p":["aclnntransposebatchmatmul_transposebatchmatmul_transposebatchmatmul","aclnntransposequantbatchmatmul_transposequantbatchmatmul_transposequantbatchmatmul"]},{"p":["aclnnmatmul_matmulv3common_matmulv3","aclnnmatmul_matmulcommon_matmulv2"]},{"p":["hcpost"]},{"p":["hcpre"],"i":[{"p":["hcpreinvrms"]},{"p":["aclnnmatmul_matmulv3common_matmulv3","aclnnmatmul_matmulcommon_matmulv2"]},{"p":["hcpresinkhorn"]}]},{"p":["rmsnorm"]},{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]},{"p":["moegatingtopk"]},{"p":["dispatchffncombine","moedistributedispatchv3"]},{"p":["hcpost"]}]},{"from":56,"to":56,"attn":"c128","mlp":"moe","engram":false,"steps":[{"p":["hcpre"],"i":[{"p":["hcpreinvrms"]},{"p":["aclnnmatmul_matmulv3common_matmulv3","aclnnmatmul_matmulcommon_matmulv2"]},{"p":["hcpresinkhorn"]}]},{"p":["rmsnorm"]},{"a":[[{"p":["compressor"],"i":[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]}]}],[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["rmsnorm"]},{"p":["inplacepartialrotarymul"]}],[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["rmsnormdynamicquant","dynamicmxquant"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["triton_rms_kernel"]},{"p":["inplacepartialrotarymul"]}]]},{"p":["sparseattnsharedkv","mixedquantsparseflashmla"]},{"p":["inplacepartialrotarymul"]},{"p":["aclnntransposebatchmatmul_transposebatchmatmul_transposebatchmatmul","aclnntransposequantbatchmatmul_transposequantbatchmatmul_transposequantbatchmatmul"]},{"p":["aclnnmatmul_matmulv3common_matmulv3","aclnnmatmul_matmulcommon_matmulv2"]},{"p":["hcpost"]},{"p":["hcpre"],"i":[{"p":["hcpreinvrms"]},{"p":["aclnnmatmul_matmulv3common_matmulv3","aclnnmatmul_matmulcommon_matmulv2"]},{"p":["hcpresinkhorn"]}]},{"p":["rmsnorm"]},{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]},{"p":["moegatingtopk"]},{"p":["dispatchffncombine","moedistributedispatchv3"]},{"p":["hcpost"]}]},{"from":57,"to":57,"attn":"c4","mlp":"moe","engram":false,"steps":[{"p":["hcpre"],"i":[{"p":["hcpreinvrms"]},{"p":["aclnnmatmul_matmulv3common_matmulv3","aclnnmatmul_matmulcommon_matmulv2"]},{"p":["hcpresinkhorn"]}]},{"p":["rmsnorm"]},{"a":[[{"p":["compressor"],"i":[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]}]}],[{"a":[[{"p":["compressor"],"i":[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]}]}],[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["rmsnormdynamicquant","dynamicmxquant"]},{"a":[[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["triton_rms_kernel"]},{"p":["inplacepartialrotarymul"]}],[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["inplacepartialrotarymul"]}]]}],[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]}]]},{"p":["vllmquantlightningindexer","vllmascendquantlightningindexerv2","quantlightningindexer"]}],[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["rmsnorm"]},{"p":["inplacepartialrotarymul"]}]]},{"p":["sparseattnsharedkv","mixedquantsparseflashmla"]},{"p":["inplacepartialrotarymul"]},{"p":["aclnntransposebatchmatmul_transposebatchmatmul_transposebatchmatmul","aclnntransposequantbatchmatmul_transposequantbatchmatmul_transposequantbatchmatmul"]},{"p":["aclnnmatmul_matmulv3common_matmulv3","aclnnmatmul_matmulcommon_matmulv2"]},{"p":["hcpost"]},{"p":["hcpre"],"i":[{"p":["hcpreinvrms"]},{"p":["aclnnmatmul_matmulv3common_matmulv3","aclnnmatmul_matmulcommon_matmulv2"]},{"p":["hcpresinkhorn"]}]},{"p":["rmsnorm"]},{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]},{"p":["moegatingtopk"]},{"p":["dispatchffncombine","moedistributedispatchv3"]},{"p":["hcpost"]}]},{"from":58,"to":58,"attn":"c128","mlp":"moe","engram":false,"steps":[{"p":["hcpre"],"i":[{"p":["hcpreinvrms"]},{"p":["aclnnmatmul_matmulv3common_matmulv3","aclnnmatmul_matmulcommon_matmulv2"]},{"p":["hcpresinkhorn"]}]},{"p":["rmsnorm"]},{"a":[[{"p":["compressor"],"i":[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]}]}],[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["rmsnorm"]},{"p":["inplacepartialrotarymul"]}],[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["rmsnormdynamicquant","dynamicmxquant"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["triton_rms_kernel"]},{"p":["inplacepartialrotarymul"]}]]},{"p":["sparseattnsharedkv","mixedquantsparseflashmla"]},{"p":["inplacepartialrotarymul"]},{"p":["aclnntransposebatchmatmul_transposebatchmatmul_transposebatchmatmul","aclnntransposequantbatchmatmul_transposequantbatchmatmul_transposequantbatchmatmul"]},{"p":["aclnnmatmul_matmulv3common_matmulv3","aclnnmatmul_matmulcommon_matmulv2"]},{"p":["hcpost"]},{"p":["hcpre"],"i":[{"p":["hcpreinvrms"]},{"p":["aclnnmatmul_matmulv3common_matmulv3","aclnnmatmul_matmulcommon_matmulv2"]},{"p":["hcpresinkhorn"]}]},{"p":["rmsnorm"]},{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]},{"p":["moegatingtopk"]},{"p":["dispatchffncombine","moedistributedispatchv3"]},{"p":["hcpost"]}]},{"from":59,"to":59,"attn":"c4","mlp":"moe","engram":false,"steps":[{"p":["hcpre"],"i":[{"p":["hcpreinvrms"]},{"p":["aclnnmatmul_matmulv3common_matmulv3","aclnnmatmul_matmulcommon_matmulv2"]},{"p":["hcpresinkhorn"]}]},{"p":["rmsnorm"]},{"a":[[{"p":["compressor"],"i":[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]}]}],[{"a":[[{"p":["compressor"],"i":[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]}]}],[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["rmsnormdynamicquant","dynamicmxquant"]},{"a":[[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["triton_rms_kernel"]},{"p":["inplacepartialrotarymul"]}],[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["inplacepartialrotarymul"]}]]}],[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]}]]},{"p":["vllmquantlightningindexer","vllmascendquantlightningindexerv2","quantlightningindexer"]}],[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["rmsnorm"]},{"p":["inplacepartialrotarymul"]}]]},{"p":["sparseattnsharedkv","mixedquantsparseflashmla"]},{"p":["inplacepartialrotarymul"]},{"p":["aclnntransposebatchmatmul_transposebatchmatmul_transposebatchmatmul","aclnntransposequantbatchmatmul_transposequantbatchmatmul_transposequantbatchmatmul"]},{"p":["aclnnmatmul_matmulv3common_matmulv3","aclnnmatmul_matmulcommon_matmulv2"]},{"p":["hcpost"]},{"p":["hcpre"],"i":[{"p":["hcpreinvrms"]},{"p":["aclnnmatmul_matmulv3common_matmulv3","aclnnmatmul_matmulcommon_matmulv2"]},{"p":["hcpresinkhorn"]}]},{"p":["rmsnorm"]},{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]},{"p":["moegatingtopk"]},{"p":["dispatchffncombine","moedistributedispatchv3"]},{"p":["hcpost"]}]},{"from":60,"to":60,"attn":"c128","mlp":"moe","engram":false,"steps":[{"p":["hcpre"],"i":[{"p":["hcpreinvrms"]},{"p":["aclnnmatmul_matmulv3common_matmulv3","aclnnmatmul_matmulcommon_matmulv2"]},{"p":["hcpresinkhorn"]}]},{"p":["rmsnorm"]},{"a":[[{"p":["compressor"],"i":[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]}]}],[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["rmsnorm"]},{"p":["inplacepartialrotarymul"]}],[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["rmsnormdynamicquant","dynamicmxquant"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["triton_rms_kernel"]},{"p":["inplacepartialrotarymul"]}]]},{"p":["sparseattnsharedkv","mixedquantsparseflashmla"]},{"p":["inplacepartialrotarymul"]},{"p":["aclnntransposebatchmatmul_transposebatchmatmul_transposebatchmatmul","aclnntransposequantbatchmatmul_transposequantbatchmatmul_transposequantbatchmatmul"]},{"p":["aclnnmatmul_matmulv3common_matmulv3","aclnnmatmul_matmulcommon_matmulv2"]},{"p":["hcpost"]},{"p":["hcpre"],"i":[{"p":["hcpreinvrms"]},{"p":["aclnnmatmul_matmulv3common_matmulv3","aclnnmatmul_matmulcommon_matmulv2"]},{"p":["hcpresinkhorn"]}]},{"p":["rmsnorm"]},{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]},{"p":["moegatingtopk"]},{"p":["dispatchffncombine","moedistributedispatchv3"]},{"p":["hcpost"]}]},{"from":61,"to":61,"attn":"c4","mlp":"moe","engram":false,"steps":[{"p":["hcpre"],"i":[{"p":["hcpreinvrms"]},{"p":["aclnnmatmul_matmulv3common_matmulv3","aclnnmatmul_matmulcommon_matmulv2"]},{"p":["hcpresinkhorn"]}]},{"p":["rmsnorm"]},{"a":[[{"p":["compressor"],"i":[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]}]}],[{"a":[[{"p":["compressor"],"i":[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]}]}],[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["rmsnormdynamicquant","dynamicmxquant"]},{"a":[[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["triton_rms_kernel"]},{"p":["inplacepartialrotarymul"]}],[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["inplacepartialrotarymul"]}]]}],[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]}]]},{"p":["vllmquantlightningindexer","vllmascendquantlightningindexerv2","quantlightningindexer"]}],[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["rmsnorm"]},{"p":["inplacepartialrotarymul"]}]]},{"p":["sparseattnsharedkv","mixedquantsparseflashmla"]},{"p":["inplacepartialrotarymul"]},{"p":["aclnntransposebatchmatmul_transposebatchmatmul_transposebatchmatmul","aclnntransposequantbatchmatmul_transposequantbatchmatmul_transposequantbatchmatmul"]},{"p":["aclnnmatmul_matmulv3common_matmulv3","aclnnmatmul_matmulcommon_matmulv2"]},{"p":["hcpost"]},{"p":["hcpre"],"i":[{"p":["hcpreinvrms"]},{"p":["aclnnmatmul_matmulv3common_matmulv3","aclnnmatmul_matmulcommon_matmulv2"]},{"p":["hcpresinkhorn"]}]},{"p":["rmsnorm"]},{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]},{"p":["moegatingtopk"]},{"p":["dispatchffncombine","moedistributedispatchv3"]},{"p":["hcpost"]}]}]},{"id":"glm5","modelId":"GLM5.2","chain":"glm","layers":78,"segments":[{"from":1,"to":3,"attn":"dsa","mlp":"ffn","engram":false,"steps":[{"p":["rmsnorm","addrmsnormbias"]},{"a":[[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3","aclnnmm_matmulv3common_matmulv3"]},{"p":["aclnnlayernormwithimplmode_layernormv3withimplmode_layernormv3","aclnnlayernormwithimplmode_layernormv4_layernormv4"]},{"p":["_triton_rope_siso"]},{"p":["aclnnascendquantv3_ascendquantv2aicore_ascendquantv2","aclnndynamicquantv2_dynamicquant_dynamicquant","aclnndynamicquantv2_dynamicquantv2_dynamicquantv2","dynamicmxquant"]}],[{"p":["mlaprologv3"],"i":[{"p":["aclnnascendquantv3_ascendquantv2aicore_ascendquantv2","aclnndynamicquantv2_dynamicquant_dynamicquant","aclnndynamicquantv2_dynamicquantv2_dynamicquantv2","dynamicmxquant"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"a":[[{"p":["rmsnorm"]},{"p":["dynamicblockquant"]},{"p":["aclnncat_concatd_concatd"]},{"p":["aclnnscatterndupdate_scatterndupdateaicore_scatterndupdate","reshapeandcachendkernel","scatterpacache"]}],[{"p":["rmsnorm"]},{"p":["aclnnascendquantv3_ascendquantv2aicore_ascendquantv2","aclnndynamicquantv2_dynamicquant_dynamicquant","aclnndynamicquantv2_dynamicquantv2_dynamicquantv2","dynamicmxquant"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"a":[[{"p":["interleaverope","aclnnrotarypositionembedding_rotarypositionembedding_rotarypositionembedding"]}],[{"p":["batch_matmul_transpose","aclnnbatchmatmul_batchmatmulnd_batchmatmulv2","aclnntransposebatchmatmul_transposebatchmatmul_transposebatchmatmul"]}]]}]]}]},{"a":[[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["_triton_rope_siso"]},{"p":["aclnnascendquantv3_ascendquantv2aicore_ascendquantv2","aclnndynamicquantv2_dynamicquant_dynamicquant","aclnndynamicquantv2_dynamicquantv2_dynamicquantv2","dynamicmxquant"]}],[{"p":["aclnncontiguous_transposeaicore_transpose"]}]]}],[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3","aclnnmm_matmulv3common_matmulv3"]}]]},{"p":["lightningindexer","quantlightningindexer"]},{"p":["sparseflashattention","kvquantsparseflashattention"]},{"p":["batch_matmul_transpose","aclnnbatchmatmul_batchmatmulnd_batchmatmulv2","aclnntransposebatchmatmul_transposebatchmatmul_transposebatchmatmul"]},{"p":["aclnnascendquantv3_ascendquantv2aicore_ascendquantv2","aclnndynamicquantv2_dynamicquant_dynamicquant","aclnndynamicquantv2_dynamicquantv2_dynamicquantv2","dynamicmxquant"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["addrmsnormbias"]},{"p":["aclnnascendquantv3_ascendquantv2aicore_ascendquantv2","aclnndynamicquantv2_dynamicquant_dynamicquant","aclnndynamicquantv2_dynamicquantv2_dynamicquantv2","dynamicmxquant"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["swiglu"]},{"p":["aclnnascendquantv3_ascendquantv2aicore_ascendquantv2","aclnndynamicquantv2_dynamicquant_dynamicquant","aclnndynamicquantv2_dynamicquantv2_dynamicquantv2","dynamicmxquant"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]}]},{"from":4,"to":6,"attn":"sfa","mlp":"moe","engram":false,"steps":[{"p":["rmsnorm","addrmsnormbias"]},{"p":["mlaprologv3"],"i":[{"p":["aclnnascendquantv3_ascendquantv2aicore_ascendquantv2","aclnndynamicquantv2_dynamicquant_dynamicquant","aclnndynamicquantv2_dynamicquantv2_dynamicquantv2","dynamicmxquant"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"a":[[{"p":["rmsnorm"]},{"p":["dynamicblockquant"]},{"p":["aclnncat_concatd_concatd"]},{"p":["aclnnscatterndupdate_scatterndupdateaicore_scatterndupdate","reshapeandcachendkernel","scatterpacache"]}],[{"p":["rmsnorm"]},{"p":["aclnnascendquantv3_ascendquantv2aicore_ascendquantv2","aclnndynamicquantv2_dynamicquant_dynamicquant","aclnndynamicquantv2_dynamicquantv2_dynamicquantv2","dynamicmxquant"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"a":[[{"p":["interleaverope","aclnnrotarypositionembedding_rotarypositionembedding_rotarypositionembedding"]}],[{"p":["batch_matmul_transpose","aclnnbatchmatmul_batchmatmulnd_batchmatmulv2","aclnntransposebatchmatmul_transposebatchmatmul_transposebatchmatmul"]}]]}]]}]},{"p":["aclnncontiguous_transposeaicore_transpose"]},{"p":["sparseflashattention","kvquantsparseflashattention"]},{"p":["batch_matmul_transpose","aclnnbatchmatmul_batchmatmulnd_batchmatmulv2","aclnntransposebatchmatmul_transposebatchmatmul_transposebatchmatmul"]},{"p":["aclnnascendquantv3_ascendquantv2aicore_ascendquantv2","aclnndynamicquantv2_dynamicquant_dynamicquant","aclnndynamicquantv2_dynamicquantv2_dynamicquantv2","dynamicmxquant"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["addrmsnormbias"]},{"a":[[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmm_matmulv3common_matmulv3","aclnnmatmul_matmulv3common_matmulv3"]},{"p":["moegatingtopk","aclnnmoegatingtopk_moegatingtopk_moegatingtopk"]},{"p":["dispatchffncombine"],"i":[{"p":["moedistributedispatchv3","moedistributedispatchv2","moedistributedispatchv2mc2aicpukernel"],"i":[{"p":["aclnnmoetokenpermute_moeinitroutingv2_moeinitroutingv2"]},{"p":["aclnnmoeinitroutingv3_moeinitroutingv3_moeinitroutingv3"]}]},{"p":["aclnngroupedmatmulswigluquantweightnzv2_groupedmatmulswigluquantv2_groupedmatmulswigluquantv2","aclnngroupedmatmulswigluquantweightnz_groupedmatmulswigluquant_groupedmatmulswigluquant"]},{"p":["aclnngroupedmatmulweightnz_groupedmatmul_groupedmatmul"]},{"p":["moedistributecombinev3","moedistributecombinev2","moedistributecombinev2mc2aicpukernel"],"i":[{"p":["aclnnmoetokenunpermute_moefinalizeroutingv2_moefinalizeroutingv2","moetokenunpermute"]}]}]}],[{"p":["aclnnascendquantv3_ascendquantv2aicore_ascendquantv2","aclnndynamicquantv2_dynamicquant_dynamicquant","aclnndynamicquantv2_dynamicquantv2_dynamicquantv2","dynamicmxquant"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["swiglu","swiglugroupquant"]},{"p":["aclnnascendquantv3_ascendquantv2aicore_ascendquantv2","aclnndynamicquantv2_dynamicquant_dynamicquant","aclnndynamicquantv2_dynamicquantv2_dynamicquantv2","dynamicmxquant"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]}]]},{"p":["aclnnadd_addaicore_add","aclnnforeachaddlistv2_foreachaddlistv2_foreachaddlist"]}]},{"from":7,"to":7,"attn":"dsa","mlp":"moe","engram":false,"steps":[{"p":["rmsnorm","addrmsnormbias"]},{"a":[[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3","aclnnmm_matmulv3common_matmulv3"]},{"p":["aclnnlayernormwithimplmode_layernormv3withimplmode_layernormv3","aclnnlayernormwithimplmode_layernormv4_layernormv4"]},{"p":["_triton_rope_siso"]},{"p":["aclnnascendquantv3_ascendquantv2aicore_ascendquantv2","aclnndynamicquantv2_dynamicquant_dynamicquant","aclnndynamicquantv2_dynamicquantv2_dynamicquantv2","dynamicmxquant"]}],[{"p":["mlaprologv3"],"i":[{"p":["aclnnascendquantv3_ascendquantv2aicore_ascendquantv2","aclnndynamicquantv2_dynamicquant_dynamicquant","aclnndynamicquantv2_dynamicquantv2_dynamicquantv2","dynamicmxquant"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"a":[[{"p":["rmsnorm"]},{"p":["dynamicblockquant"]},{"p":["aclnncat_concatd_concatd"]},{"p":["aclnnscatterndupdate_scatterndupdateaicore_scatterndupdate","reshapeandcachendkernel","scatterpacache"]}],[{"p":["rmsnorm"]},{"p":["aclnnascendquantv3_ascendquantv2aicore_ascendquantv2","aclnndynamicquantv2_dynamicquant_dynamicquant","aclnndynamicquantv2_dynamicquantv2_dynamicquantv2","dynamicmxquant"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"a":[[{"p":["interleaverope","aclnnrotarypositionembedding_rotarypositionembedding_rotarypositionembedding"]}],[{"p":["batch_matmul_transpose","aclnnbatchmatmul_batchmatmulnd_batchmatmulv2","aclnntransposebatchmatmul_transposebatchmatmul_transposebatchmatmul"]}]]}]]}]},{"a":[[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["_triton_rope_siso"]},{"p":["aclnnascendquantv3_ascendquantv2aicore_ascendquantv2","aclnndynamicquantv2_dynamicquant_dynamicquant","aclnndynamicquantv2_dynamicquantv2_dynamicquantv2","dynamicmxquant"]}],[{"p":["aclnncontiguous_transposeaicore_transpose"]}]]}],[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3","aclnnmm_matmulv3common_matmulv3"]}]]},{"p":["lightningindexer","quantlightningindexer"]},{"p":["sparseflashattention","kvquantsparseflashattention"]},{"p":["batch_matmul_transpose","aclnnbatchmatmul_batchmatmulnd_batchmatmulv2","aclnntransposebatchmatmul_transposebatchmatmul_transposebatchmatmul"]},{"p":["aclnnascendquantv3_ascendquantv2aicore_ascendquantv2","aclnndynamicquantv2_dynamicquant_dynamicquant","aclnndynamicquantv2_dynamicquantv2_dynamicquantv2","dynamicmxquant"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["addrmsnormbias"]},{"a":[[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmm_matmulv3common_matmulv3","aclnnmatmul_matmulv3common_matmulv3"]},{"p":["moegatingtopk","aclnnmoegatingtopk_moegatingtopk_moegatingtopk"]},{"p":["dispatchffncombine"],"i":[{"p":["moedistributedispatchv3","moedistributedispatchv2","moedistributedispatchv2mc2aicpukernel"],"i":[{"p":["aclnnmoetokenpermute_moeinitroutingv2_moeinitroutingv2"]},{"p":["aclnnmoeinitroutingv3_moeinitroutingv3_moeinitroutingv3"]}]},{"p":["aclnngroupedmatmulswigluquantweightnzv2_groupedmatmulswigluquantv2_groupedmatmulswigluquantv2","aclnngroupedmatmulswigluquantweightnz_groupedmatmulswigluquant_groupedmatmulswigluquant"]},{"p":["aclnngroupedmatmulweightnz_groupedmatmul_groupedmatmul"]},{"p":["moedistributecombinev3","moedistributecombinev2","moedistributecombinev2mc2aicpukernel"],"i":[{"p":["aclnnmoetokenunpermute_moefinalizeroutingv2_moefinalizeroutingv2","moetokenunpermute"]}]}]}],[{"p":["aclnnascendquantv3_ascendquantv2aicore_ascendquantv2","aclnndynamicquantv2_dynamicquant_dynamicquant","aclnndynamicquantv2_dynamicquantv2_dynamicquantv2","dynamicmxquant"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["swiglu","swiglugroupquant"]},{"p":["aclnnascendquantv3_ascendquantv2aicore_ascendquantv2","aclnndynamicquantv2_dynamicquant_dynamicquant","aclnndynamicquantv2_dynamicquantv2_dynamicquantv2","dynamicmxquant"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]}]]},{"p":["aclnnadd_addaicore_add","aclnnforeachaddlistv2_foreachaddlistv2_foreachaddlist"]}]},{"from":8,"to":10,"attn":"sfa","mlp":"moe","engram":false,"steps":[{"p":["rmsnorm","addrmsnormbias"]},{"p":["mlaprologv3"],"i":[{"p":["aclnnascendquantv3_ascendquantv2aicore_ascendquantv2","aclnndynamicquantv2_dynamicquant_dynamicquant","aclnndynamicquantv2_dynamicquantv2_dynamicquantv2","dynamicmxquant"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"a":[[{"p":["rmsnorm"]},{"p":["dynamicblockquant"]},{"p":["aclnncat_concatd_concatd"]},{"p":["aclnnscatterndupdate_scatterndupdateaicore_scatterndupdate","reshapeandcachendkernel","scatterpacache"]}],[{"p":["rmsnorm"]},{"p":["aclnnascendquantv3_ascendquantv2aicore_ascendquantv2","aclnndynamicquantv2_dynamicquant_dynamicquant","aclnndynamicquantv2_dynamicquantv2_dynamicquantv2","dynamicmxquant"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"a":[[{"p":["interleaverope","aclnnrotarypositionembedding_rotarypositionembedding_rotarypositionembedding"]}],[{"p":["batch_matmul_transpose","aclnnbatchmatmul_batchmatmulnd_batchmatmulv2","aclnntransposebatchmatmul_transposebatchmatmul_transposebatchmatmul"]}]]}]]}]},{"p":["aclnncontiguous_transposeaicore_transpose"]},{"p":["sparseflashattention","kvquantsparseflashattention"]},{"p":["batch_matmul_transpose","aclnnbatchmatmul_batchmatmulnd_batchmatmulv2","aclnntransposebatchmatmul_transposebatchmatmul_transposebatchmatmul"]},{"p":["aclnnascendquantv3_ascendquantv2aicore_ascendquantv2","aclnndynamicquantv2_dynamicquant_dynamicquant","aclnndynamicquantv2_dynamicquantv2_dynamicquantv2","dynamicmxquant"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["addrmsnormbias"]},{"a":[[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmm_matmulv3common_matmulv3","aclnnmatmul_matmulv3common_matmulv3"]},{"p":["moegatingtopk","aclnnmoegatingtopk_moegatingtopk_moegatingtopk"]},{"p":["dispatchffncombine"],"i":[{"p":["moedistributedispatchv3","moedistributedispatchv2","moedistributedispatchv2mc2aicpukernel"],"i":[{"p":["aclnnmoetokenpermute_moeinitroutingv2_moeinitroutingv2"]},{"p":["aclnnmoeinitroutingv3_moeinitroutingv3_moeinitroutingv3"]}]},{"p":["aclnngroupedmatmulswigluquantweightnzv2_groupedmatmulswigluquantv2_groupedmatmulswigluquantv2","aclnngroupedmatmulswigluquantweightnz_groupedmatmulswigluquant_groupedmatmulswigluquant"]},{"p":["aclnngroupedmatmulweightnz_groupedmatmul_groupedmatmul"]},{"p":["moedistributecombinev3","moedistributecombinev2","moedistributecombinev2mc2aicpukernel"],"i":[{"p":["aclnnmoetokenunpermute_moefinalizeroutingv2_moefinalizeroutingv2","moetokenunpermute"]}]}]}],[{"p":["aclnnascendquantv3_ascendquantv2aicore_ascendquantv2","aclnndynamicquantv2_dynamicquant_dynamicquant","aclnndynamicquantv2_dynamicquantv2_dynamicquantv2","dynamicmxquant"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["swiglu","swiglugroupquant"]},{"p":["aclnnascendquantv3_ascendquantv2aicore_ascendquantv2","aclnndynamicquantv2_dynamicquant_dynamicquant","aclnndynamicquantv2_dynamicquantv2_dynamicquantv2","dynamicmxquant"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]}]]},{"p":["aclnnadd_addaicore_add","aclnnforeachaddlistv2_foreachaddlistv2_foreachaddlist"]}]},{"from":11,"to":11,"attn":"dsa","mlp":"moe","engram":false,"steps":[{"p":["rmsnorm","addrmsnormbias"]},{"a":[[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3","aclnnmm_matmulv3common_matmulv3"]},{"p":["aclnnlayernormwithimplmode_layernormv3withimplmode_layernormv3","aclnnlayernormwithimplmode_layernormv4_layernormv4"]},{"p":["_triton_rope_siso"]},{"p":["aclnnascendquantv3_ascendquantv2aicore_ascendquantv2","aclnndynamicquantv2_dynamicquant_dynamicquant","aclnndynamicquantv2_dynamicquantv2_dynamicquantv2","dynamicmxquant"]}],[{"p":["mlaprologv3"],"i":[{"p":["aclnnascendquantv3_ascendquantv2aicore_ascendquantv2","aclnndynamicquantv2_dynamicquant_dynamicquant","aclnndynamicquantv2_dynamicquantv2_dynamicquantv2","dynamicmxquant"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"a":[[{"p":["rmsnorm"]},{"p":["dynamicblockquant"]},{"p":["aclnncat_concatd_concatd"]},{"p":["aclnnscatterndupdate_scatterndupdateaicore_scatterndupdate","reshapeandcachendkernel","scatterpacache"]}],[{"p":["rmsnorm"]},{"p":["aclnnascendquantv3_ascendquantv2aicore_ascendquantv2","aclnndynamicquantv2_dynamicquant_dynamicquant","aclnndynamicquantv2_dynamicquantv2_dynamicquantv2","dynamicmxquant"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"a":[[{"p":["interleaverope","aclnnrotarypositionembedding_rotarypositionembedding_rotarypositionembedding"]}],[{"p":["batch_matmul_transpose","aclnnbatchmatmul_batchmatmulnd_batchmatmulv2","aclnntransposebatchmatmul_transposebatchmatmul_transposebatchmatmul"]}]]}]]}]},{"a":[[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["_triton_rope_siso"]},{"p":["aclnnascendquantv3_ascendquantv2aicore_ascendquantv2","aclnndynamicquantv2_dynamicquant_dynamicquant","aclnndynamicquantv2_dynamicquantv2_dynamicquantv2","dynamicmxquant"]}],[{"p":["aclnncontiguous_transposeaicore_transpose"]}]]}],[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3","aclnnmm_matmulv3common_matmulv3"]}]]},{"p":["lightningindexer","quantlightningindexer"]},{"p":["sparseflashattention","kvquantsparseflashattention"]},{"p":["batch_matmul_transpose","aclnnbatchmatmul_batchmatmulnd_batchmatmulv2","aclnntransposebatchmatmul_transposebatchmatmul_transposebatchmatmul"]},{"p":["aclnnascendquantv3_ascendquantv2aicore_ascendquantv2","aclnndynamicquantv2_dynamicquant_dynamicquant","aclnndynamicquantv2_dynamicquantv2_dynamicquantv2","dynamicmxquant"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["addrmsnormbias"]},{"a":[[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmm_matmulv3common_matmulv3","aclnnmatmul_matmulv3common_matmulv3"]},{"p":["moegatingtopk","aclnnmoegatingtopk_moegatingtopk_moegatingtopk"]},{"p":["dispatchffncombine"],"i":[{"p":["moedistributedispatchv3","moedistributedispatchv2","moedistributedispatchv2mc2aicpukernel"],"i":[{"p":["aclnnmoetokenpermute_moeinitroutingv2_moeinitroutingv2"]},{"p":["aclnnmoeinitroutingv3_moeinitroutingv3_moeinitroutingv3"]}]},{"p":["aclnngroupedmatmulswigluquantweightnzv2_groupedmatmulswigluquantv2_groupedmatmulswigluquantv2","aclnngroupedmatmulswigluquantweightnz_groupedmatmulswigluquant_groupedmatmulswigluquant"]},{"p":["aclnngroupedmatmulweightnz_groupedmatmul_groupedmatmul"]},{"p":["moedistributecombinev3","moedistributecombinev2","moedistributecombinev2mc2aicpukernel"],"i":[{"p":["aclnnmoetokenunpermute_moefinalizeroutingv2_moefinalizeroutingv2","moetokenunpermute"]}]}]}],[{"p":["aclnnascendquantv3_ascendquantv2aicore_ascendquantv2","aclnndynamicquantv2_dynamicquant_dynamicquant","aclnndynamicquantv2_dynamicquantv2_dynamicquantv2","dynamicmxquant"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["swiglu","swiglugroupquant"]},{"p":["aclnnascendquantv3_ascendquantv2aicore_ascendquantv2","aclnndynamicquantv2_dynamicquant_dynamicquant","aclnndynamicquantv2_dynamicquantv2_dynamicquantv2","dynamicmxquant"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]}]]},{"p":["aclnnadd_addaicore_add","aclnnforeachaddlistv2_foreachaddlistv2_foreachaddlist"]}]},{"from":12,"to":14,"attn":"sfa","mlp":"moe","engram":false,"steps":[{"p":["rmsnorm","addrmsnormbias"]},{"p":["mlaprologv3"],"i":[{"p":["aclnnascendquantv3_ascendquantv2aicore_ascendquantv2","aclnndynamicquantv2_dynamicquant_dynamicquant","aclnndynamicquantv2_dynamicquantv2_dynamicquantv2","dynamicmxquant"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"a":[[{"p":["rmsnorm"]},{"p":["dynamicblockquant"]},{"p":["aclnncat_concatd_concatd"]},{"p":["aclnnscatterndupdate_scatterndupdateaicore_scatterndupdate","reshapeandcachendkernel","scatterpacache"]}],[{"p":["rmsnorm"]},{"p":["aclnnascendquantv3_ascendquantv2aicore_ascendquantv2","aclnndynamicquantv2_dynamicquant_dynamicquant","aclnndynamicquantv2_dynamicquantv2_dynamicquantv2","dynamicmxquant"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"a":[[{"p":["interleaverope","aclnnrotarypositionembedding_rotarypositionembedding_rotarypositionembedding"]}],[{"p":["batch_matmul_transpose","aclnnbatchmatmul_batchmatmulnd_batchmatmulv2","aclnntransposebatchmatmul_transposebatchmatmul_transposebatchmatmul"]}]]}]]}]},{"p":["aclnncontiguous_transposeaicore_transpose"]},{"p":["sparseflashattention","kvquantsparseflashattention"]},{"p":["batch_matmul_transpose","aclnnbatchmatmul_batchmatmulnd_batchmatmulv2","aclnntransposebatchmatmul_transposebatchmatmul_transposebatchmatmul"]},{"p":["aclnnascendquantv3_ascendquantv2aicore_ascendquantv2","aclnndynamicquantv2_dynamicquant_dynamicquant","aclnndynamicquantv2_dynamicquantv2_dynamicquantv2","dynamicmxquant"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["addrmsnormbias"]},{"a":[[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmm_matmulv3common_matmulv3","aclnnmatmul_matmulv3common_matmulv3"]},{"p":["moegatingtopk","aclnnmoegatingtopk_moegatingtopk_moegatingtopk"]},{"p":["dispatchffncombine"],"i":[{"p":["moedistributedispatchv3","moedistributedispatchv2","moedistributedispatchv2mc2aicpukernel"],"i":[{"p":["aclnnmoetokenpermute_moeinitroutingv2_moeinitroutingv2"]},{"p":["aclnnmoeinitroutingv3_moeinitroutingv3_moeinitroutingv3"]}]},{"p":["aclnngroupedmatmulswigluquantweightnzv2_groupedmatmulswigluquantv2_groupedmatmulswigluquantv2","aclnngroupedmatmulswigluquantweightnz_groupedmatmulswigluquant_groupedmatmulswigluquant"]},{"p":["aclnngroupedmatmulweightnz_groupedmatmul_groupedmatmul"]},{"p":["moedistributecombinev3","moedistributecombinev2","moedistributecombinev2mc2aicpukernel"],"i":[{"p":["aclnnmoetokenunpermute_moefinalizeroutingv2_moefinalizeroutingv2","moetokenunpermute"]}]}]}],[{"p":["aclnnascendquantv3_ascendquantv2aicore_ascendquantv2","aclnndynamicquantv2_dynamicquant_dynamicquant","aclnndynamicquantv2_dynamicquantv2_dynamicquantv2","dynamicmxquant"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["swiglu","swiglugroupquant"]},{"p":["aclnnascendquantv3_ascendquantv2aicore_ascendquantv2","aclnndynamicquantv2_dynamicquant_dynamicquant","aclnndynamicquantv2_dynamicquantv2_dynamicquantv2","dynamicmxquant"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]}]]},{"p":["aclnnadd_addaicore_add","aclnnforeachaddlistv2_foreachaddlistv2_foreachaddlist"]}]},{"from":15,"to":15,"attn":"dsa","mlp":"moe","engram":false,"steps":[{"p":["rmsnorm","addrmsnormbias"]},{"a":[[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3","aclnnmm_matmulv3common_matmulv3"]},{"p":["aclnnlayernormwithimplmode_layernormv3withimplmode_layernormv3","aclnnlayernormwithimplmode_layernormv4_layernormv4"]},{"p":["_triton_rope_siso"]},{"p":["aclnnascendquantv3_ascendquantv2aicore_ascendquantv2","aclnndynamicquantv2_dynamicquant_dynamicquant","aclnndynamicquantv2_dynamicquantv2_dynamicquantv2","dynamicmxquant"]}],[{"p":["mlaprologv3"],"i":[{"p":["aclnnascendquantv3_ascendquantv2aicore_ascendquantv2","aclnndynamicquantv2_dynamicquant_dynamicquant","aclnndynamicquantv2_dynamicquantv2_dynamicquantv2","dynamicmxquant"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"a":[[{"p":["rmsnorm"]},{"p":["dynamicblockquant"]},{"p":["aclnncat_concatd_concatd"]},{"p":["aclnnscatterndupdate_scatterndupdateaicore_scatterndupdate","reshapeandcachendkernel","scatterpacache"]}],[{"p":["rmsnorm"]},{"p":["aclnnascendquantv3_ascendquantv2aicore_ascendquantv2","aclnndynamicquantv2_dynamicquant_dynamicquant","aclnndynamicquantv2_dynamicquantv2_dynamicquantv2","dynamicmxquant"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"a":[[{"p":["interleaverope","aclnnrotarypositionembedding_rotarypositionembedding_rotarypositionembedding"]}],[{"p":["batch_matmul_transpose","aclnnbatchmatmul_batchmatmulnd_batchmatmulv2","aclnntransposebatchmatmul_transposebatchmatmul_transposebatchmatmul"]}]]}]]}]},{"a":[[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["_triton_rope_siso"]},{"p":["aclnnascendquantv3_ascendquantv2aicore_ascendquantv2","aclnndynamicquantv2_dynamicquant_dynamicquant","aclnndynamicquantv2_dynamicquantv2_dynamicquantv2","dynamicmxquant"]}],[{"p":["aclnncontiguous_transposeaicore_transpose"]}]]}],[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3","aclnnmm_matmulv3common_matmulv3"]}]]},{"p":["lightningindexer","quantlightningindexer"]},{"p":["sparseflashattention","kvquantsparseflashattention"]},{"p":["batch_matmul_transpose","aclnnbatchmatmul_batchmatmulnd_batchmatmulv2","aclnntransposebatchmatmul_transposebatchmatmul_transposebatchmatmul"]},{"p":["aclnnascendquantv3_ascendquantv2aicore_ascendquantv2","aclnndynamicquantv2_dynamicquant_dynamicquant","aclnndynamicquantv2_dynamicquantv2_dynamicquantv2","dynamicmxquant"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["addrmsnormbias"]},{"a":[[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmm_matmulv3common_matmulv3","aclnnmatmul_matmulv3common_matmulv3"]},{"p":["moegatingtopk","aclnnmoegatingtopk_moegatingtopk_moegatingtopk"]},{"p":["dispatchffncombine"],"i":[{"p":["moedistributedispatchv3","moedistributedispatchv2","moedistributedispatchv2mc2aicpukernel"],"i":[{"p":["aclnnmoetokenpermute_moeinitroutingv2_moeinitroutingv2"]},{"p":["aclnnmoeinitroutingv3_moeinitroutingv3_moeinitroutingv3"]}]},{"p":["aclnngroupedmatmulswigluquantweightnzv2_groupedmatmulswigluquantv2_groupedmatmulswigluquantv2","aclnngroupedmatmulswigluquantweightnz_groupedmatmulswigluquant_groupedmatmulswigluquant"]},{"p":["aclnngroupedmatmulweightnz_groupedmatmul_groupedmatmul"]},{"p":["moedistributecombinev3","moedistributecombinev2","moedistributecombinev2mc2aicpukernel"],"i":[{"p":["aclnnmoetokenunpermute_moefinalizeroutingv2_moefinalizeroutingv2","moetokenunpermute"]}]}]}],[{"p":["aclnnascendquantv3_ascendquantv2aicore_ascendquantv2","aclnndynamicquantv2_dynamicquant_dynamicquant","aclnndynamicquantv2_dynamicquantv2_dynamicquantv2","dynamicmxquant"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["swiglu","swiglugroupquant"]},{"p":["aclnnascendquantv3_ascendquantv2aicore_ascendquantv2","aclnndynamicquantv2_dynamicquant_dynamicquant","aclnndynamicquantv2_dynamicquantv2_dynamicquantv2","dynamicmxquant"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]}]]},{"p":["aclnnadd_addaicore_add","aclnnforeachaddlistv2_foreachaddlistv2_foreachaddlist"]}]},{"from":16,"to":18,"attn":"sfa","mlp":"moe","engram":false,"steps":[{"p":["rmsnorm","addrmsnormbias"]},{"p":["mlaprologv3"],"i":[{"p":["aclnnascendquantv3_ascendquantv2aicore_ascendquantv2","aclnndynamicquantv2_dynamicquant_dynamicquant","aclnndynamicquantv2_dynamicquantv2_dynamicquantv2","dynamicmxquant"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"a":[[{"p":["rmsnorm"]},{"p":["dynamicblockquant"]},{"p":["aclnncat_concatd_concatd"]},{"p":["aclnnscatterndupdate_scatterndupdateaicore_scatterndupdate","reshapeandcachendkernel","scatterpacache"]}],[{"p":["rmsnorm"]},{"p":["aclnnascendquantv3_ascendquantv2aicore_ascendquantv2","aclnndynamicquantv2_dynamicquant_dynamicquant","aclnndynamicquantv2_dynamicquantv2_dynamicquantv2","dynamicmxquant"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"a":[[{"p":["interleaverope","aclnnrotarypositionembedding_rotarypositionembedding_rotarypositionembedding"]}],[{"p":["batch_matmul_transpose","aclnnbatchmatmul_batchmatmulnd_batchmatmulv2","aclnntransposebatchmatmul_transposebatchmatmul_transposebatchmatmul"]}]]}]]}]},{"p":["aclnncontiguous_transposeaicore_transpose"]},{"p":["sparseflashattention","kvquantsparseflashattention"]},{"p":["batch_matmul_transpose","aclnnbatchmatmul_batchmatmulnd_batchmatmulv2","aclnntransposebatchmatmul_transposebatchmatmul_transposebatchmatmul"]},{"p":["aclnnascendquantv3_ascendquantv2aicore_ascendquantv2","aclnndynamicquantv2_dynamicquant_dynamicquant","aclnndynamicquantv2_dynamicquantv2_dynamicquantv2","dynamicmxquant"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["addrmsnormbias"]},{"a":[[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmm_matmulv3common_matmulv3","aclnnmatmul_matmulv3common_matmulv3"]},{"p":["moegatingtopk","aclnnmoegatingtopk_moegatingtopk_moegatingtopk"]},{"p":["dispatchffncombine"],"i":[{"p":["moedistributedispatchv3","moedistributedispatchv2","moedistributedispatchv2mc2aicpukernel"],"i":[{"p":["aclnnmoetokenpermute_moeinitroutingv2_moeinitroutingv2"]},{"p":["aclnnmoeinitroutingv3_moeinitroutingv3_moeinitroutingv3"]}]},{"p":["aclnngroupedmatmulswigluquantweightnzv2_groupedmatmulswigluquantv2_groupedmatmulswigluquantv2","aclnngroupedmatmulswigluquantweightnz_groupedmatmulswigluquant_groupedmatmulswigluquant"]},{"p":["aclnngroupedmatmulweightnz_groupedmatmul_groupedmatmul"]},{"p":["moedistributecombinev3","moedistributecombinev2","moedistributecombinev2mc2aicpukernel"],"i":[{"p":["aclnnmoetokenunpermute_moefinalizeroutingv2_moefinalizeroutingv2","moetokenunpermute"]}]}]}],[{"p":["aclnnascendquantv3_ascendquantv2aicore_ascendquantv2","aclnndynamicquantv2_dynamicquant_dynamicquant","aclnndynamicquantv2_dynamicquantv2_dynamicquantv2","dynamicmxquant"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["swiglu","swiglugroupquant"]},{"p":["aclnnascendquantv3_ascendquantv2aicore_ascendquantv2","aclnndynamicquantv2_dynamicquant_dynamicquant","aclnndynamicquantv2_dynamicquantv2_dynamicquantv2","dynamicmxquant"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]}]]},{"p":["aclnnadd_addaicore_add","aclnnforeachaddlistv2_foreachaddlistv2_foreachaddlist"]}]},{"from":19,"to":19,"attn":"dsa","mlp":"moe","engram":false,"steps":[{"p":["rmsnorm","addrmsnormbias"]},{"a":[[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3","aclnnmm_matmulv3common_matmulv3"]},{"p":["aclnnlayernormwithimplmode_layernormv3withimplmode_layernormv3","aclnnlayernormwithimplmode_layernormv4_layernormv4"]},{"p":["_triton_rope_siso"]},{"p":["aclnnascendquantv3_ascendquantv2aicore_ascendquantv2","aclnndynamicquantv2_dynamicquant_dynamicquant","aclnndynamicquantv2_dynamicquantv2_dynamicquantv2","dynamicmxquant"]}],[{"p":["mlaprologv3"],"i":[{"p":["aclnnascendquantv3_ascendquantv2aicore_ascendquantv2","aclnndynamicquantv2_dynamicquant_dynamicquant","aclnndynamicquantv2_dynamicquantv2_dynamicquantv2","dynamicmxquant"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"a":[[{"p":["rmsnorm"]},{"p":["dynamicblockquant"]},{"p":["aclnncat_concatd_concatd"]},{"p":["aclnnscatterndupdate_scatterndupdateaicore_scatterndupdate","reshapeandcachendkernel","scatterpacache"]}],[{"p":["rmsnorm"]},{"p":["aclnnascendquantv3_ascendquantv2aicore_ascendquantv2","aclnndynamicquantv2_dynamicquant_dynamicquant","aclnndynamicquantv2_dynamicquantv2_dynamicquantv2","dynamicmxquant"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"a":[[{"p":["interleaverope","aclnnrotarypositionembedding_rotarypositionembedding_rotarypositionembedding"]}],[{"p":["batch_matmul_transpose","aclnnbatchmatmul_batchmatmulnd_batchmatmulv2","aclnntransposebatchmatmul_transposebatchmatmul_transposebatchmatmul"]}]]}]]}]},{"a":[[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["_triton_rope_siso"]},{"p":["aclnnascendquantv3_ascendquantv2aicore_ascendquantv2","aclnndynamicquantv2_dynamicquant_dynamicquant","aclnndynamicquantv2_dynamicquantv2_dynamicquantv2","dynamicmxquant"]}],[{"p":["aclnncontiguous_transposeaicore_transpose"]}]]}],[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3","aclnnmm_matmulv3common_matmulv3"]}]]},{"p":["lightningindexer","quantlightningindexer"]},{"p":["sparseflashattention","kvquantsparseflashattention"]},{"p":["batch_matmul_transpose","aclnnbatchmatmul_batchmatmulnd_batchmatmulv2","aclnntransposebatchmatmul_transposebatchmatmul_transposebatchmatmul"]},{"p":["aclnnascendquantv3_ascendquantv2aicore_ascendquantv2","aclnndynamicquantv2_dynamicquant_dynamicquant","aclnndynamicquantv2_dynamicquantv2_dynamicquantv2","dynamicmxquant"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["addrmsnormbias"]},{"a":[[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmm_matmulv3common_matmulv3","aclnnmatmul_matmulv3common_matmulv3"]},{"p":["moegatingtopk","aclnnmoegatingtopk_moegatingtopk_moegatingtopk"]},{"p":["dispatchffncombine"],"i":[{"p":["moedistributedispatchv3","moedistributedispatchv2","moedistributedispatchv2mc2aicpukernel"],"i":[{"p":["aclnnmoetokenpermute_moeinitroutingv2_moeinitroutingv2"]},{"p":["aclnnmoeinitroutingv3_moeinitroutingv3_moeinitroutingv3"]}]},{"p":["aclnngroupedmatmulswigluquantweightnzv2_groupedmatmulswigluquantv2_groupedmatmulswigluquantv2","aclnngroupedmatmulswigluquantweightnz_groupedmatmulswigluquant_groupedmatmulswigluquant"]},{"p":["aclnngroupedmatmulweightnz_groupedmatmul_groupedmatmul"]},{"p":["moedistributecombinev3","moedistributecombinev2","moedistributecombinev2mc2aicpukernel"],"i":[{"p":["aclnnmoetokenunpermute_moefinalizeroutingv2_moefinalizeroutingv2","moetokenunpermute"]}]}]}],[{"p":["aclnnascendquantv3_ascendquantv2aicore_ascendquantv2","aclnndynamicquantv2_dynamicquant_dynamicquant","aclnndynamicquantv2_dynamicquantv2_dynamicquantv2","dynamicmxquant"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["swiglu","swiglugroupquant"]},{"p":["aclnnascendquantv3_ascendquantv2aicore_ascendquantv2","aclnndynamicquantv2_dynamicquant_dynamicquant","aclnndynamicquantv2_dynamicquantv2_dynamicquantv2","dynamicmxquant"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]}]]},{"p":["aclnnadd_addaicore_add","aclnnforeachaddlistv2_foreachaddlistv2_foreachaddlist"]}]},{"from":20,"to":22,"attn":"sfa","mlp":"moe","engram":false,"steps":[{"p":["rmsnorm","addrmsnormbias"]},{"p":["mlaprologv3"],"i":[{"p":["aclnnascendquantv3_ascendquantv2aicore_ascendquantv2","aclnndynamicquantv2_dynamicquant_dynamicquant","aclnndynamicquantv2_dynamicquantv2_dynamicquantv2","dynamicmxquant"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"a":[[{"p":["rmsnorm"]},{"p":["dynamicblockquant"]},{"p":["aclnncat_concatd_concatd"]},{"p":["aclnnscatterndupdate_scatterndupdateaicore_scatterndupdate","reshapeandcachendkernel","scatterpacache"]}],[{"p":["rmsnorm"]},{"p":["aclnnascendquantv3_ascendquantv2aicore_ascendquantv2","aclnndynamicquantv2_dynamicquant_dynamicquant","aclnndynamicquantv2_dynamicquantv2_dynamicquantv2","dynamicmxquant"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"a":[[{"p":["interleaverope","aclnnrotarypositionembedding_rotarypositionembedding_rotarypositionembedding"]}],[{"p":["batch_matmul_transpose","aclnnbatchmatmul_batchmatmulnd_batchmatmulv2","aclnntransposebatchmatmul_transposebatchmatmul_transposebatchmatmul"]}]]}]]}]},{"p":["aclnncontiguous_transposeaicore_transpose"]},{"p":["sparseflashattention","kvquantsparseflashattention"]},{"p":["batch_matmul_transpose","aclnnbatchmatmul_batchmatmulnd_batchmatmulv2","aclnntransposebatchmatmul_transposebatchmatmul_transposebatchmatmul"]},{"p":["aclnnascendquantv3_ascendquantv2aicore_ascendquantv2","aclnndynamicquantv2_dynamicquant_dynamicquant","aclnndynamicquantv2_dynamicquantv2_dynamicquantv2","dynamicmxquant"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["addrmsnormbias"]},{"a":[[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmm_matmulv3common_matmulv3","aclnnmatmul_matmulv3common_matmulv3"]},{"p":["moegatingtopk","aclnnmoegatingtopk_moegatingtopk_moegatingtopk"]},{"p":["dispatchffncombine"],"i":[{"p":["moedistributedispatchv3","moedistributedispatchv2","moedistributedispatchv2mc2aicpukernel"],"i":[{"p":["aclnnmoetokenpermute_moeinitroutingv2_moeinitroutingv2"]},{"p":["aclnnmoeinitroutingv3_moeinitroutingv3_moeinitroutingv3"]}]},{"p":["aclnngroupedmatmulswigluquantweightnzv2_groupedmatmulswigluquantv2_groupedmatmulswigluquantv2","aclnngroupedmatmulswigluquantweightnz_groupedmatmulswigluquant_groupedmatmulswigluquant"]},{"p":["aclnngroupedmatmulweightnz_groupedmatmul_groupedmatmul"]},{"p":["moedistributecombinev3","moedistributecombinev2","moedistributecombinev2mc2aicpukernel"],"i":[{"p":["aclnnmoetokenunpermute_moefinalizeroutingv2_moefinalizeroutingv2","moetokenunpermute"]}]}]}],[{"p":["aclnnascendquantv3_ascendquantv2aicore_ascendquantv2","aclnndynamicquantv2_dynamicquant_dynamicquant","aclnndynamicquantv2_dynamicquantv2_dynamicquantv2","dynamicmxquant"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["swiglu","swiglugroupquant"]},{"p":["aclnnascendquantv3_ascendquantv2aicore_ascendquantv2","aclnndynamicquantv2_dynamicquant_dynamicquant","aclnndynamicquantv2_dynamicquantv2_dynamicquantv2","dynamicmxquant"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]}]]},{"p":["aclnnadd_addaicore_add","aclnnforeachaddlistv2_foreachaddlistv2_foreachaddlist"]}]},{"from":23,"to":23,"attn":"dsa","mlp":"moe","engram":false,"steps":[{"p":["rmsnorm","addrmsnormbias"]},{"a":[[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3","aclnnmm_matmulv3common_matmulv3"]},{"p":["aclnnlayernormwithimplmode_layernormv3withimplmode_layernormv3","aclnnlayernormwithimplmode_layernormv4_layernormv4"]},{"p":["_triton_rope_siso"]},{"p":["aclnnascendquantv3_ascendquantv2aicore_ascendquantv2","aclnndynamicquantv2_dynamicquant_dynamicquant","aclnndynamicquantv2_dynamicquantv2_dynamicquantv2","dynamicmxquant"]}],[{"p":["mlaprologv3"],"i":[{"p":["aclnnascendquantv3_ascendquantv2aicore_ascendquantv2","aclnndynamicquantv2_dynamicquant_dynamicquant","aclnndynamicquantv2_dynamicquantv2_dynamicquantv2","dynamicmxquant"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"a":[[{"p":["rmsnorm"]},{"p":["dynamicblockquant"]},{"p":["aclnncat_concatd_concatd"]},{"p":["aclnnscatterndupdate_scatterndupdateaicore_scatterndupdate","reshapeandcachendkernel","scatterpacache"]}],[{"p":["rmsnorm"]},{"p":["aclnnascendquantv3_ascendquantv2aicore_ascendquantv2","aclnndynamicquantv2_dynamicquant_dynamicquant","aclnndynamicquantv2_dynamicquantv2_dynamicquantv2","dynamicmxquant"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"a":[[{"p":["interleaverope","aclnnrotarypositionembedding_rotarypositionembedding_rotarypositionembedding"]}],[{"p":["batch_matmul_transpose","aclnnbatchmatmul_batchmatmulnd_batchmatmulv2","aclnntransposebatchmatmul_transposebatchmatmul_transposebatchmatmul"]}]]}]]}]},{"a":[[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["_triton_rope_siso"]},{"p":["aclnnascendquantv3_ascendquantv2aicore_ascendquantv2","aclnndynamicquantv2_dynamicquant_dynamicquant","aclnndynamicquantv2_dynamicquantv2_dynamicquantv2","dynamicmxquant"]}],[{"p":["aclnncontiguous_transposeaicore_transpose"]}]]}],[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3","aclnnmm_matmulv3common_matmulv3"]}]]},{"p":["lightningindexer","quantlightningindexer"]},{"p":["sparseflashattention","kvquantsparseflashattention"]},{"p":["batch_matmul_transpose","aclnnbatchmatmul_batchmatmulnd_batchmatmulv2","aclnntransposebatchmatmul_transposebatchmatmul_transposebatchmatmul"]},{"p":["aclnnascendquantv3_ascendquantv2aicore_ascendquantv2","aclnndynamicquantv2_dynamicquant_dynamicquant","aclnndynamicquantv2_dynamicquantv2_dynamicquantv2","dynamicmxquant"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["addrmsnormbias"]},{"a":[[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmm_matmulv3common_matmulv3","aclnnmatmul_matmulv3common_matmulv3"]},{"p":["moegatingtopk","aclnnmoegatingtopk_moegatingtopk_moegatingtopk"]},{"p":["dispatchffncombine"],"i":[{"p":["moedistributedispatchv3","moedistributedispatchv2","moedistributedispatchv2mc2aicpukernel"],"i":[{"p":["aclnnmoetokenpermute_moeinitroutingv2_moeinitroutingv2"]},{"p":["aclnnmoeinitroutingv3_moeinitroutingv3_moeinitroutingv3"]}]},{"p":["aclnngroupedmatmulswigluquantweightnzv2_groupedmatmulswigluquantv2_groupedmatmulswigluquantv2","aclnngroupedmatmulswigluquantweightnz_groupedmatmulswigluquant_groupedmatmulswigluquant"]},{"p":["aclnngroupedmatmulweightnz_groupedmatmul_groupedmatmul"]},{"p":["moedistributecombinev3","moedistributecombinev2","moedistributecombinev2mc2aicpukernel"],"i":[{"p":["aclnnmoetokenunpermute_moefinalizeroutingv2_moefinalizeroutingv2","moetokenunpermute"]}]}]}],[{"p":["aclnnascendquantv3_ascendquantv2aicore_ascendquantv2","aclnndynamicquantv2_dynamicquant_dynamicquant","aclnndynamicquantv2_dynamicquantv2_dynamicquantv2","dynamicmxquant"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["swiglu","swiglugroupquant"]},{"p":["aclnnascendquantv3_ascendquantv2aicore_ascendquantv2","aclnndynamicquantv2_dynamicquant_dynamicquant","aclnndynamicquantv2_dynamicquantv2_dynamicquantv2","dynamicmxquant"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]}]]},{"p":["aclnnadd_addaicore_add","aclnnforeachaddlistv2_foreachaddlistv2_foreachaddlist"]}]},{"from":24,"to":26,"attn":"sfa","mlp":"moe","engram":false,"steps":[{"p":["rmsnorm","addrmsnormbias"]},{"p":["mlaprologv3"],"i":[{"p":["aclnnascendquantv3_ascendquantv2aicore_ascendquantv2","aclnndynamicquantv2_dynamicquant_dynamicquant","aclnndynamicquantv2_dynamicquantv2_dynamicquantv2","dynamicmxquant"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"a":[[{"p":["rmsnorm"]},{"p":["dynamicblockquant"]},{"p":["aclnncat_concatd_concatd"]},{"p":["aclnnscatterndupdate_scatterndupdateaicore_scatterndupdate","reshapeandcachendkernel","scatterpacache"]}],[{"p":["rmsnorm"]},{"p":["aclnnascendquantv3_ascendquantv2aicore_ascendquantv2","aclnndynamicquantv2_dynamicquant_dynamicquant","aclnndynamicquantv2_dynamicquantv2_dynamicquantv2","dynamicmxquant"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"a":[[{"p":["interleaverope","aclnnrotarypositionembedding_rotarypositionembedding_rotarypositionembedding"]}],[{"p":["batch_matmul_transpose","aclnnbatchmatmul_batchmatmulnd_batchmatmulv2","aclnntransposebatchmatmul_transposebatchmatmul_transposebatchmatmul"]}]]}]]}]},{"p":["aclnncontiguous_transposeaicore_transpose"]},{"p":["sparseflashattention","kvquantsparseflashattention"]},{"p":["batch_matmul_transpose","aclnnbatchmatmul_batchmatmulnd_batchmatmulv2","aclnntransposebatchmatmul_transposebatchmatmul_transposebatchmatmul"]},{"p":["aclnnascendquantv3_ascendquantv2aicore_ascendquantv2","aclnndynamicquantv2_dynamicquant_dynamicquant","aclnndynamicquantv2_dynamicquantv2_dynamicquantv2","dynamicmxquant"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["addrmsnormbias"]},{"a":[[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmm_matmulv3common_matmulv3","aclnnmatmul_matmulv3common_matmulv3"]},{"p":["moegatingtopk","aclnnmoegatingtopk_moegatingtopk_moegatingtopk"]},{"p":["dispatchffncombine"],"i":[{"p":["moedistributedispatchv3","moedistributedispatchv2","moedistributedispatchv2mc2aicpukernel"],"i":[{"p":["aclnnmoetokenpermute_moeinitroutingv2_moeinitroutingv2"]},{"p":["aclnnmoeinitroutingv3_moeinitroutingv3_moeinitroutingv3"]}]},{"p":["aclnngroupedmatmulswigluquantweightnzv2_groupedmatmulswigluquantv2_groupedmatmulswigluquantv2","aclnngroupedmatmulswigluquantweightnz_groupedmatmulswigluquant_groupedmatmulswigluquant"]},{"p":["aclnngroupedmatmulweightnz_groupedmatmul_groupedmatmul"]},{"p":["moedistributecombinev3","moedistributecombinev2","moedistributecombinev2mc2aicpukernel"],"i":[{"p":["aclnnmoetokenunpermute_moefinalizeroutingv2_moefinalizeroutingv2","moetokenunpermute"]}]}]}],[{"p":["aclnnascendquantv3_ascendquantv2aicore_ascendquantv2","aclnndynamicquantv2_dynamicquant_dynamicquant","aclnndynamicquantv2_dynamicquantv2_dynamicquantv2","dynamicmxquant"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["swiglu","swiglugroupquant"]},{"p":["aclnnascendquantv3_ascendquantv2aicore_ascendquantv2","aclnndynamicquantv2_dynamicquant_dynamicquant","aclnndynamicquantv2_dynamicquantv2_dynamicquantv2","dynamicmxquant"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]}]]},{"p":["aclnnadd_addaicore_add","aclnnforeachaddlistv2_foreachaddlistv2_foreachaddlist"]}]},{"from":27,"to":27,"attn":"dsa","mlp":"moe","engram":false,"steps":[{"p":["rmsnorm","addrmsnormbias"]},{"a":[[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3","aclnnmm_matmulv3common_matmulv3"]},{"p":["aclnnlayernormwithimplmode_layernormv3withimplmode_layernormv3","aclnnlayernormwithimplmode_layernormv4_layernormv4"]},{"p":["_triton_rope_siso"]},{"p":["aclnnascendquantv3_ascendquantv2aicore_ascendquantv2","aclnndynamicquantv2_dynamicquant_dynamicquant","aclnndynamicquantv2_dynamicquantv2_dynamicquantv2","dynamicmxquant"]}],[{"p":["mlaprologv3"],"i":[{"p":["aclnnascendquantv3_ascendquantv2aicore_ascendquantv2","aclnndynamicquantv2_dynamicquant_dynamicquant","aclnndynamicquantv2_dynamicquantv2_dynamicquantv2","dynamicmxquant"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"a":[[{"p":["rmsnorm"]},{"p":["dynamicblockquant"]},{"p":["aclnncat_concatd_concatd"]},{"p":["aclnnscatterndupdate_scatterndupdateaicore_scatterndupdate","reshapeandcachendkernel","scatterpacache"]}],[{"p":["rmsnorm"]},{"p":["aclnnascendquantv3_ascendquantv2aicore_ascendquantv2","aclnndynamicquantv2_dynamicquant_dynamicquant","aclnndynamicquantv2_dynamicquantv2_dynamicquantv2","dynamicmxquant"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"a":[[{"p":["interleaverope","aclnnrotarypositionembedding_rotarypositionembedding_rotarypositionembedding"]}],[{"p":["batch_matmul_transpose","aclnnbatchmatmul_batchmatmulnd_batchmatmulv2","aclnntransposebatchmatmul_transposebatchmatmul_transposebatchmatmul"]}]]}]]}]},{"a":[[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["_triton_rope_siso"]},{"p":["aclnnascendquantv3_ascendquantv2aicore_ascendquantv2","aclnndynamicquantv2_dynamicquant_dynamicquant","aclnndynamicquantv2_dynamicquantv2_dynamicquantv2","dynamicmxquant"]}],[{"p":["aclnncontiguous_transposeaicore_transpose"]}]]}],[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3","aclnnmm_matmulv3common_matmulv3"]}]]},{"p":["lightningindexer","quantlightningindexer"]},{"p":["sparseflashattention","kvquantsparseflashattention"]},{"p":["batch_matmul_transpose","aclnnbatchmatmul_batchmatmulnd_batchmatmulv2","aclnntransposebatchmatmul_transposebatchmatmul_transposebatchmatmul"]},{"p":["aclnnascendquantv3_ascendquantv2aicore_ascendquantv2","aclnndynamicquantv2_dynamicquant_dynamicquant","aclnndynamicquantv2_dynamicquantv2_dynamicquantv2","dynamicmxquant"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["addrmsnormbias"]},{"a":[[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmm_matmulv3common_matmulv3","aclnnmatmul_matmulv3common_matmulv3"]},{"p":["moegatingtopk","aclnnmoegatingtopk_moegatingtopk_moegatingtopk"]},{"p":["dispatchffncombine"],"i":[{"p":["moedistributedispatchv3","moedistributedispatchv2","moedistributedispatchv2mc2aicpukernel"],"i":[{"p":["aclnnmoetokenpermute_moeinitroutingv2_moeinitroutingv2"]},{"p":["aclnnmoeinitroutingv3_moeinitroutingv3_moeinitroutingv3"]}]},{"p":["aclnngroupedmatmulswigluquantweightnzv2_groupedmatmulswigluquantv2_groupedmatmulswigluquantv2","aclnngroupedmatmulswigluquantweightnz_groupedmatmulswigluquant_groupedmatmulswigluquant"]},{"p":["aclnngroupedmatmulweightnz_groupedmatmul_groupedmatmul"]},{"p":["moedistributecombinev3","moedistributecombinev2","moedistributecombinev2mc2aicpukernel"],"i":[{"p":["aclnnmoetokenunpermute_moefinalizeroutingv2_moefinalizeroutingv2","moetokenunpermute"]}]}]}],[{"p":["aclnnascendquantv3_ascendquantv2aicore_ascendquantv2","aclnndynamicquantv2_dynamicquant_dynamicquant","aclnndynamicquantv2_dynamicquantv2_dynamicquantv2","dynamicmxquant"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["swiglu","swiglugroupquant"]},{"p":["aclnnascendquantv3_ascendquantv2aicore_ascendquantv2","aclnndynamicquantv2_dynamicquant_dynamicquant","aclnndynamicquantv2_dynamicquantv2_dynamicquantv2","dynamicmxquant"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]}]]},{"p":["aclnnadd_addaicore_add","aclnnforeachaddlistv2_foreachaddlistv2_foreachaddlist"]}]},{"from":28,"to":30,"attn":"sfa","mlp":"moe","engram":false,"steps":[{"p":["rmsnorm","addrmsnormbias"]},{"p":["mlaprologv3"],"i":[{"p":["aclnnascendquantv3_ascendquantv2aicore_ascendquantv2","aclnndynamicquantv2_dynamicquant_dynamicquant","aclnndynamicquantv2_dynamicquantv2_dynamicquantv2","dynamicmxquant"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"a":[[{"p":["rmsnorm"]},{"p":["dynamicblockquant"]},{"p":["aclnncat_concatd_concatd"]},{"p":["aclnnscatterndupdate_scatterndupdateaicore_scatterndupdate","reshapeandcachendkernel","scatterpacache"]}],[{"p":["rmsnorm"]},{"p":["aclnnascendquantv3_ascendquantv2aicore_ascendquantv2","aclnndynamicquantv2_dynamicquant_dynamicquant","aclnndynamicquantv2_dynamicquantv2_dynamicquantv2","dynamicmxquant"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"a":[[{"p":["interleaverope","aclnnrotarypositionembedding_rotarypositionembedding_rotarypositionembedding"]}],[{"p":["batch_matmul_transpose","aclnnbatchmatmul_batchmatmulnd_batchmatmulv2","aclnntransposebatchmatmul_transposebatchmatmul_transposebatchmatmul"]}]]}]]}]},{"p":["aclnncontiguous_transposeaicore_transpose"]},{"p":["sparseflashattention","kvquantsparseflashattention"]},{"p":["batch_matmul_transpose","aclnnbatchmatmul_batchmatmulnd_batchmatmulv2","aclnntransposebatchmatmul_transposebatchmatmul_transposebatchmatmul"]},{"p":["aclnnascendquantv3_ascendquantv2aicore_ascendquantv2","aclnndynamicquantv2_dynamicquant_dynamicquant","aclnndynamicquantv2_dynamicquantv2_dynamicquantv2","dynamicmxquant"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["addrmsnormbias"]},{"a":[[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmm_matmulv3common_matmulv3","aclnnmatmul_matmulv3common_matmulv3"]},{"p":["moegatingtopk","aclnnmoegatingtopk_moegatingtopk_moegatingtopk"]},{"p":["dispatchffncombine"],"i":[{"p":["moedistributedispatchv3","moedistributedispatchv2","moedistributedispatchv2mc2aicpukernel"],"i":[{"p":["aclnnmoetokenpermute_moeinitroutingv2_moeinitroutingv2"]},{"p":["aclnnmoeinitroutingv3_moeinitroutingv3_moeinitroutingv3"]}]},{"p":["aclnngroupedmatmulswigluquantweightnzv2_groupedmatmulswigluquantv2_groupedmatmulswigluquantv2","aclnngroupedmatmulswigluquantweightnz_groupedmatmulswigluquant_groupedmatmulswigluquant"]},{"p":["aclnngroupedmatmulweightnz_groupedmatmul_groupedmatmul"]},{"p":["moedistributecombinev3","moedistributecombinev2","moedistributecombinev2mc2aicpukernel"],"i":[{"p":["aclnnmoetokenunpermute_moefinalizeroutingv2_moefinalizeroutingv2","moetokenunpermute"]}]}]}],[{"p":["aclnnascendquantv3_ascendquantv2aicore_ascendquantv2","aclnndynamicquantv2_dynamicquant_dynamicquant","aclnndynamicquantv2_dynamicquantv2_dynamicquantv2","dynamicmxquant"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["swiglu","swiglugroupquant"]},{"p":["aclnnascendquantv3_ascendquantv2aicore_ascendquantv2","aclnndynamicquantv2_dynamicquant_dynamicquant","aclnndynamicquantv2_dynamicquantv2_dynamicquantv2","dynamicmxquant"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]}]]},{"p":["aclnnadd_addaicore_add","aclnnforeachaddlistv2_foreachaddlistv2_foreachaddlist"]}]},{"from":31,"to":31,"attn":"dsa","mlp":"moe","engram":false,"steps":[{"p":["rmsnorm","addrmsnormbias"]},{"a":[[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3","aclnnmm_matmulv3common_matmulv3"]},{"p":["aclnnlayernormwithimplmode_layernormv3withimplmode_layernormv3","aclnnlayernormwithimplmode_layernormv4_layernormv4"]},{"p":["_triton_rope_siso"]},{"p":["aclnnascendquantv3_ascendquantv2aicore_ascendquantv2","aclnndynamicquantv2_dynamicquant_dynamicquant","aclnndynamicquantv2_dynamicquantv2_dynamicquantv2","dynamicmxquant"]}],[{"p":["mlaprologv3"],"i":[{"p":["aclnnascendquantv3_ascendquantv2aicore_ascendquantv2","aclnndynamicquantv2_dynamicquant_dynamicquant","aclnndynamicquantv2_dynamicquantv2_dynamicquantv2","dynamicmxquant"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"a":[[{"p":["rmsnorm"]},{"p":["dynamicblockquant"]},{"p":["aclnncat_concatd_concatd"]},{"p":["aclnnscatterndupdate_scatterndupdateaicore_scatterndupdate","reshapeandcachendkernel","scatterpacache"]}],[{"p":["rmsnorm"]},{"p":["aclnnascendquantv3_ascendquantv2aicore_ascendquantv2","aclnndynamicquantv2_dynamicquant_dynamicquant","aclnndynamicquantv2_dynamicquantv2_dynamicquantv2","dynamicmxquant"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"a":[[{"p":["interleaverope","aclnnrotarypositionembedding_rotarypositionembedding_rotarypositionembedding"]}],[{"p":["batch_matmul_transpose","aclnnbatchmatmul_batchmatmulnd_batchmatmulv2","aclnntransposebatchmatmul_transposebatchmatmul_transposebatchmatmul"]}]]}]]}]},{"a":[[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["_triton_rope_siso"]},{"p":["aclnnascendquantv3_ascendquantv2aicore_ascendquantv2","aclnndynamicquantv2_dynamicquant_dynamicquant","aclnndynamicquantv2_dynamicquantv2_dynamicquantv2","dynamicmxquant"]}],[{"p":["aclnncontiguous_transposeaicore_transpose"]}]]}],[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3","aclnnmm_matmulv3common_matmulv3"]}]]},{"p":["lightningindexer","quantlightningindexer"]},{"p":["sparseflashattention","kvquantsparseflashattention"]},{"p":["batch_matmul_transpose","aclnnbatchmatmul_batchmatmulnd_batchmatmulv2","aclnntransposebatchmatmul_transposebatchmatmul_transposebatchmatmul"]},{"p":["aclnnascendquantv3_ascendquantv2aicore_ascendquantv2","aclnndynamicquantv2_dynamicquant_dynamicquant","aclnndynamicquantv2_dynamicquantv2_dynamicquantv2","dynamicmxquant"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["addrmsnormbias"]},{"a":[[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmm_matmulv3common_matmulv3","aclnnmatmul_matmulv3common_matmulv3"]},{"p":["moegatingtopk","aclnnmoegatingtopk_moegatingtopk_moegatingtopk"]},{"p":["dispatchffncombine"],"i":[{"p":["moedistributedispatchv3","moedistributedispatchv2","moedistributedispatchv2mc2aicpukernel"],"i":[{"p":["aclnnmoetokenpermute_moeinitroutingv2_moeinitroutingv2"]},{"p":["aclnnmoeinitroutingv3_moeinitroutingv3_moeinitroutingv3"]}]},{"p":["aclnngroupedmatmulswigluquantweightnzv2_groupedmatmulswigluquantv2_groupedmatmulswigluquantv2","aclnngroupedmatmulswigluquantweightnz_groupedmatmulswigluquant_groupedmatmulswigluquant"]},{"p":["aclnngroupedmatmulweightnz_groupedmatmul_groupedmatmul"]},{"p":["moedistributecombinev3","moedistributecombinev2","moedistributecombinev2mc2aicpukernel"],"i":[{"p":["aclnnmoetokenunpermute_moefinalizeroutingv2_moefinalizeroutingv2","moetokenunpermute"]}]}]}],[{"p":["aclnnascendquantv3_ascendquantv2aicore_ascendquantv2","aclnndynamicquantv2_dynamicquant_dynamicquant","aclnndynamicquantv2_dynamicquantv2_dynamicquantv2","dynamicmxquant"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["swiglu","swiglugroupquant"]},{"p":["aclnnascendquantv3_ascendquantv2aicore_ascendquantv2","aclnndynamicquantv2_dynamicquant_dynamicquant","aclnndynamicquantv2_dynamicquantv2_dynamicquantv2","dynamicmxquant"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]}]]},{"p":["aclnnadd_addaicore_add","aclnnforeachaddlistv2_foreachaddlistv2_foreachaddlist"]}]},{"from":32,"to":34,"attn":"sfa","mlp":"moe","engram":false,"steps":[{"p":["rmsnorm","addrmsnormbias"]},{"p":["mlaprologv3"],"i":[{"p":["aclnnascendquantv3_ascendquantv2aicore_ascendquantv2","aclnndynamicquantv2_dynamicquant_dynamicquant","aclnndynamicquantv2_dynamicquantv2_dynamicquantv2","dynamicmxquant"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"a":[[{"p":["rmsnorm"]},{"p":["dynamicblockquant"]},{"p":["aclnncat_concatd_concatd"]},{"p":["aclnnscatterndupdate_scatterndupdateaicore_scatterndupdate","reshapeandcachendkernel","scatterpacache"]}],[{"p":["rmsnorm"]},{"p":["aclnnascendquantv3_ascendquantv2aicore_ascendquantv2","aclnndynamicquantv2_dynamicquant_dynamicquant","aclnndynamicquantv2_dynamicquantv2_dynamicquantv2","dynamicmxquant"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"a":[[{"p":["interleaverope","aclnnrotarypositionembedding_rotarypositionembedding_rotarypositionembedding"]}],[{"p":["batch_matmul_transpose","aclnnbatchmatmul_batchmatmulnd_batchmatmulv2","aclnntransposebatchmatmul_transposebatchmatmul_transposebatchmatmul"]}]]}]]}]},{"p":["aclnncontiguous_transposeaicore_transpose"]},{"p":["sparseflashattention","kvquantsparseflashattention"]},{"p":["batch_matmul_transpose","aclnnbatchmatmul_batchmatmulnd_batchmatmulv2","aclnntransposebatchmatmul_transposebatchmatmul_transposebatchmatmul"]},{"p":["aclnnascendquantv3_ascendquantv2aicore_ascendquantv2","aclnndynamicquantv2_dynamicquant_dynamicquant","aclnndynamicquantv2_dynamicquantv2_dynamicquantv2","dynamicmxquant"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["addrmsnormbias"]},{"a":[[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmm_matmulv3common_matmulv3","aclnnmatmul_matmulv3common_matmulv3"]},{"p":["moegatingtopk","aclnnmoegatingtopk_moegatingtopk_moegatingtopk"]},{"p":["dispatchffncombine"],"i":[{"p":["moedistributedispatchv3","moedistributedispatchv2","moedistributedispatchv2mc2aicpukernel"],"i":[{"p":["aclnnmoetokenpermute_moeinitroutingv2_moeinitroutingv2"]},{"p":["aclnnmoeinitroutingv3_moeinitroutingv3_moeinitroutingv3"]}]},{"p":["aclnngroupedmatmulswigluquantweightnzv2_groupedmatmulswigluquantv2_groupedmatmulswigluquantv2","aclnngroupedmatmulswigluquantweightnz_groupedmatmulswigluquant_groupedmatmulswigluquant"]},{"p":["aclnngroupedmatmulweightnz_groupedmatmul_groupedmatmul"]},{"p":["moedistributecombinev3","moedistributecombinev2","moedistributecombinev2mc2aicpukernel"],"i":[{"p":["aclnnmoetokenunpermute_moefinalizeroutingv2_moefinalizeroutingv2","moetokenunpermute"]}]}]}],[{"p":["aclnnascendquantv3_ascendquantv2aicore_ascendquantv2","aclnndynamicquantv2_dynamicquant_dynamicquant","aclnndynamicquantv2_dynamicquantv2_dynamicquantv2","dynamicmxquant"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["swiglu","swiglugroupquant"]},{"p":["aclnnascendquantv3_ascendquantv2aicore_ascendquantv2","aclnndynamicquantv2_dynamicquant_dynamicquant","aclnndynamicquantv2_dynamicquantv2_dynamicquantv2","dynamicmxquant"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]}]]},{"p":["aclnnadd_addaicore_add","aclnnforeachaddlistv2_foreachaddlistv2_foreachaddlist"]}]},{"from":35,"to":35,"attn":"dsa","mlp":"moe","engram":false,"steps":[{"p":["rmsnorm","addrmsnormbias"]},{"a":[[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3","aclnnmm_matmulv3common_matmulv3"]},{"p":["aclnnlayernormwithimplmode_layernormv3withimplmode_layernormv3","aclnnlayernormwithimplmode_layernormv4_layernormv4"]},{"p":["_triton_rope_siso"]},{"p":["aclnnascendquantv3_ascendquantv2aicore_ascendquantv2","aclnndynamicquantv2_dynamicquant_dynamicquant","aclnndynamicquantv2_dynamicquantv2_dynamicquantv2","dynamicmxquant"]}],[{"p":["mlaprologv3"],"i":[{"p":["aclnnascendquantv3_ascendquantv2aicore_ascendquantv2","aclnndynamicquantv2_dynamicquant_dynamicquant","aclnndynamicquantv2_dynamicquantv2_dynamicquantv2","dynamicmxquant"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"a":[[{"p":["rmsnorm"]},{"p":["dynamicblockquant"]},{"p":["aclnncat_concatd_concatd"]},{"p":["aclnnscatterndupdate_scatterndupdateaicore_scatterndupdate","reshapeandcachendkernel","scatterpacache"]}],[{"p":["rmsnorm"]},{"p":["aclnnascendquantv3_ascendquantv2aicore_ascendquantv2","aclnndynamicquantv2_dynamicquant_dynamicquant","aclnndynamicquantv2_dynamicquantv2_dynamicquantv2","dynamicmxquant"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"a":[[{"p":["interleaverope","aclnnrotarypositionembedding_rotarypositionembedding_rotarypositionembedding"]}],[{"p":["batch_matmul_transpose","aclnnbatchmatmul_batchmatmulnd_batchmatmulv2","aclnntransposebatchmatmul_transposebatchmatmul_transposebatchmatmul"]}]]}]]}]},{"a":[[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["_triton_rope_siso"]},{"p":["aclnnascendquantv3_ascendquantv2aicore_ascendquantv2","aclnndynamicquantv2_dynamicquant_dynamicquant","aclnndynamicquantv2_dynamicquantv2_dynamicquantv2","dynamicmxquant"]}],[{"p":["aclnncontiguous_transposeaicore_transpose"]}]]}],[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3","aclnnmm_matmulv3common_matmulv3"]}]]},{"p":["lightningindexer","quantlightningindexer"]},{"p":["sparseflashattention","kvquantsparseflashattention"]},{"p":["batch_matmul_transpose","aclnnbatchmatmul_batchmatmulnd_batchmatmulv2","aclnntransposebatchmatmul_transposebatchmatmul_transposebatchmatmul"]},{"p":["aclnnascendquantv3_ascendquantv2aicore_ascendquantv2","aclnndynamicquantv2_dynamicquant_dynamicquant","aclnndynamicquantv2_dynamicquantv2_dynamicquantv2","dynamicmxquant"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["addrmsnormbias"]},{"a":[[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmm_matmulv3common_matmulv3","aclnnmatmul_matmulv3common_matmulv3"]},{"p":["moegatingtopk","aclnnmoegatingtopk_moegatingtopk_moegatingtopk"]},{"p":["dispatchffncombine"],"i":[{"p":["moedistributedispatchv3","moedistributedispatchv2","moedistributedispatchv2mc2aicpukernel"],"i":[{"p":["aclnnmoetokenpermute_moeinitroutingv2_moeinitroutingv2"]},{"p":["aclnnmoeinitroutingv3_moeinitroutingv3_moeinitroutingv3"]}]},{"p":["aclnngroupedmatmulswigluquantweightnzv2_groupedmatmulswigluquantv2_groupedmatmulswigluquantv2","aclnngroupedmatmulswigluquantweightnz_groupedmatmulswigluquant_groupedmatmulswigluquant"]},{"p":["aclnngroupedmatmulweightnz_groupedmatmul_groupedmatmul"]},{"p":["moedistributecombinev3","moedistributecombinev2","moedistributecombinev2mc2aicpukernel"],"i":[{"p":["aclnnmoetokenunpermute_moefinalizeroutingv2_moefinalizeroutingv2","moetokenunpermute"]}]}]}],[{"p":["aclnnascendquantv3_ascendquantv2aicore_ascendquantv2","aclnndynamicquantv2_dynamicquant_dynamicquant","aclnndynamicquantv2_dynamicquantv2_dynamicquantv2","dynamicmxquant"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["swiglu","swiglugroupquant"]},{"p":["aclnnascendquantv3_ascendquantv2aicore_ascendquantv2","aclnndynamicquantv2_dynamicquant_dynamicquant","aclnndynamicquantv2_dynamicquantv2_dynamicquantv2","dynamicmxquant"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]}]]},{"p":["aclnnadd_addaicore_add","aclnnforeachaddlistv2_foreachaddlistv2_foreachaddlist"]}]},{"from":36,"to":38,"attn":"sfa","mlp":"moe","engram":false,"steps":[{"p":["rmsnorm","addrmsnormbias"]},{"p":["mlaprologv3"],"i":[{"p":["aclnnascendquantv3_ascendquantv2aicore_ascendquantv2","aclnndynamicquantv2_dynamicquant_dynamicquant","aclnndynamicquantv2_dynamicquantv2_dynamicquantv2","dynamicmxquant"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"a":[[{"p":["rmsnorm"]},{"p":["dynamicblockquant"]},{"p":["aclnncat_concatd_concatd"]},{"p":["aclnnscatterndupdate_scatterndupdateaicore_scatterndupdate","reshapeandcachendkernel","scatterpacache"]}],[{"p":["rmsnorm"]},{"p":["aclnnascendquantv3_ascendquantv2aicore_ascendquantv2","aclnndynamicquantv2_dynamicquant_dynamicquant","aclnndynamicquantv2_dynamicquantv2_dynamicquantv2","dynamicmxquant"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"a":[[{"p":["interleaverope","aclnnrotarypositionembedding_rotarypositionembedding_rotarypositionembedding"]}],[{"p":["batch_matmul_transpose","aclnnbatchmatmul_batchmatmulnd_batchmatmulv2","aclnntransposebatchmatmul_transposebatchmatmul_transposebatchmatmul"]}]]}]]}]},{"p":["aclnncontiguous_transposeaicore_transpose"]},{"p":["sparseflashattention","kvquantsparseflashattention"]},{"p":["batch_matmul_transpose","aclnnbatchmatmul_batchmatmulnd_batchmatmulv2","aclnntransposebatchmatmul_transposebatchmatmul_transposebatchmatmul"]},{"p":["aclnnascendquantv3_ascendquantv2aicore_ascendquantv2","aclnndynamicquantv2_dynamicquant_dynamicquant","aclnndynamicquantv2_dynamicquantv2_dynamicquantv2","dynamicmxquant"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["addrmsnormbias"]},{"a":[[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmm_matmulv3common_matmulv3","aclnnmatmul_matmulv3common_matmulv3"]},{"p":["moegatingtopk","aclnnmoegatingtopk_moegatingtopk_moegatingtopk"]},{"p":["dispatchffncombine"],"i":[{"p":["moedistributedispatchv3","moedistributedispatchv2","moedistributedispatchv2mc2aicpukernel"],"i":[{"p":["aclnnmoetokenpermute_moeinitroutingv2_moeinitroutingv2"]},{"p":["aclnnmoeinitroutingv3_moeinitroutingv3_moeinitroutingv3"]}]},{"p":["aclnngroupedmatmulswigluquantweightnzv2_groupedmatmulswigluquantv2_groupedmatmulswigluquantv2","aclnngroupedmatmulswigluquantweightnz_groupedmatmulswigluquant_groupedmatmulswigluquant"]},{"p":["aclnngroupedmatmulweightnz_groupedmatmul_groupedmatmul"]},{"p":["moedistributecombinev3","moedistributecombinev2","moedistributecombinev2mc2aicpukernel"],"i":[{"p":["aclnnmoetokenunpermute_moefinalizeroutingv2_moefinalizeroutingv2","moetokenunpermute"]}]}]}],[{"p":["aclnnascendquantv3_ascendquantv2aicore_ascendquantv2","aclnndynamicquantv2_dynamicquant_dynamicquant","aclnndynamicquantv2_dynamicquantv2_dynamicquantv2","dynamicmxquant"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["swiglu","swiglugroupquant"]},{"p":["aclnnascendquantv3_ascendquantv2aicore_ascendquantv2","aclnndynamicquantv2_dynamicquant_dynamicquant","aclnndynamicquantv2_dynamicquantv2_dynamicquantv2","dynamicmxquant"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]}]]},{"p":["aclnnadd_addaicore_add","aclnnforeachaddlistv2_foreachaddlistv2_foreachaddlist"]}]},{"from":39,"to":39,"attn":"dsa","mlp":"moe","engram":false,"steps":[{"p":["rmsnorm","addrmsnormbias"]},{"a":[[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3","aclnnmm_matmulv3common_matmulv3"]},{"p":["aclnnlayernormwithimplmode_layernormv3withimplmode_layernormv3","aclnnlayernormwithimplmode_layernormv4_layernormv4"]},{"p":["_triton_rope_siso"]},{"p":["aclnnascendquantv3_ascendquantv2aicore_ascendquantv2","aclnndynamicquantv2_dynamicquant_dynamicquant","aclnndynamicquantv2_dynamicquantv2_dynamicquantv2","dynamicmxquant"]}],[{"p":["mlaprologv3"],"i":[{"p":["aclnnascendquantv3_ascendquantv2aicore_ascendquantv2","aclnndynamicquantv2_dynamicquant_dynamicquant","aclnndynamicquantv2_dynamicquantv2_dynamicquantv2","dynamicmxquant"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"a":[[{"p":["rmsnorm"]},{"p":["dynamicblockquant"]},{"p":["aclnncat_concatd_concatd"]},{"p":["aclnnscatterndupdate_scatterndupdateaicore_scatterndupdate","reshapeandcachendkernel","scatterpacache"]}],[{"p":["rmsnorm"]},{"p":["aclnnascendquantv3_ascendquantv2aicore_ascendquantv2","aclnndynamicquantv2_dynamicquant_dynamicquant","aclnndynamicquantv2_dynamicquantv2_dynamicquantv2","dynamicmxquant"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"a":[[{"p":["interleaverope","aclnnrotarypositionembedding_rotarypositionembedding_rotarypositionembedding"]}],[{"p":["batch_matmul_transpose","aclnnbatchmatmul_batchmatmulnd_batchmatmulv2","aclnntransposebatchmatmul_transposebatchmatmul_transposebatchmatmul"]}]]}]]}]},{"a":[[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["_triton_rope_siso"]},{"p":["aclnnascendquantv3_ascendquantv2aicore_ascendquantv2","aclnndynamicquantv2_dynamicquant_dynamicquant","aclnndynamicquantv2_dynamicquantv2_dynamicquantv2","dynamicmxquant"]}],[{"p":["aclnncontiguous_transposeaicore_transpose"]}]]}],[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3","aclnnmm_matmulv3common_matmulv3"]}]]},{"p":["lightningindexer","quantlightningindexer"]},{"p":["sparseflashattention","kvquantsparseflashattention"]},{"p":["batch_matmul_transpose","aclnnbatchmatmul_batchmatmulnd_batchmatmulv2","aclnntransposebatchmatmul_transposebatchmatmul_transposebatchmatmul"]},{"p":["aclnnascendquantv3_ascendquantv2aicore_ascendquantv2","aclnndynamicquantv2_dynamicquant_dynamicquant","aclnndynamicquantv2_dynamicquantv2_dynamicquantv2","dynamicmxquant"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["addrmsnormbias"]},{"a":[[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmm_matmulv3common_matmulv3","aclnnmatmul_matmulv3common_matmulv3"]},{"p":["moegatingtopk","aclnnmoegatingtopk_moegatingtopk_moegatingtopk"]},{"p":["dispatchffncombine"],"i":[{"p":["moedistributedispatchv3","moedistributedispatchv2","moedistributedispatchv2mc2aicpukernel"],"i":[{"p":["aclnnmoetokenpermute_moeinitroutingv2_moeinitroutingv2"]},{"p":["aclnnmoeinitroutingv3_moeinitroutingv3_moeinitroutingv3"]}]},{"p":["aclnngroupedmatmulswigluquantweightnzv2_groupedmatmulswigluquantv2_groupedmatmulswigluquantv2","aclnngroupedmatmulswigluquantweightnz_groupedmatmulswigluquant_groupedmatmulswigluquant"]},{"p":["aclnngroupedmatmulweightnz_groupedmatmul_groupedmatmul"]},{"p":["moedistributecombinev3","moedistributecombinev2","moedistributecombinev2mc2aicpukernel"],"i":[{"p":["aclnnmoetokenunpermute_moefinalizeroutingv2_moefinalizeroutingv2","moetokenunpermute"]}]}]}],[{"p":["aclnnascendquantv3_ascendquantv2aicore_ascendquantv2","aclnndynamicquantv2_dynamicquant_dynamicquant","aclnndynamicquantv2_dynamicquantv2_dynamicquantv2","dynamicmxquant"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["swiglu","swiglugroupquant"]},{"p":["aclnnascendquantv3_ascendquantv2aicore_ascendquantv2","aclnndynamicquantv2_dynamicquant_dynamicquant","aclnndynamicquantv2_dynamicquantv2_dynamicquantv2","dynamicmxquant"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]}]]},{"p":["aclnnadd_addaicore_add","aclnnforeachaddlistv2_foreachaddlistv2_foreachaddlist"]}]},{"from":40,"to":42,"attn":"sfa","mlp":"moe","engram":false,"steps":[{"p":["rmsnorm","addrmsnormbias"]},{"p":["mlaprologv3"],"i":[{"p":["aclnnascendquantv3_ascendquantv2aicore_ascendquantv2","aclnndynamicquantv2_dynamicquant_dynamicquant","aclnndynamicquantv2_dynamicquantv2_dynamicquantv2","dynamicmxquant"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"a":[[{"p":["rmsnorm"]},{"p":["dynamicblockquant"]},{"p":["aclnncat_concatd_concatd"]},{"p":["aclnnscatterndupdate_scatterndupdateaicore_scatterndupdate","reshapeandcachendkernel","scatterpacache"]}],[{"p":["rmsnorm"]},{"p":["aclnnascendquantv3_ascendquantv2aicore_ascendquantv2","aclnndynamicquantv2_dynamicquant_dynamicquant","aclnndynamicquantv2_dynamicquantv2_dynamicquantv2","dynamicmxquant"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"a":[[{"p":["interleaverope","aclnnrotarypositionembedding_rotarypositionembedding_rotarypositionembedding"]}],[{"p":["batch_matmul_transpose","aclnnbatchmatmul_batchmatmulnd_batchmatmulv2","aclnntransposebatchmatmul_transposebatchmatmul_transposebatchmatmul"]}]]}]]}]},{"p":["aclnncontiguous_transposeaicore_transpose"]},{"p":["sparseflashattention","kvquantsparseflashattention"]},{"p":["batch_matmul_transpose","aclnnbatchmatmul_batchmatmulnd_batchmatmulv2","aclnntransposebatchmatmul_transposebatchmatmul_transposebatchmatmul"]},{"p":["aclnnascendquantv3_ascendquantv2aicore_ascendquantv2","aclnndynamicquantv2_dynamicquant_dynamicquant","aclnndynamicquantv2_dynamicquantv2_dynamicquantv2","dynamicmxquant"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["addrmsnormbias"]},{"a":[[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmm_matmulv3common_matmulv3","aclnnmatmul_matmulv3common_matmulv3"]},{"p":["moegatingtopk","aclnnmoegatingtopk_moegatingtopk_moegatingtopk"]},{"p":["dispatchffncombine"],"i":[{"p":["moedistributedispatchv3","moedistributedispatchv2","moedistributedispatchv2mc2aicpukernel"],"i":[{"p":["aclnnmoetokenpermute_moeinitroutingv2_moeinitroutingv2"]},{"p":["aclnnmoeinitroutingv3_moeinitroutingv3_moeinitroutingv3"]}]},{"p":["aclnngroupedmatmulswigluquantweightnzv2_groupedmatmulswigluquantv2_groupedmatmulswigluquantv2","aclnngroupedmatmulswigluquantweightnz_groupedmatmulswigluquant_groupedmatmulswigluquant"]},{"p":["aclnngroupedmatmulweightnz_groupedmatmul_groupedmatmul"]},{"p":["moedistributecombinev3","moedistributecombinev2","moedistributecombinev2mc2aicpukernel"],"i":[{"p":["aclnnmoetokenunpermute_moefinalizeroutingv2_moefinalizeroutingv2","moetokenunpermute"]}]}]}],[{"p":["aclnnascendquantv3_ascendquantv2aicore_ascendquantv2","aclnndynamicquantv2_dynamicquant_dynamicquant","aclnndynamicquantv2_dynamicquantv2_dynamicquantv2","dynamicmxquant"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["swiglu","swiglugroupquant"]},{"p":["aclnnascendquantv3_ascendquantv2aicore_ascendquantv2","aclnndynamicquantv2_dynamicquant_dynamicquant","aclnndynamicquantv2_dynamicquantv2_dynamicquantv2","dynamicmxquant"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]}]]},{"p":["aclnnadd_addaicore_add","aclnnforeachaddlistv2_foreachaddlistv2_foreachaddlist"]}]},{"from":43,"to":43,"attn":"dsa","mlp":"moe","engram":false,"steps":[{"p":["rmsnorm","addrmsnormbias"]},{"a":[[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3","aclnnmm_matmulv3common_matmulv3"]},{"p":["aclnnlayernormwithimplmode_layernormv3withimplmode_layernormv3","aclnnlayernormwithimplmode_layernormv4_layernormv4"]},{"p":["_triton_rope_siso"]},{"p":["aclnnascendquantv3_ascendquantv2aicore_ascendquantv2","aclnndynamicquantv2_dynamicquant_dynamicquant","aclnndynamicquantv2_dynamicquantv2_dynamicquantv2","dynamicmxquant"]}],[{"p":["mlaprologv3"],"i":[{"p":["aclnnascendquantv3_ascendquantv2aicore_ascendquantv2","aclnndynamicquantv2_dynamicquant_dynamicquant","aclnndynamicquantv2_dynamicquantv2_dynamicquantv2","dynamicmxquant"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"a":[[{"p":["rmsnorm"]},{"p":["dynamicblockquant"]},{"p":["aclnncat_concatd_concatd"]},{"p":["aclnnscatterndupdate_scatterndupdateaicore_scatterndupdate","reshapeandcachendkernel","scatterpacache"]}],[{"p":["rmsnorm"]},{"p":["aclnnascendquantv3_ascendquantv2aicore_ascendquantv2","aclnndynamicquantv2_dynamicquant_dynamicquant","aclnndynamicquantv2_dynamicquantv2_dynamicquantv2","dynamicmxquant"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"a":[[{"p":["interleaverope","aclnnrotarypositionembedding_rotarypositionembedding_rotarypositionembedding"]}],[{"p":["batch_matmul_transpose","aclnnbatchmatmul_batchmatmulnd_batchmatmulv2","aclnntransposebatchmatmul_transposebatchmatmul_transposebatchmatmul"]}]]}]]}]},{"a":[[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["_triton_rope_siso"]},{"p":["aclnnascendquantv3_ascendquantv2aicore_ascendquantv2","aclnndynamicquantv2_dynamicquant_dynamicquant","aclnndynamicquantv2_dynamicquantv2_dynamicquantv2","dynamicmxquant"]}],[{"p":["aclnncontiguous_transposeaicore_transpose"]}]]}],[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3","aclnnmm_matmulv3common_matmulv3"]}]]},{"p":["lightningindexer","quantlightningindexer"]},{"p":["sparseflashattention","kvquantsparseflashattention"]},{"p":["batch_matmul_transpose","aclnnbatchmatmul_batchmatmulnd_batchmatmulv2","aclnntransposebatchmatmul_transposebatchmatmul_transposebatchmatmul"]},{"p":["aclnnascendquantv3_ascendquantv2aicore_ascendquantv2","aclnndynamicquantv2_dynamicquant_dynamicquant","aclnndynamicquantv2_dynamicquantv2_dynamicquantv2","dynamicmxquant"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["addrmsnormbias"]},{"a":[[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmm_matmulv3common_matmulv3","aclnnmatmul_matmulv3common_matmulv3"]},{"p":["moegatingtopk","aclnnmoegatingtopk_moegatingtopk_moegatingtopk"]},{"p":["dispatchffncombine"],"i":[{"p":["moedistributedispatchv3","moedistributedispatchv2","moedistributedispatchv2mc2aicpukernel"],"i":[{"p":["aclnnmoetokenpermute_moeinitroutingv2_moeinitroutingv2"]},{"p":["aclnnmoeinitroutingv3_moeinitroutingv3_moeinitroutingv3"]}]},{"p":["aclnngroupedmatmulswigluquantweightnzv2_groupedmatmulswigluquantv2_groupedmatmulswigluquantv2","aclnngroupedmatmulswigluquantweightnz_groupedmatmulswigluquant_groupedmatmulswigluquant"]},{"p":["aclnngroupedmatmulweightnz_groupedmatmul_groupedmatmul"]},{"p":["moedistributecombinev3","moedistributecombinev2","moedistributecombinev2mc2aicpukernel"],"i":[{"p":["aclnnmoetokenunpermute_moefinalizeroutingv2_moefinalizeroutingv2","moetokenunpermute"]}]}]}],[{"p":["aclnnascendquantv3_ascendquantv2aicore_ascendquantv2","aclnndynamicquantv2_dynamicquant_dynamicquant","aclnndynamicquantv2_dynamicquantv2_dynamicquantv2","dynamicmxquant"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["swiglu","swiglugroupquant"]},{"p":["aclnnascendquantv3_ascendquantv2aicore_ascendquantv2","aclnndynamicquantv2_dynamicquant_dynamicquant","aclnndynamicquantv2_dynamicquantv2_dynamicquantv2","dynamicmxquant"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]}]]},{"p":["aclnnadd_addaicore_add","aclnnforeachaddlistv2_foreachaddlistv2_foreachaddlist"]}]},{"from":44,"to":46,"attn":"sfa","mlp":"moe","engram":false,"steps":[{"p":["rmsnorm","addrmsnormbias"]},{"p":["mlaprologv3"],"i":[{"p":["aclnnascendquantv3_ascendquantv2aicore_ascendquantv2","aclnndynamicquantv2_dynamicquant_dynamicquant","aclnndynamicquantv2_dynamicquantv2_dynamicquantv2","dynamicmxquant"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"a":[[{"p":["rmsnorm"]},{"p":["dynamicblockquant"]},{"p":["aclnncat_concatd_concatd"]},{"p":["aclnnscatterndupdate_scatterndupdateaicore_scatterndupdate","reshapeandcachendkernel","scatterpacache"]}],[{"p":["rmsnorm"]},{"p":["aclnnascendquantv3_ascendquantv2aicore_ascendquantv2","aclnndynamicquantv2_dynamicquant_dynamicquant","aclnndynamicquantv2_dynamicquantv2_dynamicquantv2","dynamicmxquant"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"a":[[{"p":["interleaverope","aclnnrotarypositionembedding_rotarypositionembedding_rotarypositionembedding"]}],[{"p":["batch_matmul_transpose","aclnnbatchmatmul_batchmatmulnd_batchmatmulv2","aclnntransposebatchmatmul_transposebatchmatmul_transposebatchmatmul"]}]]}]]}]},{"p":["aclnncontiguous_transposeaicore_transpose"]},{"p":["sparseflashattention","kvquantsparseflashattention"]},{"p":["batch_matmul_transpose","aclnnbatchmatmul_batchmatmulnd_batchmatmulv2","aclnntransposebatchmatmul_transposebatchmatmul_transposebatchmatmul"]},{"p":["aclnnascendquantv3_ascendquantv2aicore_ascendquantv2","aclnndynamicquantv2_dynamicquant_dynamicquant","aclnndynamicquantv2_dynamicquantv2_dynamicquantv2","dynamicmxquant"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["addrmsnormbias"]},{"a":[[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmm_matmulv3common_matmulv3","aclnnmatmul_matmulv3common_matmulv3"]},{"p":["moegatingtopk","aclnnmoegatingtopk_moegatingtopk_moegatingtopk"]},{"p":["dispatchffncombine"],"i":[{"p":["moedistributedispatchv3","moedistributedispatchv2","moedistributedispatchv2mc2aicpukernel"],"i":[{"p":["aclnnmoetokenpermute_moeinitroutingv2_moeinitroutingv2"]},{"p":["aclnnmoeinitroutingv3_moeinitroutingv3_moeinitroutingv3"]}]},{"p":["aclnngroupedmatmulswigluquantweightnzv2_groupedmatmulswigluquantv2_groupedmatmulswigluquantv2","aclnngroupedmatmulswigluquantweightnz_groupedmatmulswigluquant_groupedmatmulswigluquant"]},{"p":["aclnngroupedmatmulweightnz_groupedmatmul_groupedmatmul"]},{"p":["moedistributecombinev3","moedistributecombinev2","moedistributecombinev2mc2aicpukernel"],"i":[{"p":["aclnnmoetokenunpermute_moefinalizeroutingv2_moefinalizeroutingv2","moetokenunpermute"]}]}]}],[{"p":["aclnnascendquantv3_ascendquantv2aicore_ascendquantv2","aclnndynamicquantv2_dynamicquant_dynamicquant","aclnndynamicquantv2_dynamicquantv2_dynamicquantv2","dynamicmxquant"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["swiglu","swiglugroupquant"]},{"p":["aclnnascendquantv3_ascendquantv2aicore_ascendquantv2","aclnndynamicquantv2_dynamicquant_dynamicquant","aclnndynamicquantv2_dynamicquantv2_dynamicquantv2","dynamicmxquant"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]}]]},{"p":["aclnnadd_addaicore_add","aclnnforeachaddlistv2_foreachaddlistv2_foreachaddlist"]}]},{"from":47,"to":47,"attn":"dsa","mlp":"moe","engram":false,"steps":[{"p":["rmsnorm","addrmsnormbias"]},{"a":[[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3","aclnnmm_matmulv3common_matmulv3"]},{"p":["aclnnlayernormwithimplmode_layernormv3withimplmode_layernormv3","aclnnlayernormwithimplmode_layernormv4_layernormv4"]},{"p":["_triton_rope_siso"]},{"p":["aclnnascendquantv3_ascendquantv2aicore_ascendquantv2","aclnndynamicquantv2_dynamicquant_dynamicquant","aclnndynamicquantv2_dynamicquantv2_dynamicquantv2","dynamicmxquant"]}],[{"p":["mlaprologv3"],"i":[{"p":["aclnnascendquantv3_ascendquantv2aicore_ascendquantv2","aclnndynamicquantv2_dynamicquant_dynamicquant","aclnndynamicquantv2_dynamicquantv2_dynamicquantv2","dynamicmxquant"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"a":[[{"p":["rmsnorm"]},{"p":["dynamicblockquant"]},{"p":["aclnncat_concatd_concatd"]},{"p":["aclnnscatterndupdate_scatterndupdateaicore_scatterndupdate","reshapeandcachendkernel","scatterpacache"]}],[{"p":["rmsnorm"]},{"p":["aclnnascendquantv3_ascendquantv2aicore_ascendquantv2","aclnndynamicquantv2_dynamicquant_dynamicquant","aclnndynamicquantv2_dynamicquantv2_dynamicquantv2","dynamicmxquant"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"a":[[{"p":["interleaverope","aclnnrotarypositionembedding_rotarypositionembedding_rotarypositionembedding"]}],[{"p":["batch_matmul_transpose","aclnnbatchmatmul_batchmatmulnd_batchmatmulv2","aclnntransposebatchmatmul_transposebatchmatmul_transposebatchmatmul"]}]]}]]}]},{"a":[[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["_triton_rope_siso"]},{"p":["aclnnascendquantv3_ascendquantv2aicore_ascendquantv2","aclnndynamicquantv2_dynamicquant_dynamicquant","aclnndynamicquantv2_dynamicquantv2_dynamicquantv2","dynamicmxquant"]}],[{"p":["aclnncontiguous_transposeaicore_transpose"]}]]}],[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3","aclnnmm_matmulv3common_matmulv3"]}]]},{"p":["lightningindexer","quantlightningindexer"]},{"p":["sparseflashattention","kvquantsparseflashattention"]},{"p":["batch_matmul_transpose","aclnnbatchmatmul_batchmatmulnd_batchmatmulv2","aclnntransposebatchmatmul_transposebatchmatmul_transposebatchmatmul"]},{"p":["aclnnascendquantv3_ascendquantv2aicore_ascendquantv2","aclnndynamicquantv2_dynamicquant_dynamicquant","aclnndynamicquantv2_dynamicquantv2_dynamicquantv2","dynamicmxquant"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["addrmsnormbias"]},{"a":[[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmm_matmulv3common_matmulv3","aclnnmatmul_matmulv3common_matmulv3"]},{"p":["moegatingtopk","aclnnmoegatingtopk_moegatingtopk_moegatingtopk"]},{"p":["dispatchffncombine"],"i":[{"p":["moedistributedispatchv3","moedistributedispatchv2","moedistributedispatchv2mc2aicpukernel"],"i":[{"p":["aclnnmoetokenpermute_moeinitroutingv2_moeinitroutingv2"]},{"p":["aclnnmoeinitroutingv3_moeinitroutingv3_moeinitroutingv3"]}]},{"p":["aclnngroupedmatmulswigluquantweightnzv2_groupedmatmulswigluquantv2_groupedmatmulswigluquantv2","aclnngroupedmatmulswigluquantweightnz_groupedmatmulswigluquant_groupedmatmulswigluquant"]},{"p":["aclnngroupedmatmulweightnz_groupedmatmul_groupedmatmul"]},{"p":["moedistributecombinev3","moedistributecombinev2","moedistributecombinev2mc2aicpukernel"],"i":[{"p":["aclnnmoetokenunpermute_moefinalizeroutingv2_moefinalizeroutingv2","moetokenunpermute"]}]}]}],[{"p":["aclnnascendquantv3_ascendquantv2aicore_ascendquantv2","aclnndynamicquantv2_dynamicquant_dynamicquant","aclnndynamicquantv2_dynamicquantv2_dynamicquantv2","dynamicmxquant"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["swiglu","swiglugroupquant"]},{"p":["aclnnascendquantv3_ascendquantv2aicore_ascendquantv2","aclnndynamicquantv2_dynamicquant_dynamicquant","aclnndynamicquantv2_dynamicquantv2_dynamicquantv2","dynamicmxquant"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]}]]},{"p":["aclnnadd_addaicore_add","aclnnforeachaddlistv2_foreachaddlistv2_foreachaddlist"]}]},{"from":48,"to":50,"attn":"sfa","mlp":"moe","engram":false,"steps":[{"p":["rmsnorm","addrmsnormbias"]},{"p":["mlaprologv3"],"i":[{"p":["aclnnascendquantv3_ascendquantv2aicore_ascendquantv2","aclnndynamicquantv2_dynamicquant_dynamicquant","aclnndynamicquantv2_dynamicquantv2_dynamicquantv2","dynamicmxquant"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"a":[[{"p":["rmsnorm"]},{"p":["dynamicblockquant"]},{"p":["aclnncat_concatd_concatd"]},{"p":["aclnnscatterndupdate_scatterndupdateaicore_scatterndupdate","reshapeandcachendkernel","scatterpacache"]}],[{"p":["rmsnorm"]},{"p":["aclnnascendquantv3_ascendquantv2aicore_ascendquantv2","aclnndynamicquantv2_dynamicquant_dynamicquant","aclnndynamicquantv2_dynamicquantv2_dynamicquantv2","dynamicmxquant"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"a":[[{"p":["interleaverope","aclnnrotarypositionembedding_rotarypositionembedding_rotarypositionembedding"]}],[{"p":["batch_matmul_transpose","aclnnbatchmatmul_batchmatmulnd_batchmatmulv2","aclnntransposebatchmatmul_transposebatchmatmul_transposebatchmatmul"]}]]}]]}]},{"p":["aclnncontiguous_transposeaicore_transpose"]},{"p":["sparseflashattention","kvquantsparseflashattention"]},{"p":["batch_matmul_transpose","aclnnbatchmatmul_batchmatmulnd_batchmatmulv2","aclnntransposebatchmatmul_transposebatchmatmul_transposebatchmatmul"]},{"p":["aclnnascendquantv3_ascendquantv2aicore_ascendquantv2","aclnndynamicquantv2_dynamicquant_dynamicquant","aclnndynamicquantv2_dynamicquantv2_dynamicquantv2","dynamicmxquant"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["addrmsnormbias"]},{"a":[[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmm_matmulv3common_matmulv3","aclnnmatmul_matmulv3common_matmulv3"]},{"p":["moegatingtopk","aclnnmoegatingtopk_moegatingtopk_moegatingtopk"]},{"p":["dispatchffncombine"],"i":[{"p":["moedistributedispatchv3","moedistributedispatchv2","moedistributedispatchv2mc2aicpukernel"],"i":[{"p":["aclnnmoetokenpermute_moeinitroutingv2_moeinitroutingv2"]},{"p":["aclnnmoeinitroutingv3_moeinitroutingv3_moeinitroutingv3"]}]},{"p":["aclnngroupedmatmulswigluquantweightnzv2_groupedmatmulswigluquantv2_groupedmatmulswigluquantv2","aclnngroupedmatmulswigluquantweightnz_groupedmatmulswigluquant_groupedmatmulswigluquant"]},{"p":["aclnngroupedmatmulweightnz_groupedmatmul_groupedmatmul"]},{"p":["moedistributecombinev3","moedistributecombinev2","moedistributecombinev2mc2aicpukernel"],"i":[{"p":["aclnnmoetokenunpermute_moefinalizeroutingv2_moefinalizeroutingv2","moetokenunpermute"]}]}]}],[{"p":["aclnnascendquantv3_ascendquantv2aicore_ascendquantv2","aclnndynamicquantv2_dynamicquant_dynamicquant","aclnndynamicquantv2_dynamicquantv2_dynamicquantv2","dynamicmxquant"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["swiglu","swiglugroupquant"]},{"p":["aclnnascendquantv3_ascendquantv2aicore_ascendquantv2","aclnndynamicquantv2_dynamicquant_dynamicquant","aclnndynamicquantv2_dynamicquantv2_dynamicquantv2","dynamicmxquant"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]}]]},{"p":["aclnnadd_addaicore_add","aclnnforeachaddlistv2_foreachaddlistv2_foreachaddlist"]}]},{"from":51,"to":51,"attn":"dsa","mlp":"moe","engram":false,"steps":[{"p":["rmsnorm","addrmsnormbias"]},{"a":[[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3","aclnnmm_matmulv3common_matmulv3"]},{"p":["aclnnlayernormwithimplmode_layernormv3withimplmode_layernormv3","aclnnlayernormwithimplmode_layernormv4_layernormv4"]},{"p":["_triton_rope_siso"]},{"p":["aclnnascendquantv3_ascendquantv2aicore_ascendquantv2","aclnndynamicquantv2_dynamicquant_dynamicquant","aclnndynamicquantv2_dynamicquantv2_dynamicquantv2","dynamicmxquant"]}],[{"p":["mlaprologv3"],"i":[{"p":["aclnnascendquantv3_ascendquantv2aicore_ascendquantv2","aclnndynamicquantv2_dynamicquant_dynamicquant","aclnndynamicquantv2_dynamicquantv2_dynamicquantv2","dynamicmxquant"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"a":[[{"p":["rmsnorm"]},{"p":["dynamicblockquant"]},{"p":["aclnncat_concatd_concatd"]},{"p":["aclnnscatterndupdate_scatterndupdateaicore_scatterndupdate","reshapeandcachendkernel","scatterpacache"]}],[{"p":["rmsnorm"]},{"p":["aclnnascendquantv3_ascendquantv2aicore_ascendquantv2","aclnndynamicquantv2_dynamicquant_dynamicquant","aclnndynamicquantv2_dynamicquantv2_dynamicquantv2","dynamicmxquant"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"a":[[{"p":["interleaverope","aclnnrotarypositionembedding_rotarypositionembedding_rotarypositionembedding"]}],[{"p":["batch_matmul_transpose","aclnnbatchmatmul_batchmatmulnd_batchmatmulv2","aclnntransposebatchmatmul_transposebatchmatmul_transposebatchmatmul"]}]]}]]}]},{"a":[[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["_triton_rope_siso"]},{"p":["aclnnascendquantv3_ascendquantv2aicore_ascendquantv2","aclnndynamicquantv2_dynamicquant_dynamicquant","aclnndynamicquantv2_dynamicquantv2_dynamicquantv2","dynamicmxquant"]}],[{"p":["aclnncontiguous_transposeaicore_transpose"]}]]}],[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3","aclnnmm_matmulv3common_matmulv3"]}]]},{"p":["lightningindexer","quantlightningindexer"]},{"p":["sparseflashattention","kvquantsparseflashattention"]},{"p":["batch_matmul_transpose","aclnnbatchmatmul_batchmatmulnd_batchmatmulv2","aclnntransposebatchmatmul_transposebatchmatmul_transposebatchmatmul"]},{"p":["aclnnascendquantv3_ascendquantv2aicore_ascendquantv2","aclnndynamicquantv2_dynamicquant_dynamicquant","aclnndynamicquantv2_dynamicquantv2_dynamicquantv2","dynamicmxquant"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["addrmsnormbias"]},{"a":[[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmm_matmulv3common_matmulv3","aclnnmatmul_matmulv3common_matmulv3"]},{"p":["moegatingtopk","aclnnmoegatingtopk_moegatingtopk_moegatingtopk"]},{"p":["dispatchffncombine"],"i":[{"p":["moedistributedispatchv3","moedistributedispatchv2","moedistributedispatchv2mc2aicpukernel"],"i":[{"p":["aclnnmoetokenpermute_moeinitroutingv2_moeinitroutingv2"]},{"p":["aclnnmoeinitroutingv3_moeinitroutingv3_moeinitroutingv3"]}]},{"p":["aclnngroupedmatmulswigluquantweightnzv2_groupedmatmulswigluquantv2_groupedmatmulswigluquantv2","aclnngroupedmatmulswigluquantweightnz_groupedmatmulswigluquant_groupedmatmulswigluquant"]},{"p":["aclnngroupedmatmulweightnz_groupedmatmul_groupedmatmul"]},{"p":["moedistributecombinev3","moedistributecombinev2","moedistributecombinev2mc2aicpukernel"],"i":[{"p":["aclnnmoetokenunpermute_moefinalizeroutingv2_moefinalizeroutingv2","moetokenunpermute"]}]}]}],[{"p":["aclnnascendquantv3_ascendquantv2aicore_ascendquantv2","aclnndynamicquantv2_dynamicquant_dynamicquant","aclnndynamicquantv2_dynamicquantv2_dynamicquantv2","dynamicmxquant"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["swiglu","swiglugroupquant"]},{"p":["aclnnascendquantv3_ascendquantv2aicore_ascendquantv2","aclnndynamicquantv2_dynamicquant_dynamicquant","aclnndynamicquantv2_dynamicquantv2_dynamicquantv2","dynamicmxquant"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]}]]},{"p":["aclnnadd_addaicore_add","aclnnforeachaddlistv2_foreachaddlistv2_foreachaddlist"]}]},{"from":52,"to":54,"attn":"sfa","mlp":"moe","engram":false,"steps":[{"p":["rmsnorm","addrmsnormbias"]},{"p":["mlaprologv3"],"i":[{"p":["aclnnascendquantv3_ascendquantv2aicore_ascendquantv2","aclnndynamicquantv2_dynamicquant_dynamicquant","aclnndynamicquantv2_dynamicquantv2_dynamicquantv2","dynamicmxquant"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"a":[[{"p":["rmsnorm"]},{"p":["dynamicblockquant"]},{"p":["aclnncat_concatd_concatd"]},{"p":["aclnnscatterndupdate_scatterndupdateaicore_scatterndupdate","reshapeandcachendkernel","scatterpacache"]}],[{"p":["rmsnorm"]},{"p":["aclnnascendquantv3_ascendquantv2aicore_ascendquantv2","aclnndynamicquantv2_dynamicquant_dynamicquant","aclnndynamicquantv2_dynamicquantv2_dynamicquantv2","dynamicmxquant"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"a":[[{"p":["interleaverope","aclnnrotarypositionembedding_rotarypositionembedding_rotarypositionembedding"]}],[{"p":["batch_matmul_transpose","aclnnbatchmatmul_batchmatmulnd_batchmatmulv2","aclnntransposebatchmatmul_transposebatchmatmul_transposebatchmatmul"]}]]}]]}]},{"p":["aclnncontiguous_transposeaicore_transpose"]},{"p":["sparseflashattention","kvquantsparseflashattention"]},{"p":["batch_matmul_transpose","aclnnbatchmatmul_batchmatmulnd_batchmatmulv2","aclnntransposebatchmatmul_transposebatchmatmul_transposebatchmatmul"]},{"p":["aclnnascendquantv3_ascendquantv2aicore_ascendquantv2","aclnndynamicquantv2_dynamicquant_dynamicquant","aclnndynamicquantv2_dynamicquantv2_dynamicquantv2","dynamicmxquant"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["addrmsnormbias"]},{"a":[[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmm_matmulv3common_matmulv3","aclnnmatmul_matmulv3common_matmulv3"]},{"p":["moegatingtopk","aclnnmoegatingtopk_moegatingtopk_moegatingtopk"]},{"p":["dispatchffncombine"],"i":[{"p":["moedistributedispatchv3","moedistributedispatchv2","moedistributedispatchv2mc2aicpukernel"],"i":[{"p":["aclnnmoetokenpermute_moeinitroutingv2_moeinitroutingv2"]},{"p":["aclnnmoeinitroutingv3_moeinitroutingv3_moeinitroutingv3"]}]},{"p":["aclnngroupedmatmulswigluquantweightnzv2_groupedmatmulswigluquantv2_groupedmatmulswigluquantv2","aclnngroupedmatmulswigluquantweightnz_groupedmatmulswigluquant_groupedmatmulswigluquant"]},{"p":["aclnngroupedmatmulweightnz_groupedmatmul_groupedmatmul"]},{"p":["moedistributecombinev3","moedistributecombinev2","moedistributecombinev2mc2aicpukernel"],"i":[{"p":["aclnnmoetokenunpermute_moefinalizeroutingv2_moefinalizeroutingv2","moetokenunpermute"]}]}]}],[{"p":["aclnnascendquantv3_ascendquantv2aicore_ascendquantv2","aclnndynamicquantv2_dynamicquant_dynamicquant","aclnndynamicquantv2_dynamicquantv2_dynamicquantv2","dynamicmxquant"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["swiglu","swiglugroupquant"]},{"p":["aclnnascendquantv3_ascendquantv2aicore_ascendquantv2","aclnndynamicquantv2_dynamicquant_dynamicquant","aclnndynamicquantv2_dynamicquantv2_dynamicquantv2","dynamicmxquant"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]}]]},{"p":["aclnnadd_addaicore_add","aclnnforeachaddlistv2_foreachaddlistv2_foreachaddlist"]}]},{"from":55,"to":55,"attn":"dsa","mlp":"moe","engram":false,"steps":[{"p":["rmsnorm","addrmsnormbias"]},{"a":[[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3","aclnnmm_matmulv3common_matmulv3"]},{"p":["aclnnlayernormwithimplmode_layernormv3withimplmode_layernormv3","aclnnlayernormwithimplmode_layernormv4_layernormv4"]},{"p":["_triton_rope_siso"]},{"p":["aclnnascendquantv3_ascendquantv2aicore_ascendquantv2","aclnndynamicquantv2_dynamicquant_dynamicquant","aclnndynamicquantv2_dynamicquantv2_dynamicquantv2","dynamicmxquant"]}],[{"p":["mlaprologv3"],"i":[{"p":["aclnnascendquantv3_ascendquantv2aicore_ascendquantv2","aclnndynamicquantv2_dynamicquant_dynamicquant","aclnndynamicquantv2_dynamicquantv2_dynamicquantv2","dynamicmxquant"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"a":[[{"p":["rmsnorm"]},{"p":["dynamicblockquant"]},{"p":["aclnncat_concatd_concatd"]},{"p":["aclnnscatterndupdate_scatterndupdateaicore_scatterndupdate","reshapeandcachendkernel","scatterpacache"]}],[{"p":["rmsnorm"]},{"p":["aclnnascendquantv3_ascendquantv2aicore_ascendquantv2","aclnndynamicquantv2_dynamicquant_dynamicquant","aclnndynamicquantv2_dynamicquantv2_dynamicquantv2","dynamicmxquant"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"a":[[{"p":["interleaverope","aclnnrotarypositionembedding_rotarypositionembedding_rotarypositionembedding"]}],[{"p":["batch_matmul_transpose","aclnnbatchmatmul_batchmatmulnd_batchmatmulv2","aclnntransposebatchmatmul_transposebatchmatmul_transposebatchmatmul"]}]]}]]}]},{"a":[[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["_triton_rope_siso"]},{"p":["aclnnascendquantv3_ascendquantv2aicore_ascendquantv2","aclnndynamicquantv2_dynamicquant_dynamicquant","aclnndynamicquantv2_dynamicquantv2_dynamicquantv2","dynamicmxquant"]}],[{"p":["aclnncontiguous_transposeaicore_transpose"]}]]}],[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3","aclnnmm_matmulv3common_matmulv3"]}]]},{"p":["lightningindexer","quantlightningindexer"]},{"p":["sparseflashattention","kvquantsparseflashattention"]},{"p":["batch_matmul_transpose","aclnnbatchmatmul_batchmatmulnd_batchmatmulv2","aclnntransposebatchmatmul_transposebatchmatmul_transposebatchmatmul"]},{"p":["aclnnascendquantv3_ascendquantv2aicore_ascendquantv2","aclnndynamicquantv2_dynamicquant_dynamicquant","aclnndynamicquantv2_dynamicquantv2_dynamicquantv2","dynamicmxquant"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["addrmsnormbias"]},{"a":[[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmm_matmulv3common_matmulv3","aclnnmatmul_matmulv3common_matmulv3"]},{"p":["moegatingtopk","aclnnmoegatingtopk_moegatingtopk_moegatingtopk"]},{"p":["dispatchffncombine"],"i":[{"p":["moedistributedispatchv3","moedistributedispatchv2","moedistributedispatchv2mc2aicpukernel"],"i":[{"p":["aclnnmoetokenpermute_moeinitroutingv2_moeinitroutingv2"]},{"p":["aclnnmoeinitroutingv3_moeinitroutingv3_moeinitroutingv3"]}]},{"p":["aclnngroupedmatmulswigluquantweightnzv2_groupedmatmulswigluquantv2_groupedmatmulswigluquantv2","aclnngroupedmatmulswigluquantweightnz_groupedmatmulswigluquant_groupedmatmulswigluquant"]},{"p":["aclnngroupedmatmulweightnz_groupedmatmul_groupedmatmul"]},{"p":["moedistributecombinev3","moedistributecombinev2","moedistributecombinev2mc2aicpukernel"],"i":[{"p":["aclnnmoetokenunpermute_moefinalizeroutingv2_moefinalizeroutingv2","moetokenunpermute"]}]}]}],[{"p":["aclnnascendquantv3_ascendquantv2aicore_ascendquantv2","aclnndynamicquantv2_dynamicquant_dynamicquant","aclnndynamicquantv2_dynamicquantv2_dynamicquantv2","dynamicmxquant"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["swiglu","swiglugroupquant"]},{"p":["aclnnascendquantv3_ascendquantv2aicore_ascendquantv2","aclnndynamicquantv2_dynamicquant_dynamicquant","aclnndynamicquantv2_dynamicquantv2_dynamicquantv2","dynamicmxquant"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]}]]},{"p":["aclnnadd_addaicore_add","aclnnforeachaddlistv2_foreachaddlistv2_foreachaddlist"]}]},{"from":56,"to":58,"attn":"sfa","mlp":"moe","engram":false,"steps":[{"p":["rmsnorm","addrmsnormbias"]},{"p":["mlaprologv3"],"i":[{"p":["aclnnascendquantv3_ascendquantv2aicore_ascendquantv2","aclnndynamicquantv2_dynamicquant_dynamicquant","aclnndynamicquantv2_dynamicquantv2_dynamicquantv2","dynamicmxquant"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"a":[[{"p":["rmsnorm"]},{"p":["dynamicblockquant"]},{"p":["aclnncat_concatd_concatd"]},{"p":["aclnnscatterndupdate_scatterndupdateaicore_scatterndupdate","reshapeandcachendkernel","scatterpacache"]}],[{"p":["rmsnorm"]},{"p":["aclnnascendquantv3_ascendquantv2aicore_ascendquantv2","aclnndynamicquantv2_dynamicquant_dynamicquant","aclnndynamicquantv2_dynamicquantv2_dynamicquantv2","dynamicmxquant"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"a":[[{"p":["interleaverope","aclnnrotarypositionembedding_rotarypositionembedding_rotarypositionembedding"]}],[{"p":["batch_matmul_transpose","aclnnbatchmatmul_batchmatmulnd_batchmatmulv2","aclnntransposebatchmatmul_transposebatchmatmul_transposebatchmatmul"]}]]}]]}]},{"p":["aclnncontiguous_transposeaicore_transpose"]},{"p":["sparseflashattention","kvquantsparseflashattention"]},{"p":["batch_matmul_transpose","aclnnbatchmatmul_batchmatmulnd_batchmatmulv2","aclnntransposebatchmatmul_transposebatchmatmul_transposebatchmatmul"]},{"p":["aclnnascendquantv3_ascendquantv2aicore_ascendquantv2","aclnndynamicquantv2_dynamicquant_dynamicquant","aclnndynamicquantv2_dynamicquantv2_dynamicquantv2","dynamicmxquant"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["addrmsnormbias"]},{"a":[[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmm_matmulv3common_matmulv3","aclnnmatmul_matmulv3common_matmulv3"]},{"p":["moegatingtopk","aclnnmoegatingtopk_moegatingtopk_moegatingtopk"]},{"p":["dispatchffncombine"],"i":[{"p":["moedistributedispatchv3","moedistributedispatchv2","moedistributedispatchv2mc2aicpukernel"],"i":[{"p":["aclnnmoetokenpermute_moeinitroutingv2_moeinitroutingv2"]},{"p":["aclnnmoeinitroutingv3_moeinitroutingv3_moeinitroutingv3"]}]},{"p":["aclnngroupedmatmulswigluquantweightnzv2_groupedmatmulswigluquantv2_groupedmatmulswigluquantv2","aclnngroupedmatmulswigluquantweightnz_groupedmatmulswigluquant_groupedmatmulswigluquant"]},{"p":["aclnngroupedmatmulweightnz_groupedmatmul_groupedmatmul"]},{"p":["moedistributecombinev3","moedistributecombinev2","moedistributecombinev2mc2aicpukernel"],"i":[{"p":["aclnnmoetokenunpermute_moefinalizeroutingv2_moefinalizeroutingv2","moetokenunpermute"]}]}]}],[{"p":["aclnnascendquantv3_ascendquantv2aicore_ascendquantv2","aclnndynamicquantv2_dynamicquant_dynamicquant","aclnndynamicquantv2_dynamicquantv2_dynamicquantv2","dynamicmxquant"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["swiglu","swiglugroupquant"]},{"p":["aclnnascendquantv3_ascendquantv2aicore_ascendquantv2","aclnndynamicquantv2_dynamicquant_dynamicquant","aclnndynamicquantv2_dynamicquantv2_dynamicquantv2","dynamicmxquant"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]}]]},{"p":["aclnnadd_addaicore_add","aclnnforeachaddlistv2_foreachaddlistv2_foreachaddlist"]}]},{"from":59,"to":59,"attn":"dsa","mlp":"moe","engram":false,"steps":[{"p":["rmsnorm","addrmsnormbias"]},{"a":[[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3","aclnnmm_matmulv3common_matmulv3"]},{"p":["aclnnlayernormwithimplmode_layernormv3withimplmode_layernormv3","aclnnlayernormwithimplmode_layernormv4_layernormv4"]},{"p":["_triton_rope_siso"]},{"p":["aclnnascendquantv3_ascendquantv2aicore_ascendquantv2","aclnndynamicquantv2_dynamicquant_dynamicquant","aclnndynamicquantv2_dynamicquantv2_dynamicquantv2","dynamicmxquant"]}],[{"p":["mlaprologv3"],"i":[{"p":["aclnnascendquantv3_ascendquantv2aicore_ascendquantv2","aclnndynamicquantv2_dynamicquant_dynamicquant","aclnndynamicquantv2_dynamicquantv2_dynamicquantv2","dynamicmxquant"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"a":[[{"p":["rmsnorm"]},{"p":["dynamicblockquant"]},{"p":["aclnncat_concatd_concatd"]},{"p":["aclnnscatterndupdate_scatterndupdateaicore_scatterndupdate","reshapeandcachendkernel","scatterpacache"]}],[{"p":["rmsnorm"]},{"p":["aclnnascendquantv3_ascendquantv2aicore_ascendquantv2","aclnndynamicquantv2_dynamicquant_dynamicquant","aclnndynamicquantv2_dynamicquantv2_dynamicquantv2","dynamicmxquant"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"a":[[{"p":["interleaverope","aclnnrotarypositionembedding_rotarypositionembedding_rotarypositionembedding"]}],[{"p":["batch_matmul_transpose","aclnnbatchmatmul_batchmatmulnd_batchmatmulv2","aclnntransposebatchmatmul_transposebatchmatmul_transposebatchmatmul"]}]]}]]}]},{"a":[[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["_triton_rope_siso"]},{"p":["aclnnascendquantv3_ascendquantv2aicore_ascendquantv2","aclnndynamicquantv2_dynamicquant_dynamicquant","aclnndynamicquantv2_dynamicquantv2_dynamicquantv2","dynamicmxquant"]}],[{"p":["aclnncontiguous_transposeaicore_transpose"]}]]}],[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3","aclnnmm_matmulv3common_matmulv3"]}]]},{"p":["lightningindexer","quantlightningindexer"]},{"p":["sparseflashattention","kvquantsparseflashattention"]},{"p":["batch_matmul_transpose","aclnnbatchmatmul_batchmatmulnd_batchmatmulv2","aclnntransposebatchmatmul_transposebatchmatmul_transposebatchmatmul"]},{"p":["aclnnascendquantv3_ascendquantv2aicore_ascendquantv2","aclnndynamicquantv2_dynamicquant_dynamicquant","aclnndynamicquantv2_dynamicquantv2_dynamicquantv2","dynamicmxquant"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["addrmsnormbias"]},{"a":[[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmm_matmulv3common_matmulv3","aclnnmatmul_matmulv3common_matmulv3"]},{"p":["moegatingtopk","aclnnmoegatingtopk_moegatingtopk_moegatingtopk"]},{"p":["dispatchffncombine"],"i":[{"p":["moedistributedispatchv3","moedistributedispatchv2","moedistributedispatchv2mc2aicpukernel"],"i":[{"p":["aclnnmoetokenpermute_moeinitroutingv2_moeinitroutingv2"]},{"p":["aclnnmoeinitroutingv3_moeinitroutingv3_moeinitroutingv3"]}]},{"p":["aclnngroupedmatmulswigluquantweightnzv2_groupedmatmulswigluquantv2_groupedmatmulswigluquantv2","aclnngroupedmatmulswigluquantweightnz_groupedmatmulswigluquant_groupedmatmulswigluquant"]},{"p":["aclnngroupedmatmulweightnz_groupedmatmul_groupedmatmul"]},{"p":["moedistributecombinev3","moedistributecombinev2","moedistributecombinev2mc2aicpukernel"],"i":[{"p":["aclnnmoetokenunpermute_moefinalizeroutingv2_moefinalizeroutingv2","moetokenunpermute"]}]}]}],[{"p":["aclnnascendquantv3_ascendquantv2aicore_ascendquantv2","aclnndynamicquantv2_dynamicquant_dynamicquant","aclnndynamicquantv2_dynamicquantv2_dynamicquantv2","dynamicmxquant"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["swiglu","swiglugroupquant"]},{"p":["aclnnascendquantv3_ascendquantv2aicore_ascendquantv2","aclnndynamicquantv2_dynamicquant_dynamicquant","aclnndynamicquantv2_dynamicquantv2_dynamicquantv2","dynamicmxquant"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]}]]},{"p":["aclnnadd_addaicore_add","aclnnforeachaddlistv2_foreachaddlistv2_foreachaddlist"]}]},{"from":60,"to":62,"attn":"sfa","mlp":"moe","engram":false,"steps":[{"p":["rmsnorm","addrmsnormbias"]},{"p":["mlaprologv3"],"i":[{"p":["aclnnascendquantv3_ascendquantv2aicore_ascendquantv2","aclnndynamicquantv2_dynamicquant_dynamicquant","aclnndynamicquantv2_dynamicquantv2_dynamicquantv2","dynamicmxquant"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"a":[[{"p":["rmsnorm"]},{"p":["dynamicblockquant"]},{"p":["aclnncat_concatd_concatd"]},{"p":["aclnnscatterndupdate_scatterndupdateaicore_scatterndupdate","reshapeandcachendkernel","scatterpacache"]}],[{"p":["rmsnorm"]},{"p":["aclnnascendquantv3_ascendquantv2aicore_ascendquantv2","aclnndynamicquantv2_dynamicquant_dynamicquant","aclnndynamicquantv2_dynamicquantv2_dynamicquantv2","dynamicmxquant"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"a":[[{"p":["interleaverope","aclnnrotarypositionembedding_rotarypositionembedding_rotarypositionembedding"]}],[{"p":["batch_matmul_transpose","aclnnbatchmatmul_batchmatmulnd_batchmatmulv2","aclnntransposebatchmatmul_transposebatchmatmul_transposebatchmatmul"]}]]}]]}]},{"p":["aclnncontiguous_transposeaicore_transpose"]},{"p":["sparseflashattention","kvquantsparseflashattention"]},{"p":["batch_matmul_transpose","aclnnbatchmatmul_batchmatmulnd_batchmatmulv2","aclnntransposebatchmatmul_transposebatchmatmul_transposebatchmatmul"]},{"p":["aclnnascendquantv3_ascendquantv2aicore_ascendquantv2","aclnndynamicquantv2_dynamicquant_dynamicquant","aclnndynamicquantv2_dynamicquantv2_dynamicquantv2","dynamicmxquant"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["addrmsnormbias"]},{"a":[[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmm_matmulv3common_matmulv3","aclnnmatmul_matmulv3common_matmulv3"]},{"p":["moegatingtopk","aclnnmoegatingtopk_moegatingtopk_moegatingtopk"]},{"p":["dispatchffncombine"],"i":[{"p":["moedistributedispatchv3","moedistributedispatchv2","moedistributedispatchv2mc2aicpukernel"],"i":[{"p":["aclnnmoetokenpermute_moeinitroutingv2_moeinitroutingv2"]},{"p":["aclnnmoeinitroutingv3_moeinitroutingv3_moeinitroutingv3"]}]},{"p":["aclnngroupedmatmulswigluquantweightnzv2_groupedmatmulswigluquantv2_groupedmatmulswigluquantv2","aclnngroupedmatmulswigluquantweightnz_groupedmatmulswigluquant_groupedmatmulswigluquant"]},{"p":["aclnngroupedmatmulweightnz_groupedmatmul_groupedmatmul"]},{"p":["moedistributecombinev3","moedistributecombinev2","moedistributecombinev2mc2aicpukernel"],"i":[{"p":["aclnnmoetokenunpermute_moefinalizeroutingv2_moefinalizeroutingv2","moetokenunpermute"]}]}]}],[{"p":["aclnnascendquantv3_ascendquantv2aicore_ascendquantv2","aclnndynamicquantv2_dynamicquant_dynamicquant","aclnndynamicquantv2_dynamicquantv2_dynamicquantv2","dynamicmxquant"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["swiglu","swiglugroupquant"]},{"p":["aclnnascendquantv3_ascendquantv2aicore_ascendquantv2","aclnndynamicquantv2_dynamicquant_dynamicquant","aclnndynamicquantv2_dynamicquantv2_dynamicquantv2","dynamicmxquant"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]}]]},{"p":["aclnnadd_addaicore_add","aclnnforeachaddlistv2_foreachaddlistv2_foreachaddlist"]}]},{"from":63,"to":63,"attn":"dsa","mlp":"moe","engram":false,"steps":[{"p":["rmsnorm","addrmsnormbias"]},{"a":[[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3","aclnnmm_matmulv3common_matmulv3"]},{"p":["aclnnlayernormwithimplmode_layernormv3withimplmode_layernormv3","aclnnlayernormwithimplmode_layernormv4_layernormv4"]},{"p":["_triton_rope_siso"]},{"p":["aclnnascendquantv3_ascendquantv2aicore_ascendquantv2","aclnndynamicquantv2_dynamicquant_dynamicquant","aclnndynamicquantv2_dynamicquantv2_dynamicquantv2","dynamicmxquant"]}],[{"p":["mlaprologv3"],"i":[{"p":["aclnnascendquantv3_ascendquantv2aicore_ascendquantv2","aclnndynamicquantv2_dynamicquant_dynamicquant","aclnndynamicquantv2_dynamicquantv2_dynamicquantv2","dynamicmxquant"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"a":[[{"p":["rmsnorm"]},{"p":["dynamicblockquant"]},{"p":["aclnncat_concatd_concatd"]},{"p":["aclnnscatterndupdate_scatterndupdateaicore_scatterndupdate","reshapeandcachendkernel","scatterpacache"]}],[{"p":["rmsnorm"]},{"p":["aclnnascendquantv3_ascendquantv2aicore_ascendquantv2","aclnndynamicquantv2_dynamicquant_dynamicquant","aclnndynamicquantv2_dynamicquantv2_dynamicquantv2","dynamicmxquant"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"a":[[{"p":["interleaverope","aclnnrotarypositionembedding_rotarypositionembedding_rotarypositionembedding"]}],[{"p":["batch_matmul_transpose","aclnnbatchmatmul_batchmatmulnd_batchmatmulv2","aclnntransposebatchmatmul_transposebatchmatmul_transposebatchmatmul"]}]]}]]}]},{"a":[[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["_triton_rope_siso"]},{"p":["aclnnascendquantv3_ascendquantv2aicore_ascendquantv2","aclnndynamicquantv2_dynamicquant_dynamicquant","aclnndynamicquantv2_dynamicquantv2_dynamicquantv2","dynamicmxquant"]}],[{"p":["aclnncontiguous_transposeaicore_transpose"]}]]}],[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3","aclnnmm_matmulv3common_matmulv3"]}]]},{"p":["lightningindexer","quantlightningindexer"]},{"p":["sparseflashattention","kvquantsparseflashattention"]},{"p":["batch_matmul_transpose","aclnnbatchmatmul_batchmatmulnd_batchmatmulv2","aclnntransposebatchmatmul_transposebatchmatmul_transposebatchmatmul"]},{"p":["aclnnascendquantv3_ascendquantv2aicore_ascendquantv2","aclnndynamicquantv2_dynamicquant_dynamicquant","aclnndynamicquantv2_dynamicquantv2_dynamicquantv2","dynamicmxquant"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["addrmsnormbias"]},{"a":[[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmm_matmulv3common_matmulv3","aclnnmatmul_matmulv3common_matmulv3"]},{"p":["moegatingtopk","aclnnmoegatingtopk_moegatingtopk_moegatingtopk"]},{"p":["dispatchffncombine"],"i":[{"p":["moedistributedispatchv3","moedistributedispatchv2","moedistributedispatchv2mc2aicpukernel"],"i":[{"p":["aclnnmoetokenpermute_moeinitroutingv2_moeinitroutingv2"]},{"p":["aclnnmoeinitroutingv3_moeinitroutingv3_moeinitroutingv3"]}]},{"p":["aclnngroupedmatmulswigluquantweightnzv2_groupedmatmulswigluquantv2_groupedmatmulswigluquantv2","aclnngroupedmatmulswigluquantweightnz_groupedmatmulswigluquant_groupedmatmulswigluquant"]},{"p":["aclnngroupedmatmulweightnz_groupedmatmul_groupedmatmul"]},{"p":["moedistributecombinev3","moedistributecombinev2","moedistributecombinev2mc2aicpukernel"],"i":[{"p":["aclnnmoetokenunpermute_moefinalizeroutingv2_moefinalizeroutingv2","moetokenunpermute"]}]}]}],[{"p":["aclnnascendquantv3_ascendquantv2aicore_ascendquantv2","aclnndynamicquantv2_dynamicquant_dynamicquant","aclnndynamicquantv2_dynamicquantv2_dynamicquantv2","dynamicmxquant"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["swiglu","swiglugroupquant"]},{"p":["aclnnascendquantv3_ascendquantv2aicore_ascendquantv2","aclnndynamicquantv2_dynamicquant_dynamicquant","aclnndynamicquantv2_dynamicquantv2_dynamicquantv2","dynamicmxquant"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]}]]},{"p":["aclnnadd_addaicore_add","aclnnforeachaddlistv2_foreachaddlistv2_foreachaddlist"]}]},{"from":64,"to":66,"attn":"sfa","mlp":"moe","engram":false,"steps":[{"p":["rmsnorm","addrmsnormbias"]},{"p":["mlaprologv3"],"i":[{"p":["aclnnascendquantv3_ascendquantv2aicore_ascendquantv2","aclnndynamicquantv2_dynamicquant_dynamicquant","aclnndynamicquantv2_dynamicquantv2_dynamicquantv2","dynamicmxquant"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"a":[[{"p":["rmsnorm"]},{"p":["dynamicblockquant"]},{"p":["aclnncat_concatd_concatd"]},{"p":["aclnnscatterndupdate_scatterndupdateaicore_scatterndupdate","reshapeandcachendkernel","scatterpacache"]}],[{"p":["rmsnorm"]},{"p":["aclnnascendquantv3_ascendquantv2aicore_ascendquantv2","aclnndynamicquantv2_dynamicquant_dynamicquant","aclnndynamicquantv2_dynamicquantv2_dynamicquantv2","dynamicmxquant"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"a":[[{"p":["interleaverope","aclnnrotarypositionembedding_rotarypositionembedding_rotarypositionembedding"]}],[{"p":["batch_matmul_transpose","aclnnbatchmatmul_batchmatmulnd_batchmatmulv2","aclnntransposebatchmatmul_transposebatchmatmul_transposebatchmatmul"]}]]}]]}]},{"p":["aclnncontiguous_transposeaicore_transpose"]},{"p":["sparseflashattention","kvquantsparseflashattention"]},{"p":["batch_matmul_transpose","aclnnbatchmatmul_batchmatmulnd_batchmatmulv2","aclnntransposebatchmatmul_transposebatchmatmul_transposebatchmatmul"]},{"p":["aclnnascendquantv3_ascendquantv2aicore_ascendquantv2","aclnndynamicquantv2_dynamicquant_dynamicquant","aclnndynamicquantv2_dynamicquantv2_dynamicquantv2","dynamicmxquant"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["addrmsnormbias"]},{"a":[[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmm_matmulv3common_matmulv3","aclnnmatmul_matmulv3common_matmulv3"]},{"p":["moegatingtopk","aclnnmoegatingtopk_moegatingtopk_moegatingtopk"]},{"p":["dispatchffncombine"],"i":[{"p":["moedistributedispatchv3","moedistributedispatchv2","moedistributedispatchv2mc2aicpukernel"],"i":[{"p":["aclnnmoetokenpermute_moeinitroutingv2_moeinitroutingv2"]},{"p":["aclnnmoeinitroutingv3_moeinitroutingv3_moeinitroutingv3"]}]},{"p":["aclnngroupedmatmulswigluquantweightnzv2_groupedmatmulswigluquantv2_groupedmatmulswigluquantv2","aclnngroupedmatmulswigluquantweightnz_groupedmatmulswigluquant_groupedmatmulswigluquant"]},{"p":["aclnngroupedmatmulweightnz_groupedmatmul_groupedmatmul"]},{"p":["moedistributecombinev3","moedistributecombinev2","moedistributecombinev2mc2aicpukernel"],"i":[{"p":["aclnnmoetokenunpermute_moefinalizeroutingv2_moefinalizeroutingv2","moetokenunpermute"]}]}]}],[{"p":["aclnnascendquantv3_ascendquantv2aicore_ascendquantv2","aclnndynamicquantv2_dynamicquant_dynamicquant","aclnndynamicquantv2_dynamicquantv2_dynamicquantv2","dynamicmxquant"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["swiglu","swiglugroupquant"]},{"p":["aclnnascendquantv3_ascendquantv2aicore_ascendquantv2","aclnndynamicquantv2_dynamicquant_dynamicquant","aclnndynamicquantv2_dynamicquantv2_dynamicquantv2","dynamicmxquant"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]}]]},{"p":["aclnnadd_addaicore_add","aclnnforeachaddlistv2_foreachaddlistv2_foreachaddlist"]}]},{"from":67,"to":67,"attn":"dsa","mlp":"moe","engram":false,"steps":[{"p":["rmsnorm","addrmsnormbias"]},{"a":[[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3","aclnnmm_matmulv3common_matmulv3"]},{"p":["aclnnlayernormwithimplmode_layernormv3withimplmode_layernormv3","aclnnlayernormwithimplmode_layernormv4_layernormv4"]},{"p":["_triton_rope_siso"]},{"p":["aclnnascendquantv3_ascendquantv2aicore_ascendquantv2","aclnndynamicquantv2_dynamicquant_dynamicquant","aclnndynamicquantv2_dynamicquantv2_dynamicquantv2","dynamicmxquant"]}],[{"p":["mlaprologv3"],"i":[{"p":["aclnnascendquantv3_ascendquantv2aicore_ascendquantv2","aclnndynamicquantv2_dynamicquant_dynamicquant","aclnndynamicquantv2_dynamicquantv2_dynamicquantv2","dynamicmxquant"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"a":[[{"p":["rmsnorm"]},{"p":["dynamicblockquant"]},{"p":["aclnncat_concatd_concatd"]},{"p":["aclnnscatterndupdate_scatterndupdateaicore_scatterndupdate","reshapeandcachendkernel","scatterpacache"]}],[{"p":["rmsnorm"]},{"p":["aclnnascendquantv3_ascendquantv2aicore_ascendquantv2","aclnndynamicquantv2_dynamicquant_dynamicquant","aclnndynamicquantv2_dynamicquantv2_dynamicquantv2","dynamicmxquant"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"a":[[{"p":["interleaverope","aclnnrotarypositionembedding_rotarypositionembedding_rotarypositionembedding"]}],[{"p":["batch_matmul_transpose","aclnnbatchmatmul_batchmatmulnd_batchmatmulv2","aclnntransposebatchmatmul_transposebatchmatmul_transposebatchmatmul"]}]]}]]}]},{"a":[[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["_triton_rope_siso"]},{"p":["aclnnascendquantv3_ascendquantv2aicore_ascendquantv2","aclnndynamicquantv2_dynamicquant_dynamicquant","aclnndynamicquantv2_dynamicquantv2_dynamicquantv2","dynamicmxquant"]}],[{"p":["aclnncontiguous_transposeaicore_transpose"]}]]}],[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3","aclnnmm_matmulv3common_matmulv3"]}]]},{"p":["lightningindexer","quantlightningindexer"]},{"p":["sparseflashattention","kvquantsparseflashattention"]},{"p":["batch_matmul_transpose","aclnnbatchmatmul_batchmatmulnd_batchmatmulv2","aclnntransposebatchmatmul_transposebatchmatmul_transposebatchmatmul"]},{"p":["aclnnascendquantv3_ascendquantv2aicore_ascendquantv2","aclnndynamicquantv2_dynamicquant_dynamicquant","aclnndynamicquantv2_dynamicquantv2_dynamicquantv2","dynamicmxquant"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["addrmsnormbias"]},{"a":[[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmm_matmulv3common_matmulv3","aclnnmatmul_matmulv3common_matmulv3"]},{"p":["moegatingtopk","aclnnmoegatingtopk_moegatingtopk_moegatingtopk"]},{"p":["dispatchffncombine"],"i":[{"p":["moedistributedispatchv3","moedistributedispatchv2","moedistributedispatchv2mc2aicpukernel"],"i":[{"p":["aclnnmoetokenpermute_moeinitroutingv2_moeinitroutingv2"]},{"p":["aclnnmoeinitroutingv3_moeinitroutingv3_moeinitroutingv3"]}]},{"p":["aclnngroupedmatmulswigluquantweightnzv2_groupedmatmulswigluquantv2_groupedmatmulswigluquantv2","aclnngroupedmatmulswigluquantweightnz_groupedmatmulswigluquant_groupedmatmulswigluquant"]},{"p":["aclnngroupedmatmulweightnz_groupedmatmul_groupedmatmul"]},{"p":["moedistributecombinev3","moedistributecombinev2","moedistributecombinev2mc2aicpukernel"],"i":[{"p":["aclnnmoetokenunpermute_moefinalizeroutingv2_moefinalizeroutingv2","moetokenunpermute"]}]}]}],[{"p":["aclnnascendquantv3_ascendquantv2aicore_ascendquantv2","aclnndynamicquantv2_dynamicquant_dynamicquant","aclnndynamicquantv2_dynamicquantv2_dynamicquantv2","dynamicmxquant"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["swiglu","swiglugroupquant"]},{"p":["aclnnascendquantv3_ascendquantv2aicore_ascendquantv2","aclnndynamicquantv2_dynamicquant_dynamicquant","aclnndynamicquantv2_dynamicquantv2_dynamicquantv2","dynamicmxquant"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]}]]},{"p":["aclnnadd_addaicore_add","aclnnforeachaddlistv2_foreachaddlistv2_foreachaddlist"]}]},{"from":68,"to":70,"attn":"sfa","mlp":"moe","engram":false,"steps":[{"p":["rmsnorm","addrmsnormbias"]},{"p":["mlaprologv3"],"i":[{"p":["aclnnascendquantv3_ascendquantv2aicore_ascendquantv2","aclnndynamicquantv2_dynamicquant_dynamicquant","aclnndynamicquantv2_dynamicquantv2_dynamicquantv2","dynamicmxquant"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"a":[[{"p":["rmsnorm"]},{"p":["dynamicblockquant"]},{"p":["aclnncat_concatd_concatd"]},{"p":["aclnnscatterndupdate_scatterndupdateaicore_scatterndupdate","reshapeandcachendkernel","scatterpacache"]}],[{"p":["rmsnorm"]},{"p":["aclnnascendquantv3_ascendquantv2aicore_ascendquantv2","aclnndynamicquantv2_dynamicquant_dynamicquant","aclnndynamicquantv2_dynamicquantv2_dynamicquantv2","dynamicmxquant"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"a":[[{"p":["interleaverope","aclnnrotarypositionembedding_rotarypositionembedding_rotarypositionembedding"]}],[{"p":["batch_matmul_transpose","aclnnbatchmatmul_batchmatmulnd_batchmatmulv2","aclnntransposebatchmatmul_transposebatchmatmul_transposebatchmatmul"]}]]}]]}]},{"p":["aclnncontiguous_transposeaicore_transpose"]},{"p":["sparseflashattention","kvquantsparseflashattention"]},{"p":["batch_matmul_transpose","aclnnbatchmatmul_batchmatmulnd_batchmatmulv2","aclnntransposebatchmatmul_transposebatchmatmul_transposebatchmatmul"]},{"p":["aclnnascendquantv3_ascendquantv2aicore_ascendquantv2","aclnndynamicquantv2_dynamicquant_dynamicquant","aclnndynamicquantv2_dynamicquantv2_dynamicquantv2","dynamicmxquant"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["addrmsnormbias"]},{"a":[[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmm_matmulv3common_matmulv3","aclnnmatmul_matmulv3common_matmulv3"]},{"p":["moegatingtopk","aclnnmoegatingtopk_moegatingtopk_moegatingtopk"]},{"p":["dispatchffncombine"],"i":[{"p":["moedistributedispatchv3","moedistributedispatchv2","moedistributedispatchv2mc2aicpukernel"],"i":[{"p":["aclnnmoetokenpermute_moeinitroutingv2_moeinitroutingv2"]},{"p":["aclnnmoeinitroutingv3_moeinitroutingv3_moeinitroutingv3"]}]},{"p":["aclnngroupedmatmulswigluquantweightnzv2_groupedmatmulswigluquantv2_groupedmatmulswigluquantv2","aclnngroupedmatmulswigluquantweightnz_groupedmatmulswigluquant_groupedmatmulswigluquant"]},{"p":["aclnngroupedmatmulweightnz_groupedmatmul_groupedmatmul"]},{"p":["moedistributecombinev3","moedistributecombinev2","moedistributecombinev2mc2aicpukernel"],"i":[{"p":["aclnnmoetokenunpermute_moefinalizeroutingv2_moefinalizeroutingv2","moetokenunpermute"]}]}]}],[{"p":["aclnnascendquantv3_ascendquantv2aicore_ascendquantv2","aclnndynamicquantv2_dynamicquant_dynamicquant","aclnndynamicquantv2_dynamicquantv2_dynamicquantv2","dynamicmxquant"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["swiglu","swiglugroupquant"]},{"p":["aclnnascendquantv3_ascendquantv2aicore_ascendquantv2","aclnndynamicquantv2_dynamicquant_dynamicquant","aclnndynamicquantv2_dynamicquantv2_dynamicquantv2","dynamicmxquant"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]}]]},{"p":["aclnnadd_addaicore_add","aclnnforeachaddlistv2_foreachaddlistv2_foreachaddlist"]}]},{"from":71,"to":71,"attn":"dsa","mlp":"moe","engram":false,"steps":[{"p":["rmsnorm","addrmsnormbias"]},{"a":[[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3","aclnnmm_matmulv3common_matmulv3"]},{"p":["aclnnlayernormwithimplmode_layernormv3withimplmode_layernormv3","aclnnlayernormwithimplmode_layernormv4_layernormv4"]},{"p":["_triton_rope_siso"]},{"p":["aclnnascendquantv3_ascendquantv2aicore_ascendquantv2","aclnndynamicquantv2_dynamicquant_dynamicquant","aclnndynamicquantv2_dynamicquantv2_dynamicquantv2","dynamicmxquant"]}],[{"p":["mlaprologv3"],"i":[{"p":["aclnnascendquantv3_ascendquantv2aicore_ascendquantv2","aclnndynamicquantv2_dynamicquant_dynamicquant","aclnndynamicquantv2_dynamicquantv2_dynamicquantv2","dynamicmxquant"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"a":[[{"p":["rmsnorm"]},{"p":["dynamicblockquant"]},{"p":["aclnncat_concatd_concatd"]},{"p":["aclnnscatterndupdate_scatterndupdateaicore_scatterndupdate","reshapeandcachendkernel","scatterpacache"]}],[{"p":["rmsnorm"]},{"p":["aclnnascendquantv3_ascendquantv2aicore_ascendquantv2","aclnndynamicquantv2_dynamicquant_dynamicquant","aclnndynamicquantv2_dynamicquantv2_dynamicquantv2","dynamicmxquant"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"a":[[{"p":["interleaverope","aclnnrotarypositionembedding_rotarypositionembedding_rotarypositionembedding"]}],[{"p":["batch_matmul_transpose","aclnnbatchmatmul_batchmatmulnd_batchmatmulv2","aclnntransposebatchmatmul_transposebatchmatmul_transposebatchmatmul"]}]]}]]}]},{"a":[[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["_triton_rope_siso"]},{"p":["aclnnascendquantv3_ascendquantv2aicore_ascendquantv2","aclnndynamicquantv2_dynamicquant_dynamicquant","aclnndynamicquantv2_dynamicquantv2_dynamicquantv2","dynamicmxquant"]}],[{"p":["aclnncontiguous_transposeaicore_transpose"]}]]}],[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3","aclnnmm_matmulv3common_matmulv3"]}]]},{"p":["lightningindexer","quantlightningindexer"]},{"p":["sparseflashattention","kvquantsparseflashattention"]},{"p":["batch_matmul_transpose","aclnnbatchmatmul_batchmatmulnd_batchmatmulv2","aclnntransposebatchmatmul_transposebatchmatmul_transposebatchmatmul"]},{"p":["aclnnascendquantv3_ascendquantv2aicore_ascendquantv2","aclnndynamicquantv2_dynamicquant_dynamicquant","aclnndynamicquantv2_dynamicquantv2_dynamicquantv2","dynamicmxquant"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["addrmsnormbias"]},{"a":[[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmm_matmulv3common_matmulv3","aclnnmatmul_matmulv3common_matmulv3"]},{"p":["moegatingtopk","aclnnmoegatingtopk_moegatingtopk_moegatingtopk"]},{"p":["dispatchffncombine"],"i":[{"p":["moedistributedispatchv3","moedistributedispatchv2","moedistributedispatchv2mc2aicpukernel"],"i":[{"p":["aclnnmoetokenpermute_moeinitroutingv2_moeinitroutingv2"]},{"p":["aclnnmoeinitroutingv3_moeinitroutingv3_moeinitroutingv3"]}]},{"p":["aclnngroupedmatmulswigluquantweightnzv2_groupedmatmulswigluquantv2_groupedmatmulswigluquantv2","aclnngroupedmatmulswigluquantweightnz_groupedmatmulswigluquant_groupedmatmulswigluquant"]},{"p":["aclnngroupedmatmulweightnz_groupedmatmul_groupedmatmul"]},{"p":["moedistributecombinev3","moedistributecombinev2","moedistributecombinev2mc2aicpukernel"],"i":[{"p":["aclnnmoetokenunpermute_moefinalizeroutingv2_moefinalizeroutingv2","moetokenunpermute"]}]}]}],[{"p":["aclnnascendquantv3_ascendquantv2aicore_ascendquantv2","aclnndynamicquantv2_dynamicquant_dynamicquant","aclnndynamicquantv2_dynamicquantv2_dynamicquantv2","dynamicmxquant"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["swiglu","swiglugroupquant"]},{"p":["aclnnascendquantv3_ascendquantv2aicore_ascendquantv2","aclnndynamicquantv2_dynamicquant_dynamicquant","aclnndynamicquantv2_dynamicquantv2_dynamicquantv2","dynamicmxquant"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]}]]},{"p":["aclnnadd_addaicore_add","aclnnforeachaddlistv2_foreachaddlistv2_foreachaddlist"]}]},{"from":72,"to":74,"attn":"sfa","mlp":"moe","engram":false,"steps":[{"p":["rmsnorm","addrmsnormbias"]},{"p":["mlaprologv3"],"i":[{"p":["aclnnascendquantv3_ascendquantv2aicore_ascendquantv2","aclnndynamicquantv2_dynamicquant_dynamicquant","aclnndynamicquantv2_dynamicquantv2_dynamicquantv2","dynamicmxquant"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"a":[[{"p":["rmsnorm"]},{"p":["dynamicblockquant"]},{"p":["aclnncat_concatd_concatd"]},{"p":["aclnnscatterndupdate_scatterndupdateaicore_scatterndupdate","reshapeandcachendkernel","scatterpacache"]}],[{"p":["rmsnorm"]},{"p":["aclnnascendquantv3_ascendquantv2aicore_ascendquantv2","aclnndynamicquantv2_dynamicquant_dynamicquant","aclnndynamicquantv2_dynamicquantv2_dynamicquantv2","dynamicmxquant"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"a":[[{"p":["interleaverope","aclnnrotarypositionembedding_rotarypositionembedding_rotarypositionembedding"]}],[{"p":["batch_matmul_transpose","aclnnbatchmatmul_batchmatmulnd_batchmatmulv2","aclnntransposebatchmatmul_transposebatchmatmul_transposebatchmatmul"]}]]}]]}]},{"p":["aclnncontiguous_transposeaicore_transpose"]},{"p":["sparseflashattention","kvquantsparseflashattention"]},{"p":["batch_matmul_transpose","aclnnbatchmatmul_batchmatmulnd_batchmatmulv2","aclnntransposebatchmatmul_transposebatchmatmul_transposebatchmatmul"]},{"p":["aclnnascendquantv3_ascendquantv2aicore_ascendquantv2","aclnndynamicquantv2_dynamicquant_dynamicquant","aclnndynamicquantv2_dynamicquantv2_dynamicquantv2","dynamicmxquant"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["addrmsnormbias"]},{"a":[[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmm_matmulv3common_matmulv3","aclnnmatmul_matmulv3common_matmulv3"]},{"p":["moegatingtopk","aclnnmoegatingtopk_moegatingtopk_moegatingtopk"]},{"p":["dispatchffncombine"],"i":[{"p":["moedistributedispatchv3","moedistributedispatchv2","moedistributedispatchv2mc2aicpukernel"],"i":[{"p":["aclnnmoetokenpermute_moeinitroutingv2_moeinitroutingv2"]},{"p":["aclnnmoeinitroutingv3_moeinitroutingv3_moeinitroutingv3"]}]},{"p":["aclnngroupedmatmulswigluquantweightnzv2_groupedmatmulswigluquantv2_groupedmatmulswigluquantv2","aclnngroupedmatmulswigluquantweightnz_groupedmatmulswigluquant_groupedmatmulswigluquant"]},{"p":["aclnngroupedmatmulweightnz_groupedmatmul_groupedmatmul"]},{"p":["moedistributecombinev3","moedistributecombinev2","moedistributecombinev2mc2aicpukernel"],"i":[{"p":["aclnnmoetokenunpermute_moefinalizeroutingv2_moefinalizeroutingv2","moetokenunpermute"]}]}]}],[{"p":["aclnnascendquantv3_ascendquantv2aicore_ascendquantv2","aclnndynamicquantv2_dynamicquant_dynamicquant","aclnndynamicquantv2_dynamicquantv2_dynamicquantv2","dynamicmxquant"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["swiglu","swiglugroupquant"]},{"p":["aclnnascendquantv3_ascendquantv2aicore_ascendquantv2","aclnndynamicquantv2_dynamicquant_dynamicquant","aclnndynamicquantv2_dynamicquantv2_dynamicquantv2","dynamicmxquant"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]}]]},{"p":["aclnnadd_addaicore_add","aclnnforeachaddlistv2_foreachaddlistv2_foreachaddlist"]}]},{"from":75,"to":75,"attn":"dsa","mlp":"moe","engram":false,"steps":[{"p":["rmsnorm","addrmsnormbias"]},{"a":[[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3","aclnnmm_matmulv3common_matmulv3"]},{"p":["aclnnlayernormwithimplmode_layernormv3withimplmode_layernormv3","aclnnlayernormwithimplmode_layernormv4_layernormv4"]},{"p":["_triton_rope_siso"]},{"p":["aclnnascendquantv3_ascendquantv2aicore_ascendquantv2","aclnndynamicquantv2_dynamicquant_dynamicquant","aclnndynamicquantv2_dynamicquantv2_dynamicquantv2","dynamicmxquant"]}],[{"p":["mlaprologv3"],"i":[{"p":["aclnnascendquantv3_ascendquantv2aicore_ascendquantv2","aclnndynamicquantv2_dynamicquant_dynamicquant","aclnndynamicquantv2_dynamicquantv2_dynamicquantv2","dynamicmxquant"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"a":[[{"p":["rmsnorm"]},{"p":["dynamicblockquant"]},{"p":["aclnncat_concatd_concatd"]},{"p":["aclnnscatterndupdate_scatterndupdateaicore_scatterndupdate","reshapeandcachendkernel","scatterpacache"]}],[{"p":["rmsnorm"]},{"p":["aclnnascendquantv3_ascendquantv2aicore_ascendquantv2","aclnndynamicquantv2_dynamicquant_dynamicquant","aclnndynamicquantv2_dynamicquantv2_dynamicquantv2","dynamicmxquant"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"a":[[{"p":["interleaverope","aclnnrotarypositionembedding_rotarypositionembedding_rotarypositionembedding"]}],[{"p":["batch_matmul_transpose","aclnnbatchmatmul_batchmatmulnd_batchmatmulv2","aclnntransposebatchmatmul_transposebatchmatmul_transposebatchmatmul"]}]]}]]}]},{"a":[[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["_triton_rope_siso"]},{"p":["aclnnascendquantv3_ascendquantv2aicore_ascendquantv2","aclnndynamicquantv2_dynamicquant_dynamicquant","aclnndynamicquantv2_dynamicquantv2_dynamicquantv2","dynamicmxquant"]}],[{"p":["aclnncontiguous_transposeaicore_transpose"]}]]}],[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3","aclnnmm_matmulv3common_matmulv3"]}]]},{"p":["lightningindexer","quantlightningindexer"]},{"p":["sparseflashattention","kvquantsparseflashattention"]},{"p":["batch_matmul_transpose","aclnnbatchmatmul_batchmatmulnd_batchmatmulv2","aclnntransposebatchmatmul_transposebatchmatmul_transposebatchmatmul"]},{"p":["aclnnascendquantv3_ascendquantv2aicore_ascendquantv2","aclnndynamicquantv2_dynamicquant_dynamicquant","aclnndynamicquantv2_dynamicquantv2_dynamicquantv2","dynamicmxquant"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["addrmsnormbias"]},{"a":[[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmm_matmulv3common_matmulv3","aclnnmatmul_matmulv3common_matmulv3"]},{"p":["moegatingtopk","aclnnmoegatingtopk_moegatingtopk_moegatingtopk"]},{"p":["dispatchffncombine"],"i":[{"p":["moedistributedispatchv3","moedistributedispatchv2","moedistributedispatchv2mc2aicpukernel"],"i":[{"p":["aclnnmoetokenpermute_moeinitroutingv2_moeinitroutingv2"]},{"p":["aclnnmoeinitroutingv3_moeinitroutingv3_moeinitroutingv3"]}]},{"p":["aclnngroupedmatmulswigluquantweightnzv2_groupedmatmulswigluquantv2_groupedmatmulswigluquantv2","aclnngroupedmatmulswigluquantweightnz_groupedmatmulswigluquant_groupedmatmulswigluquant"]},{"p":["aclnngroupedmatmulweightnz_groupedmatmul_groupedmatmul"]},{"p":["moedistributecombinev3","moedistributecombinev2","moedistributecombinev2mc2aicpukernel"],"i":[{"p":["aclnnmoetokenunpermute_moefinalizeroutingv2_moefinalizeroutingv2","moetokenunpermute"]}]}]}],[{"p":["aclnnascendquantv3_ascendquantv2aicore_ascendquantv2","aclnndynamicquantv2_dynamicquant_dynamicquant","aclnndynamicquantv2_dynamicquantv2_dynamicquantv2","dynamicmxquant"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["swiglu","swiglugroupquant"]},{"p":["aclnnascendquantv3_ascendquantv2aicore_ascendquantv2","aclnndynamicquantv2_dynamicquant_dynamicquant","aclnndynamicquantv2_dynamicquantv2_dynamicquantv2","dynamicmxquant"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]}]]},{"p":["aclnnadd_addaicore_add","aclnnforeachaddlistv2_foreachaddlistv2_foreachaddlist"]}]},{"from":76,"to":78,"attn":"sfa","mlp":"moe","engram":false,"steps":[{"p":["rmsnorm","addrmsnormbias"]},{"p":["mlaprologv3"],"i":[{"p":["aclnnascendquantv3_ascendquantv2aicore_ascendquantv2","aclnndynamicquantv2_dynamicquant_dynamicquant","aclnndynamicquantv2_dynamicquantv2_dynamicquantv2","dynamicmxquant"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"a":[[{"p":["rmsnorm"]},{"p":["dynamicblockquant"]},{"p":["aclnncat_concatd_concatd"]},{"p":["aclnnscatterndupdate_scatterndupdateaicore_scatterndupdate","reshapeandcachendkernel","scatterpacache"]}],[{"p":["rmsnorm"]},{"p":["aclnnascendquantv3_ascendquantv2aicore_ascendquantv2","aclnndynamicquantv2_dynamicquant_dynamicquant","aclnndynamicquantv2_dynamicquantv2_dynamicquantv2","dynamicmxquant"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"a":[[{"p":["interleaverope","aclnnrotarypositionembedding_rotarypositionembedding_rotarypositionembedding"]}],[{"p":["batch_matmul_transpose","aclnnbatchmatmul_batchmatmulnd_batchmatmulv2","aclnntransposebatchmatmul_transposebatchmatmul_transposebatchmatmul"]}]]}]]}]},{"p":["aclnncontiguous_transposeaicore_transpose"]},{"p":["sparseflashattention","kvquantsparseflashattention"]},{"p":["batch_matmul_transpose","aclnnbatchmatmul_batchmatmulnd_batchmatmulv2","aclnntransposebatchmatmul_transposebatchmatmul_transposebatchmatmul"]},{"p":["aclnnascendquantv3_ascendquantv2aicore_ascendquantv2","aclnndynamicquantv2_dynamicquant_dynamicquant","aclnndynamicquantv2_dynamicquantv2_dynamicquantv2","dynamicmxquant"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["addrmsnormbias"]},{"a":[[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmm_matmulv3common_matmulv3","aclnnmatmul_matmulv3common_matmulv3"]},{"p":["moegatingtopk","aclnnmoegatingtopk_moegatingtopk_moegatingtopk"]},{"p":["dispatchffncombine"],"i":[{"p":["moedistributedispatchv3","moedistributedispatchv2","moedistributedispatchv2mc2aicpukernel"],"i":[{"p":["aclnnmoetokenpermute_moeinitroutingv2_moeinitroutingv2"]},{"p":["aclnnmoeinitroutingv3_moeinitroutingv3_moeinitroutingv3"]}]},{"p":["aclnngroupedmatmulswigluquantweightnzv2_groupedmatmulswigluquantv2_groupedmatmulswigluquantv2","aclnngroupedmatmulswigluquantweightnz_groupedmatmulswigluquant_groupedmatmulswigluquant"]},{"p":["aclnngroupedmatmulweightnz_groupedmatmul_groupedmatmul"]},{"p":["moedistributecombinev3","moedistributecombinev2","moedistributecombinev2mc2aicpukernel"],"i":[{"p":["aclnnmoetokenunpermute_moefinalizeroutingv2_moefinalizeroutingv2","moetokenunpermute"]}]}]}],[{"p":["aclnnascendquantv3_ascendquantv2aicore_ascendquantv2","aclnndynamicquantv2_dynamicquant_dynamicquant","aclnndynamicquantv2_dynamicquantv2_dynamicquantv2","dynamicmxquant"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["swiglu","swiglugroupquant"]},{"p":["aclnnascendquantv3_ascendquantv2aicore_ascendquantv2","aclnndynamicquantv2_dynamicquant_dynamicquant","aclnndynamicquantv2_dynamicquantv2_dynamicquantv2","dynamicmxquant"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]}]]},{"p":["aclnnadd_addaicore_add","aclnnforeachaddlistv2_foreachaddlistv2_foreachaddlist"]}]}]},{"id":"qwen3_5","modelId":"Qwen3.5-397B","chain":"qwen","layers":60,"segments":[{"from":1,"to":3,"attn":"gdn","mlp":"moe","engram":false,"steps":[{"p":["aclnnaddrmsnorm_addrmsnorm_addrmsnorm","rmsnorm"]},{"a":[[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]}],[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]}]]},{"p":["aclnnrecurrentgateddeltarule_recurrentgateddeltarule_recurrentgateddeltarule","aclnnchunkgateddeltarulefwd_chunkgateddeltarulefwdprepare_chunkgateddeltarulefwdprepare","aclnnchunkgateddeltarulefwd_chunkfwdh_chunkfwdh","aclnnchunkgateddeltarulefwd_chunkfwdo_chunkfwdo"],"i":[{"a":[[{"p":["causalconv1d"]},{"a":[[{"p":["l2norm_fwd_kernel2"]}],[{"p":["l2norm_fwd_kernel2"]}]]}],[{"p":["fused_gdn_gating_kernel"]}]]},{"p":["aclnnrecurrentgateddeltarule_recurrentgateddeltarule_recurrentgateddeltarule","aclnnchunkgateddeltarulefwd_chunkgateddeltarulefwdprepare_chunkgateddeltarulefwdprepare","aclnnchunkgateddeltarulefwd_chunkfwdh_chunkfwdh","aclnnchunkgateddeltarulefwd_chunkfwdo_chunkfwdo"]}]},{"p":["_layer_norm_fwd_1pass_kernel_npu"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["aclnnaddrmsnorm_addrmsnorm_addrmsnorm","rmsnorm"]},{"a":[[{"a":[[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["swiglu"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]}],[{"p":["aclnnmatmul_matmulv3common_matmulv3"]},{"p":["aclnnsigmoid_sigmoidaicore_sigmoid"]}]]},{"p":["aclnnmul_mulaicore_mul"]}],[{"p":["aclnnmatmul_matmulv3common_matmulv3"]},{"p":["aclnnmoegatingtopk_moegatingtopk_moegatingtopk"]},{"p":["aclnngroupedmatmulswigluquantv2_groupedmatmulswigluquantv2_groupedmatmulswigluquantv2"]},{"p":["aclnngroupedmatmulv4_groupedmatmul_groupedmatmul"]}]]},{"p":["aclnnforeachaddlistv2_foreachaddlistv2_foreachaddlist"]}]},{"from":4,"to":4,"attn":"full","mlp":"moe","engram":false,"steps":[{"p":["aclnnaddrmsnorm_addrmsnorm_addrmsnorm","rmsnorm"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["split_qkv_rmsnorm_mrope_kernel"]},{"a":[[{"p":["aclnnscatterpakvcache_scatterpakvcache_scatterpakvcache"]},{"p":["fusedinferattentionscore"]}],[{"p":["aclnnsigmoid_sigmoidaicore_sigmoid"]}]]},{"p":["aclnnmul_mulaicore_mul"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["aclnnaddrmsnorm_addrmsnorm_addrmsnorm","rmsnorm"]},{"a":[[{"a":[[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["swiglu"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]}],[{"p":["aclnnmatmul_matmulv3common_matmulv3"]},{"p":["aclnnsigmoid_sigmoidaicore_sigmoid"]}]]},{"p":["aclnnmul_mulaicore_mul"]}],[{"p":["aclnnmatmul_matmulv3common_matmulv3"]},{"p":["aclnnmoegatingtopk_moegatingtopk_moegatingtopk"]},{"p":["aclnngroupedmatmulswigluquantv2_groupedmatmulswigluquantv2_groupedmatmulswigluquantv2"]},{"p":["aclnngroupedmatmulv4_groupedmatmul_groupedmatmul"]}]]},{"p":["aclnnforeachaddlistv2_foreachaddlistv2_foreachaddlist"]}]},{"from":5,"to":7,"attn":"gdn","mlp":"moe","engram":false,"steps":[{"p":["aclnnaddrmsnorm_addrmsnorm_addrmsnorm","rmsnorm"]},{"a":[[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]}],[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]}]]},{"p":["aclnnrecurrentgateddeltarule_recurrentgateddeltarule_recurrentgateddeltarule","aclnnchunkgateddeltarulefwd_chunkgateddeltarulefwdprepare_chunkgateddeltarulefwdprepare","aclnnchunkgateddeltarulefwd_chunkfwdh_chunkfwdh","aclnnchunkgateddeltarulefwd_chunkfwdo_chunkfwdo"],"i":[{"a":[[{"p":["causalconv1d"]},{"a":[[{"p":["l2norm_fwd_kernel2"]}],[{"p":["l2norm_fwd_kernel2"]}]]}],[{"p":["fused_gdn_gating_kernel"]}]]},{"p":["aclnnrecurrentgateddeltarule_recurrentgateddeltarule_recurrentgateddeltarule","aclnnchunkgateddeltarulefwd_chunkgateddeltarulefwdprepare_chunkgateddeltarulefwdprepare","aclnnchunkgateddeltarulefwd_chunkfwdh_chunkfwdh","aclnnchunkgateddeltarulefwd_chunkfwdo_chunkfwdo"]}]},{"p":["_layer_norm_fwd_1pass_kernel_npu"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["aclnnaddrmsnorm_addrmsnorm_addrmsnorm","rmsnorm"]},{"a":[[{"a":[[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["swiglu"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]}],[{"p":["aclnnmatmul_matmulv3common_matmulv3"]},{"p":["aclnnsigmoid_sigmoidaicore_sigmoid"]}]]},{"p":["aclnnmul_mulaicore_mul"]}],[{"p":["aclnnmatmul_matmulv3common_matmulv3"]},{"p":["aclnnmoegatingtopk_moegatingtopk_moegatingtopk"]},{"p":["aclnngroupedmatmulswigluquantv2_groupedmatmulswigluquantv2_groupedmatmulswigluquantv2"]},{"p":["aclnngroupedmatmulv4_groupedmatmul_groupedmatmul"]}]]},{"p":["aclnnforeachaddlistv2_foreachaddlistv2_foreachaddlist"]}]},{"from":8,"to":8,"attn":"full","mlp":"moe","engram":false,"steps":[{"p":["aclnnaddrmsnorm_addrmsnorm_addrmsnorm","rmsnorm"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["split_qkv_rmsnorm_mrope_kernel"]},{"a":[[{"p":["aclnnscatterpakvcache_scatterpakvcache_scatterpakvcache"]},{"p":["fusedinferattentionscore"]}],[{"p":["aclnnsigmoid_sigmoidaicore_sigmoid"]}]]},{"p":["aclnnmul_mulaicore_mul"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["aclnnaddrmsnorm_addrmsnorm_addrmsnorm","rmsnorm"]},{"a":[[{"a":[[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["swiglu"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]}],[{"p":["aclnnmatmul_matmulv3common_matmulv3"]},{"p":["aclnnsigmoid_sigmoidaicore_sigmoid"]}]]},{"p":["aclnnmul_mulaicore_mul"]}],[{"p":["aclnnmatmul_matmulv3common_matmulv3"]},{"p":["aclnnmoegatingtopk_moegatingtopk_moegatingtopk"]},{"p":["aclnngroupedmatmulswigluquantv2_groupedmatmulswigluquantv2_groupedmatmulswigluquantv2"]},{"p":["aclnngroupedmatmulv4_groupedmatmul_groupedmatmul"]}]]},{"p":["aclnnforeachaddlistv2_foreachaddlistv2_foreachaddlist"]}]},{"from":9,"to":11,"attn":"gdn","mlp":"moe","engram":false,"steps":[{"p":["aclnnaddrmsnorm_addrmsnorm_addrmsnorm","rmsnorm"]},{"a":[[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]}],[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]}]]},{"p":["aclnnrecurrentgateddeltarule_recurrentgateddeltarule_recurrentgateddeltarule","aclnnchunkgateddeltarulefwd_chunkgateddeltarulefwdprepare_chunkgateddeltarulefwdprepare","aclnnchunkgateddeltarulefwd_chunkfwdh_chunkfwdh","aclnnchunkgateddeltarulefwd_chunkfwdo_chunkfwdo"],"i":[{"a":[[{"p":["causalconv1d"]},{"a":[[{"p":["l2norm_fwd_kernel2"]}],[{"p":["l2norm_fwd_kernel2"]}]]}],[{"p":["fused_gdn_gating_kernel"]}]]},{"p":["aclnnrecurrentgateddeltarule_recurrentgateddeltarule_recurrentgateddeltarule","aclnnchunkgateddeltarulefwd_chunkgateddeltarulefwdprepare_chunkgateddeltarulefwdprepare","aclnnchunkgateddeltarulefwd_chunkfwdh_chunkfwdh","aclnnchunkgateddeltarulefwd_chunkfwdo_chunkfwdo"]}]},{"p":["_layer_norm_fwd_1pass_kernel_npu"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["aclnnaddrmsnorm_addrmsnorm_addrmsnorm","rmsnorm"]},{"a":[[{"a":[[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["swiglu"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]}],[{"p":["aclnnmatmul_matmulv3common_matmulv3"]},{"p":["aclnnsigmoid_sigmoidaicore_sigmoid"]}]]},{"p":["aclnnmul_mulaicore_mul"]}],[{"p":["aclnnmatmul_matmulv3common_matmulv3"]},{"p":["aclnnmoegatingtopk_moegatingtopk_moegatingtopk"]},{"p":["aclnngroupedmatmulswigluquantv2_groupedmatmulswigluquantv2_groupedmatmulswigluquantv2"]},{"p":["aclnngroupedmatmulv4_groupedmatmul_groupedmatmul"]}]]},{"p":["aclnnforeachaddlistv2_foreachaddlistv2_foreachaddlist"]}]},{"from":12,"to":12,"attn":"full","mlp":"moe","engram":false,"steps":[{"p":["aclnnaddrmsnorm_addrmsnorm_addrmsnorm","rmsnorm"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["split_qkv_rmsnorm_mrope_kernel"]},{"a":[[{"p":["aclnnscatterpakvcache_scatterpakvcache_scatterpakvcache"]},{"p":["fusedinferattentionscore"]}],[{"p":["aclnnsigmoid_sigmoidaicore_sigmoid"]}]]},{"p":["aclnnmul_mulaicore_mul"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["aclnnaddrmsnorm_addrmsnorm_addrmsnorm","rmsnorm"]},{"a":[[{"a":[[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["swiglu"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]}],[{"p":["aclnnmatmul_matmulv3common_matmulv3"]},{"p":["aclnnsigmoid_sigmoidaicore_sigmoid"]}]]},{"p":["aclnnmul_mulaicore_mul"]}],[{"p":["aclnnmatmul_matmulv3common_matmulv3"]},{"p":["aclnnmoegatingtopk_moegatingtopk_moegatingtopk"]},{"p":["aclnngroupedmatmulswigluquantv2_groupedmatmulswigluquantv2_groupedmatmulswigluquantv2"]},{"p":["aclnngroupedmatmulv4_groupedmatmul_groupedmatmul"]}]]},{"p":["aclnnforeachaddlistv2_foreachaddlistv2_foreachaddlist"]}]},{"from":13,"to":15,"attn":"gdn","mlp":"moe","engram":false,"steps":[{"p":["aclnnaddrmsnorm_addrmsnorm_addrmsnorm","rmsnorm"]},{"a":[[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]}],[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]}]]},{"p":["aclnnrecurrentgateddeltarule_recurrentgateddeltarule_recurrentgateddeltarule","aclnnchunkgateddeltarulefwd_chunkgateddeltarulefwdprepare_chunkgateddeltarulefwdprepare","aclnnchunkgateddeltarulefwd_chunkfwdh_chunkfwdh","aclnnchunkgateddeltarulefwd_chunkfwdo_chunkfwdo"],"i":[{"a":[[{"p":["causalconv1d"]},{"a":[[{"p":["l2norm_fwd_kernel2"]}],[{"p":["l2norm_fwd_kernel2"]}]]}],[{"p":["fused_gdn_gating_kernel"]}]]},{"p":["aclnnrecurrentgateddeltarule_recurrentgateddeltarule_recurrentgateddeltarule","aclnnchunkgateddeltarulefwd_chunkgateddeltarulefwdprepare_chunkgateddeltarulefwdprepare","aclnnchunkgateddeltarulefwd_chunkfwdh_chunkfwdh","aclnnchunkgateddeltarulefwd_chunkfwdo_chunkfwdo"]}]},{"p":["_layer_norm_fwd_1pass_kernel_npu"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["aclnnaddrmsnorm_addrmsnorm_addrmsnorm","rmsnorm"]},{"a":[[{"a":[[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["swiglu"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]}],[{"p":["aclnnmatmul_matmulv3common_matmulv3"]},{"p":["aclnnsigmoid_sigmoidaicore_sigmoid"]}]]},{"p":["aclnnmul_mulaicore_mul"]}],[{"p":["aclnnmatmul_matmulv3common_matmulv3"]},{"p":["aclnnmoegatingtopk_moegatingtopk_moegatingtopk"]},{"p":["aclnngroupedmatmulswigluquantv2_groupedmatmulswigluquantv2_groupedmatmulswigluquantv2"]},{"p":["aclnngroupedmatmulv4_groupedmatmul_groupedmatmul"]}]]},{"p":["aclnnforeachaddlistv2_foreachaddlistv2_foreachaddlist"]}]},{"from":16,"to":16,"attn":"full","mlp":"moe","engram":false,"steps":[{"p":["aclnnaddrmsnorm_addrmsnorm_addrmsnorm","rmsnorm"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["split_qkv_rmsnorm_mrope_kernel"]},{"a":[[{"p":["aclnnscatterpakvcache_scatterpakvcache_scatterpakvcache"]},{"p":["fusedinferattentionscore"]}],[{"p":["aclnnsigmoid_sigmoidaicore_sigmoid"]}]]},{"p":["aclnnmul_mulaicore_mul"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["aclnnaddrmsnorm_addrmsnorm_addrmsnorm","rmsnorm"]},{"a":[[{"a":[[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["swiglu"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]}],[{"p":["aclnnmatmul_matmulv3common_matmulv3"]},{"p":["aclnnsigmoid_sigmoidaicore_sigmoid"]}]]},{"p":["aclnnmul_mulaicore_mul"]}],[{"p":["aclnnmatmul_matmulv3common_matmulv3"]},{"p":["aclnnmoegatingtopk_moegatingtopk_moegatingtopk"]},{"p":["aclnngroupedmatmulswigluquantv2_groupedmatmulswigluquantv2_groupedmatmulswigluquantv2"]},{"p":["aclnngroupedmatmulv4_groupedmatmul_groupedmatmul"]}]]},{"p":["aclnnforeachaddlistv2_foreachaddlistv2_foreachaddlist"]}]},{"from":17,"to":19,"attn":"gdn","mlp":"moe","engram":false,"steps":[{"p":["aclnnaddrmsnorm_addrmsnorm_addrmsnorm","rmsnorm"]},{"a":[[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]}],[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]}]]},{"p":["aclnnrecurrentgateddeltarule_recurrentgateddeltarule_recurrentgateddeltarule","aclnnchunkgateddeltarulefwd_chunkgateddeltarulefwdprepare_chunkgateddeltarulefwdprepare","aclnnchunkgateddeltarulefwd_chunkfwdh_chunkfwdh","aclnnchunkgateddeltarulefwd_chunkfwdo_chunkfwdo"],"i":[{"a":[[{"p":["causalconv1d"]},{"a":[[{"p":["l2norm_fwd_kernel2"]}],[{"p":["l2norm_fwd_kernel2"]}]]}],[{"p":["fused_gdn_gating_kernel"]}]]},{"p":["aclnnrecurrentgateddeltarule_recurrentgateddeltarule_recurrentgateddeltarule","aclnnchunkgateddeltarulefwd_chunkgateddeltarulefwdprepare_chunkgateddeltarulefwdprepare","aclnnchunkgateddeltarulefwd_chunkfwdh_chunkfwdh","aclnnchunkgateddeltarulefwd_chunkfwdo_chunkfwdo"]}]},{"p":["_layer_norm_fwd_1pass_kernel_npu"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["aclnnaddrmsnorm_addrmsnorm_addrmsnorm","rmsnorm"]},{"a":[[{"a":[[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["swiglu"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]}],[{"p":["aclnnmatmul_matmulv3common_matmulv3"]},{"p":["aclnnsigmoid_sigmoidaicore_sigmoid"]}]]},{"p":["aclnnmul_mulaicore_mul"]}],[{"p":["aclnnmatmul_matmulv3common_matmulv3"]},{"p":["aclnnmoegatingtopk_moegatingtopk_moegatingtopk"]},{"p":["aclnngroupedmatmulswigluquantv2_groupedmatmulswigluquantv2_groupedmatmulswigluquantv2"]},{"p":["aclnngroupedmatmulv4_groupedmatmul_groupedmatmul"]}]]},{"p":["aclnnforeachaddlistv2_foreachaddlistv2_foreachaddlist"]}]},{"from":20,"to":20,"attn":"full","mlp":"moe","engram":false,"steps":[{"p":["aclnnaddrmsnorm_addrmsnorm_addrmsnorm","rmsnorm"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["split_qkv_rmsnorm_mrope_kernel"]},{"a":[[{"p":["aclnnscatterpakvcache_scatterpakvcache_scatterpakvcache"]},{"p":["fusedinferattentionscore"]}],[{"p":["aclnnsigmoid_sigmoidaicore_sigmoid"]}]]},{"p":["aclnnmul_mulaicore_mul"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["aclnnaddrmsnorm_addrmsnorm_addrmsnorm","rmsnorm"]},{"a":[[{"a":[[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["swiglu"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]}],[{"p":["aclnnmatmul_matmulv3common_matmulv3"]},{"p":["aclnnsigmoid_sigmoidaicore_sigmoid"]}]]},{"p":["aclnnmul_mulaicore_mul"]}],[{"p":["aclnnmatmul_matmulv3common_matmulv3"]},{"p":["aclnnmoegatingtopk_moegatingtopk_moegatingtopk"]},{"p":["aclnngroupedmatmulswigluquantv2_groupedmatmulswigluquantv2_groupedmatmulswigluquantv2"]},{"p":["aclnngroupedmatmulv4_groupedmatmul_groupedmatmul"]}]]},{"p":["aclnnforeachaddlistv2_foreachaddlistv2_foreachaddlist"]}]},{"from":21,"to":23,"attn":"gdn","mlp":"moe","engram":false,"steps":[{"p":["aclnnaddrmsnorm_addrmsnorm_addrmsnorm","rmsnorm"]},{"a":[[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]}],[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]}]]},{"p":["aclnnrecurrentgateddeltarule_recurrentgateddeltarule_recurrentgateddeltarule","aclnnchunkgateddeltarulefwd_chunkgateddeltarulefwdprepare_chunkgateddeltarulefwdprepare","aclnnchunkgateddeltarulefwd_chunkfwdh_chunkfwdh","aclnnchunkgateddeltarulefwd_chunkfwdo_chunkfwdo"],"i":[{"a":[[{"p":["causalconv1d"]},{"a":[[{"p":["l2norm_fwd_kernel2"]}],[{"p":["l2norm_fwd_kernel2"]}]]}],[{"p":["fused_gdn_gating_kernel"]}]]},{"p":["aclnnrecurrentgateddeltarule_recurrentgateddeltarule_recurrentgateddeltarule","aclnnchunkgateddeltarulefwd_chunkgateddeltarulefwdprepare_chunkgateddeltarulefwdprepare","aclnnchunkgateddeltarulefwd_chunkfwdh_chunkfwdh","aclnnchunkgateddeltarulefwd_chunkfwdo_chunkfwdo"]}]},{"p":["_layer_norm_fwd_1pass_kernel_npu"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["aclnnaddrmsnorm_addrmsnorm_addrmsnorm","rmsnorm"]},{"a":[[{"a":[[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["swiglu"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]}],[{"p":["aclnnmatmul_matmulv3common_matmulv3"]},{"p":["aclnnsigmoid_sigmoidaicore_sigmoid"]}]]},{"p":["aclnnmul_mulaicore_mul"]}],[{"p":["aclnnmatmul_matmulv3common_matmulv3"]},{"p":["aclnnmoegatingtopk_moegatingtopk_moegatingtopk"]},{"p":["aclnngroupedmatmulswigluquantv2_groupedmatmulswigluquantv2_groupedmatmulswigluquantv2"]},{"p":["aclnngroupedmatmulv4_groupedmatmul_groupedmatmul"]}]]},{"p":["aclnnforeachaddlistv2_foreachaddlistv2_foreachaddlist"]}]},{"from":24,"to":24,"attn":"full","mlp":"moe","engram":false,"steps":[{"p":["aclnnaddrmsnorm_addrmsnorm_addrmsnorm","rmsnorm"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["split_qkv_rmsnorm_mrope_kernel"]},{"a":[[{"p":["aclnnscatterpakvcache_scatterpakvcache_scatterpakvcache"]},{"p":["fusedinferattentionscore"]}],[{"p":["aclnnsigmoid_sigmoidaicore_sigmoid"]}]]},{"p":["aclnnmul_mulaicore_mul"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["aclnnaddrmsnorm_addrmsnorm_addrmsnorm","rmsnorm"]},{"a":[[{"a":[[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["swiglu"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]}],[{"p":["aclnnmatmul_matmulv3common_matmulv3"]},{"p":["aclnnsigmoid_sigmoidaicore_sigmoid"]}]]},{"p":["aclnnmul_mulaicore_mul"]}],[{"p":["aclnnmatmul_matmulv3common_matmulv3"]},{"p":["aclnnmoegatingtopk_moegatingtopk_moegatingtopk"]},{"p":["aclnngroupedmatmulswigluquantv2_groupedmatmulswigluquantv2_groupedmatmulswigluquantv2"]},{"p":["aclnngroupedmatmulv4_groupedmatmul_groupedmatmul"]}]]},{"p":["aclnnforeachaddlistv2_foreachaddlistv2_foreachaddlist"]}]},{"from":25,"to":27,"attn":"gdn","mlp":"moe","engram":false,"steps":[{"p":["aclnnaddrmsnorm_addrmsnorm_addrmsnorm","rmsnorm"]},{"a":[[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]}],[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]}]]},{"p":["aclnnrecurrentgateddeltarule_recurrentgateddeltarule_recurrentgateddeltarule","aclnnchunkgateddeltarulefwd_chunkgateddeltarulefwdprepare_chunkgateddeltarulefwdprepare","aclnnchunkgateddeltarulefwd_chunkfwdh_chunkfwdh","aclnnchunkgateddeltarulefwd_chunkfwdo_chunkfwdo"],"i":[{"a":[[{"p":["causalconv1d"]},{"a":[[{"p":["l2norm_fwd_kernel2"]}],[{"p":["l2norm_fwd_kernel2"]}]]}],[{"p":["fused_gdn_gating_kernel"]}]]},{"p":["aclnnrecurrentgateddeltarule_recurrentgateddeltarule_recurrentgateddeltarule","aclnnchunkgateddeltarulefwd_chunkgateddeltarulefwdprepare_chunkgateddeltarulefwdprepare","aclnnchunkgateddeltarulefwd_chunkfwdh_chunkfwdh","aclnnchunkgateddeltarulefwd_chunkfwdo_chunkfwdo"]}]},{"p":["_layer_norm_fwd_1pass_kernel_npu"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["aclnnaddrmsnorm_addrmsnorm_addrmsnorm","rmsnorm"]},{"a":[[{"a":[[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["swiglu"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]}],[{"p":["aclnnmatmul_matmulv3common_matmulv3"]},{"p":["aclnnsigmoid_sigmoidaicore_sigmoid"]}]]},{"p":["aclnnmul_mulaicore_mul"]}],[{"p":["aclnnmatmul_matmulv3common_matmulv3"]},{"p":["aclnnmoegatingtopk_moegatingtopk_moegatingtopk"]},{"p":["aclnngroupedmatmulswigluquantv2_groupedmatmulswigluquantv2_groupedmatmulswigluquantv2"]},{"p":["aclnngroupedmatmulv4_groupedmatmul_groupedmatmul"]}]]},{"p":["aclnnforeachaddlistv2_foreachaddlistv2_foreachaddlist"]}]},{"from":28,"to":28,"attn":"full","mlp":"moe","engram":false,"steps":[{"p":["aclnnaddrmsnorm_addrmsnorm_addrmsnorm","rmsnorm"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["split_qkv_rmsnorm_mrope_kernel"]},{"a":[[{"p":["aclnnscatterpakvcache_scatterpakvcache_scatterpakvcache"]},{"p":["fusedinferattentionscore"]}],[{"p":["aclnnsigmoid_sigmoidaicore_sigmoid"]}]]},{"p":["aclnnmul_mulaicore_mul"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["aclnnaddrmsnorm_addrmsnorm_addrmsnorm","rmsnorm"]},{"a":[[{"a":[[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["swiglu"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]}],[{"p":["aclnnmatmul_matmulv3common_matmulv3"]},{"p":["aclnnsigmoid_sigmoidaicore_sigmoid"]}]]},{"p":["aclnnmul_mulaicore_mul"]}],[{"p":["aclnnmatmul_matmulv3common_matmulv3"]},{"p":["aclnnmoegatingtopk_moegatingtopk_moegatingtopk"]},{"p":["aclnngroupedmatmulswigluquantv2_groupedmatmulswigluquantv2_groupedmatmulswigluquantv2"]},{"p":["aclnngroupedmatmulv4_groupedmatmul_groupedmatmul"]}]]},{"p":["aclnnforeachaddlistv2_foreachaddlistv2_foreachaddlist"]}]},{"from":29,"to":31,"attn":"gdn","mlp":"moe","engram":false,"steps":[{"p":["aclnnaddrmsnorm_addrmsnorm_addrmsnorm","rmsnorm"]},{"a":[[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]}],[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]}]]},{"p":["aclnnrecurrentgateddeltarule_recurrentgateddeltarule_recurrentgateddeltarule","aclnnchunkgateddeltarulefwd_chunkgateddeltarulefwdprepare_chunkgateddeltarulefwdprepare","aclnnchunkgateddeltarulefwd_chunkfwdh_chunkfwdh","aclnnchunkgateddeltarulefwd_chunkfwdo_chunkfwdo"],"i":[{"a":[[{"p":["causalconv1d"]},{"a":[[{"p":["l2norm_fwd_kernel2"]}],[{"p":["l2norm_fwd_kernel2"]}]]}],[{"p":["fused_gdn_gating_kernel"]}]]},{"p":["aclnnrecurrentgateddeltarule_recurrentgateddeltarule_recurrentgateddeltarule","aclnnchunkgateddeltarulefwd_chunkgateddeltarulefwdprepare_chunkgateddeltarulefwdprepare","aclnnchunkgateddeltarulefwd_chunkfwdh_chunkfwdh","aclnnchunkgateddeltarulefwd_chunkfwdo_chunkfwdo"]}]},{"p":["_layer_norm_fwd_1pass_kernel_npu"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["aclnnaddrmsnorm_addrmsnorm_addrmsnorm","rmsnorm"]},{"a":[[{"a":[[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["swiglu"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]}],[{"p":["aclnnmatmul_matmulv3common_matmulv3"]},{"p":["aclnnsigmoid_sigmoidaicore_sigmoid"]}]]},{"p":["aclnnmul_mulaicore_mul"]}],[{"p":["aclnnmatmul_matmulv3common_matmulv3"]},{"p":["aclnnmoegatingtopk_moegatingtopk_moegatingtopk"]},{"p":["aclnngroupedmatmulswigluquantv2_groupedmatmulswigluquantv2_groupedmatmulswigluquantv2"]},{"p":["aclnngroupedmatmulv4_groupedmatmul_groupedmatmul"]}]]},{"p":["aclnnforeachaddlistv2_foreachaddlistv2_foreachaddlist"]}]},{"from":32,"to":32,"attn":"full","mlp":"moe","engram":false,"steps":[{"p":["aclnnaddrmsnorm_addrmsnorm_addrmsnorm","rmsnorm"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["split_qkv_rmsnorm_mrope_kernel"]},{"a":[[{"p":["aclnnscatterpakvcache_scatterpakvcache_scatterpakvcache"]},{"p":["fusedinferattentionscore"]}],[{"p":["aclnnsigmoid_sigmoidaicore_sigmoid"]}]]},{"p":["aclnnmul_mulaicore_mul"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["aclnnaddrmsnorm_addrmsnorm_addrmsnorm","rmsnorm"]},{"a":[[{"a":[[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["swiglu"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]}],[{"p":["aclnnmatmul_matmulv3common_matmulv3"]},{"p":["aclnnsigmoid_sigmoidaicore_sigmoid"]}]]},{"p":["aclnnmul_mulaicore_mul"]}],[{"p":["aclnnmatmul_matmulv3common_matmulv3"]},{"p":["aclnnmoegatingtopk_moegatingtopk_moegatingtopk"]},{"p":["aclnngroupedmatmulswigluquantv2_groupedmatmulswigluquantv2_groupedmatmulswigluquantv2"]},{"p":["aclnngroupedmatmulv4_groupedmatmul_groupedmatmul"]}]]},{"p":["aclnnforeachaddlistv2_foreachaddlistv2_foreachaddlist"]}]},{"from":33,"to":35,"attn":"gdn","mlp":"moe","engram":false,"steps":[{"p":["aclnnaddrmsnorm_addrmsnorm_addrmsnorm","rmsnorm"]},{"a":[[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]}],[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]}]]},{"p":["aclnnrecurrentgateddeltarule_recurrentgateddeltarule_recurrentgateddeltarule","aclnnchunkgateddeltarulefwd_chunkgateddeltarulefwdprepare_chunkgateddeltarulefwdprepare","aclnnchunkgateddeltarulefwd_chunkfwdh_chunkfwdh","aclnnchunkgateddeltarulefwd_chunkfwdo_chunkfwdo"],"i":[{"a":[[{"p":["causalconv1d"]},{"a":[[{"p":["l2norm_fwd_kernel2"]}],[{"p":["l2norm_fwd_kernel2"]}]]}],[{"p":["fused_gdn_gating_kernel"]}]]},{"p":["aclnnrecurrentgateddeltarule_recurrentgateddeltarule_recurrentgateddeltarule","aclnnchunkgateddeltarulefwd_chunkgateddeltarulefwdprepare_chunkgateddeltarulefwdprepare","aclnnchunkgateddeltarulefwd_chunkfwdh_chunkfwdh","aclnnchunkgateddeltarulefwd_chunkfwdo_chunkfwdo"]}]},{"p":["_layer_norm_fwd_1pass_kernel_npu"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["aclnnaddrmsnorm_addrmsnorm_addrmsnorm","rmsnorm"]},{"a":[[{"a":[[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["swiglu"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]}],[{"p":["aclnnmatmul_matmulv3common_matmulv3"]},{"p":["aclnnsigmoid_sigmoidaicore_sigmoid"]}]]},{"p":["aclnnmul_mulaicore_mul"]}],[{"p":["aclnnmatmul_matmulv3common_matmulv3"]},{"p":["aclnnmoegatingtopk_moegatingtopk_moegatingtopk"]},{"p":["aclnngroupedmatmulswigluquantv2_groupedmatmulswigluquantv2_groupedmatmulswigluquantv2"]},{"p":["aclnngroupedmatmulv4_groupedmatmul_groupedmatmul"]}]]},{"p":["aclnnforeachaddlistv2_foreachaddlistv2_foreachaddlist"]}]},{"from":36,"to":36,"attn":"full","mlp":"moe","engram":false,"steps":[{"p":["aclnnaddrmsnorm_addrmsnorm_addrmsnorm","rmsnorm"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["split_qkv_rmsnorm_mrope_kernel"]},{"a":[[{"p":["aclnnscatterpakvcache_scatterpakvcache_scatterpakvcache"]},{"p":["fusedinferattentionscore"]}],[{"p":["aclnnsigmoid_sigmoidaicore_sigmoid"]}]]},{"p":["aclnnmul_mulaicore_mul"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["aclnnaddrmsnorm_addrmsnorm_addrmsnorm","rmsnorm"]},{"a":[[{"a":[[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["swiglu"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]}],[{"p":["aclnnmatmul_matmulv3common_matmulv3"]},{"p":["aclnnsigmoid_sigmoidaicore_sigmoid"]}]]},{"p":["aclnnmul_mulaicore_mul"]}],[{"p":["aclnnmatmul_matmulv3common_matmulv3"]},{"p":["aclnnmoegatingtopk_moegatingtopk_moegatingtopk"]},{"p":["aclnngroupedmatmulswigluquantv2_groupedmatmulswigluquantv2_groupedmatmulswigluquantv2"]},{"p":["aclnngroupedmatmulv4_groupedmatmul_groupedmatmul"]}]]},{"p":["aclnnforeachaddlistv2_foreachaddlistv2_foreachaddlist"]}]},{"from":37,"to":39,"attn":"gdn","mlp":"moe","engram":false,"steps":[{"p":["aclnnaddrmsnorm_addrmsnorm_addrmsnorm","rmsnorm"]},{"a":[[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]}],[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]}]]},{"p":["aclnnrecurrentgateddeltarule_recurrentgateddeltarule_recurrentgateddeltarule","aclnnchunkgateddeltarulefwd_chunkgateddeltarulefwdprepare_chunkgateddeltarulefwdprepare","aclnnchunkgateddeltarulefwd_chunkfwdh_chunkfwdh","aclnnchunkgateddeltarulefwd_chunkfwdo_chunkfwdo"],"i":[{"a":[[{"p":["causalconv1d"]},{"a":[[{"p":["l2norm_fwd_kernel2"]}],[{"p":["l2norm_fwd_kernel2"]}]]}],[{"p":["fused_gdn_gating_kernel"]}]]},{"p":["aclnnrecurrentgateddeltarule_recurrentgateddeltarule_recurrentgateddeltarule","aclnnchunkgateddeltarulefwd_chunkgateddeltarulefwdprepare_chunkgateddeltarulefwdprepare","aclnnchunkgateddeltarulefwd_chunkfwdh_chunkfwdh","aclnnchunkgateddeltarulefwd_chunkfwdo_chunkfwdo"]}]},{"p":["_layer_norm_fwd_1pass_kernel_npu"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["aclnnaddrmsnorm_addrmsnorm_addrmsnorm","rmsnorm"]},{"a":[[{"a":[[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["swiglu"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]}],[{"p":["aclnnmatmul_matmulv3common_matmulv3"]},{"p":["aclnnsigmoid_sigmoidaicore_sigmoid"]}]]},{"p":["aclnnmul_mulaicore_mul"]}],[{"p":["aclnnmatmul_matmulv3common_matmulv3"]},{"p":["aclnnmoegatingtopk_moegatingtopk_moegatingtopk"]},{"p":["aclnngroupedmatmulswigluquantv2_groupedmatmulswigluquantv2_groupedmatmulswigluquantv2"]},{"p":["aclnngroupedmatmulv4_groupedmatmul_groupedmatmul"]}]]},{"p":["aclnnforeachaddlistv2_foreachaddlistv2_foreachaddlist"]}]},{"from":40,"to":40,"attn":"full","mlp":"moe","engram":false,"steps":[{"p":["aclnnaddrmsnorm_addrmsnorm_addrmsnorm","rmsnorm"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["split_qkv_rmsnorm_mrope_kernel"]},{"a":[[{"p":["aclnnscatterpakvcache_scatterpakvcache_scatterpakvcache"]},{"p":["fusedinferattentionscore"]}],[{"p":["aclnnsigmoid_sigmoidaicore_sigmoid"]}]]},{"p":["aclnnmul_mulaicore_mul"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["aclnnaddrmsnorm_addrmsnorm_addrmsnorm","rmsnorm"]},{"a":[[{"a":[[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["swiglu"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]}],[{"p":["aclnnmatmul_matmulv3common_matmulv3"]},{"p":["aclnnsigmoid_sigmoidaicore_sigmoid"]}]]},{"p":["aclnnmul_mulaicore_mul"]}],[{"p":["aclnnmatmul_matmulv3common_matmulv3"]},{"p":["aclnnmoegatingtopk_moegatingtopk_moegatingtopk"]},{"p":["aclnngroupedmatmulswigluquantv2_groupedmatmulswigluquantv2_groupedmatmulswigluquantv2"]},{"p":["aclnngroupedmatmulv4_groupedmatmul_groupedmatmul"]}]]},{"p":["aclnnforeachaddlistv2_foreachaddlistv2_foreachaddlist"]}]},{"from":41,"to":43,"attn":"gdn","mlp":"moe","engram":false,"steps":[{"p":["aclnnaddrmsnorm_addrmsnorm_addrmsnorm","rmsnorm"]},{"a":[[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]}],[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]}]]},{"p":["aclnnrecurrentgateddeltarule_recurrentgateddeltarule_recurrentgateddeltarule","aclnnchunkgateddeltarulefwd_chunkgateddeltarulefwdprepare_chunkgateddeltarulefwdprepare","aclnnchunkgateddeltarulefwd_chunkfwdh_chunkfwdh","aclnnchunkgateddeltarulefwd_chunkfwdo_chunkfwdo"],"i":[{"a":[[{"p":["causalconv1d"]},{"a":[[{"p":["l2norm_fwd_kernel2"]}],[{"p":["l2norm_fwd_kernel2"]}]]}],[{"p":["fused_gdn_gating_kernel"]}]]},{"p":["aclnnrecurrentgateddeltarule_recurrentgateddeltarule_recurrentgateddeltarule","aclnnchunkgateddeltarulefwd_chunkgateddeltarulefwdprepare_chunkgateddeltarulefwdprepare","aclnnchunkgateddeltarulefwd_chunkfwdh_chunkfwdh","aclnnchunkgateddeltarulefwd_chunkfwdo_chunkfwdo"]}]},{"p":["_layer_norm_fwd_1pass_kernel_npu"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["aclnnaddrmsnorm_addrmsnorm_addrmsnorm","rmsnorm"]},{"a":[[{"a":[[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["swiglu"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]}],[{"p":["aclnnmatmul_matmulv3common_matmulv3"]},{"p":["aclnnsigmoid_sigmoidaicore_sigmoid"]}]]},{"p":["aclnnmul_mulaicore_mul"]}],[{"p":["aclnnmatmul_matmulv3common_matmulv3"]},{"p":["aclnnmoegatingtopk_moegatingtopk_moegatingtopk"]},{"p":["aclnngroupedmatmulswigluquantv2_groupedmatmulswigluquantv2_groupedmatmulswigluquantv2"]},{"p":["aclnngroupedmatmulv4_groupedmatmul_groupedmatmul"]}]]},{"p":["aclnnforeachaddlistv2_foreachaddlistv2_foreachaddlist"]}]},{"from":44,"to":44,"attn":"full","mlp":"moe","engram":false,"steps":[{"p":["aclnnaddrmsnorm_addrmsnorm_addrmsnorm","rmsnorm"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["split_qkv_rmsnorm_mrope_kernel"]},{"a":[[{"p":["aclnnscatterpakvcache_scatterpakvcache_scatterpakvcache"]},{"p":["fusedinferattentionscore"]}],[{"p":["aclnnsigmoid_sigmoidaicore_sigmoid"]}]]},{"p":["aclnnmul_mulaicore_mul"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["aclnnaddrmsnorm_addrmsnorm_addrmsnorm","rmsnorm"]},{"a":[[{"a":[[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["swiglu"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]}],[{"p":["aclnnmatmul_matmulv3common_matmulv3"]},{"p":["aclnnsigmoid_sigmoidaicore_sigmoid"]}]]},{"p":["aclnnmul_mulaicore_mul"]}],[{"p":["aclnnmatmul_matmulv3common_matmulv3"]},{"p":["aclnnmoegatingtopk_moegatingtopk_moegatingtopk"]},{"p":["aclnngroupedmatmulswigluquantv2_groupedmatmulswigluquantv2_groupedmatmulswigluquantv2"]},{"p":["aclnngroupedmatmulv4_groupedmatmul_groupedmatmul"]}]]},{"p":["aclnnforeachaddlistv2_foreachaddlistv2_foreachaddlist"]}]},{"from":45,"to":47,"attn":"gdn","mlp":"moe","engram":false,"steps":[{"p":["aclnnaddrmsnorm_addrmsnorm_addrmsnorm","rmsnorm"]},{"a":[[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]}],[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]}]]},{"p":["aclnnrecurrentgateddeltarule_recurrentgateddeltarule_recurrentgateddeltarule","aclnnchunkgateddeltarulefwd_chunkgateddeltarulefwdprepare_chunkgateddeltarulefwdprepare","aclnnchunkgateddeltarulefwd_chunkfwdh_chunkfwdh","aclnnchunkgateddeltarulefwd_chunkfwdo_chunkfwdo"],"i":[{"a":[[{"p":["causalconv1d"]},{"a":[[{"p":["l2norm_fwd_kernel2"]}],[{"p":["l2norm_fwd_kernel2"]}]]}],[{"p":["fused_gdn_gating_kernel"]}]]},{"p":["aclnnrecurrentgateddeltarule_recurrentgateddeltarule_recurrentgateddeltarule","aclnnchunkgateddeltarulefwd_chunkgateddeltarulefwdprepare_chunkgateddeltarulefwdprepare","aclnnchunkgateddeltarulefwd_chunkfwdh_chunkfwdh","aclnnchunkgateddeltarulefwd_chunkfwdo_chunkfwdo"]}]},{"p":["_layer_norm_fwd_1pass_kernel_npu"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["aclnnaddrmsnorm_addrmsnorm_addrmsnorm","rmsnorm"]},{"a":[[{"a":[[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["swiglu"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]}],[{"p":["aclnnmatmul_matmulv3common_matmulv3"]},{"p":["aclnnsigmoid_sigmoidaicore_sigmoid"]}]]},{"p":["aclnnmul_mulaicore_mul"]}],[{"p":["aclnnmatmul_matmulv3common_matmulv3"]},{"p":["aclnnmoegatingtopk_moegatingtopk_moegatingtopk"]},{"p":["aclnngroupedmatmulswigluquantv2_groupedmatmulswigluquantv2_groupedmatmulswigluquantv2"]},{"p":["aclnngroupedmatmulv4_groupedmatmul_groupedmatmul"]}]]},{"p":["aclnnforeachaddlistv2_foreachaddlistv2_foreachaddlist"]}]},{"from":48,"to":48,"attn":"full","mlp":"moe","engram":false,"steps":[{"p":["aclnnaddrmsnorm_addrmsnorm_addrmsnorm","rmsnorm"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["split_qkv_rmsnorm_mrope_kernel"]},{"a":[[{"p":["aclnnscatterpakvcache_scatterpakvcache_scatterpakvcache"]},{"p":["fusedinferattentionscore"]}],[{"p":["aclnnsigmoid_sigmoidaicore_sigmoid"]}]]},{"p":["aclnnmul_mulaicore_mul"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["aclnnaddrmsnorm_addrmsnorm_addrmsnorm","rmsnorm"]},{"a":[[{"a":[[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["swiglu"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]}],[{"p":["aclnnmatmul_matmulv3common_matmulv3"]},{"p":["aclnnsigmoid_sigmoidaicore_sigmoid"]}]]},{"p":["aclnnmul_mulaicore_mul"]}],[{"p":["aclnnmatmul_matmulv3common_matmulv3"]},{"p":["aclnnmoegatingtopk_moegatingtopk_moegatingtopk"]},{"p":["aclnngroupedmatmulswigluquantv2_groupedmatmulswigluquantv2_groupedmatmulswigluquantv2"]},{"p":["aclnngroupedmatmulv4_groupedmatmul_groupedmatmul"]}]]},{"p":["aclnnforeachaddlistv2_foreachaddlistv2_foreachaddlist"]}]},{"from":49,"to":51,"attn":"gdn","mlp":"moe","engram":false,"steps":[{"p":["aclnnaddrmsnorm_addrmsnorm_addrmsnorm","rmsnorm"]},{"a":[[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]}],[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]}]]},{"p":["aclnnrecurrentgateddeltarule_recurrentgateddeltarule_recurrentgateddeltarule","aclnnchunkgateddeltarulefwd_chunkgateddeltarulefwdprepare_chunkgateddeltarulefwdprepare","aclnnchunkgateddeltarulefwd_chunkfwdh_chunkfwdh","aclnnchunkgateddeltarulefwd_chunkfwdo_chunkfwdo"],"i":[{"a":[[{"p":["causalconv1d"]},{"a":[[{"p":["l2norm_fwd_kernel2"]}],[{"p":["l2norm_fwd_kernel2"]}]]}],[{"p":["fused_gdn_gating_kernel"]}]]},{"p":["aclnnrecurrentgateddeltarule_recurrentgateddeltarule_recurrentgateddeltarule","aclnnchunkgateddeltarulefwd_chunkgateddeltarulefwdprepare_chunkgateddeltarulefwdprepare","aclnnchunkgateddeltarulefwd_chunkfwdh_chunkfwdh","aclnnchunkgateddeltarulefwd_chunkfwdo_chunkfwdo"]}]},{"p":["_layer_norm_fwd_1pass_kernel_npu"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["aclnnaddrmsnorm_addrmsnorm_addrmsnorm","rmsnorm"]},{"a":[[{"a":[[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["swiglu"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]}],[{"p":["aclnnmatmul_matmulv3common_matmulv3"]},{"p":["aclnnsigmoid_sigmoidaicore_sigmoid"]}]]},{"p":["aclnnmul_mulaicore_mul"]}],[{"p":["aclnnmatmul_matmulv3common_matmulv3"]},{"p":["aclnnmoegatingtopk_moegatingtopk_moegatingtopk"]},{"p":["aclnngroupedmatmulswigluquantv2_groupedmatmulswigluquantv2_groupedmatmulswigluquantv2"]},{"p":["aclnngroupedmatmulv4_groupedmatmul_groupedmatmul"]}]]},{"p":["aclnnforeachaddlistv2_foreachaddlistv2_foreachaddlist"]}]},{"from":52,"to":52,"attn":"full","mlp":"moe","engram":false,"steps":[{"p":["aclnnaddrmsnorm_addrmsnorm_addrmsnorm","rmsnorm"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["split_qkv_rmsnorm_mrope_kernel"]},{"a":[[{"p":["aclnnscatterpakvcache_scatterpakvcache_scatterpakvcache"]},{"p":["fusedinferattentionscore"]}],[{"p":["aclnnsigmoid_sigmoidaicore_sigmoid"]}]]},{"p":["aclnnmul_mulaicore_mul"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["aclnnaddrmsnorm_addrmsnorm_addrmsnorm","rmsnorm"]},{"a":[[{"a":[[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["swiglu"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]}],[{"p":["aclnnmatmul_matmulv3common_matmulv3"]},{"p":["aclnnsigmoid_sigmoidaicore_sigmoid"]}]]},{"p":["aclnnmul_mulaicore_mul"]}],[{"p":["aclnnmatmul_matmulv3common_matmulv3"]},{"p":["aclnnmoegatingtopk_moegatingtopk_moegatingtopk"]},{"p":["aclnngroupedmatmulswigluquantv2_groupedmatmulswigluquantv2_groupedmatmulswigluquantv2"]},{"p":["aclnngroupedmatmulv4_groupedmatmul_groupedmatmul"]}]]},{"p":["aclnnforeachaddlistv2_foreachaddlistv2_foreachaddlist"]}]},{"from":53,"to":55,"attn":"gdn","mlp":"moe","engram":false,"steps":[{"p":["aclnnaddrmsnorm_addrmsnorm_addrmsnorm","rmsnorm"]},{"a":[[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]}],[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]}]]},{"p":["aclnnrecurrentgateddeltarule_recurrentgateddeltarule_recurrentgateddeltarule","aclnnchunkgateddeltarulefwd_chunkgateddeltarulefwdprepare_chunkgateddeltarulefwdprepare","aclnnchunkgateddeltarulefwd_chunkfwdh_chunkfwdh","aclnnchunkgateddeltarulefwd_chunkfwdo_chunkfwdo"],"i":[{"a":[[{"p":["causalconv1d"]},{"a":[[{"p":["l2norm_fwd_kernel2"]}],[{"p":["l2norm_fwd_kernel2"]}]]}],[{"p":["fused_gdn_gating_kernel"]}]]},{"p":["aclnnrecurrentgateddeltarule_recurrentgateddeltarule_recurrentgateddeltarule","aclnnchunkgateddeltarulefwd_chunkgateddeltarulefwdprepare_chunkgateddeltarulefwdprepare","aclnnchunkgateddeltarulefwd_chunkfwdh_chunkfwdh","aclnnchunkgateddeltarulefwd_chunkfwdo_chunkfwdo"]}]},{"p":["_layer_norm_fwd_1pass_kernel_npu"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["aclnnaddrmsnorm_addrmsnorm_addrmsnorm","rmsnorm"]},{"a":[[{"a":[[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["swiglu"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]}],[{"p":["aclnnmatmul_matmulv3common_matmulv3"]},{"p":["aclnnsigmoid_sigmoidaicore_sigmoid"]}]]},{"p":["aclnnmul_mulaicore_mul"]}],[{"p":["aclnnmatmul_matmulv3common_matmulv3"]},{"p":["aclnnmoegatingtopk_moegatingtopk_moegatingtopk"]},{"p":["aclnngroupedmatmulswigluquantv2_groupedmatmulswigluquantv2_groupedmatmulswigluquantv2"]},{"p":["aclnngroupedmatmulv4_groupedmatmul_groupedmatmul"]}]]},{"p":["aclnnforeachaddlistv2_foreachaddlistv2_foreachaddlist"]}]},{"from":56,"to":56,"attn":"full","mlp":"moe","engram":false,"steps":[{"p":["aclnnaddrmsnorm_addrmsnorm_addrmsnorm","rmsnorm"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["split_qkv_rmsnorm_mrope_kernel"]},{"a":[[{"p":["aclnnscatterpakvcache_scatterpakvcache_scatterpakvcache"]},{"p":["fusedinferattentionscore"]}],[{"p":["aclnnsigmoid_sigmoidaicore_sigmoid"]}]]},{"p":["aclnnmul_mulaicore_mul"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["aclnnaddrmsnorm_addrmsnorm_addrmsnorm","rmsnorm"]},{"a":[[{"a":[[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["swiglu"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]}],[{"p":["aclnnmatmul_matmulv3common_matmulv3"]},{"p":["aclnnsigmoid_sigmoidaicore_sigmoid"]}]]},{"p":["aclnnmul_mulaicore_mul"]}],[{"p":["aclnnmatmul_matmulv3common_matmulv3"]},{"p":["aclnnmoegatingtopk_moegatingtopk_moegatingtopk"]},{"p":["aclnngroupedmatmulswigluquantv2_groupedmatmulswigluquantv2_groupedmatmulswigluquantv2"]},{"p":["aclnngroupedmatmulv4_groupedmatmul_groupedmatmul"]}]]},{"p":["aclnnforeachaddlistv2_foreachaddlistv2_foreachaddlist"]}]},{"from":57,"to":59,"attn":"gdn","mlp":"moe","engram":false,"steps":[{"p":["aclnnaddrmsnorm_addrmsnorm_addrmsnorm","rmsnorm"]},{"a":[[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]}],[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]}]]},{"p":["aclnnrecurrentgateddeltarule_recurrentgateddeltarule_recurrentgateddeltarule","aclnnchunkgateddeltarulefwd_chunkgateddeltarulefwdprepare_chunkgateddeltarulefwdprepare","aclnnchunkgateddeltarulefwd_chunkfwdh_chunkfwdh","aclnnchunkgateddeltarulefwd_chunkfwdo_chunkfwdo"],"i":[{"a":[[{"p":["causalconv1d"]},{"a":[[{"p":["l2norm_fwd_kernel2"]}],[{"p":["l2norm_fwd_kernel2"]}]]}],[{"p":["fused_gdn_gating_kernel"]}]]},{"p":["aclnnrecurrentgateddeltarule_recurrentgateddeltarule_recurrentgateddeltarule","aclnnchunkgateddeltarulefwd_chunkgateddeltarulefwdprepare_chunkgateddeltarulefwdprepare","aclnnchunkgateddeltarulefwd_chunkfwdh_chunkfwdh","aclnnchunkgateddeltarulefwd_chunkfwdo_chunkfwdo"]}]},{"p":["_layer_norm_fwd_1pass_kernel_npu"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["aclnnaddrmsnorm_addrmsnorm_addrmsnorm","rmsnorm"]},{"a":[[{"a":[[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["swiglu"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]}],[{"p":["aclnnmatmul_matmulv3common_matmulv3"]},{"p":["aclnnsigmoid_sigmoidaicore_sigmoid"]}]]},{"p":["aclnnmul_mulaicore_mul"]}],[{"p":["aclnnmatmul_matmulv3common_matmulv3"]},{"p":["aclnnmoegatingtopk_moegatingtopk_moegatingtopk"]},{"p":["aclnngroupedmatmulswigluquantv2_groupedmatmulswigluquantv2_groupedmatmulswigluquantv2"]},{"p":["aclnngroupedmatmulv4_groupedmatmul_groupedmatmul"]}]]},{"p":["aclnnforeachaddlistv2_foreachaddlistv2_foreachaddlist"]}]},{"from":60,"to":60,"attn":"full","mlp":"moe","engram":false,"steps":[{"p":["aclnnaddrmsnorm_addrmsnorm_addrmsnorm","rmsnorm"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["split_qkv_rmsnorm_mrope_kernel"]},{"a":[[{"p":["aclnnscatterpakvcache_scatterpakvcache_scatterpakvcache"]},{"p":["fusedinferattentionscore"]}],[{"p":["aclnnsigmoid_sigmoidaicore_sigmoid"]}]]},{"p":["aclnnmul_mulaicore_mul"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["aclnnaddrmsnorm_addrmsnorm_addrmsnorm","rmsnorm"]},{"a":[[{"a":[[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["swiglu"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3","aclnnquantmatmulv5_quantbatchmatmulv3_quantbatchmatmulv3"]}],[{"p":["aclnnmatmul_matmulv3common_matmulv3"]},{"p":["aclnnsigmoid_sigmoidaicore_sigmoid"]}]]},{"p":["aclnnmul_mulaicore_mul"]}],[{"p":["aclnnmatmul_matmulv3common_matmulv3"]},{"p":["aclnnmoegatingtopk_moegatingtopk_moegatingtopk"]},{"p":["aclnngroupedmatmulswigluquantv2_groupedmatmulswigluquantv2_groupedmatmulswigluquantv2"]},{"p":["aclnngroupedmatmulv4_groupedmatmul_groupedmatmul"]}]]},{"p":["aclnnforeachaddlistv2_foreachaddlistv2_foreachaddlist"]}]}]},{"id":"qwen3_8","modelId":"Qwen3.8-2.4T","chain":"qwen","layers":92,"segments":[{"from":1,"to":3,"attn":"gdn","mlp":"moe","engram":false,"steps":[{"p":["gemmarmsnorm","addrmsnormbias"]},{"a":[[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]}],[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]}]]},{"p":["aclnnchunkgateddeltarule_chunkgateddeltarule_chunkgateddeltarule","aclnnrecurrentgateddeltarule_recurrentgateddeltarule_recurrentgateddeltarule"],"i":[{"a":[[{"p":["causalconv1d"]},{"a":[[{"p":["l2norm_fwd_kernel2"]}],[{"p":["l2norm_fwd_kernel2"]}]]}],[{"p":["fused_gdn_gating_kernel"]}]]},{"p":["aclnnchunkgateddeltarule_chunkgateddeltarule_chunkgateddeltarule","aclnnrecurrentgateddeltarule_recurrentgateddeltarule_recurrentgateddeltarule"]}]},{"p":["_layer_norm_fwd_1pass_kernel_npu"]},{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]},{"p":["addrmsnormbias"]},{"a":[[{"a":[[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]},{"p":["swiglu"]},{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]}],[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]},{"p":["aclnnsigmoid_sigmoidaicore_sigmoid"]}]]},{"p":["aclnnmul_mulaicore_mul"]}],[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]},{"p":["moegatingtopk"]},{"p":["aclnngroupedmatmulv5_groupedmatmul_groupedmatmul"]},{"p":["swiglu"]},{"p":["aclnngroupedmatmulv5_groupedmatmul_groupedmatmul"]}]]},{"p":["aclnnadd_addaicore_add","aclnnforeachaddlistv2_foreachaddlistv2_foreachaddlist"]}]},{"from":4,"to":4,"attn":"full","mlp":"moe","engram":false,"steps":[{"p":["gemmarmsnorm","addrmsnormbias"]},{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]},{"a":[[{"a":[[{"p":["gemmarmsnorm"]}],[{"p":["gemmarmsnorm"]}]]},{"p":["_triton_rope"]},{"p":["aclnnscatterpakvcache_scatterpakvcache_scatterpakvcache"]},{"p":["fusedinferattentionscore"]}],[{"p":["aclnnsigmoid_sigmoidaicore_sigmoid"]}]]},{"p":["aclnnmul_mulaicore_mul"]},{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]},{"p":["addrmsnormbias"]},{"a":[[{"a":[[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]},{"p":["swiglu"]},{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]}],[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]},{"p":["aclnnsigmoid_sigmoidaicore_sigmoid"]}]]},{"p":["aclnnmul_mulaicore_mul"]}],[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]},{"p":["moegatingtopk"]},{"p":["aclnngroupedmatmulv5_groupedmatmul_groupedmatmul"]},{"p":["swiglu"]},{"p":["aclnngroupedmatmulv5_groupedmatmul_groupedmatmul"]}]]},{"p":["aclnnadd_addaicore_add","aclnnforeachaddlistv2_foreachaddlistv2_foreachaddlist"]}]},{"from":5,"to":7,"attn":"gdn","mlp":"moe","engram":false,"steps":[{"p":["gemmarmsnorm","addrmsnormbias"]},{"a":[[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]}],[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]}]]},{"p":["aclnnchunkgateddeltarule_chunkgateddeltarule_chunkgateddeltarule","aclnnrecurrentgateddeltarule_recurrentgateddeltarule_recurrentgateddeltarule"],"i":[{"a":[[{"p":["causalconv1d"]},{"a":[[{"p":["l2norm_fwd_kernel2"]}],[{"p":["l2norm_fwd_kernel2"]}]]}],[{"p":["fused_gdn_gating_kernel"]}]]},{"p":["aclnnchunkgateddeltarule_chunkgateddeltarule_chunkgateddeltarule","aclnnrecurrentgateddeltarule_recurrentgateddeltarule_recurrentgateddeltarule"]}]},{"p":["_layer_norm_fwd_1pass_kernel_npu"]},{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]},{"p":["addrmsnormbias"]},{"a":[[{"a":[[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]},{"p":["swiglu"]},{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]}],[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]},{"p":["aclnnsigmoid_sigmoidaicore_sigmoid"]}]]},{"p":["aclnnmul_mulaicore_mul"]}],[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]},{"p":["moegatingtopk"]},{"p":["aclnngroupedmatmulv5_groupedmatmul_groupedmatmul"]},{"p":["swiglu"]},{"p":["aclnngroupedmatmulv5_groupedmatmul_groupedmatmul"]}]]},{"p":["aclnnadd_addaicore_add","aclnnforeachaddlistv2_foreachaddlistv2_foreachaddlist"]}]},{"from":8,"to":8,"attn":"full","mlp":"moe","engram":false,"steps":[{"p":["gemmarmsnorm","addrmsnormbias"]},{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]},{"a":[[{"a":[[{"p":["gemmarmsnorm"]}],[{"p":["gemmarmsnorm"]}]]},{"p":["_triton_rope"]},{"p":["aclnnscatterpakvcache_scatterpakvcache_scatterpakvcache"]},{"p":["fusedinferattentionscore"]}],[{"p":["aclnnsigmoid_sigmoidaicore_sigmoid"]}]]},{"p":["aclnnmul_mulaicore_mul"]},{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]},{"p":["addrmsnormbias"]},{"a":[[{"a":[[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]},{"p":["swiglu"]},{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]}],[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]},{"p":["aclnnsigmoid_sigmoidaicore_sigmoid"]}]]},{"p":["aclnnmul_mulaicore_mul"]}],[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]},{"p":["moegatingtopk"]},{"p":["aclnngroupedmatmulv5_groupedmatmul_groupedmatmul"]},{"p":["swiglu"]},{"p":["aclnngroupedmatmulv5_groupedmatmul_groupedmatmul"]}]]},{"p":["aclnnadd_addaicore_add","aclnnforeachaddlistv2_foreachaddlistv2_foreachaddlist"]}]},{"from":9,"to":11,"attn":"gdn","mlp":"moe","engram":false,"steps":[{"p":["gemmarmsnorm","addrmsnormbias"]},{"a":[[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]}],[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]}]]},{"p":["aclnnchunkgateddeltarule_chunkgateddeltarule_chunkgateddeltarule","aclnnrecurrentgateddeltarule_recurrentgateddeltarule_recurrentgateddeltarule"],"i":[{"a":[[{"p":["causalconv1d"]},{"a":[[{"p":["l2norm_fwd_kernel2"]}],[{"p":["l2norm_fwd_kernel2"]}]]}],[{"p":["fused_gdn_gating_kernel"]}]]},{"p":["aclnnchunkgateddeltarule_chunkgateddeltarule_chunkgateddeltarule","aclnnrecurrentgateddeltarule_recurrentgateddeltarule_recurrentgateddeltarule"]}]},{"p":["_layer_norm_fwd_1pass_kernel_npu"]},{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]},{"p":["addrmsnormbias"]},{"a":[[{"a":[[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]},{"p":["swiglu"]},{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]}],[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]},{"p":["aclnnsigmoid_sigmoidaicore_sigmoid"]}]]},{"p":["aclnnmul_mulaicore_mul"]}],[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]},{"p":["moegatingtopk"]},{"p":["aclnngroupedmatmulv5_groupedmatmul_groupedmatmul"]},{"p":["swiglu"]},{"p":["aclnngroupedmatmulv5_groupedmatmul_groupedmatmul"]}]]},{"p":["aclnnadd_addaicore_add","aclnnforeachaddlistv2_foreachaddlistv2_foreachaddlist"]}]},{"from":12,"to":12,"attn":"full","mlp":"moe","engram":false,"steps":[{"p":["gemmarmsnorm","addrmsnormbias"]},{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]},{"a":[[{"a":[[{"p":["gemmarmsnorm"]}],[{"p":["gemmarmsnorm"]}]]},{"p":["_triton_rope"]},{"p":["aclnnscatterpakvcache_scatterpakvcache_scatterpakvcache"]},{"p":["fusedinferattentionscore"]}],[{"p":["aclnnsigmoid_sigmoidaicore_sigmoid"]}]]},{"p":["aclnnmul_mulaicore_mul"]},{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]},{"p":["addrmsnormbias"]},{"a":[[{"a":[[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]},{"p":["swiglu"]},{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]}],[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]},{"p":["aclnnsigmoid_sigmoidaicore_sigmoid"]}]]},{"p":["aclnnmul_mulaicore_mul"]}],[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]},{"p":["moegatingtopk"]},{"p":["aclnngroupedmatmulv5_groupedmatmul_groupedmatmul"]},{"p":["swiglu"]},{"p":["aclnngroupedmatmulv5_groupedmatmul_groupedmatmul"]}]]},{"p":["aclnnadd_addaicore_add","aclnnforeachaddlistv2_foreachaddlistv2_foreachaddlist"]}]},{"from":13,"to":15,"attn":"gdn","mlp":"moe","engram":false,"steps":[{"p":["gemmarmsnorm","addrmsnormbias"]},{"a":[[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]}],[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]}]]},{"p":["aclnnchunkgateddeltarule_chunkgateddeltarule_chunkgateddeltarule","aclnnrecurrentgateddeltarule_recurrentgateddeltarule_recurrentgateddeltarule"],"i":[{"a":[[{"p":["causalconv1d"]},{"a":[[{"p":["l2norm_fwd_kernel2"]}],[{"p":["l2norm_fwd_kernel2"]}]]}],[{"p":["fused_gdn_gating_kernel"]}]]},{"p":["aclnnchunkgateddeltarule_chunkgateddeltarule_chunkgateddeltarule","aclnnrecurrentgateddeltarule_recurrentgateddeltarule_recurrentgateddeltarule"]}]},{"p":["_layer_norm_fwd_1pass_kernel_npu"]},{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]},{"p":["addrmsnormbias"]},{"a":[[{"a":[[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]},{"p":["swiglu"]},{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]}],[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]},{"p":["aclnnsigmoid_sigmoidaicore_sigmoid"]}]]},{"p":["aclnnmul_mulaicore_mul"]}],[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]},{"p":["moegatingtopk"]},{"p":["aclnngroupedmatmulv5_groupedmatmul_groupedmatmul"]},{"p":["swiglu"]},{"p":["aclnngroupedmatmulv5_groupedmatmul_groupedmatmul"]}]]},{"p":["aclnnadd_addaicore_add","aclnnforeachaddlistv2_foreachaddlistv2_foreachaddlist"]}]},{"from":16,"to":16,"attn":"full","mlp":"moe","engram":false,"steps":[{"p":["gemmarmsnorm","addrmsnormbias"]},{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]},{"a":[[{"a":[[{"p":["gemmarmsnorm"]}],[{"p":["gemmarmsnorm"]}]]},{"p":["_triton_rope"]},{"p":["aclnnscatterpakvcache_scatterpakvcache_scatterpakvcache"]},{"p":["fusedinferattentionscore"]}],[{"p":["aclnnsigmoid_sigmoidaicore_sigmoid"]}]]},{"p":["aclnnmul_mulaicore_mul"]},{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]},{"p":["addrmsnormbias"]},{"a":[[{"a":[[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]},{"p":["swiglu"]},{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]}],[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]},{"p":["aclnnsigmoid_sigmoidaicore_sigmoid"]}]]},{"p":["aclnnmul_mulaicore_mul"]}],[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]},{"p":["moegatingtopk"]},{"p":["aclnngroupedmatmulv5_groupedmatmul_groupedmatmul"]},{"p":["swiglu"]},{"p":["aclnngroupedmatmulv5_groupedmatmul_groupedmatmul"]}]]},{"p":["aclnnadd_addaicore_add","aclnnforeachaddlistv2_foreachaddlistv2_foreachaddlist"]}]},{"from":17,"to":19,"attn":"gdn","mlp":"moe","engram":false,"steps":[{"p":["gemmarmsnorm","addrmsnormbias"]},{"a":[[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]}],[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]}]]},{"p":["aclnnchunkgateddeltarule_chunkgateddeltarule_chunkgateddeltarule","aclnnrecurrentgateddeltarule_recurrentgateddeltarule_recurrentgateddeltarule"],"i":[{"a":[[{"p":["causalconv1d"]},{"a":[[{"p":["l2norm_fwd_kernel2"]}],[{"p":["l2norm_fwd_kernel2"]}]]}],[{"p":["fused_gdn_gating_kernel"]}]]},{"p":["aclnnchunkgateddeltarule_chunkgateddeltarule_chunkgateddeltarule","aclnnrecurrentgateddeltarule_recurrentgateddeltarule_recurrentgateddeltarule"]}]},{"p":["_layer_norm_fwd_1pass_kernel_npu"]},{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]},{"p":["addrmsnormbias"]},{"a":[[{"a":[[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]},{"p":["swiglu"]},{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]}],[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]},{"p":["aclnnsigmoid_sigmoidaicore_sigmoid"]}]]},{"p":["aclnnmul_mulaicore_mul"]}],[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]},{"p":["moegatingtopk"]},{"p":["aclnngroupedmatmulv5_groupedmatmul_groupedmatmul"]},{"p":["swiglu"]},{"p":["aclnngroupedmatmulv5_groupedmatmul_groupedmatmul"]}]]},{"p":["aclnnadd_addaicore_add","aclnnforeachaddlistv2_foreachaddlistv2_foreachaddlist"]}]},{"from":20,"to":20,"attn":"full","mlp":"moe","engram":false,"steps":[{"p":["gemmarmsnorm","addrmsnormbias"]},{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]},{"a":[[{"a":[[{"p":["gemmarmsnorm"]}],[{"p":["gemmarmsnorm"]}]]},{"p":["_triton_rope"]},{"p":["aclnnscatterpakvcache_scatterpakvcache_scatterpakvcache"]},{"p":["fusedinferattentionscore"]}],[{"p":["aclnnsigmoid_sigmoidaicore_sigmoid"]}]]},{"p":["aclnnmul_mulaicore_mul"]},{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]},{"p":["addrmsnormbias"]},{"a":[[{"a":[[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]},{"p":["swiglu"]},{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]}],[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]},{"p":["aclnnsigmoid_sigmoidaicore_sigmoid"]}]]},{"p":["aclnnmul_mulaicore_mul"]}],[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]},{"p":["moegatingtopk"]},{"p":["aclnngroupedmatmulv5_groupedmatmul_groupedmatmul"]},{"p":["swiglu"]},{"p":["aclnngroupedmatmulv5_groupedmatmul_groupedmatmul"]}]]},{"p":["aclnnadd_addaicore_add","aclnnforeachaddlistv2_foreachaddlistv2_foreachaddlist"]}]},{"from":21,"to":23,"attn":"gdn","mlp":"moe","engram":false,"steps":[{"p":["gemmarmsnorm","addrmsnormbias"]},{"a":[[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]}],[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]}]]},{"p":["aclnnchunkgateddeltarule_chunkgateddeltarule_chunkgateddeltarule","aclnnrecurrentgateddeltarule_recurrentgateddeltarule_recurrentgateddeltarule"],"i":[{"a":[[{"p":["causalconv1d"]},{"a":[[{"p":["l2norm_fwd_kernel2"]}],[{"p":["l2norm_fwd_kernel2"]}]]}],[{"p":["fused_gdn_gating_kernel"]}]]},{"p":["aclnnchunkgateddeltarule_chunkgateddeltarule_chunkgateddeltarule","aclnnrecurrentgateddeltarule_recurrentgateddeltarule_recurrentgateddeltarule"]}]},{"p":["_layer_norm_fwd_1pass_kernel_npu"]},{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]},{"p":["addrmsnormbias"]},{"a":[[{"a":[[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]},{"p":["swiglu"]},{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]}],[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]},{"p":["aclnnsigmoid_sigmoidaicore_sigmoid"]}]]},{"p":["aclnnmul_mulaicore_mul"]}],[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]},{"p":["moegatingtopk"]},{"p":["aclnngroupedmatmulv5_groupedmatmul_groupedmatmul"]},{"p":["swiglu"]},{"p":["aclnngroupedmatmulv5_groupedmatmul_groupedmatmul"]}]]},{"p":["aclnnadd_addaicore_add","aclnnforeachaddlistv2_foreachaddlistv2_foreachaddlist"]}]},{"from":24,"to":24,"attn":"full","mlp":"moe","engram":false,"steps":[{"p":["gemmarmsnorm","addrmsnormbias"]},{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]},{"a":[[{"a":[[{"p":["gemmarmsnorm"]}],[{"p":["gemmarmsnorm"]}]]},{"p":["_triton_rope"]},{"p":["aclnnscatterpakvcache_scatterpakvcache_scatterpakvcache"]},{"p":["fusedinferattentionscore"]}],[{"p":["aclnnsigmoid_sigmoidaicore_sigmoid"]}]]},{"p":["aclnnmul_mulaicore_mul"]},{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]},{"p":["addrmsnormbias"]},{"a":[[{"a":[[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]},{"p":["swiglu"]},{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]}],[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]},{"p":["aclnnsigmoid_sigmoidaicore_sigmoid"]}]]},{"p":["aclnnmul_mulaicore_mul"]}],[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]},{"p":["moegatingtopk"]},{"p":["aclnngroupedmatmulv5_groupedmatmul_groupedmatmul"]},{"p":["swiglu"]},{"p":["aclnngroupedmatmulv5_groupedmatmul_groupedmatmul"]}]]},{"p":["aclnnadd_addaicore_add","aclnnforeachaddlistv2_foreachaddlistv2_foreachaddlist"]}]},{"from":25,"to":27,"attn":"gdn","mlp":"moe","engram":false,"steps":[{"p":["gemmarmsnorm","addrmsnormbias"]},{"a":[[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]}],[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]}]]},{"p":["aclnnchunkgateddeltarule_chunkgateddeltarule_chunkgateddeltarule","aclnnrecurrentgateddeltarule_recurrentgateddeltarule_recurrentgateddeltarule"],"i":[{"a":[[{"p":["causalconv1d"]},{"a":[[{"p":["l2norm_fwd_kernel2"]}],[{"p":["l2norm_fwd_kernel2"]}]]}],[{"p":["fused_gdn_gating_kernel"]}]]},{"p":["aclnnchunkgateddeltarule_chunkgateddeltarule_chunkgateddeltarule","aclnnrecurrentgateddeltarule_recurrentgateddeltarule_recurrentgateddeltarule"]}]},{"p":["_layer_norm_fwd_1pass_kernel_npu"]},{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]},{"p":["addrmsnormbias"]},{"a":[[{"a":[[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]},{"p":["swiglu"]},{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]}],[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]},{"p":["aclnnsigmoid_sigmoidaicore_sigmoid"]}]]},{"p":["aclnnmul_mulaicore_mul"]}],[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]},{"p":["moegatingtopk"]},{"p":["aclnngroupedmatmulv5_groupedmatmul_groupedmatmul"]},{"p":["swiglu"]},{"p":["aclnngroupedmatmulv5_groupedmatmul_groupedmatmul"]}]]},{"p":["aclnnadd_addaicore_add","aclnnforeachaddlistv2_foreachaddlistv2_foreachaddlist"]}]},{"from":28,"to":28,"attn":"full","mlp":"moe","engram":false,"steps":[{"p":["gemmarmsnorm","addrmsnormbias"]},{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]},{"a":[[{"a":[[{"p":["gemmarmsnorm"]}],[{"p":["gemmarmsnorm"]}]]},{"p":["_triton_rope"]},{"p":["aclnnscatterpakvcache_scatterpakvcache_scatterpakvcache"]},{"p":["fusedinferattentionscore"]}],[{"p":["aclnnsigmoid_sigmoidaicore_sigmoid"]}]]},{"p":["aclnnmul_mulaicore_mul"]},{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]},{"p":["addrmsnormbias"]},{"a":[[{"a":[[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]},{"p":["swiglu"]},{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]}],[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]},{"p":["aclnnsigmoid_sigmoidaicore_sigmoid"]}]]},{"p":["aclnnmul_mulaicore_mul"]}],[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]},{"p":["moegatingtopk"]},{"p":["aclnngroupedmatmulv5_groupedmatmul_groupedmatmul"]},{"p":["swiglu"]},{"p":["aclnngroupedmatmulv5_groupedmatmul_groupedmatmul"]}]]},{"p":["aclnnadd_addaicore_add","aclnnforeachaddlistv2_foreachaddlistv2_foreachaddlist"]}]},{"from":29,"to":31,"attn":"gdn","mlp":"moe","engram":false,"steps":[{"p":["gemmarmsnorm","addrmsnormbias"]},{"a":[[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]}],[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]}]]},{"p":["aclnnchunkgateddeltarule_chunkgateddeltarule_chunkgateddeltarule","aclnnrecurrentgateddeltarule_recurrentgateddeltarule_recurrentgateddeltarule"],"i":[{"a":[[{"p":["causalconv1d"]},{"a":[[{"p":["l2norm_fwd_kernel2"]}],[{"p":["l2norm_fwd_kernel2"]}]]}],[{"p":["fused_gdn_gating_kernel"]}]]},{"p":["aclnnchunkgateddeltarule_chunkgateddeltarule_chunkgateddeltarule","aclnnrecurrentgateddeltarule_recurrentgateddeltarule_recurrentgateddeltarule"]}]},{"p":["_layer_norm_fwd_1pass_kernel_npu"]},{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]},{"p":["addrmsnormbias"]},{"a":[[{"a":[[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]},{"p":["swiglu"]},{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]}],[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]},{"p":["aclnnsigmoid_sigmoidaicore_sigmoid"]}]]},{"p":["aclnnmul_mulaicore_mul"]}],[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]},{"p":["moegatingtopk"]},{"p":["aclnngroupedmatmulv5_groupedmatmul_groupedmatmul"]},{"p":["swiglu"]},{"p":["aclnngroupedmatmulv5_groupedmatmul_groupedmatmul"]}]]},{"p":["aclnnadd_addaicore_add","aclnnforeachaddlistv2_foreachaddlistv2_foreachaddlist"]}]},{"from":32,"to":32,"attn":"full","mlp":"moe","engram":false,"steps":[{"p":["gemmarmsnorm","addrmsnormbias"]},{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]},{"a":[[{"a":[[{"p":["gemmarmsnorm"]}],[{"p":["gemmarmsnorm"]}]]},{"p":["_triton_rope"]},{"p":["aclnnscatterpakvcache_scatterpakvcache_scatterpakvcache"]},{"p":["fusedinferattentionscore"]}],[{"p":["aclnnsigmoid_sigmoidaicore_sigmoid"]}]]},{"p":["aclnnmul_mulaicore_mul"]},{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]},{"p":["addrmsnormbias"]},{"a":[[{"a":[[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]},{"p":["swiglu"]},{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]}],[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]},{"p":["aclnnsigmoid_sigmoidaicore_sigmoid"]}]]},{"p":["aclnnmul_mulaicore_mul"]}],[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]},{"p":["moegatingtopk"]},{"p":["aclnngroupedmatmulv5_groupedmatmul_groupedmatmul"]},{"p":["swiglu"]},{"p":["aclnngroupedmatmulv5_groupedmatmul_groupedmatmul"]}]]},{"p":["aclnnadd_addaicore_add","aclnnforeachaddlistv2_foreachaddlistv2_foreachaddlist"]}]},{"from":33,"to":35,"attn":"gdn","mlp":"moe","engram":false,"steps":[{"p":["gemmarmsnorm","addrmsnormbias"]},{"a":[[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]}],[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]}]]},{"p":["aclnnchunkgateddeltarule_chunkgateddeltarule_chunkgateddeltarule","aclnnrecurrentgateddeltarule_recurrentgateddeltarule_recurrentgateddeltarule"],"i":[{"a":[[{"p":["causalconv1d"]},{"a":[[{"p":["l2norm_fwd_kernel2"]}],[{"p":["l2norm_fwd_kernel2"]}]]}],[{"p":["fused_gdn_gating_kernel"]}]]},{"p":["aclnnchunkgateddeltarule_chunkgateddeltarule_chunkgateddeltarule","aclnnrecurrentgateddeltarule_recurrentgateddeltarule_recurrentgateddeltarule"]}]},{"p":["_layer_norm_fwd_1pass_kernel_npu"]},{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]},{"p":["addrmsnormbias"]},{"a":[[{"a":[[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]},{"p":["swiglu"]},{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]}],[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]},{"p":["aclnnsigmoid_sigmoidaicore_sigmoid"]}]]},{"p":["aclnnmul_mulaicore_mul"]}],[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]},{"p":["moegatingtopk"]},{"p":["aclnngroupedmatmulv5_groupedmatmul_groupedmatmul"]},{"p":["swiglu"]},{"p":["aclnngroupedmatmulv5_groupedmatmul_groupedmatmul"]}]]},{"p":["aclnnadd_addaicore_add","aclnnforeachaddlistv2_foreachaddlistv2_foreachaddlist"]}]},{"from":36,"to":36,"attn":"full","mlp":"moe","engram":false,"steps":[{"p":["gemmarmsnorm","addrmsnormbias"]},{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]},{"a":[[{"a":[[{"p":["gemmarmsnorm"]}],[{"p":["gemmarmsnorm"]}]]},{"p":["_triton_rope"]},{"p":["aclnnscatterpakvcache_scatterpakvcache_scatterpakvcache"]},{"p":["fusedinferattentionscore"]}],[{"p":["aclnnsigmoid_sigmoidaicore_sigmoid"]}]]},{"p":["aclnnmul_mulaicore_mul"]},{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]},{"p":["addrmsnormbias"]},{"a":[[{"a":[[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]},{"p":["swiglu"]},{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]}],[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]},{"p":["aclnnsigmoid_sigmoidaicore_sigmoid"]}]]},{"p":["aclnnmul_mulaicore_mul"]}],[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]},{"p":["moegatingtopk"]},{"p":["aclnngroupedmatmulv5_groupedmatmul_groupedmatmul"]},{"p":["swiglu"]},{"p":["aclnngroupedmatmulv5_groupedmatmul_groupedmatmul"]}]]},{"p":["aclnnadd_addaicore_add","aclnnforeachaddlistv2_foreachaddlistv2_foreachaddlist"]}]},{"from":37,"to":39,"attn":"gdn","mlp":"moe","engram":false,"steps":[{"p":["gemmarmsnorm","addrmsnormbias"]},{"a":[[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]}],[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]}]]},{"p":["aclnnchunkgateddeltarule_chunkgateddeltarule_chunkgateddeltarule","aclnnrecurrentgateddeltarule_recurrentgateddeltarule_recurrentgateddeltarule"],"i":[{"a":[[{"p":["causalconv1d"]},{"a":[[{"p":["l2norm_fwd_kernel2"]}],[{"p":["l2norm_fwd_kernel2"]}]]}],[{"p":["fused_gdn_gating_kernel"]}]]},{"p":["aclnnchunkgateddeltarule_chunkgateddeltarule_chunkgateddeltarule","aclnnrecurrentgateddeltarule_recurrentgateddeltarule_recurrentgateddeltarule"]}]},{"p":["_layer_norm_fwd_1pass_kernel_npu"]},{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]},{"p":["addrmsnormbias"]},{"a":[[{"a":[[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]},{"p":["swiglu"]},{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]}],[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]},{"p":["aclnnsigmoid_sigmoidaicore_sigmoid"]}]]},{"p":["aclnnmul_mulaicore_mul"]}],[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]},{"p":["moegatingtopk"]},{"p":["aclnngroupedmatmulv5_groupedmatmul_groupedmatmul"]},{"p":["swiglu"]},{"p":["aclnngroupedmatmulv5_groupedmatmul_groupedmatmul"]}]]},{"p":["aclnnadd_addaicore_add","aclnnforeachaddlistv2_foreachaddlistv2_foreachaddlist"]}]},{"from":40,"to":40,"attn":"full","mlp":"moe","engram":false,"steps":[{"p":["gemmarmsnorm","addrmsnormbias"]},{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]},{"a":[[{"a":[[{"p":["gemmarmsnorm"]}],[{"p":["gemmarmsnorm"]}]]},{"p":["_triton_rope"]},{"p":["aclnnscatterpakvcache_scatterpakvcache_scatterpakvcache"]},{"p":["fusedinferattentionscore"]}],[{"p":["aclnnsigmoid_sigmoidaicore_sigmoid"]}]]},{"p":["aclnnmul_mulaicore_mul"]},{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]},{"p":["addrmsnormbias"]},{"a":[[{"a":[[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]},{"p":["swiglu"]},{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]}],[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]},{"p":["aclnnsigmoid_sigmoidaicore_sigmoid"]}]]},{"p":["aclnnmul_mulaicore_mul"]}],[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]},{"p":["moegatingtopk"]},{"p":["aclnngroupedmatmulv5_groupedmatmul_groupedmatmul"]},{"p":["swiglu"]},{"p":["aclnngroupedmatmulv5_groupedmatmul_groupedmatmul"]}]]},{"p":["aclnnadd_addaicore_add","aclnnforeachaddlistv2_foreachaddlistv2_foreachaddlist"]}]},{"from":41,"to":43,"attn":"gdn","mlp":"moe","engram":false,"steps":[{"p":["gemmarmsnorm","addrmsnormbias"]},{"a":[[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]}],[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]}]]},{"p":["aclnnchunkgateddeltarule_chunkgateddeltarule_chunkgateddeltarule","aclnnrecurrentgateddeltarule_recurrentgateddeltarule_recurrentgateddeltarule"],"i":[{"a":[[{"p":["causalconv1d"]},{"a":[[{"p":["l2norm_fwd_kernel2"]}],[{"p":["l2norm_fwd_kernel2"]}]]}],[{"p":["fused_gdn_gating_kernel"]}]]},{"p":["aclnnchunkgateddeltarule_chunkgateddeltarule_chunkgateddeltarule","aclnnrecurrentgateddeltarule_recurrentgateddeltarule_recurrentgateddeltarule"]}]},{"p":["_layer_norm_fwd_1pass_kernel_npu"]},{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]},{"p":["addrmsnormbias"]},{"a":[[{"a":[[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]},{"p":["swiglu"]},{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]}],[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]},{"p":["aclnnsigmoid_sigmoidaicore_sigmoid"]}]]},{"p":["aclnnmul_mulaicore_mul"]}],[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]},{"p":["moegatingtopk"]},{"p":["aclnngroupedmatmulv5_groupedmatmul_groupedmatmul"]},{"p":["swiglu"]},{"p":["aclnngroupedmatmulv5_groupedmatmul_groupedmatmul"]}]]},{"p":["aclnnadd_addaicore_add","aclnnforeachaddlistv2_foreachaddlistv2_foreachaddlist"]}]},{"from":44,"to":44,"attn":"full","mlp":"moe","engram":false,"steps":[{"p":["gemmarmsnorm","addrmsnormbias"]},{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]},{"a":[[{"a":[[{"p":["gemmarmsnorm"]}],[{"p":["gemmarmsnorm"]}]]},{"p":["_triton_rope"]},{"p":["aclnnscatterpakvcache_scatterpakvcache_scatterpakvcache"]},{"p":["fusedinferattentionscore"]}],[{"p":["aclnnsigmoid_sigmoidaicore_sigmoid"]}]]},{"p":["aclnnmul_mulaicore_mul"]},{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]},{"p":["addrmsnormbias"]},{"a":[[{"a":[[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]},{"p":["swiglu"]},{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]}],[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]},{"p":["aclnnsigmoid_sigmoidaicore_sigmoid"]}]]},{"p":["aclnnmul_mulaicore_mul"]}],[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]},{"p":["moegatingtopk"]},{"p":["aclnngroupedmatmulv5_groupedmatmul_groupedmatmul"]},{"p":["swiglu"]},{"p":["aclnngroupedmatmulv5_groupedmatmul_groupedmatmul"]}]]},{"p":["aclnnadd_addaicore_add","aclnnforeachaddlistv2_foreachaddlistv2_foreachaddlist"]}]},{"from":45,"to":47,"attn":"gdn","mlp":"moe","engram":false,"steps":[{"p":["gemmarmsnorm","addrmsnormbias"]},{"a":[[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]}],[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]}]]},{"p":["aclnnchunkgateddeltarule_chunkgateddeltarule_chunkgateddeltarule","aclnnrecurrentgateddeltarule_recurrentgateddeltarule_recurrentgateddeltarule"],"i":[{"a":[[{"p":["causalconv1d"]},{"a":[[{"p":["l2norm_fwd_kernel2"]}],[{"p":["l2norm_fwd_kernel2"]}]]}],[{"p":["fused_gdn_gating_kernel"]}]]},{"p":["aclnnchunkgateddeltarule_chunkgateddeltarule_chunkgateddeltarule","aclnnrecurrentgateddeltarule_recurrentgateddeltarule_recurrentgateddeltarule"]}]},{"p":["_layer_norm_fwd_1pass_kernel_npu"]},{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]},{"p":["addrmsnormbias"]},{"a":[[{"a":[[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]},{"p":["swiglu"]},{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]}],[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]},{"p":["aclnnsigmoid_sigmoidaicore_sigmoid"]}]]},{"p":["aclnnmul_mulaicore_mul"]}],[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]},{"p":["moegatingtopk"]},{"p":["aclnngroupedmatmulv5_groupedmatmul_groupedmatmul"]},{"p":["swiglu"]},{"p":["aclnngroupedmatmulv5_groupedmatmul_groupedmatmul"]}]]},{"p":["aclnnadd_addaicore_add","aclnnforeachaddlistv2_foreachaddlistv2_foreachaddlist"]}]},{"from":48,"to":48,"attn":"full","mlp":"moe","engram":false,"steps":[{"p":["gemmarmsnorm","addrmsnormbias"]},{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]},{"a":[[{"a":[[{"p":["gemmarmsnorm"]}],[{"p":["gemmarmsnorm"]}]]},{"p":["_triton_rope"]},{"p":["aclnnscatterpakvcache_scatterpakvcache_scatterpakvcache"]},{"p":["fusedinferattentionscore"]}],[{"p":["aclnnsigmoid_sigmoidaicore_sigmoid"]}]]},{"p":["aclnnmul_mulaicore_mul"]},{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]},{"p":["addrmsnormbias"]},{"a":[[{"a":[[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]},{"p":["swiglu"]},{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]}],[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]},{"p":["aclnnsigmoid_sigmoidaicore_sigmoid"]}]]},{"p":["aclnnmul_mulaicore_mul"]}],[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]},{"p":["moegatingtopk"]},{"p":["aclnngroupedmatmulv5_groupedmatmul_groupedmatmul"]},{"p":["swiglu"]},{"p":["aclnngroupedmatmulv5_groupedmatmul_groupedmatmul"]}]]},{"p":["aclnnadd_addaicore_add","aclnnforeachaddlistv2_foreachaddlistv2_foreachaddlist"]}]},{"from":49,"to":51,"attn":"gdn","mlp":"moe","engram":false,"steps":[{"p":["gemmarmsnorm","addrmsnormbias"]},{"a":[[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]}],[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]}]]},{"p":["aclnnchunkgateddeltarule_chunkgateddeltarule_chunkgateddeltarule","aclnnrecurrentgateddeltarule_recurrentgateddeltarule_recurrentgateddeltarule"],"i":[{"a":[[{"p":["causalconv1d"]},{"a":[[{"p":["l2norm_fwd_kernel2"]}],[{"p":["l2norm_fwd_kernel2"]}]]}],[{"p":["fused_gdn_gating_kernel"]}]]},{"p":["aclnnchunkgateddeltarule_chunkgateddeltarule_chunkgateddeltarule","aclnnrecurrentgateddeltarule_recurrentgateddeltarule_recurrentgateddeltarule"]}]},{"p":["_layer_norm_fwd_1pass_kernel_npu"]},{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]},{"p":["addrmsnormbias"]},{"a":[[{"a":[[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]},{"p":["swiglu"]},{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]}],[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]},{"p":["aclnnsigmoid_sigmoidaicore_sigmoid"]}]]},{"p":["aclnnmul_mulaicore_mul"]}],[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]},{"p":["moegatingtopk"]},{"p":["aclnngroupedmatmulv5_groupedmatmul_groupedmatmul"]},{"p":["swiglu"]},{"p":["aclnngroupedmatmulv5_groupedmatmul_groupedmatmul"]}]]},{"p":["aclnnadd_addaicore_add","aclnnforeachaddlistv2_foreachaddlistv2_foreachaddlist"]}]},{"from":52,"to":52,"attn":"full","mlp":"moe","engram":false,"steps":[{"p":["gemmarmsnorm","addrmsnormbias"]},{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]},{"a":[[{"a":[[{"p":["gemmarmsnorm"]}],[{"p":["gemmarmsnorm"]}]]},{"p":["_triton_rope"]},{"p":["aclnnscatterpakvcache_scatterpakvcache_scatterpakvcache"]},{"p":["fusedinferattentionscore"]}],[{"p":["aclnnsigmoid_sigmoidaicore_sigmoid"]}]]},{"p":["aclnnmul_mulaicore_mul"]},{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]},{"p":["addrmsnormbias"]},{"a":[[{"a":[[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]},{"p":["swiglu"]},{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]}],[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]},{"p":["aclnnsigmoid_sigmoidaicore_sigmoid"]}]]},{"p":["aclnnmul_mulaicore_mul"]}],[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]},{"p":["moegatingtopk"]},{"p":["aclnngroupedmatmulv5_groupedmatmul_groupedmatmul"]},{"p":["swiglu"]},{"p":["aclnngroupedmatmulv5_groupedmatmul_groupedmatmul"]}]]},{"p":["aclnnadd_addaicore_add","aclnnforeachaddlistv2_foreachaddlistv2_foreachaddlist"]}]},{"from":53,"to":55,"attn":"gdn","mlp":"moe","engram":false,"steps":[{"p":["gemmarmsnorm","addrmsnormbias"]},{"a":[[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]}],[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]}]]},{"p":["aclnnchunkgateddeltarule_chunkgateddeltarule_chunkgateddeltarule","aclnnrecurrentgateddeltarule_recurrentgateddeltarule_recurrentgateddeltarule"],"i":[{"a":[[{"p":["causalconv1d"]},{"a":[[{"p":["l2norm_fwd_kernel2"]}],[{"p":["l2norm_fwd_kernel2"]}]]}],[{"p":["fused_gdn_gating_kernel"]}]]},{"p":["aclnnchunkgateddeltarule_chunkgateddeltarule_chunkgateddeltarule","aclnnrecurrentgateddeltarule_recurrentgateddeltarule_recurrentgateddeltarule"]}]},{"p":["_layer_norm_fwd_1pass_kernel_npu"]},{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]},{"p":["addrmsnormbias"]},{"a":[[{"a":[[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]},{"p":["swiglu"]},{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]}],[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]},{"p":["aclnnsigmoid_sigmoidaicore_sigmoid"]}]]},{"p":["aclnnmul_mulaicore_mul"]}],[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]},{"p":["moegatingtopk"]},{"p":["aclnngroupedmatmulv5_groupedmatmul_groupedmatmul"]},{"p":["swiglu"]},{"p":["aclnngroupedmatmulv5_groupedmatmul_groupedmatmul"]}]]},{"p":["aclnnadd_addaicore_add","aclnnforeachaddlistv2_foreachaddlistv2_foreachaddlist"]}]},{"from":56,"to":56,"attn":"full","mlp":"moe","engram":false,"steps":[{"p":["gemmarmsnorm","addrmsnormbias"]},{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]},{"a":[[{"a":[[{"p":["gemmarmsnorm"]}],[{"p":["gemmarmsnorm"]}]]},{"p":["_triton_rope"]},{"p":["aclnnscatterpakvcache_scatterpakvcache_scatterpakvcache"]},{"p":["fusedinferattentionscore"]}],[{"p":["aclnnsigmoid_sigmoidaicore_sigmoid"]}]]},{"p":["aclnnmul_mulaicore_mul"]},{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]},{"p":["addrmsnormbias"]},{"a":[[{"a":[[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]},{"p":["swiglu"]},{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]}],[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]},{"p":["aclnnsigmoid_sigmoidaicore_sigmoid"]}]]},{"p":["aclnnmul_mulaicore_mul"]}],[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]},{"p":["moegatingtopk"]},{"p":["aclnngroupedmatmulv5_groupedmatmul_groupedmatmul"]},{"p":["swiglu"]},{"p":["aclnngroupedmatmulv5_groupedmatmul_groupedmatmul"]}]]},{"p":["aclnnadd_addaicore_add","aclnnforeachaddlistv2_foreachaddlistv2_foreachaddlist"]}]},{"from":57,"to":59,"attn":"gdn","mlp":"moe","engram":false,"steps":[{"p":["gemmarmsnorm","addrmsnormbias"]},{"a":[[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]}],[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]}]]},{"p":["aclnnchunkgateddeltarule_chunkgateddeltarule_chunkgateddeltarule","aclnnrecurrentgateddeltarule_recurrentgateddeltarule_recurrentgateddeltarule"],"i":[{"a":[[{"p":["causalconv1d"]},{"a":[[{"p":["l2norm_fwd_kernel2"]}],[{"p":["l2norm_fwd_kernel2"]}]]}],[{"p":["fused_gdn_gating_kernel"]}]]},{"p":["aclnnchunkgateddeltarule_chunkgateddeltarule_chunkgateddeltarule","aclnnrecurrentgateddeltarule_recurrentgateddeltarule_recurrentgateddeltarule"]}]},{"p":["_layer_norm_fwd_1pass_kernel_npu"]},{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]},{"p":["addrmsnormbias"]},{"a":[[{"a":[[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]},{"p":["swiglu"]},{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]}],[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]},{"p":["aclnnsigmoid_sigmoidaicore_sigmoid"]}]]},{"p":["aclnnmul_mulaicore_mul"]}],[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]},{"p":["moegatingtopk"]},{"p":["aclnngroupedmatmulv5_groupedmatmul_groupedmatmul"]},{"p":["swiglu"]},{"p":["aclnngroupedmatmulv5_groupedmatmul_groupedmatmul"]}]]},{"p":["aclnnadd_addaicore_add","aclnnforeachaddlistv2_foreachaddlistv2_foreachaddlist"]}]},{"from":60,"to":60,"attn":"full","mlp":"moe","engram":false,"steps":[{"p":["gemmarmsnorm","addrmsnormbias"]},{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]},{"a":[[{"a":[[{"p":["gemmarmsnorm"]}],[{"p":["gemmarmsnorm"]}]]},{"p":["_triton_rope"]},{"p":["aclnnscatterpakvcache_scatterpakvcache_scatterpakvcache"]},{"p":["fusedinferattentionscore"]}],[{"p":["aclnnsigmoid_sigmoidaicore_sigmoid"]}]]},{"p":["aclnnmul_mulaicore_mul"]},{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]},{"p":["addrmsnormbias"]},{"a":[[{"a":[[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]},{"p":["swiglu"]},{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]}],[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]},{"p":["aclnnsigmoid_sigmoidaicore_sigmoid"]}]]},{"p":["aclnnmul_mulaicore_mul"]}],[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]},{"p":["moegatingtopk"]},{"p":["aclnngroupedmatmulv5_groupedmatmul_groupedmatmul"]},{"p":["swiglu"]},{"p":["aclnngroupedmatmulv5_groupedmatmul_groupedmatmul"]}]]},{"p":["aclnnadd_addaicore_add","aclnnforeachaddlistv2_foreachaddlistv2_foreachaddlist"]}]},{"from":61,"to":63,"attn":"gdn","mlp":"moe","engram":false,"steps":[{"p":["gemmarmsnorm","addrmsnormbias"]},{"a":[[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]}],[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]}]]},{"p":["aclnnchunkgateddeltarule_chunkgateddeltarule_chunkgateddeltarule","aclnnrecurrentgateddeltarule_recurrentgateddeltarule_recurrentgateddeltarule"],"i":[{"a":[[{"p":["causalconv1d"]},{"a":[[{"p":["l2norm_fwd_kernel2"]}],[{"p":["l2norm_fwd_kernel2"]}]]}],[{"p":["fused_gdn_gating_kernel"]}]]},{"p":["aclnnchunkgateddeltarule_chunkgateddeltarule_chunkgateddeltarule","aclnnrecurrentgateddeltarule_recurrentgateddeltarule_recurrentgateddeltarule"]}]},{"p":["_layer_norm_fwd_1pass_kernel_npu"]},{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]},{"p":["addrmsnormbias"]},{"a":[[{"a":[[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]},{"p":["swiglu"]},{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]}],[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]},{"p":["aclnnsigmoid_sigmoidaicore_sigmoid"]}]]},{"p":["aclnnmul_mulaicore_mul"]}],[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]},{"p":["moegatingtopk"]},{"p":["aclnngroupedmatmulv5_groupedmatmul_groupedmatmul"]},{"p":["swiglu"]},{"p":["aclnngroupedmatmulv5_groupedmatmul_groupedmatmul"]}]]},{"p":["aclnnadd_addaicore_add","aclnnforeachaddlistv2_foreachaddlistv2_foreachaddlist"]}]},{"from":64,"to":64,"attn":"full","mlp":"moe","engram":false,"steps":[{"p":["gemmarmsnorm","addrmsnormbias"]},{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]},{"a":[[{"a":[[{"p":["gemmarmsnorm"]}],[{"p":["gemmarmsnorm"]}]]},{"p":["_triton_rope"]},{"p":["aclnnscatterpakvcache_scatterpakvcache_scatterpakvcache"]},{"p":["fusedinferattentionscore"]}],[{"p":["aclnnsigmoid_sigmoidaicore_sigmoid"]}]]},{"p":["aclnnmul_mulaicore_mul"]},{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]},{"p":["addrmsnormbias"]},{"a":[[{"a":[[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]},{"p":["swiglu"]},{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]}],[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]},{"p":["aclnnsigmoid_sigmoidaicore_sigmoid"]}]]},{"p":["aclnnmul_mulaicore_mul"]}],[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]},{"p":["moegatingtopk"]},{"p":["aclnngroupedmatmulv5_groupedmatmul_groupedmatmul"]},{"p":["swiglu"]},{"p":["aclnngroupedmatmulv5_groupedmatmul_groupedmatmul"]}]]},{"p":["aclnnadd_addaicore_add","aclnnforeachaddlistv2_foreachaddlistv2_foreachaddlist"]}]},{"from":65,"to":67,"attn":"gdn","mlp":"moe","engram":false,"steps":[{"p":["gemmarmsnorm","addrmsnormbias"]},{"a":[[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]}],[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]}]]},{"p":["aclnnchunkgateddeltarule_chunkgateddeltarule_chunkgateddeltarule","aclnnrecurrentgateddeltarule_recurrentgateddeltarule_recurrentgateddeltarule"],"i":[{"a":[[{"p":["causalconv1d"]},{"a":[[{"p":["l2norm_fwd_kernel2"]}],[{"p":["l2norm_fwd_kernel2"]}]]}],[{"p":["fused_gdn_gating_kernel"]}]]},{"p":["aclnnchunkgateddeltarule_chunkgateddeltarule_chunkgateddeltarule","aclnnrecurrentgateddeltarule_recurrentgateddeltarule_recurrentgateddeltarule"]}]},{"p":["_layer_norm_fwd_1pass_kernel_npu"]},{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]},{"p":["addrmsnormbias"]},{"a":[[{"a":[[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]},{"p":["swiglu"]},{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]}],[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]},{"p":["aclnnsigmoid_sigmoidaicore_sigmoid"]}]]},{"p":["aclnnmul_mulaicore_mul"]}],[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]},{"p":["moegatingtopk"]},{"p":["aclnngroupedmatmulv5_groupedmatmul_groupedmatmul"]},{"p":["swiglu"]},{"p":["aclnngroupedmatmulv5_groupedmatmul_groupedmatmul"]}]]},{"p":["aclnnadd_addaicore_add","aclnnforeachaddlistv2_foreachaddlistv2_foreachaddlist"]}]},{"from":68,"to":68,"attn":"full","mlp":"moe","engram":false,"steps":[{"p":["gemmarmsnorm","addrmsnormbias"]},{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]},{"a":[[{"a":[[{"p":["gemmarmsnorm"]}],[{"p":["gemmarmsnorm"]}]]},{"p":["_triton_rope"]},{"p":["aclnnscatterpakvcache_scatterpakvcache_scatterpakvcache"]},{"p":["fusedinferattentionscore"]}],[{"p":["aclnnsigmoid_sigmoidaicore_sigmoid"]}]]},{"p":["aclnnmul_mulaicore_mul"]},{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]},{"p":["addrmsnormbias"]},{"a":[[{"a":[[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]},{"p":["swiglu"]},{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]}],[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]},{"p":["aclnnsigmoid_sigmoidaicore_sigmoid"]}]]},{"p":["aclnnmul_mulaicore_mul"]}],[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]},{"p":["moegatingtopk"]},{"p":["aclnngroupedmatmulv5_groupedmatmul_groupedmatmul"]},{"p":["swiglu"]},{"p":["aclnngroupedmatmulv5_groupedmatmul_groupedmatmul"]}]]},{"p":["aclnnadd_addaicore_add","aclnnforeachaddlistv2_foreachaddlistv2_foreachaddlist"]}]},{"from":69,"to":71,"attn":"gdn","mlp":"moe","engram":false,"steps":[{"p":["gemmarmsnorm","addrmsnormbias"]},{"a":[[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]}],[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]}]]},{"p":["aclnnchunkgateddeltarule_chunkgateddeltarule_chunkgateddeltarule","aclnnrecurrentgateddeltarule_recurrentgateddeltarule_recurrentgateddeltarule"],"i":[{"a":[[{"p":["causalconv1d"]},{"a":[[{"p":["l2norm_fwd_kernel2"]}],[{"p":["l2norm_fwd_kernel2"]}]]}],[{"p":["fused_gdn_gating_kernel"]}]]},{"p":["aclnnchunkgateddeltarule_chunkgateddeltarule_chunkgateddeltarule","aclnnrecurrentgateddeltarule_recurrentgateddeltarule_recurrentgateddeltarule"]}]},{"p":["_layer_norm_fwd_1pass_kernel_npu"]},{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]},{"p":["addrmsnormbias"]},{"a":[[{"a":[[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]},{"p":["swiglu"]},{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]}],[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]},{"p":["aclnnsigmoid_sigmoidaicore_sigmoid"]}]]},{"p":["aclnnmul_mulaicore_mul"]}],[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]},{"p":["moegatingtopk"]},{"p":["aclnngroupedmatmulv5_groupedmatmul_groupedmatmul"]},{"p":["swiglu"]},{"p":["aclnngroupedmatmulv5_groupedmatmul_groupedmatmul"]}]]},{"p":["aclnnadd_addaicore_add","aclnnforeachaddlistv2_foreachaddlistv2_foreachaddlist"]}]},{"from":72,"to":72,"attn":"full","mlp":"moe","engram":false,"steps":[{"p":["gemmarmsnorm","addrmsnormbias"]},{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]},{"a":[[{"a":[[{"p":["gemmarmsnorm"]}],[{"p":["gemmarmsnorm"]}]]},{"p":["_triton_rope"]},{"p":["aclnnscatterpakvcache_scatterpakvcache_scatterpakvcache"]},{"p":["fusedinferattentionscore"]}],[{"p":["aclnnsigmoid_sigmoidaicore_sigmoid"]}]]},{"p":["aclnnmul_mulaicore_mul"]},{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]},{"p":["addrmsnormbias"]},{"a":[[{"a":[[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]},{"p":["swiglu"]},{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]}],[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]},{"p":["aclnnsigmoid_sigmoidaicore_sigmoid"]}]]},{"p":["aclnnmul_mulaicore_mul"]}],[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]},{"p":["moegatingtopk"]},{"p":["aclnngroupedmatmulv5_groupedmatmul_groupedmatmul"]},{"p":["swiglu"]},{"p":["aclnngroupedmatmulv5_groupedmatmul_groupedmatmul"]}]]},{"p":["aclnnadd_addaicore_add","aclnnforeachaddlistv2_foreachaddlistv2_foreachaddlist"]}]},{"from":73,"to":75,"attn":"gdn","mlp":"moe","engram":false,"steps":[{"p":["gemmarmsnorm","addrmsnormbias"]},{"a":[[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]}],[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]}]]},{"p":["aclnnchunkgateddeltarule_chunkgateddeltarule_chunkgateddeltarule","aclnnrecurrentgateddeltarule_recurrentgateddeltarule_recurrentgateddeltarule"],"i":[{"a":[[{"p":["causalconv1d"]},{"a":[[{"p":["l2norm_fwd_kernel2"]}],[{"p":["l2norm_fwd_kernel2"]}]]}],[{"p":["fused_gdn_gating_kernel"]}]]},{"p":["aclnnchunkgateddeltarule_chunkgateddeltarule_chunkgateddeltarule","aclnnrecurrentgateddeltarule_recurrentgateddeltarule_recurrentgateddeltarule"]}]},{"p":["_layer_norm_fwd_1pass_kernel_npu"]},{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]},{"p":["addrmsnormbias"]},{"a":[[{"a":[[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]},{"p":["swiglu"]},{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]}],[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]},{"p":["aclnnsigmoid_sigmoidaicore_sigmoid"]}]]},{"p":["aclnnmul_mulaicore_mul"]}],[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]},{"p":["moegatingtopk"]},{"p":["aclnngroupedmatmulv5_groupedmatmul_groupedmatmul"]},{"p":["swiglu"]},{"p":["aclnngroupedmatmulv5_groupedmatmul_groupedmatmul"]}]]},{"p":["aclnnadd_addaicore_add","aclnnforeachaddlistv2_foreachaddlistv2_foreachaddlist"]}]},{"from":76,"to":76,"attn":"full","mlp":"moe","engram":false,"steps":[{"p":["gemmarmsnorm","addrmsnormbias"]},{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]},{"a":[[{"a":[[{"p":["gemmarmsnorm"]}],[{"p":["gemmarmsnorm"]}]]},{"p":["_triton_rope"]},{"p":["aclnnscatterpakvcache_scatterpakvcache_scatterpakvcache"]},{"p":["fusedinferattentionscore"]}],[{"p":["aclnnsigmoid_sigmoidaicore_sigmoid"]}]]},{"p":["aclnnmul_mulaicore_mul"]},{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]},{"p":["addrmsnormbias"]},{"a":[[{"a":[[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]},{"p":["swiglu"]},{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]}],[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]},{"p":["aclnnsigmoid_sigmoidaicore_sigmoid"]}]]},{"p":["aclnnmul_mulaicore_mul"]}],[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]},{"p":["moegatingtopk"]},{"p":["aclnngroupedmatmulv5_groupedmatmul_groupedmatmul"]},{"p":["swiglu"]},{"p":["aclnngroupedmatmulv5_groupedmatmul_groupedmatmul"]}]]},{"p":["aclnnadd_addaicore_add","aclnnforeachaddlistv2_foreachaddlistv2_foreachaddlist"]}]},{"from":77,"to":79,"attn":"gdn","mlp":"moe","engram":false,"steps":[{"p":["gemmarmsnorm","addrmsnormbias"]},{"a":[[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]}],[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]}]]},{"p":["aclnnchunkgateddeltarule_chunkgateddeltarule_chunkgateddeltarule","aclnnrecurrentgateddeltarule_recurrentgateddeltarule_recurrentgateddeltarule"],"i":[{"a":[[{"p":["causalconv1d"]},{"a":[[{"p":["l2norm_fwd_kernel2"]}],[{"p":["l2norm_fwd_kernel2"]}]]}],[{"p":["fused_gdn_gating_kernel"]}]]},{"p":["aclnnchunkgateddeltarule_chunkgateddeltarule_chunkgateddeltarule","aclnnrecurrentgateddeltarule_recurrentgateddeltarule_recurrentgateddeltarule"]}]},{"p":["_layer_norm_fwd_1pass_kernel_npu"]},{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]},{"p":["addrmsnormbias"]},{"a":[[{"a":[[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]},{"p":["swiglu"]},{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]}],[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]},{"p":["aclnnsigmoid_sigmoidaicore_sigmoid"]}]]},{"p":["aclnnmul_mulaicore_mul"]}],[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]},{"p":["moegatingtopk"]},{"p":["aclnngroupedmatmulv5_groupedmatmul_groupedmatmul"]},{"p":["swiglu"]},{"p":["aclnngroupedmatmulv5_groupedmatmul_groupedmatmul"]}]]},{"p":["aclnnadd_addaicore_add","aclnnforeachaddlistv2_foreachaddlistv2_foreachaddlist"]}]},{"from":80,"to":80,"attn":"full","mlp":"moe","engram":false,"steps":[{"p":["gemmarmsnorm","addrmsnormbias"]},{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]},{"a":[[{"a":[[{"p":["gemmarmsnorm"]}],[{"p":["gemmarmsnorm"]}]]},{"p":["_triton_rope"]},{"p":["aclnnscatterpakvcache_scatterpakvcache_scatterpakvcache"]},{"p":["fusedinferattentionscore"]}],[{"p":["aclnnsigmoid_sigmoidaicore_sigmoid"]}]]},{"p":["aclnnmul_mulaicore_mul"]},{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]},{"p":["addrmsnormbias"]},{"a":[[{"a":[[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]},{"p":["swiglu"]},{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]}],[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]},{"p":["aclnnsigmoid_sigmoidaicore_sigmoid"]}]]},{"p":["aclnnmul_mulaicore_mul"]}],[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]},{"p":["moegatingtopk"]},{"p":["aclnngroupedmatmulv5_groupedmatmul_groupedmatmul"]},{"p":["swiglu"]},{"p":["aclnngroupedmatmulv5_groupedmatmul_groupedmatmul"]}]]},{"p":["aclnnadd_addaicore_add","aclnnforeachaddlistv2_foreachaddlistv2_foreachaddlist"]}]},{"from":81,"to":83,"attn":"gdn","mlp":"moe","engram":false,"steps":[{"p":["gemmarmsnorm","addrmsnormbias"]},{"a":[[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]}],[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]}]]},{"p":["aclnnchunkgateddeltarule_chunkgateddeltarule_chunkgateddeltarule","aclnnrecurrentgateddeltarule_recurrentgateddeltarule_recurrentgateddeltarule"],"i":[{"a":[[{"p":["causalconv1d"]},{"a":[[{"p":["l2norm_fwd_kernel2"]}],[{"p":["l2norm_fwd_kernel2"]}]]}],[{"p":["fused_gdn_gating_kernel"]}]]},{"p":["aclnnchunkgateddeltarule_chunkgateddeltarule_chunkgateddeltarule","aclnnrecurrentgateddeltarule_recurrentgateddeltarule_recurrentgateddeltarule"]}]},{"p":["_layer_norm_fwd_1pass_kernel_npu"]},{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]},{"p":["addrmsnormbias"]},{"a":[[{"a":[[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]},{"p":["swiglu"]},{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]}],[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]},{"p":["aclnnsigmoid_sigmoidaicore_sigmoid"]}]]},{"p":["aclnnmul_mulaicore_mul"]}],[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]},{"p":["moegatingtopk"]},{"p":["aclnngroupedmatmulv5_groupedmatmul_groupedmatmul"]},{"p":["swiglu"]},{"p":["aclnngroupedmatmulv5_groupedmatmul_groupedmatmul"]}]]},{"p":["aclnnadd_addaicore_add","aclnnforeachaddlistv2_foreachaddlistv2_foreachaddlist"]}]},{"from":84,"to":84,"attn":"full","mlp":"moe","engram":false,"steps":[{"p":["gemmarmsnorm","addrmsnormbias"]},{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]},{"a":[[{"a":[[{"p":["gemmarmsnorm"]}],[{"p":["gemmarmsnorm"]}]]},{"p":["_triton_rope"]},{"p":["aclnnscatterpakvcache_scatterpakvcache_scatterpakvcache"]},{"p":["fusedinferattentionscore"]}],[{"p":["aclnnsigmoid_sigmoidaicore_sigmoid"]}]]},{"p":["aclnnmul_mulaicore_mul"]},{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]},{"p":["addrmsnormbias"]},{"a":[[{"a":[[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]},{"p":["swiglu"]},{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]}],[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]},{"p":["aclnnsigmoid_sigmoidaicore_sigmoid"]}]]},{"p":["aclnnmul_mulaicore_mul"]}],[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]},{"p":["moegatingtopk"]},{"p":["aclnngroupedmatmulv5_groupedmatmul_groupedmatmul"]},{"p":["swiglu"]},{"p":["aclnngroupedmatmulv5_groupedmatmul_groupedmatmul"]}]]},{"p":["aclnnadd_addaicore_add","aclnnforeachaddlistv2_foreachaddlistv2_foreachaddlist"]}]},{"from":85,"to":87,"attn":"gdn","mlp":"moe","engram":false,"steps":[{"p":["gemmarmsnorm","addrmsnormbias"]},{"a":[[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]}],[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]}]]},{"p":["aclnnchunkgateddeltarule_chunkgateddeltarule_chunkgateddeltarule","aclnnrecurrentgateddeltarule_recurrentgateddeltarule_recurrentgateddeltarule"],"i":[{"a":[[{"p":["causalconv1d"]},{"a":[[{"p":["l2norm_fwd_kernel2"]}],[{"p":["l2norm_fwd_kernel2"]}]]}],[{"p":["fused_gdn_gating_kernel"]}]]},{"p":["aclnnchunkgateddeltarule_chunkgateddeltarule_chunkgateddeltarule","aclnnrecurrentgateddeltarule_recurrentgateddeltarule_recurrentgateddeltarule"]}]},{"p":["_layer_norm_fwd_1pass_kernel_npu"]},{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]},{"p":["addrmsnormbias"]},{"a":[[{"a":[[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]},{"p":["swiglu"]},{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]}],[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]},{"p":["aclnnsigmoid_sigmoidaicore_sigmoid"]}]]},{"p":["aclnnmul_mulaicore_mul"]}],[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]},{"p":["moegatingtopk"]},{"p":["aclnngroupedmatmulv5_groupedmatmul_groupedmatmul"]},{"p":["swiglu"]},{"p":["aclnngroupedmatmulv5_groupedmatmul_groupedmatmul"]}]]},{"p":["aclnnadd_addaicore_add","aclnnforeachaddlistv2_foreachaddlistv2_foreachaddlist"]}]},{"from":88,"to":88,"attn":"full","mlp":"moe","engram":false,"steps":[{"p":["gemmarmsnorm","addrmsnormbias"]},{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]},{"a":[[{"a":[[{"p":["gemmarmsnorm"]}],[{"p":["gemmarmsnorm"]}]]},{"p":["_triton_rope"]},{"p":["aclnnscatterpakvcache_scatterpakvcache_scatterpakvcache"]},{"p":["fusedinferattentionscore"]}],[{"p":["aclnnsigmoid_sigmoidaicore_sigmoid"]}]]},{"p":["aclnnmul_mulaicore_mul"]},{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]},{"p":["addrmsnormbias"]},{"a":[[{"a":[[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]},{"p":["swiglu"]},{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]}],[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]},{"p":["aclnnsigmoid_sigmoidaicore_sigmoid"]}]]},{"p":["aclnnmul_mulaicore_mul"]}],[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]},{"p":["moegatingtopk"]},{"p":["aclnngroupedmatmulv5_groupedmatmul_groupedmatmul"]},{"p":["swiglu"]},{"p":["aclnngroupedmatmulv5_groupedmatmul_groupedmatmul"]}]]},{"p":["aclnnadd_addaicore_add","aclnnforeachaddlistv2_foreachaddlistv2_foreachaddlist"]}]},{"from":89,"to":91,"attn":"gdn","mlp":"moe","engram":false,"steps":[{"p":["gemmarmsnorm","addrmsnormbias"]},{"a":[[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]}],[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]}]]},{"p":["aclnnchunkgateddeltarule_chunkgateddeltarule_chunkgateddeltarule","aclnnrecurrentgateddeltarule_recurrentgateddeltarule_recurrentgateddeltarule"],"i":[{"a":[[{"p":["causalconv1d"]},{"a":[[{"p":["l2norm_fwd_kernel2"]}],[{"p":["l2norm_fwd_kernel2"]}]]}],[{"p":["fused_gdn_gating_kernel"]}]]},{"p":["aclnnchunkgateddeltarule_chunkgateddeltarule_chunkgateddeltarule","aclnnrecurrentgateddeltarule_recurrentgateddeltarule_recurrentgateddeltarule"]}]},{"p":["_layer_norm_fwd_1pass_kernel_npu"]},{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]},{"p":["addrmsnormbias"]},{"a":[[{"a":[[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]},{"p":["swiglu"]},{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]}],[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]},{"p":["aclnnsigmoid_sigmoidaicore_sigmoid"]}]]},{"p":["aclnnmul_mulaicore_mul"]}],[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]},{"p":["moegatingtopk"]},{"p":["aclnngroupedmatmulv5_groupedmatmul_groupedmatmul"]},{"p":["swiglu"]},{"p":["aclnngroupedmatmulv5_groupedmatmul_groupedmatmul"]}]]},{"p":["aclnnadd_addaicore_add","aclnnforeachaddlistv2_foreachaddlistv2_foreachaddlist"]}]},{"from":92,"to":92,"attn":"full","mlp":"moe","engram":false,"steps":[{"p":["gemmarmsnorm","addrmsnormbias"]},{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]},{"a":[[{"a":[[{"p":["gemmarmsnorm"]}],[{"p":["gemmarmsnorm"]}]]},{"p":["_triton_rope"]},{"p":["aclnnscatterpakvcache_scatterpakvcache_scatterpakvcache"]},{"p":["fusedinferattentionscore"]}],[{"p":["aclnnsigmoid_sigmoidaicore_sigmoid"]}]]},{"p":["aclnnmul_mulaicore_mul"]},{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]},{"p":["addrmsnormbias"]},{"a":[[{"a":[[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]},{"p":["swiglu"]},{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]}],[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]},{"p":["aclnnsigmoid_sigmoidaicore_sigmoid"]}]]},{"p":["aclnnmul_mulaicore_mul"]}],[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnmatmul_matmulv3common_matmulv3"]},{"p":["moegatingtopk"]},{"p":["aclnngroupedmatmulv5_groupedmatmul_groupedmatmul"]},{"p":["swiglu"]},{"p":["aclnngroupedmatmulv5_groupedmatmul_groupedmatmul"]}]]},{"p":["aclnnadd_addaicore_add","aclnnforeachaddlistv2_foreachaddlistv2_foreachaddlist"]}]}]},{"id":"qwen3_x_27B","modelId":"Qwen3.6-27B","chain":"qwen","layers":64,"segments":[{"from":1,"to":3,"attn":"gdn","mlp":"mlp","engram":false,"steps":[{"p":["aclnnaddrmsnormdynamicquantv2_addrmsnormdynamicquantaicore_addrmsnormdynamicquant","aclnnaddrmsnorm_addrmsnorm_addrmsnorm","rmsnorm"]},{"a":[[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3"]}],[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3"]}]]},{"p":["aclnnrecurrentgateddeltarule_recurrentgateddeltarule_recurrentgateddeltarule","aclnnchunkgateddeltarulefwd_chunkgateddeltarulefwdprepare_chunkgateddeltarulefwdprepare","aclnnchunkgateddeltarulefwd_chunkfwdh_chunkfwdh","aclnnchunkgateddeltarulefwd_chunkfwdo_chunkfwdo"],"i":[{"a":[[{"p":["causalconv1d"]},{"a":[[{"p":["l2norm_fwd_kernel2"]}],[{"p":["l2norm_fwd_kernel2"]}]]}],[{"p":["fused_gdn_gating_kernel"]}]]},{"p":["aclnnrecurrentgateddeltarule_recurrentgateddeltarule_recurrentgateddeltarule","aclnnchunkgateddeltarulefwd_chunkgateddeltarulefwdprepare_chunkgateddeltarulefwdprepare","aclnnchunkgateddeltarulefwd_chunkfwdh_chunkfwdh","aclnnchunkgateddeltarulefwd_chunkfwdo_chunkfwdo"]}]},{"p":["_layer_norm_fwd_1pass_kernel_npu"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["aclnnaddrmsnormdynamicquantv2_addrmsnormdynamicquantaicore_addrmsnormdynamicquant","aclnnaddrmsnorm_addrmsnorm_addrmsnorm","rmsnorm"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["swiglu"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3"]}]},{"from":4,"to":4,"attn":"full","mlp":"mlp","engram":false,"steps":[{"p":["aclnnaddrmsnormdynamicquantv2_addrmsnormdynamicquantaicore_addrmsnormdynamicquant","aclnnaddrmsnorm_addrmsnorm_addrmsnorm","rmsnorm"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["split_qkv_rmsnorm_mrope_kernel"]},{"a":[[{"p":["aclnnscatterpakvcache_scatterpakvcache_scatterpakvcache","_scatter_k_scale_kernel"]},{"p":["quantflashattn","quantflashattnmetadata"]}],[{"p":["aclnnsigmoid_sigmoidaicore_sigmoid"]}]]},{"p":["aclnnmul_mulaicore_mul"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["aclnnaddrmsnormdynamicquantv2_addrmsnormdynamicquantaicore_addrmsnormdynamicquant","aclnnaddrmsnorm_addrmsnorm_addrmsnorm","rmsnorm"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["swiglu"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3"]}]},{"from":5,"to":7,"attn":"gdn","mlp":"mlp","engram":false,"steps":[{"p":["aclnnaddrmsnormdynamicquantv2_addrmsnormdynamicquantaicore_addrmsnormdynamicquant","aclnnaddrmsnorm_addrmsnorm_addrmsnorm","rmsnorm"]},{"a":[[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3"]}],[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3"]}]]},{"p":["aclnnrecurrentgateddeltarule_recurrentgateddeltarule_recurrentgateddeltarule","aclnnchunkgateddeltarulefwd_chunkgateddeltarulefwdprepare_chunkgateddeltarulefwdprepare","aclnnchunkgateddeltarulefwd_chunkfwdh_chunkfwdh","aclnnchunkgateddeltarulefwd_chunkfwdo_chunkfwdo"],"i":[{"a":[[{"p":["causalconv1d"]},{"a":[[{"p":["l2norm_fwd_kernel2"]}],[{"p":["l2norm_fwd_kernel2"]}]]}],[{"p":["fused_gdn_gating_kernel"]}]]},{"p":["aclnnrecurrentgateddeltarule_recurrentgateddeltarule_recurrentgateddeltarule","aclnnchunkgateddeltarulefwd_chunkgateddeltarulefwdprepare_chunkgateddeltarulefwdprepare","aclnnchunkgateddeltarulefwd_chunkfwdh_chunkfwdh","aclnnchunkgateddeltarulefwd_chunkfwdo_chunkfwdo"]}]},{"p":["_layer_norm_fwd_1pass_kernel_npu"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["aclnnaddrmsnormdynamicquantv2_addrmsnormdynamicquantaicore_addrmsnormdynamicquant","aclnnaddrmsnorm_addrmsnorm_addrmsnorm","rmsnorm"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["swiglu"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3"]}]},{"from":8,"to":8,"attn":"full","mlp":"mlp","engram":false,"steps":[{"p":["aclnnaddrmsnormdynamicquantv2_addrmsnormdynamicquantaicore_addrmsnormdynamicquant","aclnnaddrmsnorm_addrmsnorm_addrmsnorm","rmsnorm"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["split_qkv_rmsnorm_mrope_kernel"]},{"a":[[{"p":["aclnnscatterpakvcache_scatterpakvcache_scatterpakvcache","_scatter_k_scale_kernel"]},{"p":["quantflashattn","quantflashattnmetadata"]}],[{"p":["aclnnsigmoid_sigmoidaicore_sigmoid"]}]]},{"p":["aclnnmul_mulaicore_mul"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["aclnnaddrmsnormdynamicquantv2_addrmsnormdynamicquantaicore_addrmsnormdynamicquant","aclnnaddrmsnorm_addrmsnorm_addrmsnorm","rmsnorm"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["swiglu"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3"]}]},{"from":9,"to":11,"attn":"gdn","mlp":"mlp","engram":false,"steps":[{"p":["aclnnaddrmsnormdynamicquantv2_addrmsnormdynamicquantaicore_addrmsnormdynamicquant","aclnnaddrmsnorm_addrmsnorm_addrmsnorm","rmsnorm"]},{"a":[[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3"]}],[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3"]}]]},{"p":["aclnnrecurrentgateddeltarule_recurrentgateddeltarule_recurrentgateddeltarule","aclnnchunkgateddeltarulefwd_chunkgateddeltarulefwdprepare_chunkgateddeltarulefwdprepare","aclnnchunkgateddeltarulefwd_chunkfwdh_chunkfwdh","aclnnchunkgateddeltarulefwd_chunkfwdo_chunkfwdo"],"i":[{"a":[[{"p":["causalconv1d"]},{"a":[[{"p":["l2norm_fwd_kernel2"]}],[{"p":["l2norm_fwd_kernel2"]}]]}],[{"p":["fused_gdn_gating_kernel"]}]]},{"p":["aclnnrecurrentgateddeltarule_recurrentgateddeltarule_recurrentgateddeltarule","aclnnchunkgateddeltarulefwd_chunkgateddeltarulefwdprepare_chunkgateddeltarulefwdprepare","aclnnchunkgateddeltarulefwd_chunkfwdh_chunkfwdh","aclnnchunkgateddeltarulefwd_chunkfwdo_chunkfwdo"]}]},{"p":["_layer_norm_fwd_1pass_kernel_npu"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["aclnnaddrmsnormdynamicquantv2_addrmsnormdynamicquantaicore_addrmsnormdynamicquant","aclnnaddrmsnorm_addrmsnorm_addrmsnorm","rmsnorm"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["swiglu"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3"]}]},{"from":12,"to":12,"attn":"full","mlp":"mlp","engram":false,"steps":[{"p":["aclnnaddrmsnormdynamicquantv2_addrmsnormdynamicquantaicore_addrmsnormdynamicquant","aclnnaddrmsnorm_addrmsnorm_addrmsnorm","rmsnorm"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["split_qkv_rmsnorm_mrope_kernel"]},{"a":[[{"p":["aclnnscatterpakvcache_scatterpakvcache_scatterpakvcache","_scatter_k_scale_kernel"]},{"p":["quantflashattn","quantflashattnmetadata"]}],[{"p":["aclnnsigmoid_sigmoidaicore_sigmoid"]}]]},{"p":["aclnnmul_mulaicore_mul"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["aclnnaddrmsnormdynamicquantv2_addrmsnormdynamicquantaicore_addrmsnormdynamicquant","aclnnaddrmsnorm_addrmsnorm_addrmsnorm","rmsnorm"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["swiglu"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3"]}]},{"from":13,"to":15,"attn":"gdn","mlp":"mlp","engram":false,"steps":[{"p":["aclnnaddrmsnormdynamicquantv2_addrmsnormdynamicquantaicore_addrmsnormdynamicquant","aclnnaddrmsnorm_addrmsnorm_addrmsnorm","rmsnorm"]},{"a":[[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3"]}],[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3"]}]]},{"p":["aclnnrecurrentgateddeltarule_recurrentgateddeltarule_recurrentgateddeltarule","aclnnchunkgateddeltarulefwd_chunkgateddeltarulefwdprepare_chunkgateddeltarulefwdprepare","aclnnchunkgateddeltarulefwd_chunkfwdh_chunkfwdh","aclnnchunkgateddeltarulefwd_chunkfwdo_chunkfwdo"],"i":[{"a":[[{"p":["causalconv1d"]},{"a":[[{"p":["l2norm_fwd_kernel2"]}],[{"p":["l2norm_fwd_kernel2"]}]]}],[{"p":["fused_gdn_gating_kernel"]}]]},{"p":["aclnnrecurrentgateddeltarule_recurrentgateddeltarule_recurrentgateddeltarule","aclnnchunkgateddeltarulefwd_chunkgateddeltarulefwdprepare_chunkgateddeltarulefwdprepare","aclnnchunkgateddeltarulefwd_chunkfwdh_chunkfwdh","aclnnchunkgateddeltarulefwd_chunkfwdo_chunkfwdo"]}]},{"p":["_layer_norm_fwd_1pass_kernel_npu"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["aclnnaddrmsnormdynamicquantv2_addrmsnormdynamicquantaicore_addrmsnormdynamicquant","aclnnaddrmsnorm_addrmsnorm_addrmsnorm","rmsnorm"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["swiglu"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3"]}]},{"from":16,"to":16,"attn":"full","mlp":"mlp","engram":false,"steps":[{"p":["aclnnaddrmsnormdynamicquantv2_addrmsnormdynamicquantaicore_addrmsnormdynamicquant","aclnnaddrmsnorm_addrmsnorm_addrmsnorm","rmsnorm"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["split_qkv_rmsnorm_mrope_kernel"]},{"a":[[{"p":["aclnnscatterpakvcache_scatterpakvcache_scatterpakvcache","_scatter_k_scale_kernel"]},{"p":["quantflashattn","quantflashattnmetadata"]}],[{"p":["aclnnsigmoid_sigmoidaicore_sigmoid"]}]]},{"p":["aclnnmul_mulaicore_mul"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["aclnnaddrmsnormdynamicquantv2_addrmsnormdynamicquantaicore_addrmsnormdynamicquant","aclnnaddrmsnorm_addrmsnorm_addrmsnorm","rmsnorm"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["swiglu"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3"]}]},{"from":17,"to":19,"attn":"gdn","mlp":"mlp","engram":false,"steps":[{"p":["aclnnaddrmsnormdynamicquantv2_addrmsnormdynamicquantaicore_addrmsnormdynamicquant","aclnnaddrmsnorm_addrmsnorm_addrmsnorm","rmsnorm"]},{"a":[[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3"]}],[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3"]}]]},{"p":["aclnnrecurrentgateddeltarule_recurrentgateddeltarule_recurrentgateddeltarule","aclnnchunkgateddeltarulefwd_chunkgateddeltarulefwdprepare_chunkgateddeltarulefwdprepare","aclnnchunkgateddeltarulefwd_chunkfwdh_chunkfwdh","aclnnchunkgateddeltarulefwd_chunkfwdo_chunkfwdo"],"i":[{"a":[[{"p":["causalconv1d"]},{"a":[[{"p":["l2norm_fwd_kernel2"]}],[{"p":["l2norm_fwd_kernel2"]}]]}],[{"p":["fused_gdn_gating_kernel"]}]]},{"p":["aclnnrecurrentgateddeltarule_recurrentgateddeltarule_recurrentgateddeltarule","aclnnchunkgateddeltarulefwd_chunkgateddeltarulefwdprepare_chunkgateddeltarulefwdprepare","aclnnchunkgateddeltarulefwd_chunkfwdh_chunkfwdh","aclnnchunkgateddeltarulefwd_chunkfwdo_chunkfwdo"]}]},{"p":["_layer_norm_fwd_1pass_kernel_npu"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["aclnnaddrmsnormdynamicquantv2_addrmsnormdynamicquantaicore_addrmsnormdynamicquant","aclnnaddrmsnorm_addrmsnorm_addrmsnorm","rmsnorm"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["swiglu"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3"]}]},{"from":20,"to":20,"attn":"full","mlp":"mlp","engram":false,"steps":[{"p":["aclnnaddrmsnormdynamicquantv2_addrmsnormdynamicquantaicore_addrmsnormdynamicquant","aclnnaddrmsnorm_addrmsnorm_addrmsnorm","rmsnorm"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["split_qkv_rmsnorm_mrope_kernel"]},{"a":[[{"p":["aclnnscatterpakvcache_scatterpakvcache_scatterpakvcache","_scatter_k_scale_kernel"]},{"p":["quantflashattn","quantflashattnmetadata"]}],[{"p":["aclnnsigmoid_sigmoidaicore_sigmoid"]}]]},{"p":["aclnnmul_mulaicore_mul"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["aclnnaddrmsnormdynamicquantv2_addrmsnormdynamicquantaicore_addrmsnormdynamicquant","aclnnaddrmsnorm_addrmsnorm_addrmsnorm","rmsnorm"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["swiglu"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3"]}]},{"from":21,"to":23,"attn":"gdn","mlp":"mlp","engram":false,"steps":[{"p":["aclnnaddrmsnormdynamicquantv2_addrmsnormdynamicquantaicore_addrmsnormdynamicquant","aclnnaddrmsnorm_addrmsnorm_addrmsnorm","rmsnorm"]},{"a":[[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3"]}],[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3"]}]]},{"p":["aclnnrecurrentgateddeltarule_recurrentgateddeltarule_recurrentgateddeltarule","aclnnchunkgateddeltarulefwd_chunkgateddeltarulefwdprepare_chunkgateddeltarulefwdprepare","aclnnchunkgateddeltarulefwd_chunkfwdh_chunkfwdh","aclnnchunkgateddeltarulefwd_chunkfwdo_chunkfwdo"],"i":[{"a":[[{"p":["causalconv1d"]},{"a":[[{"p":["l2norm_fwd_kernel2"]}],[{"p":["l2norm_fwd_kernel2"]}]]}],[{"p":["fused_gdn_gating_kernel"]}]]},{"p":["aclnnrecurrentgateddeltarule_recurrentgateddeltarule_recurrentgateddeltarule","aclnnchunkgateddeltarulefwd_chunkgateddeltarulefwdprepare_chunkgateddeltarulefwdprepare","aclnnchunkgateddeltarulefwd_chunkfwdh_chunkfwdh","aclnnchunkgateddeltarulefwd_chunkfwdo_chunkfwdo"]}]},{"p":["_layer_norm_fwd_1pass_kernel_npu"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["aclnnaddrmsnormdynamicquantv2_addrmsnormdynamicquantaicore_addrmsnormdynamicquant","aclnnaddrmsnorm_addrmsnorm_addrmsnorm","rmsnorm"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["swiglu"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3"]}]},{"from":24,"to":24,"attn":"full","mlp":"mlp","engram":false,"steps":[{"p":["aclnnaddrmsnormdynamicquantv2_addrmsnormdynamicquantaicore_addrmsnormdynamicquant","aclnnaddrmsnorm_addrmsnorm_addrmsnorm","rmsnorm"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["split_qkv_rmsnorm_mrope_kernel"]},{"a":[[{"p":["aclnnscatterpakvcache_scatterpakvcache_scatterpakvcache","_scatter_k_scale_kernel"]},{"p":["quantflashattn","quantflashattnmetadata"]}],[{"p":["aclnnsigmoid_sigmoidaicore_sigmoid"]}]]},{"p":["aclnnmul_mulaicore_mul"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["aclnnaddrmsnormdynamicquantv2_addrmsnormdynamicquantaicore_addrmsnormdynamicquant","aclnnaddrmsnorm_addrmsnorm_addrmsnorm","rmsnorm"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["swiglu"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3"]}]},{"from":25,"to":27,"attn":"gdn","mlp":"mlp","engram":false,"steps":[{"p":["aclnnaddrmsnormdynamicquantv2_addrmsnormdynamicquantaicore_addrmsnormdynamicquant","aclnnaddrmsnorm_addrmsnorm_addrmsnorm","rmsnorm"]},{"a":[[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3"]}],[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3"]}]]},{"p":["aclnnrecurrentgateddeltarule_recurrentgateddeltarule_recurrentgateddeltarule","aclnnchunkgateddeltarulefwd_chunkgateddeltarulefwdprepare_chunkgateddeltarulefwdprepare","aclnnchunkgateddeltarulefwd_chunkfwdh_chunkfwdh","aclnnchunkgateddeltarulefwd_chunkfwdo_chunkfwdo"],"i":[{"a":[[{"p":["causalconv1d"]},{"a":[[{"p":["l2norm_fwd_kernel2"]}],[{"p":["l2norm_fwd_kernel2"]}]]}],[{"p":["fused_gdn_gating_kernel"]}]]},{"p":["aclnnrecurrentgateddeltarule_recurrentgateddeltarule_recurrentgateddeltarule","aclnnchunkgateddeltarulefwd_chunkgateddeltarulefwdprepare_chunkgateddeltarulefwdprepare","aclnnchunkgateddeltarulefwd_chunkfwdh_chunkfwdh","aclnnchunkgateddeltarulefwd_chunkfwdo_chunkfwdo"]}]},{"p":["_layer_norm_fwd_1pass_kernel_npu"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["aclnnaddrmsnormdynamicquantv2_addrmsnormdynamicquantaicore_addrmsnormdynamicquant","aclnnaddrmsnorm_addrmsnorm_addrmsnorm","rmsnorm"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["swiglu"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3"]}]},{"from":28,"to":28,"attn":"full","mlp":"mlp","engram":false,"steps":[{"p":["aclnnaddrmsnormdynamicquantv2_addrmsnormdynamicquantaicore_addrmsnormdynamicquant","aclnnaddrmsnorm_addrmsnorm_addrmsnorm","rmsnorm"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["split_qkv_rmsnorm_mrope_kernel"]},{"a":[[{"p":["aclnnscatterpakvcache_scatterpakvcache_scatterpakvcache","_scatter_k_scale_kernel"]},{"p":["quantflashattn","quantflashattnmetadata"]}],[{"p":["aclnnsigmoid_sigmoidaicore_sigmoid"]}]]},{"p":["aclnnmul_mulaicore_mul"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["aclnnaddrmsnormdynamicquantv2_addrmsnormdynamicquantaicore_addrmsnormdynamicquant","aclnnaddrmsnorm_addrmsnorm_addrmsnorm","rmsnorm"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["swiglu"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3"]}]},{"from":29,"to":31,"attn":"gdn","mlp":"mlp","engram":false,"steps":[{"p":["aclnnaddrmsnormdynamicquantv2_addrmsnormdynamicquantaicore_addrmsnormdynamicquant","aclnnaddrmsnorm_addrmsnorm_addrmsnorm","rmsnorm"]},{"a":[[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3"]}],[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3"]}]]},{"p":["aclnnrecurrentgateddeltarule_recurrentgateddeltarule_recurrentgateddeltarule","aclnnchunkgateddeltarulefwd_chunkgateddeltarulefwdprepare_chunkgateddeltarulefwdprepare","aclnnchunkgateddeltarulefwd_chunkfwdh_chunkfwdh","aclnnchunkgateddeltarulefwd_chunkfwdo_chunkfwdo"],"i":[{"a":[[{"p":["causalconv1d"]},{"a":[[{"p":["l2norm_fwd_kernel2"]}],[{"p":["l2norm_fwd_kernel2"]}]]}],[{"p":["fused_gdn_gating_kernel"]}]]},{"p":["aclnnrecurrentgateddeltarule_recurrentgateddeltarule_recurrentgateddeltarule","aclnnchunkgateddeltarulefwd_chunkgateddeltarulefwdprepare_chunkgateddeltarulefwdprepare","aclnnchunkgateddeltarulefwd_chunkfwdh_chunkfwdh","aclnnchunkgateddeltarulefwd_chunkfwdo_chunkfwdo"]}]},{"p":["_layer_norm_fwd_1pass_kernel_npu"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["aclnnaddrmsnormdynamicquantv2_addrmsnormdynamicquantaicore_addrmsnormdynamicquant","aclnnaddrmsnorm_addrmsnorm_addrmsnorm","rmsnorm"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["swiglu"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3"]}]},{"from":32,"to":32,"attn":"full","mlp":"mlp","engram":false,"steps":[{"p":["aclnnaddrmsnormdynamicquantv2_addrmsnormdynamicquantaicore_addrmsnormdynamicquant","aclnnaddrmsnorm_addrmsnorm_addrmsnorm","rmsnorm"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["split_qkv_rmsnorm_mrope_kernel"]},{"a":[[{"p":["aclnnscatterpakvcache_scatterpakvcache_scatterpakvcache","_scatter_k_scale_kernel"]},{"p":["quantflashattn","quantflashattnmetadata"]}],[{"p":["aclnnsigmoid_sigmoidaicore_sigmoid"]}]]},{"p":["aclnnmul_mulaicore_mul"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["aclnnaddrmsnormdynamicquantv2_addrmsnormdynamicquantaicore_addrmsnormdynamicquant","aclnnaddrmsnorm_addrmsnorm_addrmsnorm","rmsnorm"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["swiglu"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3"]}]},{"from":33,"to":35,"attn":"gdn","mlp":"mlp","engram":false,"steps":[{"p":["aclnnaddrmsnormdynamicquantv2_addrmsnormdynamicquantaicore_addrmsnormdynamicquant","aclnnaddrmsnorm_addrmsnorm_addrmsnorm","rmsnorm"]},{"a":[[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3"]}],[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3"]}]]},{"p":["aclnnrecurrentgateddeltarule_recurrentgateddeltarule_recurrentgateddeltarule","aclnnchunkgateddeltarulefwd_chunkgateddeltarulefwdprepare_chunkgateddeltarulefwdprepare","aclnnchunkgateddeltarulefwd_chunkfwdh_chunkfwdh","aclnnchunkgateddeltarulefwd_chunkfwdo_chunkfwdo"],"i":[{"a":[[{"p":["causalconv1d"]},{"a":[[{"p":["l2norm_fwd_kernel2"]}],[{"p":["l2norm_fwd_kernel2"]}]]}],[{"p":["fused_gdn_gating_kernel"]}]]},{"p":["aclnnrecurrentgateddeltarule_recurrentgateddeltarule_recurrentgateddeltarule","aclnnchunkgateddeltarulefwd_chunkgateddeltarulefwdprepare_chunkgateddeltarulefwdprepare","aclnnchunkgateddeltarulefwd_chunkfwdh_chunkfwdh","aclnnchunkgateddeltarulefwd_chunkfwdo_chunkfwdo"]}]},{"p":["_layer_norm_fwd_1pass_kernel_npu"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["aclnnaddrmsnormdynamicquantv2_addrmsnormdynamicquantaicore_addrmsnormdynamicquant","aclnnaddrmsnorm_addrmsnorm_addrmsnorm","rmsnorm"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["swiglu"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3"]}]},{"from":36,"to":36,"attn":"full","mlp":"mlp","engram":false,"steps":[{"p":["aclnnaddrmsnormdynamicquantv2_addrmsnormdynamicquantaicore_addrmsnormdynamicquant","aclnnaddrmsnorm_addrmsnorm_addrmsnorm","rmsnorm"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["split_qkv_rmsnorm_mrope_kernel"]},{"a":[[{"p":["aclnnscatterpakvcache_scatterpakvcache_scatterpakvcache","_scatter_k_scale_kernel"]},{"p":["quantflashattn","quantflashattnmetadata"]}],[{"p":["aclnnsigmoid_sigmoidaicore_sigmoid"]}]]},{"p":["aclnnmul_mulaicore_mul"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["aclnnaddrmsnormdynamicquantv2_addrmsnormdynamicquantaicore_addrmsnormdynamicquant","aclnnaddrmsnorm_addrmsnorm_addrmsnorm","rmsnorm"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["swiglu"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3"]}]},{"from":37,"to":39,"attn":"gdn","mlp":"mlp","engram":false,"steps":[{"p":["aclnnaddrmsnormdynamicquantv2_addrmsnormdynamicquantaicore_addrmsnormdynamicquant","aclnnaddrmsnorm_addrmsnorm_addrmsnorm","rmsnorm"]},{"a":[[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3"]}],[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3"]}]]},{"p":["aclnnrecurrentgateddeltarule_recurrentgateddeltarule_recurrentgateddeltarule","aclnnchunkgateddeltarulefwd_chunkgateddeltarulefwdprepare_chunkgateddeltarulefwdprepare","aclnnchunkgateddeltarulefwd_chunkfwdh_chunkfwdh","aclnnchunkgateddeltarulefwd_chunkfwdo_chunkfwdo"],"i":[{"a":[[{"p":["causalconv1d"]},{"a":[[{"p":["l2norm_fwd_kernel2"]}],[{"p":["l2norm_fwd_kernel2"]}]]}],[{"p":["fused_gdn_gating_kernel"]}]]},{"p":["aclnnrecurrentgateddeltarule_recurrentgateddeltarule_recurrentgateddeltarule","aclnnchunkgateddeltarulefwd_chunkgateddeltarulefwdprepare_chunkgateddeltarulefwdprepare","aclnnchunkgateddeltarulefwd_chunkfwdh_chunkfwdh","aclnnchunkgateddeltarulefwd_chunkfwdo_chunkfwdo"]}]},{"p":["_layer_norm_fwd_1pass_kernel_npu"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["aclnnaddrmsnormdynamicquantv2_addrmsnormdynamicquantaicore_addrmsnormdynamicquant","aclnnaddrmsnorm_addrmsnorm_addrmsnorm","rmsnorm"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["swiglu"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3"]}]},{"from":40,"to":40,"attn":"full","mlp":"mlp","engram":false,"steps":[{"p":["aclnnaddrmsnormdynamicquantv2_addrmsnormdynamicquantaicore_addrmsnormdynamicquant","aclnnaddrmsnorm_addrmsnorm_addrmsnorm","rmsnorm"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["split_qkv_rmsnorm_mrope_kernel"]},{"a":[[{"p":["aclnnscatterpakvcache_scatterpakvcache_scatterpakvcache","_scatter_k_scale_kernel"]},{"p":["quantflashattn","quantflashattnmetadata"]}],[{"p":["aclnnsigmoid_sigmoidaicore_sigmoid"]}]]},{"p":["aclnnmul_mulaicore_mul"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["aclnnaddrmsnormdynamicquantv2_addrmsnormdynamicquantaicore_addrmsnormdynamicquant","aclnnaddrmsnorm_addrmsnorm_addrmsnorm","rmsnorm"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["swiglu"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3"]}]},{"from":41,"to":43,"attn":"gdn","mlp":"mlp","engram":false,"steps":[{"p":["aclnnaddrmsnormdynamicquantv2_addrmsnormdynamicquantaicore_addrmsnormdynamicquant","aclnnaddrmsnorm_addrmsnorm_addrmsnorm","rmsnorm"]},{"a":[[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3"]}],[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3"]}]]},{"p":["aclnnrecurrentgateddeltarule_recurrentgateddeltarule_recurrentgateddeltarule","aclnnchunkgateddeltarulefwd_chunkgateddeltarulefwdprepare_chunkgateddeltarulefwdprepare","aclnnchunkgateddeltarulefwd_chunkfwdh_chunkfwdh","aclnnchunkgateddeltarulefwd_chunkfwdo_chunkfwdo"],"i":[{"a":[[{"p":["causalconv1d"]},{"a":[[{"p":["l2norm_fwd_kernel2"]}],[{"p":["l2norm_fwd_kernel2"]}]]}],[{"p":["fused_gdn_gating_kernel"]}]]},{"p":["aclnnrecurrentgateddeltarule_recurrentgateddeltarule_recurrentgateddeltarule","aclnnchunkgateddeltarulefwd_chunkgateddeltarulefwdprepare_chunkgateddeltarulefwdprepare","aclnnchunkgateddeltarulefwd_chunkfwdh_chunkfwdh","aclnnchunkgateddeltarulefwd_chunkfwdo_chunkfwdo"]}]},{"p":["_layer_norm_fwd_1pass_kernel_npu"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["aclnnaddrmsnormdynamicquantv2_addrmsnormdynamicquantaicore_addrmsnormdynamicquant","aclnnaddrmsnorm_addrmsnorm_addrmsnorm","rmsnorm"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["swiglu"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3"]}]},{"from":44,"to":44,"attn":"full","mlp":"mlp","engram":false,"steps":[{"p":["aclnnaddrmsnormdynamicquantv2_addrmsnormdynamicquantaicore_addrmsnormdynamicquant","aclnnaddrmsnorm_addrmsnorm_addrmsnorm","rmsnorm"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["split_qkv_rmsnorm_mrope_kernel"]},{"a":[[{"p":["aclnnscatterpakvcache_scatterpakvcache_scatterpakvcache","_scatter_k_scale_kernel"]},{"p":["quantflashattn","quantflashattnmetadata"]}],[{"p":["aclnnsigmoid_sigmoidaicore_sigmoid"]}]]},{"p":["aclnnmul_mulaicore_mul"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["aclnnaddrmsnormdynamicquantv2_addrmsnormdynamicquantaicore_addrmsnormdynamicquant","aclnnaddrmsnorm_addrmsnorm_addrmsnorm","rmsnorm"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["swiglu"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3"]}]},{"from":45,"to":47,"attn":"gdn","mlp":"mlp","engram":false,"steps":[{"p":["aclnnaddrmsnormdynamicquantv2_addrmsnormdynamicquantaicore_addrmsnormdynamicquant","aclnnaddrmsnorm_addrmsnorm_addrmsnorm","rmsnorm"]},{"a":[[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3"]}],[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3"]}]]},{"p":["aclnnrecurrentgateddeltarule_recurrentgateddeltarule_recurrentgateddeltarule","aclnnchunkgateddeltarulefwd_chunkgateddeltarulefwdprepare_chunkgateddeltarulefwdprepare","aclnnchunkgateddeltarulefwd_chunkfwdh_chunkfwdh","aclnnchunkgateddeltarulefwd_chunkfwdo_chunkfwdo"],"i":[{"a":[[{"p":["causalconv1d"]},{"a":[[{"p":["l2norm_fwd_kernel2"]}],[{"p":["l2norm_fwd_kernel2"]}]]}],[{"p":["fused_gdn_gating_kernel"]}]]},{"p":["aclnnrecurrentgateddeltarule_recurrentgateddeltarule_recurrentgateddeltarule","aclnnchunkgateddeltarulefwd_chunkgateddeltarulefwdprepare_chunkgateddeltarulefwdprepare","aclnnchunkgateddeltarulefwd_chunkfwdh_chunkfwdh","aclnnchunkgateddeltarulefwd_chunkfwdo_chunkfwdo"]}]},{"p":["_layer_norm_fwd_1pass_kernel_npu"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["aclnnaddrmsnormdynamicquantv2_addrmsnormdynamicquantaicore_addrmsnormdynamicquant","aclnnaddrmsnorm_addrmsnorm_addrmsnorm","rmsnorm"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["swiglu"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3"]}]},{"from":48,"to":48,"attn":"full","mlp":"mlp","engram":false,"steps":[{"p":["aclnnaddrmsnormdynamicquantv2_addrmsnormdynamicquantaicore_addrmsnormdynamicquant","aclnnaddrmsnorm_addrmsnorm_addrmsnorm","rmsnorm"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["split_qkv_rmsnorm_mrope_kernel"]},{"a":[[{"p":["aclnnscatterpakvcache_scatterpakvcache_scatterpakvcache","_scatter_k_scale_kernel"]},{"p":["quantflashattn","quantflashattnmetadata"]}],[{"p":["aclnnsigmoid_sigmoidaicore_sigmoid"]}]]},{"p":["aclnnmul_mulaicore_mul"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["aclnnaddrmsnormdynamicquantv2_addrmsnormdynamicquantaicore_addrmsnormdynamicquant","aclnnaddrmsnorm_addrmsnorm_addrmsnorm","rmsnorm"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["swiglu"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3"]}]},{"from":49,"to":51,"attn":"gdn","mlp":"mlp","engram":false,"steps":[{"p":["aclnnaddrmsnormdynamicquantv2_addrmsnormdynamicquantaicore_addrmsnormdynamicquant","aclnnaddrmsnorm_addrmsnorm_addrmsnorm","rmsnorm"]},{"a":[[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3"]}],[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3"]}]]},{"p":["aclnnrecurrentgateddeltarule_recurrentgateddeltarule_recurrentgateddeltarule","aclnnchunkgateddeltarulefwd_chunkgateddeltarulefwdprepare_chunkgateddeltarulefwdprepare","aclnnchunkgateddeltarulefwd_chunkfwdh_chunkfwdh","aclnnchunkgateddeltarulefwd_chunkfwdo_chunkfwdo"],"i":[{"a":[[{"p":["causalconv1d"]},{"a":[[{"p":["l2norm_fwd_kernel2"]}],[{"p":["l2norm_fwd_kernel2"]}]]}],[{"p":["fused_gdn_gating_kernel"]}]]},{"p":["aclnnrecurrentgateddeltarule_recurrentgateddeltarule_recurrentgateddeltarule","aclnnchunkgateddeltarulefwd_chunkgateddeltarulefwdprepare_chunkgateddeltarulefwdprepare","aclnnchunkgateddeltarulefwd_chunkfwdh_chunkfwdh","aclnnchunkgateddeltarulefwd_chunkfwdo_chunkfwdo"]}]},{"p":["_layer_norm_fwd_1pass_kernel_npu"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["aclnnaddrmsnormdynamicquantv2_addrmsnormdynamicquantaicore_addrmsnormdynamicquant","aclnnaddrmsnorm_addrmsnorm_addrmsnorm","rmsnorm"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["swiglu"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3"]}]},{"from":52,"to":52,"attn":"full","mlp":"mlp","engram":false,"steps":[{"p":["aclnnaddrmsnormdynamicquantv2_addrmsnormdynamicquantaicore_addrmsnormdynamicquant","aclnnaddrmsnorm_addrmsnorm_addrmsnorm","rmsnorm"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["split_qkv_rmsnorm_mrope_kernel"]},{"a":[[{"p":["aclnnscatterpakvcache_scatterpakvcache_scatterpakvcache","_scatter_k_scale_kernel"]},{"p":["quantflashattn","quantflashattnmetadata"]}],[{"p":["aclnnsigmoid_sigmoidaicore_sigmoid"]}]]},{"p":["aclnnmul_mulaicore_mul"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["aclnnaddrmsnormdynamicquantv2_addrmsnormdynamicquantaicore_addrmsnormdynamicquant","aclnnaddrmsnorm_addrmsnorm_addrmsnorm","rmsnorm"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["swiglu"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3"]}]},{"from":53,"to":55,"attn":"gdn","mlp":"mlp","engram":false,"steps":[{"p":["aclnnaddrmsnormdynamicquantv2_addrmsnormdynamicquantaicore_addrmsnormdynamicquant","aclnnaddrmsnorm_addrmsnorm_addrmsnorm","rmsnorm"]},{"a":[[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3"]}],[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3"]}]]},{"p":["aclnnrecurrentgateddeltarule_recurrentgateddeltarule_recurrentgateddeltarule","aclnnchunkgateddeltarulefwd_chunkgateddeltarulefwdprepare_chunkgateddeltarulefwdprepare","aclnnchunkgateddeltarulefwd_chunkfwdh_chunkfwdh","aclnnchunkgateddeltarulefwd_chunkfwdo_chunkfwdo"],"i":[{"a":[[{"p":["causalconv1d"]},{"a":[[{"p":["l2norm_fwd_kernel2"]}],[{"p":["l2norm_fwd_kernel2"]}]]}],[{"p":["fused_gdn_gating_kernel"]}]]},{"p":["aclnnrecurrentgateddeltarule_recurrentgateddeltarule_recurrentgateddeltarule","aclnnchunkgateddeltarulefwd_chunkgateddeltarulefwdprepare_chunkgateddeltarulefwdprepare","aclnnchunkgateddeltarulefwd_chunkfwdh_chunkfwdh","aclnnchunkgateddeltarulefwd_chunkfwdo_chunkfwdo"]}]},{"p":["_layer_norm_fwd_1pass_kernel_npu"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["aclnnaddrmsnormdynamicquantv2_addrmsnormdynamicquantaicore_addrmsnormdynamicquant","aclnnaddrmsnorm_addrmsnorm_addrmsnorm","rmsnorm"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["swiglu"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3"]}]},{"from":56,"to":56,"attn":"full","mlp":"mlp","engram":false,"steps":[{"p":["aclnnaddrmsnormdynamicquantv2_addrmsnormdynamicquantaicore_addrmsnormdynamicquant","aclnnaddrmsnorm_addrmsnorm_addrmsnorm","rmsnorm"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["split_qkv_rmsnorm_mrope_kernel"]},{"a":[[{"p":["aclnnscatterpakvcache_scatterpakvcache_scatterpakvcache","_scatter_k_scale_kernel"]},{"p":["quantflashattn","quantflashattnmetadata"]}],[{"p":["aclnnsigmoid_sigmoidaicore_sigmoid"]}]]},{"p":["aclnnmul_mulaicore_mul"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["aclnnaddrmsnormdynamicquantv2_addrmsnormdynamicquantaicore_addrmsnormdynamicquant","aclnnaddrmsnorm_addrmsnorm_addrmsnorm","rmsnorm"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["swiglu"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3"]}]},{"from":57,"to":59,"attn":"gdn","mlp":"mlp","engram":false,"steps":[{"p":["aclnnaddrmsnormdynamicquantv2_addrmsnormdynamicquantaicore_addrmsnormdynamicquant","aclnnaddrmsnorm_addrmsnorm_addrmsnorm","rmsnorm"]},{"a":[[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3"]}],[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3"]}]]},{"p":["aclnnrecurrentgateddeltarule_recurrentgateddeltarule_recurrentgateddeltarule","aclnnchunkgateddeltarulefwd_chunkgateddeltarulefwdprepare_chunkgateddeltarulefwdprepare","aclnnchunkgateddeltarulefwd_chunkfwdh_chunkfwdh","aclnnchunkgateddeltarulefwd_chunkfwdo_chunkfwdo"],"i":[{"a":[[{"p":["causalconv1d"]},{"a":[[{"p":["l2norm_fwd_kernel2"]}],[{"p":["l2norm_fwd_kernel2"]}]]}],[{"p":["fused_gdn_gating_kernel"]}]]},{"p":["aclnnrecurrentgateddeltarule_recurrentgateddeltarule_recurrentgateddeltarule","aclnnchunkgateddeltarulefwd_chunkgateddeltarulefwdprepare_chunkgateddeltarulefwdprepare","aclnnchunkgateddeltarulefwd_chunkfwdh_chunkfwdh","aclnnchunkgateddeltarulefwd_chunkfwdo_chunkfwdo"]}]},{"p":["_layer_norm_fwd_1pass_kernel_npu"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["aclnnaddrmsnormdynamicquantv2_addrmsnormdynamicquantaicore_addrmsnormdynamicquant","aclnnaddrmsnorm_addrmsnorm_addrmsnorm","rmsnorm"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["swiglu"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3"]}]},{"from":60,"to":60,"attn":"full","mlp":"mlp","engram":false,"steps":[{"p":["aclnnaddrmsnormdynamicquantv2_addrmsnormdynamicquantaicore_addrmsnormdynamicquant","aclnnaddrmsnorm_addrmsnorm_addrmsnorm","rmsnorm"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["split_qkv_rmsnorm_mrope_kernel"]},{"a":[[{"p":["aclnnscatterpakvcache_scatterpakvcache_scatterpakvcache","_scatter_k_scale_kernel"]},{"p":["quantflashattn","quantflashattnmetadata"]}],[{"p":["aclnnsigmoid_sigmoidaicore_sigmoid"]}]]},{"p":["aclnnmul_mulaicore_mul"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["aclnnaddrmsnormdynamicquantv2_addrmsnormdynamicquantaicore_addrmsnormdynamicquant","aclnnaddrmsnorm_addrmsnorm_addrmsnorm","rmsnorm"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["swiglu"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3"]}]},{"from":61,"to":63,"attn":"gdn","mlp":"mlp","engram":false,"steps":[{"p":["aclnnaddrmsnormdynamicquantv2_addrmsnormdynamicquantaicore_addrmsnormdynamicquant","aclnnaddrmsnorm_addrmsnorm_addrmsnorm","rmsnorm"]},{"a":[[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3"]}],[{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3"]}]]},{"p":["aclnnrecurrentgateddeltarule_recurrentgateddeltarule_recurrentgateddeltarule","aclnnchunkgateddeltarulefwd_chunkgateddeltarulefwdprepare_chunkgateddeltarulefwdprepare","aclnnchunkgateddeltarulefwd_chunkfwdh_chunkfwdh","aclnnchunkgateddeltarulefwd_chunkfwdo_chunkfwdo"],"i":[{"a":[[{"p":["causalconv1d"]},{"a":[[{"p":["l2norm_fwd_kernel2"]}],[{"p":["l2norm_fwd_kernel2"]}]]}],[{"p":["fused_gdn_gating_kernel"]}]]},{"p":["aclnnrecurrentgateddeltarule_recurrentgateddeltarule_recurrentgateddeltarule","aclnnchunkgateddeltarulefwd_chunkgateddeltarulefwdprepare_chunkgateddeltarulefwdprepare","aclnnchunkgateddeltarulefwd_chunkfwdh_chunkfwdh","aclnnchunkgateddeltarulefwd_chunkfwdo_chunkfwdo"]}]},{"p":["_layer_norm_fwd_1pass_kernel_npu"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["aclnnaddrmsnormdynamicquantv2_addrmsnormdynamicquantaicore_addrmsnormdynamicquant","aclnnaddrmsnorm_addrmsnorm_addrmsnorm","rmsnorm"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["swiglu"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3"]}]},{"from":64,"to":64,"attn":"full","mlp":"mlp","engram":false,"steps":[{"p":["aclnnaddrmsnormdynamicquantv2_addrmsnormdynamicquantaicore_addrmsnormdynamicquant","aclnnaddrmsnorm_addrmsnorm_addrmsnorm","rmsnorm"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["split_qkv_rmsnorm_mrope_kernel"]},{"a":[[{"p":["aclnnscatterpakvcache_scatterpakvcache_scatterpakvcache","_scatter_k_scale_kernel"]},{"p":["quantflashattn","quantflashattnmetadata"]}],[{"p":["aclnnsigmoid_sigmoidaicore_sigmoid"]}]]},{"p":["aclnnmul_mulaicore_mul"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["aclnnaddrmsnormdynamicquantv2_addrmsnormdynamicquantaicore_addrmsnormdynamicquant","aclnnaddrmsnorm_addrmsnorm_addrmsnorm","rmsnorm"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["swiglu"]},{"p":["aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3"]}]}]},{"id":"qwen3_x_35b","modelId":"Qwen3.5-35B","chain":"qwen","layers":40,"segments":[{"from":1,"to":3,"attn":"gdn","mlp":"moe","engram":false,"steps":[{"p":["addrmsnormbias","aclnnaddrmsnorm_addrmsnorm_addrmsnorm","aclnnaddrmsnormdynamicmxquant_addrmsnormdynamicmxquant_addrmsnormdynamicmxquant","aclnnrmsnormdynamicmxquant_rmsnormdynamicmxquant_rmsnormdynamicmxquant"]},{"a":[[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3"]}],[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3"]}]]},{"p":["fused_sigmoid_gating_delta_rule_update_kernel","aclnnrecurrentgateddeltarule_recurrentgateddeltarule_recurrentgateddeltarule","chunk_gated_delta_rule_fwd_kernel_h_blockdim64","chunk_fwd_kernel_o","aclnnchunkgateddeltarulefwd_chunkgateddeltarulefwdprepare_chunkgateddeltarulefwdprepare","aclnnchunkgateddeltarulefwd_chunkfwdh_chunkfwdh","aclnnchunkgateddeltarulefwd_chunkfwdo_chunkfwdo"],"i":[{"a":[[{"p":["_causal_conv1d_update_kernel_npu_tiled","causalconv1d"]},{"a":[[{"p":["l2norm_fwd_kernel2_loop","l2norm_fwd_kernel2"]}],[{"p":["l2norm_fwd_kernel2_loop","l2norm_fwd_kernel2"]}]]}],[{"p":["fused_gdn_gating_kernel"]}]]},{"p":["fused_sigmoid_gating_delta_rule_update_kernel","aclnnrecurrentgateddeltarule_recurrentgateddeltarule_recurrentgateddeltarule","chunk_gated_delta_rule_fwd_kernel_h_blockdim64","chunk_fwd_kernel_o","aclnnchunkgateddeltarulefwd_chunkgateddeltarulefwdprepare_chunkgateddeltarulefwdprepare","aclnnchunkgateddeltarulefwd_chunkfwdh_chunkfwdh","aclnnchunkgateddeltarulefwd_chunkfwdo_chunkfwdo"]}]},{"p":["_layer_norm_fwd_1pass_kernel_npu_0","_layer_norm_fwd_1pass_kernel_npu"]},{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["addrmsnormbias","aclnnaddrmsnorm_addrmsnorm_addrmsnorm","aclnnaddrmsnormdynamicmxquant_addrmsnormdynamicmxquant_addrmsnormdynamicmxquant","aclnnrmsnormdynamicmxquant_rmsnormdynamicmxquant_rmsnormdynamicmxquant"]},{"a":[[{"a":[[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["swiglu"]},{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3"]}],[{"p":["aclnnmatmul_matmulv3common_matmulv3"]},{"p":["aclnnsigmoid_sigmoidaicore_sigmoid"]}]]},{"p":["aclnnmul_mulaicore_mul"]}],[{"p":["aclnnmatmulweightnz_matmulv3common_matmulv3"]},{"p":["moegatingtopk","aclnnmoegatingtopk_moegatingtopk_moegatingtopk"]},{"p":["aclnngroupedmatmulv5_groupedmatmul_groupedmatmul","aclnngroupedmatmulswigluquantweightnzv2_groupedmatmulswigluquantv2_groupedmatmulswigluquantv2"]},{"p":["swiglu"]},{"p":["aclnngroupedmatmulv5_groupedmatmul_groupedmatmul","aclnngroupedmatmulweightnz_groupedmatmul_groupedmatmul"]}]]},{"p":["aclnnforeachaddlistv2_foreachaddlistv2_foreachaddlist"]}]},{"from":4,"to":4,"attn":"full","mlp":"moe","engram":false,"steps":[{"p":["addrmsnormbias","aclnnaddrmsnorm_addrmsnorm_addrmsnorm","aclnnaddrmsnormdynamicmxquant_addrmsnormdynamicmxquant_addrmsnormdynamicmxquant","aclnnrmsnormdynamicmxquant_rmsnormdynamicmxquant_rmsnormdynamicmxquant"]},{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["split_qkv_rmsnorm_mrope_kernel_0","split_qkv_rmsnorm_mrope_kernel"]},{"a":[[{"p":["reshapeandcachendkernel","aclnnscatterpakvcache_scatterpakvcache_scatterpakvcache"]},{"p":["fusedinferattentionscore"]}],[{"p":["aclnnsigmoid_sigmoidaicore_sigmoid"]}]]},{"p":["aclnnmul_mulaicore_mul"]},{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["addrmsnormbias","aclnnaddrmsnorm_addrmsnorm_addrmsnorm","aclnnaddrmsnormdynamicmxquant_addrmsnormdynamicmxquant_addrmsnormdynamicmxquant","aclnnrmsnormdynamicmxquant_rmsnormdynamicmxquant_rmsnormdynamicmxquant"]},{"a":[[{"a":[[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["swiglu"]},{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3"]}],[{"p":["aclnnmatmul_matmulv3common_matmulv3"]},{"p":["aclnnsigmoid_sigmoidaicore_sigmoid"]}]]},{"p":["aclnnmul_mulaicore_mul"]}],[{"p":["aclnnmatmulweightnz_matmulv3common_matmulv3"]},{"p":["moegatingtopk","aclnnmoegatingtopk_moegatingtopk_moegatingtopk"]},{"p":["aclnngroupedmatmulv5_groupedmatmul_groupedmatmul","aclnngroupedmatmulswigluquantweightnzv2_groupedmatmulswigluquantv2_groupedmatmulswigluquantv2"]},{"p":["swiglu"]},{"p":["aclnngroupedmatmulv5_groupedmatmul_groupedmatmul","aclnngroupedmatmulweightnz_groupedmatmul_groupedmatmul"]}]]},{"p":["aclnnforeachaddlistv2_foreachaddlistv2_foreachaddlist"]}]},{"from":5,"to":7,"attn":"gdn","mlp":"moe","engram":false,"steps":[{"p":["addrmsnormbias","aclnnaddrmsnorm_addrmsnorm_addrmsnorm","aclnnaddrmsnormdynamicmxquant_addrmsnormdynamicmxquant_addrmsnormdynamicmxquant","aclnnrmsnormdynamicmxquant_rmsnormdynamicmxquant_rmsnormdynamicmxquant"]},{"a":[[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3"]}],[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3"]}]]},{"p":["fused_sigmoid_gating_delta_rule_update_kernel","aclnnrecurrentgateddeltarule_recurrentgateddeltarule_recurrentgateddeltarule","chunk_gated_delta_rule_fwd_kernel_h_blockdim64","chunk_fwd_kernel_o","aclnnchunkgateddeltarulefwd_chunkgateddeltarulefwdprepare_chunkgateddeltarulefwdprepare","aclnnchunkgateddeltarulefwd_chunkfwdh_chunkfwdh","aclnnchunkgateddeltarulefwd_chunkfwdo_chunkfwdo"],"i":[{"a":[[{"p":["_causal_conv1d_update_kernel_npu_tiled","causalconv1d"]},{"a":[[{"p":["l2norm_fwd_kernel2_loop","l2norm_fwd_kernel2"]}],[{"p":["l2norm_fwd_kernel2_loop","l2norm_fwd_kernel2"]}]]}],[{"p":["fused_gdn_gating_kernel"]}]]},{"p":["fused_sigmoid_gating_delta_rule_update_kernel","aclnnrecurrentgateddeltarule_recurrentgateddeltarule_recurrentgateddeltarule","chunk_gated_delta_rule_fwd_kernel_h_blockdim64","chunk_fwd_kernel_o","aclnnchunkgateddeltarulefwd_chunkgateddeltarulefwdprepare_chunkgateddeltarulefwdprepare","aclnnchunkgateddeltarulefwd_chunkfwdh_chunkfwdh","aclnnchunkgateddeltarulefwd_chunkfwdo_chunkfwdo"]}]},{"p":["_layer_norm_fwd_1pass_kernel_npu_0","_layer_norm_fwd_1pass_kernel_npu"]},{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["addrmsnormbias","aclnnaddrmsnorm_addrmsnorm_addrmsnorm","aclnnaddrmsnormdynamicmxquant_addrmsnormdynamicmxquant_addrmsnormdynamicmxquant","aclnnrmsnormdynamicmxquant_rmsnormdynamicmxquant_rmsnormdynamicmxquant"]},{"a":[[{"a":[[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["swiglu"]},{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3"]}],[{"p":["aclnnmatmul_matmulv3common_matmulv3"]},{"p":["aclnnsigmoid_sigmoidaicore_sigmoid"]}]]},{"p":["aclnnmul_mulaicore_mul"]}],[{"p":["aclnnmatmulweightnz_matmulv3common_matmulv3"]},{"p":["moegatingtopk","aclnnmoegatingtopk_moegatingtopk_moegatingtopk"]},{"p":["aclnngroupedmatmulv5_groupedmatmul_groupedmatmul","aclnngroupedmatmulswigluquantweightnzv2_groupedmatmulswigluquantv2_groupedmatmulswigluquantv2"]},{"p":["swiglu"]},{"p":["aclnngroupedmatmulv5_groupedmatmul_groupedmatmul","aclnngroupedmatmulweightnz_groupedmatmul_groupedmatmul"]}]]},{"p":["aclnnforeachaddlistv2_foreachaddlistv2_foreachaddlist"]}]},{"from":8,"to":8,"attn":"full","mlp":"moe","engram":false,"steps":[{"p":["addrmsnormbias","aclnnaddrmsnorm_addrmsnorm_addrmsnorm","aclnnaddrmsnormdynamicmxquant_addrmsnormdynamicmxquant_addrmsnormdynamicmxquant","aclnnrmsnormdynamicmxquant_rmsnormdynamicmxquant_rmsnormdynamicmxquant"]},{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["split_qkv_rmsnorm_mrope_kernel_0","split_qkv_rmsnorm_mrope_kernel"]},{"a":[[{"p":["reshapeandcachendkernel","aclnnscatterpakvcache_scatterpakvcache_scatterpakvcache"]},{"p":["fusedinferattentionscore"]}],[{"p":["aclnnsigmoid_sigmoidaicore_sigmoid"]}]]},{"p":["aclnnmul_mulaicore_mul"]},{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["addrmsnormbias","aclnnaddrmsnorm_addrmsnorm_addrmsnorm","aclnnaddrmsnormdynamicmxquant_addrmsnormdynamicmxquant_addrmsnormdynamicmxquant","aclnnrmsnormdynamicmxquant_rmsnormdynamicmxquant_rmsnormdynamicmxquant"]},{"a":[[{"a":[[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["swiglu"]},{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3"]}],[{"p":["aclnnmatmul_matmulv3common_matmulv3"]},{"p":["aclnnsigmoid_sigmoidaicore_sigmoid"]}]]},{"p":["aclnnmul_mulaicore_mul"]}],[{"p":["aclnnmatmulweightnz_matmulv3common_matmulv3"]},{"p":["moegatingtopk","aclnnmoegatingtopk_moegatingtopk_moegatingtopk"]},{"p":["aclnngroupedmatmulv5_groupedmatmul_groupedmatmul","aclnngroupedmatmulswigluquantweightnzv2_groupedmatmulswigluquantv2_groupedmatmulswigluquantv2"]},{"p":["swiglu"]},{"p":["aclnngroupedmatmulv5_groupedmatmul_groupedmatmul","aclnngroupedmatmulweightnz_groupedmatmul_groupedmatmul"]}]]},{"p":["aclnnforeachaddlistv2_foreachaddlistv2_foreachaddlist"]}]},{"from":9,"to":11,"attn":"gdn","mlp":"moe","engram":false,"steps":[{"p":["addrmsnormbias","aclnnaddrmsnorm_addrmsnorm_addrmsnorm","aclnnaddrmsnormdynamicmxquant_addrmsnormdynamicmxquant_addrmsnormdynamicmxquant","aclnnrmsnormdynamicmxquant_rmsnormdynamicmxquant_rmsnormdynamicmxquant"]},{"a":[[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3"]}],[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3"]}]]},{"p":["fused_sigmoid_gating_delta_rule_update_kernel","aclnnrecurrentgateddeltarule_recurrentgateddeltarule_recurrentgateddeltarule","chunk_gated_delta_rule_fwd_kernel_h_blockdim64","chunk_fwd_kernel_o","aclnnchunkgateddeltarulefwd_chunkgateddeltarulefwdprepare_chunkgateddeltarulefwdprepare","aclnnchunkgateddeltarulefwd_chunkfwdh_chunkfwdh","aclnnchunkgateddeltarulefwd_chunkfwdo_chunkfwdo"],"i":[{"a":[[{"p":["_causal_conv1d_update_kernel_npu_tiled","causalconv1d"]},{"a":[[{"p":["l2norm_fwd_kernel2_loop","l2norm_fwd_kernel2"]}],[{"p":["l2norm_fwd_kernel2_loop","l2norm_fwd_kernel2"]}]]}],[{"p":["fused_gdn_gating_kernel"]}]]},{"p":["fused_sigmoid_gating_delta_rule_update_kernel","aclnnrecurrentgateddeltarule_recurrentgateddeltarule_recurrentgateddeltarule","chunk_gated_delta_rule_fwd_kernel_h_blockdim64","chunk_fwd_kernel_o","aclnnchunkgateddeltarulefwd_chunkgateddeltarulefwdprepare_chunkgateddeltarulefwdprepare","aclnnchunkgateddeltarulefwd_chunkfwdh_chunkfwdh","aclnnchunkgateddeltarulefwd_chunkfwdo_chunkfwdo"]}]},{"p":["_layer_norm_fwd_1pass_kernel_npu_0","_layer_norm_fwd_1pass_kernel_npu"]},{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["addrmsnormbias","aclnnaddrmsnorm_addrmsnorm_addrmsnorm","aclnnaddrmsnormdynamicmxquant_addrmsnormdynamicmxquant_addrmsnormdynamicmxquant","aclnnrmsnormdynamicmxquant_rmsnormdynamicmxquant_rmsnormdynamicmxquant"]},{"a":[[{"a":[[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["swiglu"]},{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3"]}],[{"p":["aclnnmatmul_matmulv3common_matmulv3"]},{"p":["aclnnsigmoid_sigmoidaicore_sigmoid"]}]]},{"p":["aclnnmul_mulaicore_mul"]}],[{"p":["aclnnmatmulweightnz_matmulv3common_matmulv3"]},{"p":["moegatingtopk","aclnnmoegatingtopk_moegatingtopk_moegatingtopk"]},{"p":["aclnngroupedmatmulv5_groupedmatmul_groupedmatmul","aclnngroupedmatmulswigluquantweightnzv2_groupedmatmulswigluquantv2_groupedmatmulswigluquantv2"]},{"p":["swiglu"]},{"p":["aclnngroupedmatmulv5_groupedmatmul_groupedmatmul","aclnngroupedmatmulweightnz_groupedmatmul_groupedmatmul"]}]]},{"p":["aclnnforeachaddlistv2_foreachaddlistv2_foreachaddlist"]}]},{"from":12,"to":12,"attn":"full","mlp":"moe","engram":false,"steps":[{"p":["addrmsnormbias","aclnnaddrmsnorm_addrmsnorm_addrmsnorm","aclnnaddrmsnormdynamicmxquant_addrmsnormdynamicmxquant_addrmsnormdynamicmxquant","aclnnrmsnormdynamicmxquant_rmsnormdynamicmxquant_rmsnormdynamicmxquant"]},{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["split_qkv_rmsnorm_mrope_kernel_0","split_qkv_rmsnorm_mrope_kernel"]},{"a":[[{"p":["reshapeandcachendkernel","aclnnscatterpakvcache_scatterpakvcache_scatterpakvcache"]},{"p":["fusedinferattentionscore"]}],[{"p":["aclnnsigmoid_sigmoidaicore_sigmoid"]}]]},{"p":["aclnnmul_mulaicore_mul"]},{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["addrmsnormbias","aclnnaddrmsnorm_addrmsnorm_addrmsnorm","aclnnaddrmsnormdynamicmxquant_addrmsnormdynamicmxquant_addrmsnormdynamicmxquant","aclnnrmsnormdynamicmxquant_rmsnormdynamicmxquant_rmsnormdynamicmxquant"]},{"a":[[{"a":[[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["swiglu"]},{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3"]}],[{"p":["aclnnmatmul_matmulv3common_matmulv3"]},{"p":["aclnnsigmoid_sigmoidaicore_sigmoid"]}]]},{"p":["aclnnmul_mulaicore_mul"]}],[{"p":["aclnnmatmulweightnz_matmulv3common_matmulv3"]},{"p":["moegatingtopk","aclnnmoegatingtopk_moegatingtopk_moegatingtopk"]},{"p":["aclnngroupedmatmulv5_groupedmatmul_groupedmatmul","aclnngroupedmatmulswigluquantweightnzv2_groupedmatmulswigluquantv2_groupedmatmulswigluquantv2"]},{"p":["swiglu"]},{"p":["aclnngroupedmatmulv5_groupedmatmul_groupedmatmul","aclnngroupedmatmulweightnz_groupedmatmul_groupedmatmul"]}]]},{"p":["aclnnforeachaddlistv2_foreachaddlistv2_foreachaddlist"]}]},{"from":13,"to":15,"attn":"gdn","mlp":"moe","engram":false,"steps":[{"p":["addrmsnormbias","aclnnaddrmsnorm_addrmsnorm_addrmsnorm","aclnnaddrmsnormdynamicmxquant_addrmsnormdynamicmxquant_addrmsnormdynamicmxquant","aclnnrmsnormdynamicmxquant_rmsnormdynamicmxquant_rmsnormdynamicmxquant"]},{"a":[[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3"]}],[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3"]}]]},{"p":["fused_sigmoid_gating_delta_rule_update_kernel","aclnnrecurrentgateddeltarule_recurrentgateddeltarule_recurrentgateddeltarule","chunk_gated_delta_rule_fwd_kernel_h_blockdim64","chunk_fwd_kernel_o","aclnnchunkgateddeltarulefwd_chunkgateddeltarulefwdprepare_chunkgateddeltarulefwdprepare","aclnnchunkgateddeltarulefwd_chunkfwdh_chunkfwdh","aclnnchunkgateddeltarulefwd_chunkfwdo_chunkfwdo"],"i":[{"a":[[{"p":["_causal_conv1d_update_kernel_npu_tiled","causalconv1d"]},{"a":[[{"p":["l2norm_fwd_kernel2_loop","l2norm_fwd_kernel2"]}],[{"p":["l2norm_fwd_kernel2_loop","l2norm_fwd_kernel2"]}]]}],[{"p":["fused_gdn_gating_kernel"]}]]},{"p":["fused_sigmoid_gating_delta_rule_update_kernel","aclnnrecurrentgateddeltarule_recurrentgateddeltarule_recurrentgateddeltarule","chunk_gated_delta_rule_fwd_kernel_h_blockdim64","chunk_fwd_kernel_o","aclnnchunkgateddeltarulefwd_chunkgateddeltarulefwdprepare_chunkgateddeltarulefwdprepare","aclnnchunkgateddeltarulefwd_chunkfwdh_chunkfwdh","aclnnchunkgateddeltarulefwd_chunkfwdo_chunkfwdo"]}]},{"p":["_layer_norm_fwd_1pass_kernel_npu_0","_layer_norm_fwd_1pass_kernel_npu"]},{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["addrmsnormbias","aclnnaddrmsnorm_addrmsnorm_addrmsnorm","aclnnaddrmsnormdynamicmxquant_addrmsnormdynamicmxquant_addrmsnormdynamicmxquant","aclnnrmsnormdynamicmxquant_rmsnormdynamicmxquant_rmsnormdynamicmxquant"]},{"a":[[{"a":[[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["swiglu"]},{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3"]}],[{"p":["aclnnmatmul_matmulv3common_matmulv3"]},{"p":["aclnnsigmoid_sigmoidaicore_sigmoid"]}]]},{"p":["aclnnmul_mulaicore_mul"]}],[{"p":["aclnnmatmulweightnz_matmulv3common_matmulv3"]},{"p":["moegatingtopk","aclnnmoegatingtopk_moegatingtopk_moegatingtopk"]},{"p":["aclnngroupedmatmulv5_groupedmatmul_groupedmatmul","aclnngroupedmatmulswigluquantweightnzv2_groupedmatmulswigluquantv2_groupedmatmulswigluquantv2"]},{"p":["swiglu"]},{"p":["aclnngroupedmatmulv5_groupedmatmul_groupedmatmul","aclnngroupedmatmulweightnz_groupedmatmul_groupedmatmul"]}]]},{"p":["aclnnforeachaddlistv2_foreachaddlistv2_foreachaddlist"]}]},{"from":16,"to":16,"attn":"full","mlp":"moe","engram":false,"steps":[{"p":["addrmsnormbias","aclnnaddrmsnorm_addrmsnorm_addrmsnorm","aclnnaddrmsnormdynamicmxquant_addrmsnormdynamicmxquant_addrmsnormdynamicmxquant","aclnnrmsnormdynamicmxquant_rmsnormdynamicmxquant_rmsnormdynamicmxquant"]},{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["split_qkv_rmsnorm_mrope_kernel_0","split_qkv_rmsnorm_mrope_kernel"]},{"a":[[{"p":["reshapeandcachendkernel","aclnnscatterpakvcache_scatterpakvcache_scatterpakvcache"]},{"p":["fusedinferattentionscore"]}],[{"p":["aclnnsigmoid_sigmoidaicore_sigmoid"]}]]},{"p":["aclnnmul_mulaicore_mul"]},{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["addrmsnormbias","aclnnaddrmsnorm_addrmsnorm_addrmsnorm","aclnnaddrmsnormdynamicmxquant_addrmsnormdynamicmxquant_addrmsnormdynamicmxquant","aclnnrmsnormdynamicmxquant_rmsnormdynamicmxquant_rmsnormdynamicmxquant"]},{"a":[[{"a":[[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["swiglu"]},{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3"]}],[{"p":["aclnnmatmul_matmulv3common_matmulv3"]},{"p":["aclnnsigmoid_sigmoidaicore_sigmoid"]}]]},{"p":["aclnnmul_mulaicore_mul"]}],[{"p":["aclnnmatmulweightnz_matmulv3common_matmulv3"]},{"p":["moegatingtopk","aclnnmoegatingtopk_moegatingtopk_moegatingtopk"]},{"p":["aclnngroupedmatmulv5_groupedmatmul_groupedmatmul","aclnngroupedmatmulswigluquantweightnzv2_groupedmatmulswigluquantv2_groupedmatmulswigluquantv2"]},{"p":["swiglu"]},{"p":["aclnngroupedmatmulv5_groupedmatmul_groupedmatmul","aclnngroupedmatmulweightnz_groupedmatmul_groupedmatmul"]}]]},{"p":["aclnnforeachaddlistv2_foreachaddlistv2_foreachaddlist"]}]},{"from":17,"to":19,"attn":"gdn","mlp":"moe","engram":false,"steps":[{"p":["addrmsnormbias","aclnnaddrmsnorm_addrmsnorm_addrmsnorm","aclnnaddrmsnormdynamicmxquant_addrmsnormdynamicmxquant_addrmsnormdynamicmxquant","aclnnrmsnormdynamicmxquant_rmsnormdynamicmxquant_rmsnormdynamicmxquant"]},{"a":[[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3"]}],[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3"]}]]},{"p":["fused_sigmoid_gating_delta_rule_update_kernel","aclnnrecurrentgateddeltarule_recurrentgateddeltarule_recurrentgateddeltarule","chunk_gated_delta_rule_fwd_kernel_h_blockdim64","chunk_fwd_kernel_o","aclnnchunkgateddeltarulefwd_chunkgateddeltarulefwdprepare_chunkgateddeltarulefwdprepare","aclnnchunkgateddeltarulefwd_chunkfwdh_chunkfwdh","aclnnchunkgateddeltarulefwd_chunkfwdo_chunkfwdo"],"i":[{"a":[[{"p":["_causal_conv1d_update_kernel_npu_tiled","causalconv1d"]},{"a":[[{"p":["l2norm_fwd_kernel2_loop","l2norm_fwd_kernel2"]}],[{"p":["l2norm_fwd_kernel2_loop","l2norm_fwd_kernel2"]}]]}],[{"p":["fused_gdn_gating_kernel"]}]]},{"p":["fused_sigmoid_gating_delta_rule_update_kernel","aclnnrecurrentgateddeltarule_recurrentgateddeltarule_recurrentgateddeltarule","chunk_gated_delta_rule_fwd_kernel_h_blockdim64","chunk_fwd_kernel_o","aclnnchunkgateddeltarulefwd_chunkgateddeltarulefwdprepare_chunkgateddeltarulefwdprepare","aclnnchunkgateddeltarulefwd_chunkfwdh_chunkfwdh","aclnnchunkgateddeltarulefwd_chunkfwdo_chunkfwdo"]}]},{"p":["_layer_norm_fwd_1pass_kernel_npu_0","_layer_norm_fwd_1pass_kernel_npu"]},{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["addrmsnormbias","aclnnaddrmsnorm_addrmsnorm_addrmsnorm","aclnnaddrmsnormdynamicmxquant_addrmsnormdynamicmxquant_addrmsnormdynamicmxquant","aclnnrmsnormdynamicmxquant_rmsnormdynamicmxquant_rmsnormdynamicmxquant"]},{"a":[[{"a":[[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["swiglu"]},{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3"]}],[{"p":["aclnnmatmul_matmulv3common_matmulv3"]},{"p":["aclnnsigmoid_sigmoidaicore_sigmoid"]}]]},{"p":["aclnnmul_mulaicore_mul"]}],[{"p":["aclnnmatmulweightnz_matmulv3common_matmulv3"]},{"p":["moegatingtopk","aclnnmoegatingtopk_moegatingtopk_moegatingtopk"]},{"p":["aclnngroupedmatmulv5_groupedmatmul_groupedmatmul","aclnngroupedmatmulswigluquantweightnzv2_groupedmatmulswigluquantv2_groupedmatmulswigluquantv2"]},{"p":["swiglu"]},{"p":["aclnngroupedmatmulv5_groupedmatmul_groupedmatmul","aclnngroupedmatmulweightnz_groupedmatmul_groupedmatmul"]}]]},{"p":["aclnnforeachaddlistv2_foreachaddlistv2_foreachaddlist"]}]},{"from":20,"to":20,"attn":"full","mlp":"moe","engram":false,"steps":[{"p":["addrmsnormbias","aclnnaddrmsnorm_addrmsnorm_addrmsnorm","aclnnaddrmsnormdynamicmxquant_addrmsnormdynamicmxquant_addrmsnormdynamicmxquant","aclnnrmsnormdynamicmxquant_rmsnormdynamicmxquant_rmsnormdynamicmxquant"]},{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["split_qkv_rmsnorm_mrope_kernel_0","split_qkv_rmsnorm_mrope_kernel"]},{"a":[[{"p":["reshapeandcachendkernel","aclnnscatterpakvcache_scatterpakvcache_scatterpakvcache"]},{"p":["fusedinferattentionscore"]}],[{"p":["aclnnsigmoid_sigmoidaicore_sigmoid"]}]]},{"p":["aclnnmul_mulaicore_mul"]},{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["addrmsnormbias","aclnnaddrmsnorm_addrmsnorm_addrmsnorm","aclnnaddrmsnormdynamicmxquant_addrmsnormdynamicmxquant_addrmsnormdynamicmxquant","aclnnrmsnormdynamicmxquant_rmsnormdynamicmxquant_rmsnormdynamicmxquant"]},{"a":[[{"a":[[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["swiglu"]},{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3"]}],[{"p":["aclnnmatmul_matmulv3common_matmulv3"]},{"p":["aclnnsigmoid_sigmoidaicore_sigmoid"]}]]},{"p":["aclnnmul_mulaicore_mul"]}],[{"p":["aclnnmatmulweightnz_matmulv3common_matmulv3"]},{"p":["moegatingtopk","aclnnmoegatingtopk_moegatingtopk_moegatingtopk"]},{"p":["aclnngroupedmatmulv5_groupedmatmul_groupedmatmul","aclnngroupedmatmulswigluquantweightnzv2_groupedmatmulswigluquantv2_groupedmatmulswigluquantv2"]},{"p":["swiglu"]},{"p":["aclnngroupedmatmulv5_groupedmatmul_groupedmatmul","aclnngroupedmatmulweightnz_groupedmatmul_groupedmatmul"]}]]},{"p":["aclnnforeachaddlistv2_foreachaddlistv2_foreachaddlist"]}]},{"from":21,"to":23,"attn":"gdn","mlp":"moe","engram":false,"steps":[{"p":["addrmsnormbias","aclnnaddrmsnorm_addrmsnorm_addrmsnorm","aclnnaddrmsnormdynamicmxquant_addrmsnormdynamicmxquant_addrmsnormdynamicmxquant","aclnnrmsnormdynamicmxquant_rmsnormdynamicmxquant_rmsnormdynamicmxquant"]},{"a":[[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3"]}],[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3"]}]]},{"p":["fused_sigmoid_gating_delta_rule_update_kernel","aclnnrecurrentgateddeltarule_recurrentgateddeltarule_recurrentgateddeltarule","chunk_gated_delta_rule_fwd_kernel_h_blockdim64","chunk_fwd_kernel_o","aclnnchunkgateddeltarulefwd_chunkgateddeltarulefwdprepare_chunkgateddeltarulefwdprepare","aclnnchunkgateddeltarulefwd_chunkfwdh_chunkfwdh","aclnnchunkgateddeltarulefwd_chunkfwdo_chunkfwdo"],"i":[{"a":[[{"p":["_causal_conv1d_update_kernel_npu_tiled","causalconv1d"]},{"a":[[{"p":["l2norm_fwd_kernel2_loop","l2norm_fwd_kernel2"]}],[{"p":["l2norm_fwd_kernel2_loop","l2norm_fwd_kernel2"]}]]}],[{"p":["fused_gdn_gating_kernel"]}]]},{"p":["fused_sigmoid_gating_delta_rule_update_kernel","aclnnrecurrentgateddeltarule_recurrentgateddeltarule_recurrentgateddeltarule","chunk_gated_delta_rule_fwd_kernel_h_blockdim64","chunk_fwd_kernel_o","aclnnchunkgateddeltarulefwd_chunkgateddeltarulefwdprepare_chunkgateddeltarulefwdprepare","aclnnchunkgateddeltarulefwd_chunkfwdh_chunkfwdh","aclnnchunkgateddeltarulefwd_chunkfwdo_chunkfwdo"]}]},{"p":["_layer_norm_fwd_1pass_kernel_npu_0","_layer_norm_fwd_1pass_kernel_npu"]},{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["addrmsnormbias","aclnnaddrmsnorm_addrmsnorm_addrmsnorm","aclnnaddrmsnormdynamicmxquant_addrmsnormdynamicmxquant_addrmsnormdynamicmxquant","aclnnrmsnormdynamicmxquant_rmsnormdynamicmxquant_rmsnormdynamicmxquant"]},{"a":[[{"a":[[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["swiglu"]},{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3"]}],[{"p":["aclnnmatmul_matmulv3common_matmulv3"]},{"p":["aclnnsigmoid_sigmoidaicore_sigmoid"]}]]},{"p":["aclnnmul_mulaicore_mul"]}],[{"p":["aclnnmatmulweightnz_matmulv3common_matmulv3"]},{"p":["moegatingtopk","aclnnmoegatingtopk_moegatingtopk_moegatingtopk"]},{"p":["aclnngroupedmatmulv5_groupedmatmul_groupedmatmul","aclnngroupedmatmulswigluquantweightnzv2_groupedmatmulswigluquantv2_groupedmatmulswigluquantv2"]},{"p":["swiglu"]},{"p":["aclnngroupedmatmulv5_groupedmatmul_groupedmatmul","aclnngroupedmatmulweightnz_groupedmatmul_groupedmatmul"]}]]},{"p":["aclnnforeachaddlistv2_foreachaddlistv2_foreachaddlist"]}]},{"from":24,"to":24,"attn":"full","mlp":"moe","engram":false,"steps":[{"p":["addrmsnormbias","aclnnaddrmsnorm_addrmsnorm_addrmsnorm","aclnnaddrmsnormdynamicmxquant_addrmsnormdynamicmxquant_addrmsnormdynamicmxquant","aclnnrmsnormdynamicmxquant_rmsnormdynamicmxquant_rmsnormdynamicmxquant"]},{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["split_qkv_rmsnorm_mrope_kernel_0","split_qkv_rmsnorm_mrope_kernel"]},{"a":[[{"p":["reshapeandcachendkernel","aclnnscatterpakvcache_scatterpakvcache_scatterpakvcache"]},{"p":["fusedinferattentionscore"]}],[{"p":["aclnnsigmoid_sigmoidaicore_sigmoid"]}]]},{"p":["aclnnmul_mulaicore_mul"]},{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["addrmsnormbias","aclnnaddrmsnorm_addrmsnorm_addrmsnorm","aclnnaddrmsnormdynamicmxquant_addrmsnormdynamicmxquant_addrmsnormdynamicmxquant","aclnnrmsnormdynamicmxquant_rmsnormdynamicmxquant_rmsnormdynamicmxquant"]},{"a":[[{"a":[[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["swiglu"]},{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3"]}],[{"p":["aclnnmatmul_matmulv3common_matmulv3"]},{"p":["aclnnsigmoid_sigmoidaicore_sigmoid"]}]]},{"p":["aclnnmul_mulaicore_mul"]}],[{"p":["aclnnmatmulweightnz_matmulv3common_matmulv3"]},{"p":["moegatingtopk","aclnnmoegatingtopk_moegatingtopk_moegatingtopk"]},{"p":["aclnngroupedmatmulv5_groupedmatmul_groupedmatmul","aclnngroupedmatmulswigluquantweightnzv2_groupedmatmulswigluquantv2_groupedmatmulswigluquantv2"]},{"p":["swiglu"]},{"p":["aclnngroupedmatmulv5_groupedmatmul_groupedmatmul","aclnngroupedmatmulweightnz_groupedmatmul_groupedmatmul"]}]]},{"p":["aclnnforeachaddlistv2_foreachaddlistv2_foreachaddlist"]}]},{"from":25,"to":27,"attn":"gdn","mlp":"moe","engram":false,"steps":[{"p":["addrmsnormbias","aclnnaddrmsnorm_addrmsnorm_addrmsnorm","aclnnaddrmsnormdynamicmxquant_addrmsnormdynamicmxquant_addrmsnormdynamicmxquant","aclnnrmsnormdynamicmxquant_rmsnormdynamicmxquant_rmsnormdynamicmxquant"]},{"a":[[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3"]}],[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3"]}]]},{"p":["fused_sigmoid_gating_delta_rule_update_kernel","aclnnrecurrentgateddeltarule_recurrentgateddeltarule_recurrentgateddeltarule","chunk_gated_delta_rule_fwd_kernel_h_blockdim64","chunk_fwd_kernel_o","aclnnchunkgateddeltarulefwd_chunkgateddeltarulefwdprepare_chunkgateddeltarulefwdprepare","aclnnchunkgateddeltarulefwd_chunkfwdh_chunkfwdh","aclnnchunkgateddeltarulefwd_chunkfwdo_chunkfwdo"],"i":[{"a":[[{"p":["_causal_conv1d_update_kernel_npu_tiled","causalconv1d"]},{"a":[[{"p":["l2norm_fwd_kernel2_loop","l2norm_fwd_kernel2"]}],[{"p":["l2norm_fwd_kernel2_loop","l2norm_fwd_kernel2"]}]]}],[{"p":["fused_gdn_gating_kernel"]}]]},{"p":["fused_sigmoid_gating_delta_rule_update_kernel","aclnnrecurrentgateddeltarule_recurrentgateddeltarule_recurrentgateddeltarule","chunk_gated_delta_rule_fwd_kernel_h_blockdim64","chunk_fwd_kernel_o","aclnnchunkgateddeltarulefwd_chunkgateddeltarulefwdprepare_chunkgateddeltarulefwdprepare","aclnnchunkgateddeltarulefwd_chunkfwdh_chunkfwdh","aclnnchunkgateddeltarulefwd_chunkfwdo_chunkfwdo"]}]},{"p":["_layer_norm_fwd_1pass_kernel_npu_0","_layer_norm_fwd_1pass_kernel_npu"]},{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["addrmsnormbias","aclnnaddrmsnorm_addrmsnorm_addrmsnorm","aclnnaddrmsnormdynamicmxquant_addrmsnormdynamicmxquant_addrmsnormdynamicmxquant","aclnnrmsnormdynamicmxquant_rmsnormdynamicmxquant_rmsnormdynamicmxquant"]},{"a":[[{"a":[[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["swiglu"]},{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3"]}],[{"p":["aclnnmatmul_matmulv3common_matmulv3"]},{"p":["aclnnsigmoid_sigmoidaicore_sigmoid"]}]]},{"p":["aclnnmul_mulaicore_mul"]}],[{"p":["aclnnmatmulweightnz_matmulv3common_matmulv3"]},{"p":["moegatingtopk","aclnnmoegatingtopk_moegatingtopk_moegatingtopk"]},{"p":["aclnngroupedmatmulv5_groupedmatmul_groupedmatmul","aclnngroupedmatmulswigluquantweightnzv2_groupedmatmulswigluquantv2_groupedmatmulswigluquantv2"]},{"p":["swiglu"]},{"p":["aclnngroupedmatmulv5_groupedmatmul_groupedmatmul","aclnngroupedmatmulweightnz_groupedmatmul_groupedmatmul"]}]]},{"p":["aclnnforeachaddlistv2_foreachaddlistv2_foreachaddlist"]}]},{"from":28,"to":28,"attn":"full","mlp":"moe","engram":false,"steps":[{"p":["addrmsnormbias","aclnnaddrmsnorm_addrmsnorm_addrmsnorm","aclnnaddrmsnormdynamicmxquant_addrmsnormdynamicmxquant_addrmsnormdynamicmxquant","aclnnrmsnormdynamicmxquant_rmsnormdynamicmxquant_rmsnormdynamicmxquant"]},{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["split_qkv_rmsnorm_mrope_kernel_0","split_qkv_rmsnorm_mrope_kernel"]},{"a":[[{"p":["reshapeandcachendkernel","aclnnscatterpakvcache_scatterpakvcache_scatterpakvcache"]},{"p":["fusedinferattentionscore"]}],[{"p":["aclnnsigmoid_sigmoidaicore_sigmoid"]}]]},{"p":["aclnnmul_mulaicore_mul"]},{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["addrmsnormbias","aclnnaddrmsnorm_addrmsnorm_addrmsnorm","aclnnaddrmsnormdynamicmxquant_addrmsnormdynamicmxquant_addrmsnormdynamicmxquant","aclnnrmsnormdynamicmxquant_rmsnormdynamicmxquant_rmsnormdynamicmxquant"]},{"a":[[{"a":[[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["swiglu"]},{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3"]}],[{"p":["aclnnmatmul_matmulv3common_matmulv3"]},{"p":["aclnnsigmoid_sigmoidaicore_sigmoid"]}]]},{"p":["aclnnmul_mulaicore_mul"]}],[{"p":["aclnnmatmulweightnz_matmulv3common_matmulv3"]},{"p":["moegatingtopk","aclnnmoegatingtopk_moegatingtopk_moegatingtopk"]},{"p":["aclnngroupedmatmulv5_groupedmatmul_groupedmatmul","aclnngroupedmatmulswigluquantweightnzv2_groupedmatmulswigluquantv2_groupedmatmulswigluquantv2"]},{"p":["swiglu"]},{"p":["aclnngroupedmatmulv5_groupedmatmul_groupedmatmul","aclnngroupedmatmulweightnz_groupedmatmul_groupedmatmul"]}]]},{"p":["aclnnforeachaddlistv2_foreachaddlistv2_foreachaddlist"]}]},{"from":29,"to":31,"attn":"gdn","mlp":"moe","engram":false,"steps":[{"p":["addrmsnormbias","aclnnaddrmsnorm_addrmsnorm_addrmsnorm","aclnnaddrmsnormdynamicmxquant_addrmsnormdynamicmxquant_addrmsnormdynamicmxquant","aclnnrmsnormdynamicmxquant_rmsnormdynamicmxquant_rmsnormdynamicmxquant"]},{"a":[[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3"]}],[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3"]}]]},{"p":["fused_sigmoid_gating_delta_rule_update_kernel","aclnnrecurrentgateddeltarule_recurrentgateddeltarule_recurrentgateddeltarule","chunk_gated_delta_rule_fwd_kernel_h_blockdim64","chunk_fwd_kernel_o","aclnnchunkgateddeltarulefwd_chunkgateddeltarulefwdprepare_chunkgateddeltarulefwdprepare","aclnnchunkgateddeltarulefwd_chunkfwdh_chunkfwdh","aclnnchunkgateddeltarulefwd_chunkfwdo_chunkfwdo"],"i":[{"a":[[{"p":["_causal_conv1d_update_kernel_npu_tiled","causalconv1d"]},{"a":[[{"p":["l2norm_fwd_kernel2_loop","l2norm_fwd_kernel2"]}],[{"p":["l2norm_fwd_kernel2_loop","l2norm_fwd_kernel2"]}]]}],[{"p":["fused_gdn_gating_kernel"]}]]},{"p":["fused_sigmoid_gating_delta_rule_update_kernel","aclnnrecurrentgateddeltarule_recurrentgateddeltarule_recurrentgateddeltarule","chunk_gated_delta_rule_fwd_kernel_h_blockdim64","chunk_fwd_kernel_o","aclnnchunkgateddeltarulefwd_chunkgateddeltarulefwdprepare_chunkgateddeltarulefwdprepare","aclnnchunkgateddeltarulefwd_chunkfwdh_chunkfwdh","aclnnchunkgateddeltarulefwd_chunkfwdo_chunkfwdo"]}]},{"p":["_layer_norm_fwd_1pass_kernel_npu_0","_layer_norm_fwd_1pass_kernel_npu"]},{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["addrmsnormbias","aclnnaddrmsnorm_addrmsnorm_addrmsnorm","aclnnaddrmsnormdynamicmxquant_addrmsnormdynamicmxquant_addrmsnormdynamicmxquant","aclnnrmsnormdynamicmxquant_rmsnormdynamicmxquant_rmsnormdynamicmxquant"]},{"a":[[{"a":[[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["swiglu"]},{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3"]}],[{"p":["aclnnmatmul_matmulv3common_matmulv3"]},{"p":["aclnnsigmoid_sigmoidaicore_sigmoid"]}]]},{"p":["aclnnmul_mulaicore_mul"]}],[{"p":["aclnnmatmulweightnz_matmulv3common_matmulv3"]},{"p":["moegatingtopk","aclnnmoegatingtopk_moegatingtopk_moegatingtopk"]},{"p":["aclnngroupedmatmulv5_groupedmatmul_groupedmatmul","aclnngroupedmatmulswigluquantweightnzv2_groupedmatmulswigluquantv2_groupedmatmulswigluquantv2"]},{"p":["swiglu"]},{"p":["aclnngroupedmatmulv5_groupedmatmul_groupedmatmul","aclnngroupedmatmulweightnz_groupedmatmul_groupedmatmul"]}]]},{"p":["aclnnforeachaddlistv2_foreachaddlistv2_foreachaddlist"]}]},{"from":32,"to":32,"attn":"full","mlp":"moe","engram":false,"steps":[{"p":["addrmsnormbias","aclnnaddrmsnorm_addrmsnorm_addrmsnorm","aclnnaddrmsnormdynamicmxquant_addrmsnormdynamicmxquant_addrmsnormdynamicmxquant","aclnnrmsnormdynamicmxquant_rmsnormdynamicmxquant_rmsnormdynamicmxquant"]},{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["split_qkv_rmsnorm_mrope_kernel_0","split_qkv_rmsnorm_mrope_kernel"]},{"a":[[{"p":["reshapeandcachendkernel","aclnnscatterpakvcache_scatterpakvcache_scatterpakvcache"]},{"p":["fusedinferattentionscore"]}],[{"p":["aclnnsigmoid_sigmoidaicore_sigmoid"]}]]},{"p":["aclnnmul_mulaicore_mul"]},{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["addrmsnormbias","aclnnaddrmsnorm_addrmsnorm_addrmsnorm","aclnnaddrmsnormdynamicmxquant_addrmsnormdynamicmxquant_addrmsnormdynamicmxquant","aclnnrmsnormdynamicmxquant_rmsnormdynamicmxquant_rmsnormdynamicmxquant"]},{"a":[[{"a":[[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["swiglu"]},{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3"]}],[{"p":["aclnnmatmul_matmulv3common_matmulv3"]},{"p":["aclnnsigmoid_sigmoidaicore_sigmoid"]}]]},{"p":["aclnnmul_mulaicore_mul"]}],[{"p":["aclnnmatmulweightnz_matmulv3common_matmulv3"]},{"p":["moegatingtopk","aclnnmoegatingtopk_moegatingtopk_moegatingtopk"]},{"p":["aclnngroupedmatmulv5_groupedmatmul_groupedmatmul","aclnngroupedmatmulswigluquantweightnzv2_groupedmatmulswigluquantv2_groupedmatmulswigluquantv2"]},{"p":["swiglu"]},{"p":["aclnngroupedmatmulv5_groupedmatmul_groupedmatmul","aclnngroupedmatmulweightnz_groupedmatmul_groupedmatmul"]}]]},{"p":["aclnnforeachaddlistv2_foreachaddlistv2_foreachaddlist"]}]},{"from":33,"to":35,"attn":"gdn","mlp":"moe","engram":false,"steps":[{"p":["addrmsnormbias","aclnnaddrmsnorm_addrmsnorm_addrmsnorm","aclnnaddrmsnormdynamicmxquant_addrmsnormdynamicmxquant_addrmsnormdynamicmxquant","aclnnrmsnormdynamicmxquant_rmsnormdynamicmxquant_rmsnormdynamicmxquant"]},{"a":[[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3"]}],[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3"]}]]},{"p":["fused_sigmoid_gating_delta_rule_update_kernel","aclnnrecurrentgateddeltarule_recurrentgateddeltarule_recurrentgateddeltarule","chunk_gated_delta_rule_fwd_kernel_h_blockdim64","chunk_fwd_kernel_o","aclnnchunkgateddeltarulefwd_chunkgateddeltarulefwdprepare_chunkgateddeltarulefwdprepare","aclnnchunkgateddeltarulefwd_chunkfwdh_chunkfwdh","aclnnchunkgateddeltarulefwd_chunkfwdo_chunkfwdo"],"i":[{"a":[[{"p":["_causal_conv1d_update_kernel_npu_tiled","causalconv1d"]},{"a":[[{"p":["l2norm_fwd_kernel2_loop","l2norm_fwd_kernel2"]}],[{"p":["l2norm_fwd_kernel2_loop","l2norm_fwd_kernel2"]}]]}],[{"p":["fused_gdn_gating_kernel"]}]]},{"p":["fused_sigmoid_gating_delta_rule_update_kernel","aclnnrecurrentgateddeltarule_recurrentgateddeltarule_recurrentgateddeltarule","chunk_gated_delta_rule_fwd_kernel_h_blockdim64","chunk_fwd_kernel_o","aclnnchunkgateddeltarulefwd_chunkgateddeltarulefwdprepare_chunkgateddeltarulefwdprepare","aclnnchunkgateddeltarulefwd_chunkfwdh_chunkfwdh","aclnnchunkgateddeltarulefwd_chunkfwdo_chunkfwdo"]}]},{"p":["_layer_norm_fwd_1pass_kernel_npu_0","_layer_norm_fwd_1pass_kernel_npu"]},{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["addrmsnormbias","aclnnaddrmsnorm_addrmsnorm_addrmsnorm","aclnnaddrmsnormdynamicmxquant_addrmsnormdynamicmxquant_addrmsnormdynamicmxquant","aclnnrmsnormdynamicmxquant_rmsnormdynamicmxquant_rmsnormdynamicmxquant"]},{"a":[[{"a":[[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["swiglu"]},{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3"]}],[{"p":["aclnnmatmul_matmulv3common_matmulv3"]},{"p":["aclnnsigmoid_sigmoidaicore_sigmoid"]}]]},{"p":["aclnnmul_mulaicore_mul"]}],[{"p":["aclnnmatmulweightnz_matmulv3common_matmulv3"]},{"p":["moegatingtopk","aclnnmoegatingtopk_moegatingtopk_moegatingtopk"]},{"p":["aclnngroupedmatmulv5_groupedmatmul_groupedmatmul","aclnngroupedmatmulswigluquantweightnzv2_groupedmatmulswigluquantv2_groupedmatmulswigluquantv2"]},{"p":["swiglu"]},{"p":["aclnngroupedmatmulv5_groupedmatmul_groupedmatmul","aclnngroupedmatmulweightnz_groupedmatmul_groupedmatmul"]}]]},{"p":["aclnnforeachaddlistv2_foreachaddlistv2_foreachaddlist"]}]},{"from":36,"to":36,"attn":"full","mlp":"moe","engram":false,"steps":[{"p":["addrmsnormbias","aclnnaddrmsnorm_addrmsnorm_addrmsnorm","aclnnaddrmsnormdynamicmxquant_addrmsnormdynamicmxquant_addrmsnormdynamicmxquant","aclnnrmsnormdynamicmxquant_rmsnormdynamicmxquant_rmsnormdynamicmxquant"]},{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["split_qkv_rmsnorm_mrope_kernel_0","split_qkv_rmsnorm_mrope_kernel"]},{"a":[[{"p":["reshapeandcachendkernel","aclnnscatterpakvcache_scatterpakvcache_scatterpakvcache"]},{"p":["fusedinferattentionscore"]}],[{"p":["aclnnsigmoid_sigmoidaicore_sigmoid"]}]]},{"p":["aclnnmul_mulaicore_mul"]},{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["addrmsnormbias","aclnnaddrmsnorm_addrmsnorm_addrmsnorm","aclnnaddrmsnormdynamicmxquant_addrmsnormdynamicmxquant_addrmsnormdynamicmxquant","aclnnrmsnormdynamicmxquant_rmsnormdynamicmxquant_rmsnormdynamicmxquant"]},{"a":[[{"a":[[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["swiglu"]},{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3"]}],[{"p":["aclnnmatmul_matmulv3common_matmulv3"]},{"p":["aclnnsigmoid_sigmoidaicore_sigmoid"]}]]},{"p":["aclnnmul_mulaicore_mul"]}],[{"p":["aclnnmatmulweightnz_matmulv3common_matmulv3"]},{"p":["moegatingtopk","aclnnmoegatingtopk_moegatingtopk_moegatingtopk"]},{"p":["aclnngroupedmatmulv5_groupedmatmul_groupedmatmul","aclnngroupedmatmulswigluquantweightnzv2_groupedmatmulswigluquantv2_groupedmatmulswigluquantv2"]},{"p":["swiglu"]},{"p":["aclnngroupedmatmulv5_groupedmatmul_groupedmatmul","aclnngroupedmatmulweightnz_groupedmatmul_groupedmatmul"]}]]},{"p":["aclnnforeachaddlistv2_foreachaddlistv2_foreachaddlist"]}]},{"from":37,"to":39,"attn":"gdn","mlp":"moe","engram":false,"steps":[{"p":["addrmsnormbias","aclnnaddrmsnorm_addrmsnorm_addrmsnorm","aclnnaddrmsnormdynamicmxquant_addrmsnormdynamicmxquant_addrmsnormdynamicmxquant","aclnnrmsnormdynamicmxquant_rmsnormdynamicmxquant_rmsnormdynamicmxquant"]},{"a":[[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3"]}],[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3"]}]]},{"p":["fused_sigmoid_gating_delta_rule_update_kernel","aclnnrecurrentgateddeltarule_recurrentgateddeltarule_recurrentgateddeltarule","chunk_gated_delta_rule_fwd_kernel_h_blockdim64","chunk_fwd_kernel_o","aclnnchunkgateddeltarulefwd_chunkgateddeltarulefwdprepare_chunkgateddeltarulefwdprepare","aclnnchunkgateddeltarulefwd_chunkfwdh_chunkfwdh","aclnnchunkgateddeltarulefwd_chunkfwdo_chunkfwdo"],"i":[{"a":[[{"p":["_causal_conv1d_update_kernel_npu_tiled","causalconv1d"]},{"a":[[{"p":["l2norm_fwd_kernel2_loop","l2norm_fwd_kernel2"]}],[{"p":["l2norm_fwd_kernel2_loop","l2norm_fwd_kernel2"]}]]}],[{"p":["fused_gdn_gating_kernel"]}]]},{"p":["fused_sigmoid_gating_delta_rule_update_kernel","aclnnrecurrentgateddeltarule_recurrentgateddeltarule_recurrentgateddeltarule","chunk_gated_delta_rule_fwd_kernel_h_blockdim64","chunk_fwd_kernel_o","aclnnchunkgateddeltarulefwd_chunkgateddeltarulefwdprepare_chunkgateddeltarulefwdprepare","aclnnchunkgateddeltarulefwd_chunkfwdh_chunkfwdh","aclnnchunkgateddeltarulefwd_chunkfwdo_chunkfwdo"]}]},{"p":["_layer_norm_fwd_1pass_kernel_npu_0","_layer_norm_fwd_1pass_kernel_npu"]},{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["addrmsnormbias","aclnnaddrmsnorm_addrmsnorm_addrmsnorm","aclnnaddrmsnormdynamicmxquant_addrmsnormdynamicmxquant_addrmsnormdynamicmxquant","aclnnrmsnormdynamicmxquant_rmsnormdynamicmxquant_rmsnormdynamicmxquant"]},{"a":[[{"a":[[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["swiglu"]},{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3"]}],[{"p":["aclnnmatmul_matmulv3common_matmulv3"]},{"p":["aclnnsigmoid_sigmoidaicore_sigmoid"]}]]},{"p":["aclnnmul_mulaicore_mul"]}],[{"p":["aclnnmatmulweightnz_matmulv3common_matmulv3"]},{"p":["moegatingtopk","aclnnmoegatingtopk_moegatingtopk_moegatingtopk"]},{"p":["aclnngroupedmatmulv5_groupedmatmul_groupedmatmul","aclnngroupedmatmulswigluquantweightnzv2_groupedmatmulswigluquantv2_groupedmatmulswigluquantv2"]},{"p":["swiglu"]},{"p":["aclnngroupedmatmulv5_groupedmatmul_groupedmatmul","aclnngroupedmatmulweightnz_groupedmatmul_groupedmatmul"]}]]},{"p":["aclnnforeachaddlistv2_foreachaddlistv2_foreachaddlist"]}]},{"from":40,"to":40,"attn":"full","mlp":"moe","engram":false,"steps":[{"p":["addrmsnormbias","aclnnaddrmsnorm_addrmsnorm_addrmsnorm","aclnnaddrmsnormdynamicmxquant_addrmsnormdynamicmxquant_addrmsnormdynamicmxquant","aclnnrmsnormdynamicmxquant_rmsnormdynamicmxquant_rmsnormdynamicmxquant"]},{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["split_qkv_rmsnorm_mrope_kernel_0","split_qkv_rmsnorm_mrope_kernel"]},{"a":[[{"p":["reshapeandcachendkernel","aclnnscatterpakvcache_scatterpakvcache_scatterpakvcache"]},{"p":["fusedinferattentionscore"]}],[{"p":["aclnnsigmoid_sigmoidaicore_sigmoid"]}]]},{"p":["aclnnmul_mulaicore_mul"]},{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["addrmsnormbias","aclnnaddrmsnorm_addrmsnorm_addrmsnorm","aclnnaddrmsnormdynamicmxquant_addrmsnormdynamicmxquant_addrmsnormdynamicmxquant","aclnnrmsnormdynamicmxquant_rmsnormdynamicmxquant_rmsnormdynamicmxquant"]},{"a":[[{"a":[[{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3"]},{"p":["swiglu"]},{"p":["aclnnmatmul_matmulcommon_matmulv2","aclnnquantmatmulweightnz_quantbatchmatmulv3_quantbatchmatmulv3"]}],[{"p":["aclnnmatmul_matmulv3common_matmulv3"]},{"p":["aclnnsigmoid_sigmoidaicore_sigmoid"]}]]},{"p":["aclnnmul_mulaicore_mul"]}],[{"p":["aclnnmatmulweightnz_matmulv3common_matmulv3"]},{"p":["moegatingtopk","aclnnmoegatingtopk_moegatingtopk_moegatingtopk"]},{"p":["aclnngroupedmatmulv5_groupedmatmul_groupedmatmul","aclnngroupedmatmulswigluquantweightnzv2_groupedmatmulswigluquantv2_groupedmatmulswigluquantv2"]},{"p":["swiglu"]},{"p":["aclnngroupedmatmulv5_groupedmatmul_groupedmatmul","aclnngroupedmatmulweightnz_groupedmatmul_groupedmatmul"]}]]},{"p":["aclnnforeachaddlistv2_foreachaddlistv2_foreachaddlist"]}]}]}];
  root.PA = root.PA || {};
  root.PA.structurePath = PATHS;
  if (typeof module !== 'undefined' && module.exports) module.exports = PATHS;
})(typeof globalThis !== 'undefined' ? globalThis : typeof window !== 'undefined' ? window : typeof self !== 'undefined' ? self : this);

/* ===== js/layer-repeat.js ===== */
/* layer-repeat.js — 先按重复出现的算子把层切开，再拿单层对结构路径。
 *
 * 切层不看模型库：某个核名以稳定间隔反复出现，间隔内的算子集合又差不多，
 * 这一段就是一层。同一层的花样再整段重复，就是同一次 chunk 里的多次前向。
 * 对路径时，融合节点命中外层 profile 即完成这一步；没命中就按 inner 顺序对。
 * parallel 的分支谁先出现都可以。核的 profiling 名称包含这条 profile 才算命中，大小写不敏感。
 */
(function (root) {
  'use strict';

  var MIN_SCORE = 0.52;
  var MIN_LEAD = 0.06;
  var MAX_REPEATS = 4096;

  function loadPaths() {
    if (root.PA && root.PA.structurePath) return root.PA.structurePath;
    if (typeof require === 'function') {
      try { return require('./structure-path.js'); } catch (e) { return null; }
    }
    return null;
  }

  function extensionsOf(paths) {
    var all = [];
    function walk(step) {
      if (!step) return;
      (step.p || []).forEach(function (n) { if (all.indexOf(n) < 0) all.push(n); });
      (step.i || []).forEach(walk);
      (step.a || []).forEach(function (branch) { branch.forEach(walk); });
    }
    (paths || []).forEach(function (model) {
      (model.segments || []).forEach(function (seg) { (seg.steps || []).forEach(walk); });
    });
    var ext = Object.create(null);
    for (var i = 0; i < all.length; i++) {
      var list = [];
      for (var j = 0; j < all.length; j++) {
        if (all[j].length > all[i].length && all[j].indexOf(all[i]) >= 0) list.push(all[j]);
      }
      if (list.length) ext[all[i]] = list;
    }
    return ext;
  }

  function segmentAt(model, layerNo) {
    var segs = model.segments || [];
    for (var i = 0; i < segs.length; i++) {
      if (layerNo >= segs[i].from && layerNo <= segs[i].to) return segs[i];
    }
    return null;
  }

  function kernelHits(kernel, needles, ext) {
    var best = '';
    for (var i = 0; i < needles.length; i++) {
      var nd = needles[i];
      if (kernel.indexOf(nd) < 0) continue;
      var longer = ext[nd];
      var shadowed = false;
      if (longer) {
        for (var j = 0; j < longer.length; j++) {
          if (kernel.indexOf(longer[j]) >= 0) { shadowed = true; break; }
        }
      }
      if (!shadowed && nd.length > best.length) best = nd;
    }
    return best;
  }

  function findHit(step, names, cursor, ext) {
    var needles = step.p;
    if (!needles || !needles.length) return -1;
    for (var i = cursor; i < names.length; i++) {
      if (kernelHits(names[i], needles, ext)) return i;
    }
    return -1;
  }

  function matchSeq(steps, names, cursor, ext) {
    var hit = 0;
    var c = cursor;
    for (var i = 0; i < steps.length; i++) {
      var got = matchStep(steps[i], names, c, ext);
      if (got.ok) {
        hit++;
        c = got.cursor;
      }
    }
    return { hit: hit, total: steps.length, cursor: c, ratio: steps.length ? hit / steps.length : 0 };
  }

  function matchStep(step, names, cursor, ext) {
    if (!step) return { ok: false, cursor: cursor };
    if (step.a) {
      var any = false;
      var maxEnd = cursor;
      for (var b = 0; b < step.a.length; b++) {
        var got = matchSeq(step.a[b], names, cursor, ext);
        if (got.total && got.ratio + 1e-9 >= 0.5) {
          any = true;
          if (got.cursor > maxEnd) maxEnd = got.cursor;
        }
      }
      return { ok: any, cursor: any ? maxEnd : cursor };
    }
    if (step.p && step.p.length) {
      var fused = findHit(step, names, cursor, ext);
      if (fused >= 0) return { ok: true, cursor: fused + 1 };
    }
    if (step.i && step.i.length) {
      var inner = matchSeq(step.i, names, cursor, ext);
      if (inner.total && inner.ratio + 1e-9 >= 0.5) return { ok: true, cursor: inner.cursor };
    }
    return { ok: false, cursor: cursor };
  }

  function matchBlock(names, steps, ext) {
    var got = matchSeq(steps, names, 0, ext || {});
    return got.ratio;
  }

  function modeGap(pos) {
    if (pos.length < 4) return null;
    var gaps = [];
    for (var i = 1; i < pos.length; i++) gaps.push(pos[i] - pos[i - 1]);
    gaps.sort(function (a, b) { return a - b; });
    var best = null;
    var j = 0;
    for (var i = 0; i < gaps.length; i++) {
      while (gaps[i] > gaps[j] * 1.28) j++;
      var len = i - j + 1;
      if (!best || len > best.len) best = { len: len, gap: gaps[(i + j) >> 1] };
    }
    if (!best || best.len < gaps.length * 0.55 || best.gap < 6) return null;
    return { gap: best.gap, frac: best.len / gaps.length };
  }

  function splitRuns(pos, gap) {
    var runs = [];
    var cur = [pos[0]];
    for (var i = 1; i < pos.length; i++) {
      var d = pos[i] - pos[i - 1];
      if (d <= gap * 1.35 && d >= gap / 1.35) cur.push(pos[i]);
      else {
        if (cur.length) runs.push(cur);
        cur = [pos[i]];
      }
    }
    if (cur.length) runs.push(cur);
    return runs;
  }

  function boundaryOffsets(run, gap, names, model, ext) {
    var seg = segmentAt(model, 1);
    var first = seg && seg.steps && seg.steps[0];
    if (!first || !run.length) return [0];
    var origin = run[Math.min(8, run.length - 1)];
    var offs = [];
    for (var off = 0; off < gap; off++) {
      var start = origin - off;
      if (start < 0) continue;
      var block = names.slice(start, Math.min(names.length, start + gap));
      if (findHit(first, block, 0, ext) === 0) offs.push(off);
      if (offs.length >= 3) break;
    }
    return offs.length ? offs : [0];
  }

  function copyBlocks(run, gap, offset, names, startLayer, nLayers) {
    if (run[0] - offset < 0) return null;
    var blocks = [];
    for (var i = 0; i < nLayers; i++) {
      var tick = startLayer + i;
      if (tick >= run.length) return null;
      var start = run[tick] - offset;
      var end = (tick + 1 < run.length ? run[tick + 1] : run[tick] + gap) - offset;
      if (start < 0 || end > names.length || end <= start) return null;
      blocks.push(names.slice(start, end));
    }
    return blocks;
  }

  function scoreModel(run, gap, offset, names, model, ext, limit) {
    var layers = model.layers;
    var copies = [];
    if (run.length === layers) copies.push(0);
    else if (run.length % layers === 0) {
      var k = run.length / layers;
      copies.push(0);
      if (k > 1) copies.push(layers);
      if (k > 2) copies.push((k - 1) * layers);
    } else return null;
    var nLayers = limit && limit < layers ? limit : layers;
    var acc = 0;
    var n = 0;
    for (var c = 0; c < copies.length; c++) {
      var blocks = copyBlocks(run, gap, offset, names, copies[c], nLayers);
      if (!blocks) return null;
      for (var i = 0; i < nLayers; i++) {
        var seg = segmentAt(model, i + 1);
        if (!seg) return null;
        acc += matchBlock(blocks[i], seg.steps, ext);
        n++;
      }
    }
    return n ? acc / n : null;
  }

  /** 第一份前向的层界：与 copyBlocks 同一套起点，时间取排序后的核。 */
  function layerCuts(run, gap, offset, timed, layers) {
    if (!run || run[0] - offset < 0) return null;
    var cuts = [];
    for (var i = 0; i < layers; i++) {
      if (i >= run.length) return null;
      var start = run[i] - offset;
      var end = (i + 1 < run.length ? run[i + 1] : run[i] + gap) - offset;
      if (start < 0 || end > timed.length || end <= start) return null;
      var s = timed[start].s;
      var e = end < timed.length ? timed[end].s
        : (timed[end - 1].e != null ? timed[end - 1].e : timed[end - 1].s);
      if (!(e > s)) e = s + 1;
      cuts.push({ s: s, e: e });
    }
    return cuts;
  }

  function analyze(timed, paths) {
    paths = paths || loadPaths();
    if (!paths || !paths.length || !timed || timed.length < 300) return null;
    var extOf = Object.create(null);
    for (var ei = 0; ei < paths.length; ei++) extOf[paths[ei].id] = extensionsOf([paths[ei]]);
    var names = new Array(timed.length);
    var count = Object.create(null);
    for (var i = 0; i < timed.length; i++) {
      var key = String(timed[i].name || '').toLowerCase();
      names[i] = key;
      count[key] = (count[key] || 0) + 1;
    }
    var layerLens = [];
    for (var li = 0; li < paths.length; li++) {
      if (layerLens.indexOf(paths[li].layers) < 0) layerLens.push(paths[li].layers);
    }
    var cap = Math.min(25000, Math.floor(names.length / 3));
    var keys = [];
    for (var name in count) {
      var c = count[name];
      if (c < 40 || c > cap) continue;
      var per = names.length / c;
      if (per < 8 || per > 500) continue;
      var fits = false;
      for (var lj = 0; lj < layerLens.length; lj++) {
        if (c % layerLens[lj] === 0 && c / layerLens[lj] <= MAX_REPEATS) { fits = true; break; }
      }
      if (fits) keys.push(name);
    }
    var posOf = Object.create(null);
    keys.forEach(function (k) { posOf[k] = []; });
    for (var p = 0; p < names.length; p++) {
      var bucket = posOf[names[p]];
      if (bucket) bucket.push(p);
    }

    var ticks = [];
    for (var t = 0; t < keys.length; t++) {
      var pos = posOf[keys[t]];
      var mode = modeGap(pos);
      if (!mode) continue;
      var runs = splitRuns(pos, mode.gap);
      var usable = [];
      for (var r = 0; r < runs.length; r++) {
        if (runs[r].length >= 8) usable.push(runs[r]);
      }
      if (!usable.length) continue;
      var byLen = Object.create(null);
      for (var u = 0; u < usable.length; u++) {
        var len = usable[u].length;
        (byLen[len] = byLen[len] || []).push(usable[u]);
      }
      var interesting = false;
      for (var lenKey in byLen) {
        var len = +lenKey;
        for (var m = 0; m < paths.length; m++) {
          var layers = paths[m].layers;
          if (len === layers) interesting = true;
          else if (byLen[lenKey].length === 1 && len % layers === 0 && len / layers <= MAX_REPEATS) interesting = true;
        }
      }
      if (!interesting) continue;
      ticks.push({ name: keys[t], pos: pos, gap: mode.gap, frac: mode.frac, byLen: byLen });
    }
    ticks.sort(function (a, b) { return b.frac - a.frac || b.pos.length - a.pos.length; });
    if (ticks.length > 4) ticks = ticks.slice(0, 4);

    var best = null;
    for (var ti = 0; ti < ticks.length; ti++) {
      var tick = ticks[ti];
      for (var lenKey2 in tick.byLen) {
        var group = tick.byLen[lenKey2];
        var len2 = +lenKey2;
        for (var mi = 0; mi < paths.length; mi++) {
          var model = paths[mi];
          var repeats = 0;
          var run = null;
          if (len2 === model.layers) {
            run = group[0];
            repeats = group.length;
          } else if (group.length === 1 && len2 % model.layers === 0) {
            run = group[0];
            repeats = len2 / model.layers;
          }
          if (!run || repeats < 1 || repeats > MAX_REPEATS) continue;
          var ext = extOf[model.id];
          var offsets = boundaryOffsets(run, tick.gap, names, model, ext);
          for (var oi = 0; oi < offsets.length; oi++) {
            var offset = offsets[oi];
            var probe = scoreModel(run, tick.gap, offset, names, model, ext, 4);
            if (probe == null || probe < 0.28) continue;
            var score = scoreModel(run, tick.gap, offset, names, model, ext);
            if (score == null) continue;
            var cand = {
              modelId: model.modelId,
              structureId: model.id,
              chain: model.chain,
              layers: model.layers,
              repeats: repeats,
              score: score,
              tick: tick.name,
              offset: offset,
              _run: run,
              _gap: tick.gap
            };
            if (!best || score > best.score) best = cand;
          }
        }
      }
    }
    if (!best || best.score < MIN_SCORE) return null;
    var second = 0;
    for (var mi2 = 0; mi2 < paths.length; mi2++) {
      var model2 = paths[mi2];
      if (model2.modelId === best.modelId && model2.layers === best.layers) continue;
      if (model2.layers !== best.layers) continue;
      var tick2 = null;
      for (var ti2 = 0; ti2 < ticks.length; ti2++) if (ticks[ti2].name === best.tick) tick2 = ticks[ti2];
      if (!tick2) continue;
      var run2 = (tick2.byLen[model2.layers] || [])[0];
      if (!run2) continue;
      var ext2 = extOf[model2.id];
      var off2 = boundaryOffsets(run2, tick2.gap, names, model2, ext2)[0];
      var score2 = scoreModel(run2, tick2.gap, off2, names, model2, ext2);
      if (score2 != null && score2 > second) second = score2;
    }
    if (second && best.score - second < MIN_LEAD) return null;
    var cuts = layerCuts(best._run, best._gap, best.offset, timed, best.layers);
    if (!cuts) return null;
    return {
      modelId: best.modelId,
      structureId: best.structureId,
      chain: best.chain,
      layers: best.layers,
      repeats: best.repeats,
      score: Math.round(best.score * 1000) / 1000,
      lead: Math.round((best.score - second) * 1000) / 1000,
      cuts: cuts
    };
  }

  var api = { analyze: analyze, analyzePaths: analyze, matchBlock: matchBlock, MIN_SCORE: MIN_SCORE };
  root.PA = root.PA || {};
  root.PA.layerRepeat = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis
  : typeof window !== 'undefined' ? window
  : typeof self !== 'undefined' ? self
  : this);

/* ===== js/seg.js ===== */
/* seg.js — Profiling 语义解析引擎（纯函数，无 DOM/IDB；window.PA.seg / Node 双挂载）
 *
 * 输入：kernel_details.csv 的行数组（rows[0]=表头）+ HeaderMap + 语义常量
 * 输出：时间归零后的层窗序列 windows[]、chunk(处理片)切分 passes[]、主模型标记 markers[]。
 * 不做模型匹配/跨卡拼接（dataset.js 职责）；不聚合统计（stats.js 职责）。
 *
 * 窗语义（阶段0 实测校准，详见 probe-report.md 结论段）：
 *   - HcPre..HcPost 一个「层窗」（DeepSeek 工具链）：实测两种形态，unitsOfWindows
 *     奇偶自适应兼容 —— 半层窗（注意力半层 / MoE 半层，严格交替，1 层 = 2 窗）或
 *     整层窗（1 层 = 1 窗，窗内含注意+MoE 两段算子）。DeepSeek-V4 起（markers.hc）
 *     另在窗内置层型证据字段（仅 scheme='hc' 产出，旧数据无证据时字段缺席、行为
 *     不变）：w.idx（含 Indexer → C4A 证据）/ w.comp（Compressor）/ w.sa（SparseAttn）
 *     / w.moeForm（MoE 实测形态 4 种），dataset.hcStructureCheck 据此按层型序校验
 *     （Indexer→C4A / Compressor→C128A，仅告警不降级匹配）。
 *   - GLM 工具链（无 Hc 标记）：按算子链切窗，两代工具链自动判别 ——
 *     A2（单 ANB 层）：Dense 层 [Slice(可选)|RmsNorm → AddRmsNormBias 后的
 *     MatmulCommon_MatMulV2] 整层单窗（role='single'）；DSA 半层
 *     [Slice(可选)|RmsNorm → QuantBatchMatmulV3] + MoE 半层 [AddRmsNormBias →
 *     MatmulCommon_MatMulV2] 对窗（role='attn'/'moe'）。
 *     A3（双 ANB 层，实测【GLM5.1】A3双机：每层 2 个 AddRmsNormBias，MM2 只在
 *     注意半层内、QBM3 每层多个，均不作边界）：注意半层 [RmsNorm → ANB#1) +
 *     后半 [ANB#1 → ANB#2]；后半含 MoE 提示 → DSA 对窗，否则 Dense 整层单窗。
 *     GLM5.2：DSA+FFN 半层界 = AddRmsNorm（非 Bias，可与 DynamicQuantV2 融合）+
 *     后半 QuantMatmul → 注意+FFN 对窗；层型证据 LightningIndexer→DSA /
 *     SparseFlashAttention 无 Indexer→SFA；ArgMax 断主模型，其后模糊 MTP
 *     （spec+brk 硬断 chunk，不并入下一 chunk）。
 *     判别依据：两个 ANB 之间无 RmsNorm（A3 每层 #1#2 相邻）→ A3 优先。
 *   - Qwen 工具链（GemmaRmsNorm + AddRmsNormBias，优先于 GLM 方案）：按模块边界切窗 ——
 *     GemmaRmsNorm 起链（主模型首层 / 投机草模型首层），相邻 AddRmsNormBias 之间为一个
 *     模块（终点 = 边界算子前一行的 Start+Duration），注意模块（GDN/GQA）与 FFN 模块
 *     严格交替对窗（role='attn'/'moe'）；ArgMaxV2 断链；Index/_compute_slot_mapping_kernel
 *     起下一主 chunk（投机 FA+FFN 不并入）。
 *     窗带 role 字段供 dataset.js 形态感知配对；Hc 方案窗 role=null。
   *   - A5-Step 工具链（首层 RmsNorm + _fused_add_rms_norm_cast_kernel 模块链，
   *     优先于 MiniMax/Qwen/GLM；step 状态机）：DSA 全注意+FFN 与 SFA 稀疏注意+MoE
   *     对窗交替；模块界 = fused（层 2 起 Q-norm 与进入 FFN/MoE 共用）；
   *     前处理 = 连续 slot_mapping ~ 首个 RmsNorm；chunk 止于下一 slot_mapping。
   *   - MiniMax 工具链（GemmaRmsNorm + AddRmsNormBias + SA 证据，优先于 Qwen 方案；mm3 状态机）：
 *     FA 全注意力层 [Gemma 对(输入norm+q norm) → FusedInfer/SwiGLU 区间] 整层单窗
 *     （role='single'）；SA 稀疏注意力层对窗 —— attn 半层 [AddRmsNormBias → ANB]
 *     （含 split_qkv/MsaIndex/SparseAttentionScore）+ moe 半层 [ANB → ANB]
 *     （MoeGatingTopK/MegaMoE）；Gemma 对 run≥3（embedding norm 紧邻 FA1 对）只标 FA
 *     窗起点，不切 chunk。ArgMaxV2 断链后首个普通 RmsNorm 开投机 MTP 单窗（short，
 *     并入本 chunk）；末 SA moe 后 ANB 止于 ArgMaxV2 → tail 尾窗（final norm + lm_head，不计层）。
   *   - chunk 切分：所有模型一律按 `_compute_slot_mapping_kernel` 切开；没有该算子 →
   *     整段同一 chunk（层间间隙 / ArgMax / MTP 都不另切）。连续多段（算子被断开成
   *     相邻片段，或时间紧挨着）合成一次切点。PP 不靠切分，而靠「相邻两次
   *     slot_mapping 之间层数 < 整模型」推断（如 27B 48 层、slot 间 12 层 → PP4）。
 *   - 短窗：窗耗时 < 该文件众数窗耗时 × shortWindowFrac(0.3) → 采样/投机解码窗（不计模型层数）；
 *     仅对无 role 的窗（Hc 方案）生效 —— GLM/Qwen 模块窗耗时天然悬殊（GDN≪FFN），
 *     采样/投机 chunk 改由 chunk 级兜底判定。
 *   - 层标记名容错：Name 精确等于或 startsWith('HcPre_')/('HcPost_')（A2 工具链哈希后缀形态）。
 */
(function (root, factory) {
  var api = factory();
  root.PA = root.PA || {};
  root.PA.seg = api;
  if (typeof module !== 'undefined' && module.exports) { module.exports = api; }
})(typeof globalThis !== 'undefined' ? globalThis
  : typeof window !== 'undefined' ? window
  : typeof self !== 'undefined' ? self
  : this,
function () {
  'use strict';

  // 模块查找：Node 直接 require；浏览器取先前 <script> 挂载的全局（工厂体内无外层 root 引用）
  var g = typeof globalThis !== 'undefined' ? globalThis
        : typeof window !== 'undefined' ? window
        : typeof self !== 'undefined' ? self : this;
  var csv = (typeof module !== 'undefined' && module.exports)
    ? require('./csv.js') : (g.PA && g.PA.csv);
  if (!csv) throw new Error('seg.js: 未找到 PA.csv（请先加载 js/csv.js）');

  /* ---------- 基础工具 ---------- */
  function pct(sortedArr, p) { // sortedArr 升序数值，p∈[0,1]，线性插值
    if (!sortedArr.length) return 0;
    var pos = (sortedArr.length - 1) * p;
    var lo = Math.floor(pos), hi = Math.ceil(pos);
    return sortedArr[lo] + (sortedArr[hi] - sortedArr[lo]) * (pos - lo);
  }
  function median(arr) {
    if (!arr.length) return 0;
    var s = arr.slice().sort(function (a, b) { return a - b; });
    return pct(s, 0.5);
  }

  /* ---------- 标记名判定 ---------- */
  function isLayerStartName(nm, sem) {
    var v = sem.markers.layerStart.value;
    return nm === v || nm.indexOf(v + '_') === 0;
  }
  function isLayerEndName(nm, sem) {
    var v = sem.markers.layerEnd.value;
    return nm === v || nm.indexOf(v + '_') === 0;
  }
  function isMainStartName(nm, sem) { // Cast（前处理/主模型起始锚点）
    return nm.indexOf(sem.markers.mainStart.value) >= 0;
  }
  function isMainEndName(nm, sem) { // ArgMax 精确名
    return nm.indexOf(sem.markers.mainEnd.value) >= 0;
  }
  function isAnyArgMaxName(nm, sem) { // ArgMax 子串全计（旧工具链回退）
    return nm.indexOf(sem.markers.mainEndAlt.value) >= 0;
  }
  /* ---------- GLM 工具链层结构标记（markers.glm；Name 子串包含） ---------- */
  function glmCfg(sem) { return (sem.markers && sem.markers.glm) || null; }
  function isGlmSliceName(nm, sem) { // Contiguous_Slice：层起点（可选，早于 RmsNorm）
    var g = glmCfg(sem);
    return !!g && nm.indexOf(g.slice.value) >= 0;
  }
  function isGlmNormName(nm, sem) { // RmsNorm：层起点（须排除 AddRmsNorm/Bias——名内含 RmsNorm）
    var g = glmCfg(sem);
    return !!g && nm.indexOf(g.norm.value) >= 0 && nm.indexOf(g.norm.exclude) < 0;
  }
  function isGlmAddNormName(nm, sem) { // AddRmsNormBias：MoE 半层起点
    var g = glmCfg(sem);
    return !!g && nm.indexOf(g.addNorm.value) >= 0;
  }
  function isGlmFfnNormName(nm, sem) { // AddRmsNorm（非 Bias）：DSA+FFN 的 FFN 半层起点（可与 DynamicQuantV2 融合）
    var g = glmCfg(sem);
    if (!g || !g.ffnStart) return false;
    return nm.indexOf(g.ffnStart.value) >= 0 && nm.indexOf(g.ffnStart.exclude) < 0;
  }
  function isGlmFfnHintName(nm, sem) { // QuantMatmul：FFN 后半证据（非 QuantBatchMatmulV3）
    var g = glmCfg(sem);
    if (!g || !g.ffnHints) return false;
    for (var i = 0; i < g.ffnHints.length; i++) {
      if (nm.indexOf(g.ffnHints[i]) >= 0) return true;
    }
    return false;
  }
  function isGlmIndexerName(nm, sem) { // LightningIndex：模糊含 LightningIndexer
    var g = glmCfg(sem);
    return !!g && g.indexer && nm.indexOf(g.indexer.value) >= 0;
  }
  function isGlmSfaName(nm, sem) { // SparseFlashAttention：SFA/DSA 共有注意证据
    var g = glmCfg(sem);
    return !!g && g.sfa && nm.indexOf(g.sfa.value) >= 0;
  }
  function isGlmQbm3Name(nm, sem) { // QuantBatchMatmulV3：DSA 半层终点
    var g = glmCfg(sem);
    return !!g && nm.indexOf(g.attnEnd.value) >= 0;
  }
  function isGlmMm2Name(nm, sem) { // MatmulCommon_MatMulV2：层尾（Dense 整层 / MoE 半层终点）
    var g = glmCfg(sem);
    return !!g && nm.indexOf(g.tailEnd.value) >= 0;
  }
  function isGlmMoeHintName(nm, sem) { // MoE 提示算子（MoeGating/Dispatch/Combine/MegaMoE…）
    var g = glmCfg(sem);
    if (!g) return false;
    for (var i = 0; i < g.moeHints.length; i++) {
      if (nm.indexOf(g.moeHints[i]) >= 0) return true;
    }
    return false;
  }
  /* ---------- Qwen 工具链层结构标记（markers.qwen；Name 子串包含） ---------- */
  function qwenCfg(sem) { return (sem.markers && sem.markers.qwen) || null; }
  function isQwenGemmaName(nm, sem) { // GemmaRmsNorm：链起点（主模型首层/投机草模型首层）
    var q = qwenCfg(sem);
    return !!q && nm.indexOf(q.gemma.value) >= 0;
  }
  function isQwenAnbName(nm, sem) { // AddRmsNormBias：模块边界（注意/FFN 模块交替）
    var q = qwenCfg(sem);
    return !!q && nm.indexOf(q.addNorm.value) >= 0;
  }
  function isQwenFaName(nm, sem) { // FusedInferAttentionScore：全注意(GQA)；Prefill/Decode 同算子
    var q = qwenCfg(sem);
    return !!q && nm.indexOf(q.faHint.value) >= 0;
  }
  function isQwenLaName(nm, sem) { // GDN 线性注意：ChunkGateDelta/CausalConv1D/GdnUpdate
    var q = qwenCfg(sem);
    if (!q || !q.laHints) return false;
    for (var i = 0; i < q.laHints.length; i++) {
      if (nm.indexOf(q.laHints[i]) >= 0) return true;
    }
    return false;
  }
  function isQwenFfnName(nm, sem) { // Dense FFN：SwiGLU / QuantMatmul / MatMulV2
    var q = qwenCfg(sem);
    if (!q || !q.ffnHints) return false;
    for (var i = 0; i < q.ffnHints.length; i++) {
      if (nm.indexOf(q.ffnHints[i]) >= 0) return true;
    }
    return false;
  }
  function isSlotMapName(nm, sem) { // Index 后的 chunk 起点（各模型共用）
    if (!nm) return false;
    var m = (sem && sem.markers) || {};
    if (m.slotMap && nm.indexOf(m.slotMap.value) >= 0) return true;
    return !!(m.qwen && m.qwen.slotMap && nm.indexOf(m.qwen.slotMap.value) >= 0);
  }
  function isQwenSlotMapName(nm, sem) { return isSlotMapName(nm, sem); }
  /** 同一 `_compute_slot_mapping_kernel` 被工具链拆成多段时的片段间隔上限（µs）。
   *  连续（中间无其它算子）一律合成一次；中间夹了短算子但时间紧挨着也合成。 */
  var SLOT_FRAG_SLACK = 500;
  function slotMapContinues(s, lastWasSlot, runE) {
    if (lastWasSlot) return true;
    return runE != null && s <= runE + SLOT_FRAG_SLACK;
  }
  /** `_compute_slot_mapping_kernel` = 下一 Prefill chunk 或 Decode 起点
   *  （首 chunk 前处理里那次会被 applyChunkCutBreaks 因 ≤ 首窗而跳过；
   *   连续/紧挨着的断开片段只保留首段起点）。 */
  function collectChunkCuts(rowN, rowS, sem, rowD) {
    var items = [];
    for (var i = 1; i < rowN.length; i++) {
      var nm = rowN[i], s = rowS[i];
      if (!nm || isNaN(s)) continue;
      items.push({ nm: nm, s: s, e: s + ((rowD && rowD[i]) || 0), i: i });
    }
    items.sort(function (a, b) { return a.s - b.s || a.i - b.i; });
    var cuts = [];
    var lastWasSlot = false, runE = null;
    for (var j = 0; j < items.length; j++) {
      var it = items[j];
      if (isSlotMapName(it.nm, sem)) {
        if (!slotMapContinues(it.s, lastWasSlot, runE)) cuts.push(it.s);
        runE = Math.max(runE == null ? it.e : runE, it.e);
        lastWasSlot = true;
      } else {
        lastWasSlot = false;
      }
    }
    return cuts;
  }
  function applyChunkCutBreaks(wins, cuts) {
    if (!wins.length || !cuts.length) return;
    var w0s = wins[0].s;
    for (var c = 0; c < cuts.length; c++) {
      if (cuts[c] <= w0s) continue;
      for (var w = 1; w < wins.length; w++) {
        // 跳过已标投机的窗：Index+slot 常在 MTP 之前（下一步 prepare），
        // 硬断应落在投机之后的首个主模型窗，否则 3 MTP+78=81。
        if (wins[w].s >= cuts[c] && !wins[w].spec) { wins[w].brk = true; break; }
      }
    }
  }
  /** 下一主 chunk 开头误吃的 MTP：Index+slot 常在投机之前，投机窗会和后面主层
   *  粘在同一 pass。把开头最多 16 层已标 spec 的窗并回上一 pass。 */
  function isLeadSpecWin(w) {
    return !!(w && w.spec);
  }
  function peelLeadingSpecPasses(wins, passes) {
    if (!passes || passes.length < 2) return;
    for (var i = 1; i < passes.length; i++) {
      var p = passes[i], prev = passes[i - 1];
      var j = p.winLo, nLay = 0;
      while (j <= p.winHi && nLay < 16) {
        if (!isLeadSpecWin(wins[j])) break;
        j++;
        nLay++;
        if (j <= p.winHi && wins[j - 1].role === 'attn' && wins[j].role === 'moe') j++;
      }
      if (j <= p.winLo || (p.winHi - j + 1) < 16) continue;
      for (var k = p.winLo; k < j; k++) {
        wins[k].spec = true;
        wins[k].short = true;
      }
      prev.winHi = j - 1;
      prev.e = Math.max(prev.e, wins[j - 1].e);
      p.winLo = j;
      p.s = wins[j].s;
      finalizePass(prev, wins);
      finalizePass(p, wins);
    }
  }
  /** 全局投机：所有方案共用。主模型 ArgMax 之后的短尾、以及下一主 chunk 开头
   *  被 slot 提前切开的短头，标 spec（不计层）。一步 = 上一 ArgMax 后首窗 →
   *  本步 ArgMax（步内多个层起点 / Gemma / RmsNorm 不当新步）。只补尚未打 spec
   *  的窗，不改写 Qwen/GLM A3/hc/mm3 状态机已标的步号。 */
  function markSpecByArgMax(wins, passes, args) {
    if (!wins.length || !passes.length || !args || !args.length) return;
    var MAX_SPEC = 16, MIN_MAIN = 8;
    function argE(a) { return a.e != null ? a.e : a.s; }
    function argInsideWin(a, lo, hi) {
      for (var i = lo; i <= hi; i++) {
        if (a.s > wins[i].s && a.s < wins[i].e) return true;
      }
      return false;
    }
    function firstWinAfter(t, lo, hi) {
      for (var i = lo; i <= hi; i++) if (wins[i].s > t) return i;
      return hi + 1;
    }
    function lastWinAtOrBefore(t, lo, hi) {
      var last = lo - 1;
      for (var i = lo; i <= hi; i++) if (wins[i].s <= t) last = i;
      return last;
    }
    function argsBetween(t0, t1, lo, hi) {
      var out = [];
      for (var i = 0; i < args.length; i++) {
        if (argInsideWin(args[i], lo, hi)) continue;
        if (args[i].s > t0 && args[i].s <= t1) out.push(args[i]);
      }
      return out;
    }
    function markRange(lo, hi, closeArgs, preE) {
      if (hi < lo) return;
      var groups = [], g0 = lo, prevE = preE;
      for (var ai = 0; ai < closeArgs.length; ai++) {
        var a = closeArgs[ai];
        var g1 = lastWinAtOrBefore(a.s, lo, hi);
        if (g1 >= g0) {
          groups.push({ lo: g0, hi: g1, arg: a, preE: prevE });
          g0 = g1 + 1;
          prevE = argE(a);
        }
      }
      if (g0 <= hi) groups.push({ lo: g0, hi: hi, arg: null, preE: prevE });
      var step = 0;
      for (var g = 0; g < groups.length; g++) {
        var anyNew = false, w;
        for (w = groups[g].lo; w <= groups[g].hi; w++) {
          if (!wins[w].spec) { anyNew = true; break; }
        }
        if (!anyNew) continue;
        step++;
        for (w = groups[g].lo; w <= groups[g].hi; w++) {
          if (wins[w].spec) continue;
          wins[w].spec = true;
          wins[w].specStep = step;
          wins[w].short = true;
        }
        var w0 = wins[groups[g].lo];
        if (groups[g].preE != null && w0 && w0.s > groups[g].preE && w0.specPreS == null) {
          w0.specPreS = groups[g].preE;
          w0.specPreE = w0.s;
        }
        if (groups[g].arg) {
          var wL = wins[groups[g].hi], aEnd = argE(groups[g].arg);
          if (aEnd > wL.e) { wL.specPostS = wL.e; wL.specPostE = aEnd; }
        }
      }
    }
    for (var pi = 0; pi < passes.length; pi++) {
      var p = passes[pi];
      if (p.sampling) continue;
      var lo = p.winLo, hi = p.winHi;
      if (hi < lo) continue;
      var pArgs = argsBetween(wins[lo].s - 1, p.e, lo, hi);
      var tailSplit = -1, tailArg = null, ai, sp, nHead, nTail;
      for (ai = 0; ai < pArgs.length; ai++) {
        sp = firstWinAfter(argE(pArgs[ai]), lo, hi);
        nHead = sp - lo;
        nTail = hi - sp + 1;
        if (nHead >= MIN_MAIN && nTail >= 1 && nTail <= MAX_SPEC) {
          tailSplit = sp; tailArg = pArgs[ai]; break;
        }
      }
      if (tailSplit >= lo && tailSplit <= hi) {
        // 步末 ArgMax 必须落在投机窗开始之后（主采样多余 ArgMax 常夹在主模型与尾窗之间）
        var tailClose = argsBetween(wins[tailSplit].s, p.e, lo, hi);
        if (tailClose.length) markRange(tailSplit, hi, tailClose, argE(tailArg));
      }
      var leadSplit = -1, leadArg = null;
      for (ai = 0; ai < pArgs.length; ai++) {
        sp = firstWinAfter(argE(pArgs[ai]), lo, hi);
        nHead = sp - lo;
        nTail = hi - sp + 1;
        if (nHead >= 1 && nHead <= MAX_SPEC && nTail >= MIN_MAIN) {
          leadSplit = sp; leadArg = pArgs[ai];
        }
      }
      if (leadSplit > lo) {
        var leadClose = argsBetween(wins[lo].s, leadArg.s, lo, hi);
        if (leadClose.length) markRange(lo, leadSplit - 1, leadClose, null);
      }
    }
  }
  function isQwenMoeHintName(nm, sem) { // MoE 证据算子（MoeGatingTopK/Unpermute/Dispatch/Combine/MegaMoE）
    var q = qwenCfg(sem);
    if (!q || !q.moeHints) return false;
    for (var i = 0; i < q.moeHints.length; i++) {
      if (nm.indexOf(q.moeHints[i]) >= 0) return true;
    }
    return false;
  }
  /* ---------- MiniMax-M3 工具链层结构标记（markers.mm3；Name 子串包含） ---------- */
  function mm3Cfg(sem) { return (sem.markers && sem.markers.mm3) || null; }
  function isMm3GemmaName(nm, sem) { // GemmaRmsNorm：FA 层起点对 / embedding norm
    var c = mm3Cfg(sem);
    return !!c && nm.indexOf(c.gemma.value) >= 0;
  }
  function isMm3AnbName(nm, sem) { // AddRmsNormBias：SA 半层边界 / FA 层内残差
    var c = mm3Cfg(sem);
    return !!c && nm.indexOf(c.addNorm.value) >= 0;
  }
  function isMm3FaName(nm, sem) { // FusedInferAttentionScore：FA/投机层 GQA 证据
    var c = mm3Cfg(sem);
    return !!c && nm.indexOf(c.faHint.value) >= 0;
  }
  function isMm3SaName(nm, sem) { // SA 证据算子（split_qkv_rmsnorm_rope / MsaIndex / SparseAttentionScore）
    // Qwen3.5-27B 投机用 split_qkv_rmsnorm_mrope：含子串 rope 但不是 MiniMax SA
    if (!nm || nm.indexOf('mrope') >= 0) return false;
    var c = mm3Cfg(sem);
    if (!c || !c.saHints) return false;
    for (var i = 0; i < c.saHints.length; i++) {
      if (nm.indexOf(c.saHints[i]) >= 0) return true;
    }
    return false;
  }
  function isMm3MoeHintName(nm, sem) { // MoE 证据算子（MoeGatingTopK/Unpermute/DispatchFFNCombine/MegaMoE…）
    var c = mm3Cfg(sem);
    if (!c || !c.moeHints) return false;
    for (var i = 0; i < c.moeHints.length; i++) {
      if (nm.indexOf(c.moeHints[i]) >= 0) return true;
    }
    return false;
  }
  /* ---------- A5-Step 工具链层结构标记（markers.step；Name 子串包含） ---------- */
  function stepCfg(sem) { return (sem.markers && sem.markers.step) || null; }
  function isStepFusedName(nm, sem) { // _fused_add_rms_norm_cast_kernel：模块界
    var c = stepCfg(sem);
    return !!c && !!nm && nm.indexOf(c.fused.value) >= 0;
  }
  function isStepLayerNormName(nm, sem) { // 首层 Q 的 RmsNorm（排除融合核 / AddRmsNorm / Gemma）
    if (!nm || !stepCfg(sem)) return false;
    if (nm.indexOf('RmsNorm') < 0) return false;
    if (nm.indexOf('fused_add_rms_norm') >= 0) return false;
    if (nm.indexOf('AddRmsNorm') >= 0) return false;
    if (nm.indexOf('GemmaRmsNorm') >= 0) return false;
    return true;
  }
  function isStepRopeName(nm, sem) { // _split_qkv_norm_rope_192_kernel：方案证据
    var c = stepCfg(sem);
    return !!c && !!nm && nm.indexOf(c.rope.value) >= 0;
  }
  function isStepDsaName(nm, sem) { // FusedInferAttentionScore：DSA 全注意
    var c = stepCfg(sem);
    return !!c && !!nm && nm.indexOf(c.dsaAttn.value) >= 0;
  }
  function isStepSfaName(nm, sem) { // SFA 注意证据（indexer / csa / sparse_attn_prefill）
    var c = stepCfg(sem);
    if (!c || !c.sfaHints || !nm) return false;
    for (var i = 0; i < c.sfaHints.length; i++) {
      if (nm.indexOf(c.sfaHints[i]) >= 0) return true;
    }
    return false;
  }
  function isStepFfnName(nm, sem) { // _swiglustep_kernel：DSA Dense FFN
    var c = stepCfg(sem);
    if (!c || !c.ffnHints || !nm) return false;
    for (var j = 0; j < c.ffnHints.length; j++) {
      if (nm.indexOf(c.ffnHints[j]) >= 0) return true;
    }
    return false;
  }
  function isStepMoeHintName(nm, sem) { // SFA 后半 MoE 证据
    var c = stepCfg(sem);
    if (!c || !c.moeHints || !nm) return false;
    for (var k = 0; k < c.moeHints.length; k++) {
      if (nm.indexOf(c.moeHints[k]) >= 0) return true;
    }
    return false;
  }
  function stepMoeFormEv(nm, ev, sem) {
    var c = stepCfg(sem);
    moeFormEv(nm, ev, c && c.moeForms);
  }
  /* ---------- DeepSeek 工具链层型证据标记（markers.hc；Name 子串包含） ----------
   * HcPre/HcPost 层窗（黑盒）内的层型/MoE 证据算子（DeepSeek-V4-Flash/Pro）：
   *   preStart   aclnnIndex_IndexAiCore_Index：前处理锚（IndexCheck 名不含该子串，
   *              天然消歧；dataset 前处理锚点用，缺则回退 Cast）；
   *   indexer    VllmQuantLightningIndexer 等：C4A 层证据（aclnnIndex_Index* 前处理
   *              算子无 'Indexer' 子串且在层窗外，双重防误判）；
   *   compressor Compressor：C4A/C128A 层证据（C128A 与 C4A 的区别 = 无 Indexer）；
   *   sparseAttn SparseAttn：SWA/C4A/C128A 共有注意证据；
   *   moeHints   MoE 证据算子（供窗级 moe 归类）；
   *   moeForms   MoE 实测形态判定（窗内小写包含，见 hcMoeFormEv）——4 种：MegaMoE
   *              全融合 / MoeTokenUnpermute / DispatchFFNCombine / Dispatch+Combine
   *              两算子（= MC2 未启用），聚合为 w.moeForm 供 dataset/UI 展示。 */
  function hcCfg(sem) { return (sem.markers && sem.markers.hc) || null; }
  function isHcPreStartName(nm, sem) { // aclnnIndex_IndexAiCore_Index：前处理锚
    var c = hcCfg(sem);
    return !!c && nm.indexOf(c.preStart.value) >= 0;
  }
  function isHcIndexerName(nm, sem) { // Indexer：C4A 层证据
    var c = hcCfg(sem);
    return !!c && nm.indexOf(c.indexer.value) >= 0;
  }
  function isHcCompressorName(nm, sem) { // Compressor：C4A/C128A 层证据
    var c = hcCfg(sem);
    return !!c && nm.indexOf(c.compressor.value) >= 0;
  }
  function isHcSparseAttnName(nm, sem) { // SparseAttn：三类层共有注意证据
    var c = hcCfg(sem);
    return !!c && nm.indexOf(c.sparseAttn.value) >= 0;
  }
  function isHcMoeHintName(nm, sem) { // MoE 证据算子（4 形态 + MoeGatingTopK）
    var c = hcCfg(sem);
    if (!c || !c.moeHints) return false;
    for (var i = 0; i < c.moeHints.length; i++) {
      if (nm.indexOf(c.moeHints[i]) >= 0) return true;
    }
    return false;
  }
  function lcAny(lc, arr) { // 小写子串包含（moeForms 等大小写不敏感判定用）
    if (!arr) return false;
    for (var i = 0; i < arr.length; i++) {
      if (lc.indexOf(String(arr[i]).toLowerCase()) >= 0) return true;
    }
    return false;
  }
  /** MoE 形态证据行内归类（moeForms 小写包含；ev 就地置位）。
   *  行内按序先命中先归：DispatchFFNCombine 名内同时含 Dispatch/Combine 子串，
   *  须先于两者判定，避免全融合单算子被误记两算子形态。窗级优先级见下方
   *  窗证据扫描（MegaMoE > MoeTokenUnpermute > DispatchFFNCombine > Dispatch+Combine）。 */
  function moeFormEv(nm, ev, forms) {
    if (!forms) return;
    var lc = nm.toLowerCase();
    if      (lcAny(lc, forms.mega))        ev.mega = true;
    else if (lcAny(lc, forms.unpermute))   ev.unp = true;
    else if (lcAny(lc, forms.dispatchFfn)) ev.dfc = true;
    else if (lcAny(lc, forms.dispatch))    ev.disp = true;
    else if (lcAny(lc, forms.combine))     ev.comb = true;
  }
  function hcMoeFormEv(nm, ev, sem) {
    var c = hcCfg(sem);
    moeFormEv(nm, ev, c && c.moeForms);
  }
  function glmMoeFormEv(nm, ev, sem) {
    var g = glmCfg(sem);
    moeFormEv(nm, ev, g && g.moeForms);
  }

  /* 半层窗类型提示（仅用于配对校验与未知模型灰字猜测；不做结构断言）。
   * 命中关键字从 kernel Name 里查（小写 contains）。 */
  var KIND_HINTS = {
    attn: ['sparseattn', 'flashattention', 'fmha', 'pagedattention', 'attention',
           'transposebatchmatmul', 'compressor', 'partialrotary', 'mladecode',
           'rotary', 'c4attention', 'lightningindexer', 'sparseflashattention',
           'fusedinferattention', 'chunkgate', 'gateddelta', 'causalconv1d', 'gdnupdate',
           'sparse_attn_prefill', 'indexer_qkz'],
    moe:  ['megamoe', 'moegating', 'experts', 'dequantswiglu', 'groupedmatmulswiglu',
           'gatedffn', 'ffnexperts', 'moegatingtopk', 'dispatchffncombine',
           'swiglustep', 'groupedmatmul']
  };

  /** 判定一个窗的类型：统计窗内 kernel 命中的 attn/moe 提示数 */
  function windowKindHint(nameHits /* {name: count} 或 iterator */) {
    var a = 0, m = 0;
    for (var nm in nameHits) {
      var lc = nm.toLowerCase();
      for (var i = 0; i < KIND_HINTS.attn.length; i++) {
        if (lc.indexOf(KIND_HINTS.attn[i]) >= 0) { a++; break; }
      }
      for (var j = 0; j < KIND_HINTS.moe.length; j++) {
        if (lc.indexOf(KIND_HINTS.moe[j]) >= 0) { m++; break; }
      }
    }
    if (m >= a && m > 0) return 'moe';
    if (a > 0) return 'attn';
    return null;
  }

  /** noMarkers 自诊断警告：标记普查 + 四方案成立条件 + 近似命中提示
   * probe = {hc, gemma, norm, anb, qbm3, tail, mm3Sa}（Name 子串命中行数；norm 不含 Gemma/Anb）。
   * 目的：导入后「未识别出模型结构」时，界面直接给出缺哪类标记 / 为何链不成立。 */
  function noMarkersWarnings(probe, scheme) {
    var found = [];
    if (probe.hc) found.push('HcPre/HcPost×' + probe.hc);
    if (probe.gemma) found.push('GemmaRmsNorm×' + probe.gemma);
    if (probe.norm) found.push('RmsNorm×' + probe.norm);
    if (probe.anb) found.push('AddRmsNormBias×' + probe.anb);
    if (probe.qbm3) found.push('QuantBatchMatmulV3×' + probe.qbm3);
    if (probe.tail) found.push('MatmulCommon_MatMulV2×' + probe.tail);
    if (probe.mm3Sa) found.push('SA证据(MsaIndex/SparseAttention…)×' + probe.mm3Sa);
    if (probe.stepFused) found.push('fused_add_rms_norm_cast×' + probe.stepFused);
    if (probe.stepSfa) found.push('SFA证据(sparse_attn/indexer_qkz)×' + probe.stepSfa);
    if (probe.stepRope) found.push('split_qkv_norm_rope_192×' + probe.stepRope);
    var ws = [];
    var schemeTxt = scheme === 'hc' ? 'HcPre/HcPost' : scheme === 'step' ? 'A5-Step 模块链'
      : scheme === 'mm3' ? 'MiniMax 模块链' : scheme === 'qwen' ? 'Qwen 模块链' : 'GLM 算子链';
    ws.push(scheme
      ? '已按' + schemeTxt + '方案解析但未切出层窗（链序不完整或标记未配对），按无分层退化形态处理'
      : '未找到 HcPre/HcPost 或 A5-Step/GLM/Qwen/MiniMax 层结构标记，按无分层退化形态处理');
    ws.push(found.length
      ? '标记普查（Name 子串命中行数）：' + found.join('、')
      : '五套方案标记（HcPre/HcPost、fused_add_rms_norm_cast、GemmaRmsNorm、RmsNorm、AddRmsNormBias、MatmulCommon_MatMulV2）均未出现');
    if (!scheme) { // 近似命中：标记存在但组合不齐 → 指明哪条链差什么
      if (probe.stepFused && !probe.stepSfa && !probe.stepRope) ws.push('fused_add_rms_norm_cast 有而 split_qkv_norm_rope_192 / SFA 证据缺 → A5-Step 模块链不成立');
      if (probe.gemma && probe.anb && !probe.mm3Sa) ws.push('GemmaRmsNorm+AddRmsNormBias 有而 SA 证据（split_qkv/MsaIndex/SparseAttentionScore）缺 → MiniMax 模块链不成立（退 Qwen 模块链）');
      if (probe.gemma && !probe.anb) ws.push('GemmaRmsNorm 有而 AddRmsNormBias 缺 → Qwen/MiniMax 模块链不成立');
      if (probe.norm && probe.anb && !probe.tail) ws.push('RmsNorm+AddRmsNormBias 有而尾算子 MatmulCommon_MatMulV2 缺 → GLM 算子链不成立');
    }
    ws.push('分层规则（满足其一）：① HcPre/HcPost 成对；② fused_add_rms_norm_cast + rope/SFA 证据齐（A5-Step 模块链）；' +
      '③ GemmaRmsNorm+AddRmsNormBias+SA 证据齐（MiniMax 模块链）；' +
      '④ GemmaRmsNorm+AddRmsNormBias 齐（Qwen3.5 模块链）；' +
      '⑤ RmsNorm+AddRmsNormBias+MatmulCommon_MatMulV2 齐（GLM A2 算子链）；' +
      '⑥ RmsNorm+相邻双 AddRmsNormBias（GLM A3 层链，见 markers.glm 注释）。算子名按 js/models.js ' +
      'SEMANTICS.markers 区分大小写子串匹配，不同版本工具链算子名不符时在该处校准');
    return ws;
  }

  /* ---------- GLM 算子链状态机 ----------
   * 输入：时间序事件（k 6..11；3/4/5 已另行收集）+ 行时长表。
   * 产窗规则（对齐 GLM5.1 kernel_details.csv 实测语义）：
   *   Dense 层（单窗整层） ：[Slice(可选)|RmsNorm 起 → AddRmsNormBias 之后的
   *     MatmulCommon_MatMulV2 止]，role='single'；
   *   DSA 半层（注意）     ：[Slice(可选)|RmsNorm 起 → QuantBatchMatmulV3 止]，role='attn'；
   *   MoE 半层             ：[AddRmsNormBias 起 → MatmulCommon_MatMulV2 止]，role='moe'。
   * 判别：QBM3 出现在 AddRmsNormBias 之前 ⇒ DSA+MoE 对窗层；未出现 ⇒ Dense 候选，
   *   此时若 AddRmsNormBias 之后见 MoE 提示算子（MoeGating/Dispatch/Combine/MegaMoE）
   *   则按「QBM3 缺失的 DSA 层」回退（注意半层止于 AddRmsNormBias 起点），否则 Dense 单窗。
   * 兜底：层尾 MM2 缺失 → 以下一层起点（或文件末行）封窗并记警告。 */
  function glmChainWindows(evs, rowS, rowD, warnings) {
    var wins = [];
    var pend = null;    // {s, ri} 当前层起点（Slice/RmsNorm，先到者）
    var moeS = null;    // {s, ri} AddRmsNormBias / AddRmsNorm（后半起点）
    var denseP = null;  // {s, ri} 无 QBM3 层的起点（Dense / DSA+FFN 候选）
    var moeHint = false;
    var ffnHint = false; // QuantMatmul 或 FFN-norm 切分 → 注意+FFN 对窗（GLM5.2）
    function endOf(e) { return e.s + (rowD[e.ri] || 0); }
    function pushW(s0, ri0, e1, role, ffn) {
      var e = endOf(e1);
      var w = { k: wins.length, s: s0, e: e, d: e - s0, short: false,
                kind: null, role: role, preIdx: ri0, postIdx: e1.ri };
      if (ffn) w.ffn = true;
      wins.push(w);
    }
    function pushWEnd(s0, ri0, eVal, ri1, role, ffn) { // 显式终点（回退/兜底用）
      var w = { k: wins.length, s: s0, e: eVal, d: eVal - s0, short: false,
                kind: null, role: role, preIdx: ri0, postIdx: ri1 };
      if (ffn) w.ffn = true;
      wins.push(w);
    }
    function isFfnPair() { return ffnHint && !moeHint; }
    /** 封窗（尾算子 MM2 到达）：按 QBM3/MoE 提示判别 Dense 单窗或 DSA+MoE/FFN 对窗 */
    function closeAtTail(ev) {
      if (denseP) {
        if ((moeHint || ffnHint) && moeS) { // QBM3 缺失的 DSA 层 / DSA+FFN：注意半层止于后半起点
          pushWEnd(denseP.s, denseP.ri, moeS.s, moeS.ri, 'attn');
          pushW(moeS.s, moeS.ri, ev, 'moe', isFfnPair());
        } else {
          pushW(denseP.s, denseP.ri, ev, 'single'); // Dense 整层单窗
        }
      } else if (moeS) {
        pushW(moeS.s, moeS.ri, ev, 'moe', isFfnPair());
      } else if (pend) { // 罕见：无 AddRmsNormBias 直接层尾 → 按整层单窗
        pushW(pend.s, pend.ri, ev, 'single');
      }
      pend = null; moeS = null; denseP = null; moeHint = false; ffnHint = false;
    }
    /** 兜底封窗（下一层起点/文件末行）：t 为终点时刻 */
    function closeFallback(t, riRef, warn) {
      if (warn) warnings.push('GLM 层尾缺 MatmulCommon_MatMulV2，已按后续边界兜底封窗');
      if (denseP) {
        if ((moeHint || ffnHint) && moeS) {
          pushWEnd(denseP.s, denseP.ri, moeS.s, moeS.ri, 'attn');
          pushWEnd(moeS.s, moeS.ri, t, riRef, 'moe', isFfnPair());
        } else pushWEnd(denseP.s, denseP.ri, t, riRef, 'single');
      } else if (moeS) pushWEnd(moeS.s, moeS.ri, t, riRef, 'moe', isFfnPair());
      else if (pend) pushWEnd(pend.s, pend.ri, t, riRef, 'attn');
      pend = null; moeS = null; denseP = null; moeHint = false; ffnHint = false;
    }
    for (var i = 0; i < evs.length; i++) {
      var ev = evs[i];
      if (ev.k === 6) { // Contiguous_Slice：层起点（早于 RmsNorm；重复以先者为准）
        if (!pend && !denseP && !moeS) pend = { s: ev.s, ri: ev.ri, fromSlice: true };
      } else if (ev.k === 7) { // RmsNorm：层起点（首个；层内多次 RmsNorm/前置 Slice 以最早者为准）
        if (denseP || moeS) closeFallback(ev.s, ev.ri, true); // 前层尾未封 → 兜底
        if (!pend) pend = { s: ev.s, ri: ev.ri };
      } else if (ev.k === 9) { // QuantBatchMatmulV3：DSA 半层终点
        if (pend) { pushW(pend.s, pend.ri, ev, 'attn'); pend = null; }
      } else if (ev.k === 8 || ev.k === 14) { // AddRmsNormBias / AddRmsNorm：后半起点
        moeS = { s: ev.s, ri: ev.ri };
        if (pend) { denseP = { s: pend.s, ri: pend.ri }; pend = null; }
        moeHint = false;
        if (ev.k === 14) ffnHint = true;
      } else if (ev.k === 11) { // MoE 提示算子：后半出现才算
        if (moeS) moeHint = true;
      } else if (ev.k === 15) { // QuantMatmul：FFN 后半证据
        if (moeS) ffnHint = true;
      } else if (ev.k === 10) { // MatmulCommon_MatMulV2：层尾
        closeAtTail(ev);
      }
      // A2 不以 ArgMax 封层：末层缺 MM2 仍走文件最大行兜底（GLM5.1 口径）。
      // 主 ArgMax 后的投机由全局 markSpecByArgMax 补标（与 A3/Qwen/hc/mm3 同一规则）。
    }
    // 末层缺 MM2 → 文件最大行结束（Start+Duration）兜底
    if (pend || denseP || moeS) {
      var maxE = -Infinity, maxRi = 0;
      for (var r = 1; r < rowS.length; r++) {
        if (isNaN(rowS[r]) || rowD[r] == null) continue;
        var e2 = rowS[r] + rowD[r];
        if (e2 > maxE) { maxE = e2; maxRi = r; }
      }
      if (maxE === -Infinity) maxE = moeS ? moeS.s : (denseP ? denseP.s : pend.s);
      closeFallback(maxE, maxRi, true);
    }
    return wins;
  }

  /* ---------- GLM A3 工具链状态机（双 AddRmsNormBias 层链） ----------
   * A3 实测（【GLM5.1】Prefill-PP4DP1TP8-A3双机，b46c2537…×2）：与 A2 算子链同源
   * 不同形——每层 2 个 AddRmsNormBias（后注意 #1 / 后 FFN·MoE #2）；
   * MatmulCommon_MatMulV2（A2 名）改名 MatMulCommon_MatMulV2 且只出现于注意半层
   * 内部（不再作层尾）；QuantBatchMatmulV3 每层多个（不再作半层终点）；层首 Slice
   * 同样层中间出现（起点只能用 RmsNorm）。
   * 产窗规则：
   *   层起点 = RmsNorm 族算子（层内后续 RmsNorm 族如 KvRmsNormRopeCache 以首个为准）；
   *   注意半层 = [层起 → AddRmsNormBias#1 起)，后半 = [#1 → #2 止]（#1 归后半首算子）；
   *   后半内出现 MoE 提示算子 → DSA+MoE 对窗（attn+moe）；无 → Dense 整层单窗。
   * 兜底：#2 缺失（每 chunk 末层实测即无，#1 后直接跨机通信间隙进入下一 chunk）→ 以下一层
   *   RmsNorm 或文件末封窗，终点取最近标记算子结束（通信间隙不入层窗）；
   *   孤立 RmsNorm（无 ANB 边界）不成层，防伪窗。
   * ArgMax 断主模型：其后窗标 spec（MTP，不计层）且首窗 brk 硬断 chunk，避免投机层
   *   并入下一 chunk（78+MTP=81 导致整模型未识别）。下一 chunk 起点 =
   *   Index 后的 _compute_slot_mapping_kernel（不用 Cast：Cast 可夹在 ArgMax 与 MTP 之间）。 */
  function glmA3ChainWindows(evs, rowS, rowD, warnings) {
    var wins = [];
    var pend = null;      // {s, ri} 层起点（首个 RmsNorm 族算子 / 层起 ANB）
    var anb1 = null;      // {s, ri} 半层界（ANB#1 或 AddRmsNorm FFN 起）
    var moeHint = false;  // 后半内 MoE 提示算子
    var ffnHint = false;  // 后半 QuantMatmul / FFN-norm 切分
    var ffnSplit = false; // #1 是 AddRmsNorm（非 Bias）→ DSA+FFN
    var lastMk = null;    // {e, ri} 最近标记算子结束（兜底封窗终点）
    var afterMain = false; // 已过主模型 ArgMax → 后续窗为 MTP 投机
    var pendingBrk = false; // ArgMax / 下一 chunk 前处理后，新层首窗硬断 chunk
    var specStep = 0;
    var specFrom = 0;
    var nSpecLayers = 0;  // 本段已标 MTP 层数（上限防 runaway）
    var MAX_MTP_LAYERS = 8;
    function endOf(e) { return e.s + (rowD[e.ri] || 0); }
    function pushW(s0, ri0, e1, ri1, role, ffn) {
      var w = { k: wins.length, s: s0, e: e1, d: e1 - s0, short: false,
                kind: null, role: role, preIdx: ri0, postIdx: ri1 };
      if (ffn) w.ffn = true;
      wins.push(w);
    }
    function markSpecRange(lo, hi, step, arg) { // [lo, hi) 标投机步
      if (hi <= lo || !step) return;
      var w0 = wins[lo], wL = wins[hi - 1];
      for (var i = lo; i < hi; i++) {
        wins[i].spec = true;
        wins[i].specStep = step;
        wins[i].short = true;
      }
      if (arg && arg.e > wL.e) { wL.specPostS = wL.e; wL.specPostE = arg.e; }
      if (lo === specFrom && w0 && lastArgE != null && w0.s > lastArgE) {
        w0.specPreS = lastArgE;
        w0.specPreE = w0.s;
      }
    }
    var lastArgE = null;
    function isFfnPair() { return (ffnHint || ffnSplit) && !moeHint; }
    /** 新封层窗：MTP 标 spec + 首窗 brk。ArgMax 后仅 MoE 层算投机；
     *  无 MoE 的层（DSA+FFN 对窗或未切开的单窗）= 下一主 chunk。 */
    function stampNew(from, wasMoe) {
      if (from >= wins.length) return;
      if (afterMain && !wasMoe) {
        if (from > specFrom) {
          specStep++;
          markSpecRange(specFrom, from, specStep, null);
        }
        afterMain = false;
        nSpecLayers = 0;
        wins[from].brk = true;
        pendingBrk = false;
        specFrom = wins.length;
        return;
      }
      if (pendingBrk) { wins[from].brk = true; pendingBrk = false; }
      if (!afterMain) return;
      nSpecLayers++;
      for (var si = from; si < wins.length; si++) {
        wins[si].spec = true;
        wins[si].short = true;
        wins[si].specStep = specStep + 1;
        if (si === from && lastArgE != null && wins[si].s > lastArgE) {
          wins[si].specPreS = lastArgE;
          wins[si].specPreE = wins[si].s;
        }
      }
      if (nSpecLayers >= MAX_MTP_LAYERS) {
        afterMain = false;
        pendingBrk = true;
        nSpecLayers = 0;
        specFrom = wins.length;
      }
    }
    function closeLayer(endVal, riEnd) { // ANB#2 / QuantMatmul / 兜底封层
      var from = wins.length;
      var wasMoe = moeHint;
      var wasFfn = isFfnPair();
      if (anb1 && pend) {
        if (moeHint || ffnHint || ffnSplit) {
          pushW(pend.s, pend.ri, anb1.s, anb1.ri, 'attn');
          pushW(anb1.s, anb1.ri, endVal, riEnd, 'moe', wasFfn);
        } else {       // Dense 整层单窗（后半无 MoE/FFN 证据）
          pushW(pend.s, pend.ri, endVal, riEnd, 'single');
        }
      } else if (anb1) { // 罕见：层起缺失只有后半
        pushW(anb1.s, anb1.ri, endVal, riEnd, 'moe', wasFfn);
      }
      pend = null; anb1 = null; moeHint = false; ffnHint = false; ffnSplit = false;
      stampNew(from, wasMoe);
    }
    function onArgMax(ev) {
      if (pend || anb1) closeLayer(lastMk ? lastMk.e : ev.s, lastMk ? lastMk.ri : ev.ri);
      var argE = endOf(ev);
      if (afterMain) {
        specStep++;
        markSpecRange(specFrom, wins.length, specStep, { e: argE });
      }
      afterMain = true;
      pendingBrk = true;
      lastArgE = argE;
      specFrom = wins.length;
      nSpecLayers = 0;
    }
    function onNewMainPre(ev) { // Index / slot_mapping：下一主 chunk 前处理
      if (!afterMain) return;
      if (pend || anb1) closeLayer(lastMk ? lastMk.e : ev.s, lastMk ? lastMk.ri : ev.ri);
      if (wins.length > specFrom) {
        // MTP 已开始：这是下一主 chunk 的 Index/slot，收口投机
        specStep++;
        markSpecRange(specFrom, wins.length, specStep, null);
        afterMain = false;
        nSpecLayers = 0;
        specFrom = wins.length;
      }
      // MTP 尚未开始（Index/slot 夹在 ArgMax 与投机之间）：保持 afterMain，
      // 后续 MTP 仍标 spec；pendingBrk 给投机之后的首个主层。
      pendingBrk = true;
    }
    for (var i = 0; i < evs.length; i++) {
      var ev = evs[i];
      if (ev.k === 4 || ev.k === 5) { // ArgMax：主模型止 / 一次投机步止
        onArgMax(ev);
        continue;
      }
      if (ev.k === 13 || ev.k === 16) { // Index / slot_mapping → 下一主 chunk（不用 Cast：Cast 常夹在 ArgMax 与 MTP 之间，会把投机并进下一 chunk）
        if (ev.k === 16) {
          var prevSlotEv = null;
          for (var ps = i - 1; ps >= 0; ps--) {
            if (evs[ps].k === 16) { prevSlotEv = evs[ps]; break; }
          }
          if (prevSlotEv) {
            var pe = prevSlotEv.s + (rowD[prevSlotEv.ri] || 0);
            if (evs[i - 1].k === 16 || ev.s <= pe + SLOT_FRAG_SLACK) continue;
          }
        }
        onNewMainPre(ev);
        continue;
      }
      if (ev.k === 7) { // RmsNorm：层起点（前层 #2 缺 → 兜底封层；首个为准）
        if (anb1) closeLayer(lastMk ? lastMk.e : ev.s, lastMk ? lastMk.ri : ev.ri);
        if (!pend) pend = { s: ev.s, ri: ev.ri };
      } else if (ev.k === 8 || ev.k === 14) { // ANB / AddRmsNorm：无 pend = 层起；有 pend = #1 半层界 / #2 层尾
        if (!pend) {
          pend = { s: ev.s, ri: ev.ri };
          if (ev.k === 14) ffnSplit = true;
        } else if (!anb1) {
          anb1 = { s: ev.s, ri: ev.ri };
          moeHint = false; ffnHint = false;
          if (ev.k === 14) ffnSplit = true;
        } else closeLayer(endOf(ev), ev.ri);
      } else if (ev.k === 11) { // MoE 提示：#1 之后出现才算
        if (anb1) moeHint = true;
      } else if (ev.k === 15) { // QuantMatmul：FFN 后半；亦为 GLM5.2 对窗层尾（下一层起 ANB 不再当 #2）
        if (anb1) ffnHint = true;
        if (pend && anb1 && (ffnSplit || moeHint)) closeLayer(endOf(ev), ev.ri);
      }
      // k6 Slice / k9 QBM3 / k10 MM2：A3 不作边界，仅推进兜底终点
      if ((ev.k >= 6 && ev.k <= 11) || ev.k === 14 || ev.k === 15) {
        var e2 = endOf(ev);
        if (!lastMk || e2 > lastMk.e) lastMk = { e: e2, ri: ev.ri };
      }
    }
    if (pend || anb1) { // 文件末层兜底
      var endF = lastMk ? lastMk.e : (anb1 ? anb1.s : pend.s);
      closeLayer(endF, lastMk ? lastMk.ri : (anb1 ? anb1.ri : pend.ri));
    }
    if (afterMain && wins.length > specFrom) { // 末步无收尾 ArgMax 仍标投机（模糊）
      specStep++;
      markSpecRange(specFrom, wins.length, specStep, null);
    }
    return wins;
  }

  /* ---------- Qwen 算子链状态机（模块边界切窗） ----------
   * 输入：行名/归零 start/时长表 + 语义常量（文件按时间序；逐行扫描）。
   * 产窗规则（对齐 Qwen3.5-27B kernel_details.csv）：
   *   前处理 = IndexAiCore_Index ~ 链首 GemmaRmsNorm（缺 Index 回退 Cast）；
   *   chunk 起点 = `_compute_slot_mapping_kernel`（硬断；连续/断开片段合成一次；
   *     层内 IndexAiCore_Index 不断链）；
   *   链起点 = GemmaRmsNorm（仅第 1 层注意；层 2 起注意以 AddRmsNormBias 起）；
   *   模块边界 = AddRmsNormBias：注意（GDN LA / GQA FA）与 FFN/MoE 严格交替；
   *   周期 = [LA×3 + FA×1]：27B 重复 12 次、3.6-27B 重复 16 次、35B 重复 10 次；
   *     FA = 窗内 FusedInferAttentionScore（Prefill / Decode 同算子）；
   *   LA = 窗内 ChunkGateDelta/ChunkGatedDelta + CausalConv1D/CausalConv1d +
   *     fused_gdn_gating / recompute_w_u_fwd（la 标记）；
   *   FFN = 窗内 SwiGLU/QuantMatmul/MatMul（ffn 标记）；MoE 证据算子 → moe 标记；
   *   后处理 = 链末奇数模块 AddRmsNormBias ~ ArgMaxV2（tail，不计层）；
   *   ArgMaxV2 断链；投机：主模型完整 FFN 对之后的 GemmaRmsNorm 起（ArgMax 可在草稿后），
   *     一步 = GemmaRmsNorm → ArgMaxV2；一步内多个 GemmaRmsNorm 并入同一注意窗
   *     （单独 Gemma 窗不得另计层）；不得并入下一主 chunk 层数。
   *     无逐步 ArgMax 的短草稿同样标 spec。slot_mapping 只切下一主 chunk，不结束投机区。 */
  function qwenChainWindows(rowN, rowS, rowD, sem, warnings) {
    var wins = [];
    var chain = false;      // 处于一条 GemmaRmsNorm 起的链（主模型 / 投机链）
    var cur = null;         // 当前模块 { s, ri, role, maxE, fa, moe, brk }
    var lastRole = null;    // 链内上一模块角色（交替依据）
    var pendingBrk = false; // ArgMax / Index 之后的新链首窗硬断 chunk
    var prevSlot = false;   // 上一行已是 slot_mapping（连续片段）
    var slotRunE = null;    // 当前 slot 片段 run 的结束时刻
    var chainWin0 = 0;      // 当前链首窗下标（奇偶计数判模型尾）
    var sawMain = false;    // 已收过长于 MTP 草稿的主模型链
    var afterMain = false;  // 主模型 ArgMax 之后：直到下一条长主链都是投机区
    var specStep = 0;       // FA+MoE / FA+FFN 投机步序号（1 起）
    var lastArgE = null;    // 上一 ArgMax 结束（下一步前处理起点）
    var MAX_SPEC_WINS = 16; // 投机一步最多窗数（长于这 = 下一主模型）
    function closeAt(endVal, riEnd) {
      if (!cur) return;
      var e = Math.min(cur.maxE, endVal); // 不越过下一模块起点
      if (e < cur.s) e = cur.s;
      wins.push({ k: wins.length, s: cur.s, e: e, d: e - cur.s, short: false,
                  kind: null, role: cur.role, fa: !!cur.fa, moe: !!cur.moe,
                  la: !!cur.la, ffn: !!cur.ffn, brk: !!cur.brk,
                  preIdx: cur.ri, postIdx: riEnd });
      cur = null;
    }
    function closeChainTail() { // 链收尾奇偶判定（见上注）：奇数链末模块 = 模型尾
      var nChain = wins.length - chainWin0;
      if (nChain >= 3 && (nChain % 2) === 1) wins[wins.length - 1].tail = true;
    }
    function markSpecWins(lo, hi, step, argS, argE) {
      for (var i = lo; i <= hi; i++) {
        wins[i].spec = true;
        wins[i].specStep = step;
        wins[i].short = true;
      }
      var w0 = wins[lo];
      if (lastArgE != null && w0 && w0.s > lastArgE) {
        w0.specPreS = lastArgE;
        w0.specPreE = w0.s;
      }
      var n = hi - lo + 1;
      if (n >= 3) {
        wins[hi].specPost = true;
        wins[hi].tail = true;
        if (argE != null && argE > wins[hi].e) {
          wins[hi].e = argE;
          wins[hi].d = wins[hi].e - wins[hi].s;
        }
      } else if (argS != null && n >= 2 && wins[lo + 1].e < (argE != null ? argE : argS)) {
        wins[lo + 1].specPostS = wins[lo + 1].e;
        wins[lo + 1].specPostE = argE != null ? argE : argS;
      }
    }
    function looksSpecRun(lo, hi) {
      var n = hi - lo + 1;
      if (n < 2 || n > MAX_SPEC_WINS || (n % 2) !== 0) return false;
      for (var mi = lo; mi <= hi; mi += 2) {
        var wa = wins[mi], wb = wins[mi + 1];
        // 35B 草稿 = GQA+MoE（fa）；27B 草稿 = GDN+FFN（la）。都按对窗拆步。
        if (!wa || wa.role !== 'attn' || !(wa.fa || wa.la) || (wa.fa && wa.la)) return false;
        if (!wb || wb.role !== 'moe') return false;
      }
      return true;
    }
    function finishQwenChain(argS, argE) {
      var lo = chainWin0, hi = wins.length - 1;
      if (hi < lo) return;
      var n = hi - lo + 1;
      var w0 = wins[lo], w1 = n >= 2 ? wins[lo + 1] : null;
      // 主 ArgMax 之后的短链 = 投机（Gemma→ArgMax 一步；无逐步 ArgMax 的 FA+MoE 对仍按步拆）
      if (afterMain && n <= MAX_SPEC_WINS) {
        if (looksSpecRun(lo, hi)) {
          for (var p = lo; p <= hi; p += 2) {
            specStep++;
            markSpecWins(p, Math.min(p + 1, hi), specStep, null, null);
          }
        } else {
          specStep++;
          markSpecWins(lo, hi, specStep, argS, argE);
        }
        return;
      }
      if (afterMain && n > MAX_SPEC_WINS) {
        afterMain = false;
        sawMain = true;
        closeChainTail();
        return;
      }
      var looksMtp = sawMain && w0 && w0.role === 'attn' && w0.fa && w1 && w1.role === 'moe' && n <= 3;
      if (looksMtp) {
        specStep++;
        markSpecWins(lo, hi, specStep, argS, argE);
      } else if (sawMain && looksSpecRun(lo, hi)) {
        for (var p = lo; p <= hi; p += 2) {
          specStep++;
          markSpecWins(p, Math.min(p + 1, hi), specStep, null, null);
        }
      } else if (sawMain && n >= 2 && (n % 2) === 0 && n <= 4) {
        // 主链之后的短草稿（GDN+FFN 无 FA）不计层，并入本 chunk（无 slot 不另切）
        for (var qi = lo; qi <= hi; qi++) wins[qi].short = true;
      } else {
        if (n >= 4) sawMain = true;
        closeChainTail();
      }
    }
    function onNewChunkPre(s, ri) { // 仅 slot_mapping：下一 Prefill chunk 或 Decode
      if (cur) closeAt(s, ri);
      if (chain) finishQwenChain(null, null);
      chain = false;
      pendingBrk = true;
      // 不复位 afterMain：Index+slot 常在投机之前（下一步 prepare）
    }
    for (var ri = 1; ri < rowN.length; ri++) {
      var nm = rowN[ri];
      if (!nm || isNaN(rowS[ri])) continue;
      var s = rowS[ri], e = s + (rowD[ri] || 0);
      // 层内 aclnnIndex_IndexAiCore_Index 是普通算子（35B 实测上千次），不得断链；
      // 切 chunk 只认 `_compute_slot_mapping_kernel`；连续/断开片段合成一次。
      if (isQwenSlotMapName(nm, sem)) {
        if (!slotMapContinues(s, prevSlot, slotRunE)) onNewChunkPre(s, ri);
        slotRunE = Math.max(slotRunE == null ? e : slotRunE, e);
        prevSlot = true;
        continue;
      }
      prevSlot = false;
      if (isQwenGemmaName(nm, sem)) {          // 链起点（容错：层内出现亦按模块界处理）
        // 连续 Gemma：仍在注意模块则吸收（单独 Gemma 窗 + Gemma+matmul 不当两层）
        if (chain && cur && cur.role === 'attn') {
          if (e > cur.maxE) cur.maxE = e;
          continue;
        }
        var closedMoe = !!(cur && cur.role === 'moe');
        if (cur) closeAt(s, ri);
        // 主模型已走完整 FFN 对后又见 Gemma、且无 slot 硬断 → 投机起
        // （3.6 草稿常在 ArgMax 之前：Gemma 独窗 + Gemma+MatMulV3）
        if (chain && closedMoe && (wins.length - chainWin0) >= 4) {
          finishQwenChain(null, null);
          chain = false;
          if (sawMain && !pendingBrk) afterMain = true;
        }
        // 投机步已闭合（对窗/短 FA 链）后再来 Gemma = 下一步投机或下一主链
        if (afterMain && chain) {
          var hiG = wins.length - 1;
          if (hiG >= chainWin0 && (looksSpecRun(chainWin0, hiG) ||
              (hiG - chainWin0 + 1 <= 4))) {
            finishQwenChain(null, null);
            chain = false;
          }
        }
        if (chain && sawMain && !afterMain) {
          var hiG2 = wins.length - 1;
          if (hiG2 >= chainWin0 && (looksSpecRun(chainWin0, hiG2) ||
              (hiG2 - chainWin0 + 1 <= 3 && wins[chainWin0] && wins[chainWin0].fa))) {
            finishQwenChain(null, null);
            chain = false;
          }
        }
        if (!chain) chainWin0 = wins.length;    // 新链首窗（链内 Gemma 容错不重置）
        chain = true; lastRole = 'attn';
        cur = { s: s, ri: ri, role: 'attn', maxE: e, fa: false, moe: false, la: false, ffn: false, brk: pendingBrk };
        pendingBrk = false;
      } else if (chain && isQwenAnbName(nm, sem)) {  // 模块边界：注意/FFN(MoE)交替
        if (cur) closeAt(s, ri);
        var role = lastRole === 'attn' ? 'moe' : 'attn';
        lastRole = role;
        cur = { s: s, ri: ri, role: role, maxE: e, fa: false, moe: false, la: false, ffn: false, brk: false };
      } else if (chain && isQwenFaName(nm, sem)) {   // FIA → 当前注意模块为 GQA
        if (cur) { cur.fa = true; if (e > cur.maxE) cur.maxE = e; }
      } else if (chain && isMainEndName(nm, sem)) {  // ArgMaxV2 → 断链（主模型止 / 一次投机步止）
        if (cur) { closeAt(s, ri); finishQwenChain(s, e); } // 末模块止于 ArgMax 前；MTP 后再纳入 ArgMax
        if (sawMain) afterMain = true;
        chain = false; pendingBrk = true;
        lastArgE = e;
      } else if (cur) {                              // 模块内普通算子：推进结束时刻
        if (isQwenMoeHintName(nm, sem)) cur.moe = true;
        if (isQwenLaName(nm, sem)) cur.la = true;
        if (isQwenFfnName(nm, sem)) cur.ffn = true;
        if (e > cur.maxE) cur.maxE = e;
      }
    }
    if (cur) { closeAt(cur.maxE, cur.ri); finishQwenChain(null, null); } // 文件末模块兜底
    if (wins.length && wins.every(function (w) { return w.role === 'attn'; })) {
      warnings.push('Qwen 模块边界 AddRmsNormBias 缺失，注意模块未配对 FFN');
    }
    return wins;
  }

  /* ---------- A5-Step 模块链状态机（DSA+FFN / SFA+MoE 对窗） ----------
   * 输入：行名/归零 start/时长表 + 语义常量（文件按时间序；逐行扫描）。
   * 产窗规则（对齐 A5-Step kernel 分层：11×(DSA×3+SFA)+DSA×3 = 47 层）：
   *   链起 = 首个普通 RmsNorm（层 1 Q-norm）或 PP 中段首个 fused；
   *   模块界 = _fused_add_rms_norm_cast_kernel，严格交替 attn / moe（FFN 或 MoE）；
   *   DSA 注意 = FusedInferAttentionScore；SFA 注意 = sparse_attn_prefill / indexer_*；
   *   DSA 后半 = swiglustep（ffn）；SFA 后半 = MoeGatingTopK 等（moe）；
   *   ArgMaxV2 断主模型；chunk 切分仍只认 slot_mapping（连续片段合成一次）。
   *   第 47 层结束后至下一 slot_mapping 的算子并入末模块或留在 chunk 后处理。 */
  function stepChainWindows(rowN, rowS, rowD, sem, warnings) {
    var wins = [];
    var chain = false;
    var cur = null;
    var lastRole = null;
    var pendingBrk = false;
    var prevSlot = false;
    var slotRunE = null;
    function closeAt(endVal, riEnd) {
      if (!cur) return;
      var e = Math.min(cur.maxE, endVal);
      if (e < cur.s) e = cur.s;
      wins.push({ k: wins.length, s: cur.s, e: e, d: e - cur.s, short: false,
                  kind: null, role: cur.role, fa: !!cur.fa, dsa: !!cur.dsa, sfa: !!cur.sfa,
                  moe: !!cur.moe, ffn: !!cur.ffn, brk: !!cur.brk,
                  preIdx: cur.ri, postIdx: riEnd });
      cur = null;
    }
    function startMod(s, ri, e, role, brk) {
      lastRole = role;
      cur = { s: s, ri: ri, role: role, maxE: e, fa: false, dsa: false, sfa: false,
              moe: false, ffn: false, brk: !!brk };
    }
    function onNewChunkPre(s, ri) {
      if (cur) closeAt(s, ri);
      chain = false;
      lastRole = null;
      pendingBrk = true;
    }
    for (var ri = 1; ri < rowN.length; ri++) {
      var nm = rowN[ri];
      if (!nm || isNaN(rowS[ri])) continue;
      var s = rowS[ri], e = s + (rowD[ri] || 0);
      if (isSlotMapName(nm, sem)) {
        if (!slotMapContinues(s, prevSlot, slotRunE)) onNewChunkPre(s, ri);
        slotRunE = Math.max(slotRunE == null ? e : slotRunE, e);
        prevSlot = true;
        continue;
      }
      prevSlot = false;
      if (!chain && (isStepLayerNormName(nm, sem) || isStepFusedName(nm, sem))) {
        chain = true;
        startMod(s, ri, e, 'attn', pendingBrk);
        pendingBrk = false;
      } else if (chain && isStepFusedName(nm, sem)) {
        if (cur) closeAt(s, ri);
        startMod(s, ri, e, lastRole === 'attn' ? 'moe' : 'attn', false);
      } else if (chain && isMainEndName(nm, sem)) {
        if (cur) closeAt(s, ri);
        chain = false;
        lastRole = null;
        pendingBrk = true;
      } else if (cur) {
        if (isStepDsaName(nm, sem)) { cur.dsa = true; cur.fa = true; }
        if (isStepSfaName(nm, sem)) cur.sfa = true;
        if (isStepMoeHintName(nm, sem)) cur.moe = true;
        if (isStepFfnName(nm, sem)) cur.ffn = true;
        if (e > cur.maxE) cur.maxE = e;
      }
    }
    if (cur) closeAt(cur.maxE, cur.ri);
    if (wins.length && wins.every(function (w) { return w.role === 'attn'; })) {
      warnings.push('A5-Step 模块边界 fused_add_rms_norm_cast 缺失，注意模块未配对 FFN/MoE');
    }
    return wins;
  }

  /* ---------- MiniMax-M3 模块链状态机（FA 整层单窗 + SA/MoE 对窗 + 投机单窗） ----------
   * 输入：行名/归零 start/时长表 + 语义常量（文件按时间序；逐行扫描）。
   * 产窗规则（对齐 MiniMax-M3 kernel_details.csv 实测语义，60 层 = 3 FA + 57 SA）：
   *   Gemma 事件流 run = 连续 GemmaRmsNorm 行（仅被非 Gemma 事件行——ANB/SA/MoE/FA
   *   证据、ArgMax——打断；普通行 matmul/通信/rope/Swiglu/Cast 不断）。run 的闭算子
   *   定其义：闭于 FusedInfer → FA 层起点对（输入 norm + q norm，层起点 = run 倒数
   *   第 2 个），开 FA 整层单窗（role='single'）；闭于 SA 证据（MsaIndex 等）→ SA
   *   层内 q/k 对，为注意半层内容不开窗。run 长 ≥3（embedding norm 紧邻 FA1 对）
   *   仅标 FA 窗 brk（窗标记；chunk 一律按 `_compute_slot_mapping_kernel` 切）；
   *   SA 层对窗：attn 半层起 = AddRmsNormBias（FA3 层内残差 ANB 与 SA1 attn 起为
   *     同一物理算子——ANB pend 证据段判别：pend 后续边界前出现 SA 证据 → attn 边界；
   *     FA 层内 ANB#1/#2 由下一 Gemma 对吸收，新 ANB 替换旧 pend）；moe 半层起 =
   *     attn 半层内下一个 ANB（直开，SA 半层内无其它 ANB）；
   *   chunk 尾 = 末 SA moe 后 ANB pend 无 SA/MoE 证据、止于 ArgMaxV2（final norm +
   *     lm_head）→ tail 窗（不计层单位，耗时归后处理）；
   *   ArgMaxV2 = 主采样（首个 = 主模型结束锚点）+ 断链：其后首个普通 RmsNorm
   *     （投机 MTP 层输入 norm，非 Gemma/ANB 族；每投机 chunk 3-5 个）开投机单窗
   *     （short+role='single'，并入本 chunk），止于下一个 ArgMaxV2。防御：
   *     无 fa/sa/moe 证据的投机窗在下一 FA 层起点到达时弃窗，brk 移交新 FA 窗
   *     （实测末个 ArgMax 后无 RmsNorm，正常数据不触发）。 */
  function mm3ChainWindows(rowN, rowS, rowD, sem, warnings) {
    var wins = [];
    var st = 'idle';        // idle | fa | saAttn | saMoe | spec
    var cur = null;         // 当前窗 { s, ri, role, maxE, maxRi, brk, short, fa, moe, sa, tail }
    var gRun = [];          // 事件流连续 GemmaRmsNorm 行号（见上注）
    var pend = null;        // {s, ri} 未决 ANB（SA attn 边界 / chunk 尾 / FA 内吸收）
    var pendingBrk = false; // ArgMax 断链后：投机窗 / 新 FA 窗承接 brk
    var specStep = 0;       // 主 ArgMax 后 RmsNorm→ArgMax 投机步号
    function pushAt(endVal, riEnd) {
      if (!cur) return;
      var e = Math.min(cur.maxE, endVal); // 不越过下一窗起点
      if (e < cur.s) e = cur.s;
      wins.push({ k: wins.length, s: cur.s, e: e, d: e - cur.s, short: !!cur.short,
                  kind: null, role: cur.role, fa: !!cur.fa, moe: !!cur.moe, sa: !!cur.sa,
                  spec: !!cur.spec, specStep: cur.specStep || 0,
                  brk: !!cur.brk, tail: !!cur.tail, preIdx: cur.ri, postIdx: riEnd });
      cur = null;
    }
    function openW(s, ri, role, brk, short) {
      cur = { s: s, ri: ri, role: role, maxE: s + (rowD[ri] || 0), maxRi: ri,
              brk: !!brk, short: !!short, fa: false, moe: false, sa: false, tail: false };
    }
    function advance(e, ri) { // 普通行/内容行推进当前窗结束时刻
      if (cur && e > cur.maxE) { cur.maxE = e; cur.maxRi = ri; }
    }
    /** 封 Gemma run（闭算子 closer：'fa' | 'sa' | 其它事件）：
     *  闭于 FusedInfer（或 fa/idle/spec 态的其它事件——数据缺口防御）→ FA 层起点对，
     *  开 FA 窗（run≥3 = chunk 起点 → brk）；闭于 SA 证据 → SA 层内 q/k 对，不开窗
     *  （其行已作半层内容推进）。 */
    function closeRun(closer) {
      var run = gRun; gRun = [];
      if (run.length < 2) return; // 孤立 Gemma 不成层
      var faStart = closer === 'fa' ||
        (closer !== 'sa' && (st === 'fa' || st === 'idle' || st === 'spec'));
      if (!faStart) return;
      var g0 = run[run.length - 2]; // 输入 norm（run≥3 时倒数第 2 个隔开 embedding norm）
      var faS = rowS[g0];
      if (st === 'spec' && cur && !cur.fa && !cur.sa && !cur.moe) {
        cur = null;          // 无证据投机窗（ArgMax 后预处理误开）→ 弃窗
        pendingBrk = true;   // 其 brk（chunk 断点）移交新 FA 窗
      } else if (cur) {
        pushAt(faS, g0);     // 前窗（FA/SA 半层/投机）止于新 FA 层起点
      }
      var brk = run.length >= 3 || pendingBrk;
      pendingBrk = false;
      pend = null;           // FA 层内 ANB（#1/#2）随层吸收
      st = 'fa';
      openW(faS, g0, 'single', brk, false);
    }
    for (var ri = 1; ri < rowN.length; ri++) {
      var nm = rowN[ri];
      if (!nm || isNaN(rowS[ri])) continue;
      var s = rowS[ri], e = s + (rowD[ri] || 0);
      var isG = isMm3GemmaName(nm, sem);
      var isA = !isG && isMm3AnbName(nm, sem);
      var isSa = !isG && !isA && isMm3SaName(nm, sem);
      var isMoe = !isG && !isA && !isSa && isMm3MoeHintName(nm, sem);
      var isFa = !isG && isMm3FaName(nm, sem);
      var isAmx = !isG && isMainEndName(nm, sem);
      var isRn = !isG && !isA && !isAmx && isGlmNormName(nm, sem); // 普通 RmsNorm（投机层）
      if (isG) {                    // Gemma：run 成员同时是当前窗内容
        gRun.push(ri);
        advance(e, ri);
        continue;
      }
      if (gRun.length && (isA || isSa || isMoe || isFa || isAmx)) {
        closeRun(isFa ? 'fa' : (isSa ? 'sa' : 'x'));
      }
      if (isA) {                    // AddRmsNormBias
        if (st === 'saAttn') {      // attn 半层内唯一下一 ANB = moe 边界 → 直开对窗后半
          pushAt(s, ri);
          openW(s, ri, 'moe', false, false);
          st = 'saMoe';
        } else if (st === 'fa' || st === 'saMoe' || st === 'idle') {
          pend = { s: s, ri: ri };  // 未决（新 ANB 替换旧 pend：FA #1→#2 取近者）
        } else {
          advance(e, ri);           // spec：投机层内 ANB 吸收
        }
      } else if (isSa) {            // SA 证据（split_qkv/MsaIndex/SparseAttentionScore）
        if (pend && st !== 'spec') { // pend = SA attn 边界（含 FA3 层内 ANB#2 同算子）
          if (cur) pushAt(pend.s, pend.ri);
          openW(pend.s, pend.ri, 'attn', false, false);
          pend = null;
          st = 'saAttn';
        } else if (st === 'fa' || st === 'saMoe') { // ANB 缺失防御：就地开 attn 半层
          pushAt(s, ri);
          openW(s, ri, 'attn', false, false);
          st = 'saAttn';
        }
        if (cur) { cur.sa = true; advance(e, ri); }
      } else if (isMoe) {           // MoE 证据（MoeGatingTopK/MegaMoE…）
        if (st === 'saAttn' && !pend) { // ANB 缺失防御：attn 半层内直现 MoE 证据
          pushAt(s, ri);
          openW(s, ri, 'moe', false, false);
          st = 'saMoe';
        } else if (pend && (st === 'fa' || st === 'idle')) { // FA 内 ANB 后直现 MoE 证据
          if (cur) pushAt(pend.s, pend.ri);
          openW(pend.s, pend.ri, 'moe', false, false);
          pend = null;
          st = 'saMoe';
        }
        if (cur) { cur.moe = true; advance(e, ri); }
      } else if (isFa) {            // FusedInferAttentionScore（FA/投机层 GQA 证据）
        if (cur) { cur.fa = true; advance(e, ri); }
      } else if (isAmx) {           // ArgMaxV2：主采样 + 断链
        if (st === 'saMoe' && pend) { // 末 SA moe 后 ANB 止于此 = final norm + lm_head chunk 尾
          pushAt(pend.s, pend.ri);
          wins.push({ k: wins.length, s: pend.s, e: s, d: s - pend.s, short: false,
                      kind: null, role: 'single', fa: false, moe: false, sa: false,
                      brk: false, tail: true, preIdx: pend.ri, postIdx: ri });
          pend = null;
        } else if (cur) {
          pushAt(s, ri);            // 常规收窗（投机窗止于其 ArgMax；缺口防御含 FA/attn）
        }
        pend = null;
        st = 'idle';
        pendingBrk = true;
      } else if (isRn) {            // 普通 RmsNorm
        if (st === 'idle' && pendingBrk) { // ArgMax 后首个 = 投机 MTP 层输入 norm → 投机单窗
          specStep++;
          openW(s, ri, 'single', true, true);
          cur.spec = true;
          cur.specStep = specStep;
          st = 'spec';
        } else {
          advance(e, ri);           // 层内/投机内后续 RmsNorm = 内容
        }
      } else {
        advance(e, ri);             // 普通行（matmul/通信/rope/Swiglu/Cast…）
      }
    }
    if (gRun.length >= 2) closeRun('x');    // 文件末 run 兜底（FA 开窗后由下方封窗）
    if (cur) pushAt(cur.maxE, cur.maxRi);   // 文件末窗兜底（截断卡末层）
    if (!wins.length) {
      warnings.push('MiniMax 模块链未切出层窗（GemmaRmsNorm 对 / AddRmsNormBias 边界序列不完整）');
    }
    return wins;
  }

  /* ---------- DeepSeek（hc 方案）MTP 投机步识别 ----------
   * 实测形态（P-3.5K_1.5K-cc192 pp3 卡）：主模型 chunk → 主 ArgMax（采样/verify）→
   * N×(SWA 注意窗+MoE 窗) 连续投机突发段（同 chunk，窗间仅数 µs）→ verify ArgMax
   * 串（段后 ~0.7ms 起，5-6 个）→ 下一主模型 chunk。步与步之间没有 ArgMax —— 按
   * 「注意窗开新组」分步，不按 ArgMax 分组。主 chunk 判据 = chunk 内含层型证据窗
   * （idx/comp，即 C4A/C128A 层）；投机段的注意窗是纯 SWA（sa 无 idx/comp）不
   * 算主 chunk，且其窗耗时可越过短窗阈值（实测末段 2.4-2.9ms），不能用「含非短
   * 窗」判定。旧数据/fixture 无 Indexer/Compressor 算子 → 无主 chunk，整体跳过。
   * 一步有效判据（与普通采样尾的区分，全部满足才标记）：
   *   ① 组内窗数 ≤3（SWA 草稿层 = 注意窗+MoE 窗，至多再拆一窗）；
   *   ② 组含注意证据（kind='attn' 或 idx/comp/sa）且含 MoE 证据（kind='moe' 或
   *      moeForm）—— 纯 MoE 采样尾（无注意窗）永不满足；
   *   ③ 组由下一注意窗（步界）或 ArgMax 闭合 —— ArgMax 落在窗内部的旧采样窗
   *      不属于任何组，保持原样；区域末尾无 ArgMax 闭合的末组不判（截断安全）；
   *      连续 ArgMax 间的空组跳过（verify+sample 多重采样容错）。
   * 命中 → 组内窗 spec/specStep/short（不计模型层数）；首窗 specPreS/specPreE
   * （上一 ArgMax ~ 本步起点 = 前处理，仅 ArgMax 后首组设），末窗 specPostS/
   * specPostE（末窗末 ~ 闭合 ArgMax 末 = verify/采样，仅 ArgMax 闭组设）。步号
   * 按主 chunk 重置（12 次 decode × 3 步 → 步号恒 1..3，mtpN=3=投机深度）；其后
   * parse 的 chunk 级兜底（全 spec chunk）把含步 chunk 标 sampling/mtp 供 UI 分组。无投机
   * 的 profile 天然无候选区，不受影响。 */
  function hcCloseSpecGroup(st, group, arg, openE, openFromArg) { // hcSpecSteps 内部：闭合判定+标记
    if (!group.length) return;          // 空组：连续 ArgMax（多重采样）间无窗 → 跳过
    if (group.length > 3) return;       // 窗数过多 → 普通采样突发段，保持原样
    var hasAttn = false, hasMoe = false;
    for (var g = 0; g < group.length; g++) {
      var gw = group[g];
      if (gw.kind === 'attn' || gw.idx || gw.comp || gw.sa) hasAttn = true;
      if (gw.kind === 'moe' || gw.moeForm) hasMoe = true;
    }
    if (!hasAttn || !hasMoe) return;    // 证据不全（纯 MoE 采样尾等）→ 保持原样
    st.step++;
    var w0 = group[0], wL = group[group.length - 1];
    for (var i = 0; i < group.length; i++) {
      group[i].spec = true;
      group[i].specStep = st.step;
      group[i].short = true;
    }
    if (openFromArg && w0.s > openE) { w0.specPreS = openE; w0.specPreE = w0.s; }
    if (arg && arg.e > wL.e) { wL.specPostS = wL.e; wL.specPostE = arg.e; }
  }
  function hcSpecSteps(wins, passes, args) {
    if (!args || !args.length) return;
    var mainPi = []; // 主 chunk（含 idx/comp 层型证据窗）下标；纯 SWA+MoE 投机突发段不算
    for (var pi = 0; pi < passes.length; pi++) {
      for (var wl = passes[pi].winLo; wl <= passes[pi].winHi; wl++) {
        if (wins[wl].idx || wins[wl].comp) { mainPi.push(pi); break; }
      }
    }
    for (var mi = 0; mi < mainPi.length; mi++) {
      var p = passes[mainPi[mi]];
      var lastMainE = -Infinity;
      for (var wl2 = p.winLo; wl2 <= p.winHi; wl2++) {
        if ((wins[wl2].idx || wins[wl2].comp) && wins[wl2].e > lastMainE) lastMainE = wins[wl2].e;
      }
      if (lastMainE === -Infinity) {
        for (var wl3 = p.winLo; wl3 <= p.winHi; wl3++) {
          if (!wins[wl3].spec && !wins[wl3].short && wins[wl3].e > lastMainE) lastMainE = wins[wl3].e;
        }
      }
      if (lastMainE === -Infinity) continue;
      var argLo = -1; // 主 ArgMax = 末窗结束后的首个 ArgMax；无 → 本 chunk 后无投机区（PP 前缀卡）
      for (var ai = 0; ai < args.length; ai++) {
        if (args[ai].s >= lastMainE) { argLo = ai; break; }
      }
      if (argLo < 0) continue;
      var mainArg = args[argLo];
      var nextMainS = (mi + 1 < mainPi.length) ? wins[passes[mainPi[mi + 1]].winLo].s : Infinity;
      var rArgs = []; // 区域 ArgMax（主 ArgMax 后、下一主 chunk 首窗前；均已时间序）
      for (var aj = argLo + 1; aj < args.length && args[aj].s < nextMainS; aj++) rArgs.push(args[aj]);
      var rWins = []; // 区域窗（主 ArgMax 结束后才起的窗；与主 ArgMax 重叠的保守不取）
      for (var wj = 0; wj < wins.length; wj++) {
        if (wins[wj].s > mainArg.e && wins[wj].s < nextMainS) rWins.push(wins[wj]);
      }
      // 归并扫描：ArgMax 完全在窗前 → 闭组；ArgMax 落窗内 → 该窗弃（旧采样尾）；
      // 注意窗且当前组非空 → 步界闭组（无后处理段）后开新组
      var st = { step: 0 }, group = [], openE = mainArg.e, openFromArg = true, rai = 0;
      for (var ri = 0; ri < rWins.length; ri++) {
        var w = rWins[ri];
        while (rai < rArgs.length && rArgs[rai].e <= w.s) {
          hcCloseSpecGroup(st, group, rArgs[rai], openE, openFromArg);
          group = [];
          openE = rArgs[rai].e;
          openFromArg = true;
          rai++;
        }
        if (rai < rArgs.length && rArgs[rai].s < w.e) continue; // ArgMax 在窗内部 → 弃
        var wAttn = !!(w.kind === 'attn' || w.idx || w.comp || w.sa);
        if (wAttn && group.length) { // 新注意窗 = 下一投机步：闭当前组（步界闭组）
          hcCloseSpecGroup(st, group, null, openE, openFromArg);
          openE = group[group.length - 1].e;
          openFromArg = false;
          group = [];
        }
        group.push(w);
      }
      while (rai < rArgs.length) { // 尾随 verify ArgMax：首个闭末组，其余空组跳过
        hcCloseSpecGroup(st, group, rArgs[rai], openE, openFromArg);
        group = [];
        openE = rArgs[rai].e;
        openFromArg = true;
        rai++;
      }
    }
  }

  /* ---------- 主入口 ----------
   * parse(rows2d, headerMap, sem, opts)
   *   rows2d 由 csv.parseCsvText 产出（rows2d[0] = 表头行）
   *   opts.exactTime 保留开关（未来可开）；opts.nameIntern 字符串驻留表（可选）
   * 返回：
   * {
   *   map, rows,                 // 表头映射与原始行引用（详情抽屉用）
   *   nKernels, minStart,        // 有效行数、文件最小 start（归零基准, µs）
   *   windows: [{ k, s, e, d, short, kind, role, preIdx, postIdx }], // 时间序；s/e/d 已归零；
   *                                                             // role: GLM 方案 'single'/'attn'/'moe'，Hc 方案 null
   *                                                             // hc 方案另置层型证据 idx/comp/sa 与 MoE 形态 moeForm
   *   passes:  [{ k, s, e, d, nWin, nShort, winLo, winHi, phase }], // chunk；winLo..winHi 为 windows 下标；
   *                                                             // phase: 'prefill'|'decode'|null（算子名证据，phaseHints 可配）
   *   markers: { cast: [{s}], argMaxExact: [{s}], argMaxAll: [{s}], hcPreStart: [{s,e}] },
   *   unpairedPre / unpairedPost, mode, warnings
   *   scheme: 'hc'|'qwen'|'glm'|null,  // 命中的分层方案（HcPre/HcPost > Qwen 模块链 > GLM A3 层链 > GLM A2 算子链）
   *   probe: { hc, gemma, norm, anb, qbm3, tail, anbPair }  // 方案标记普查（Name 子串命中行数；anbPair=相邻双 ANB 计数）
   * }
   * mode: 'layered' 有层窗 / 'noMarkers' 无任何 HcPre/HcPost
   */
  function parse(rows, map, sem, opts) {
    opts = opts || {};
    var warnings = [];
    var intern = opts.nameIntern || null;
    var nameKey = 'name', startKey = 'start', durKey = 'dur';

    var minStart = Infinity;
    var rowS = new Array(rows.length);   // 每行归零后 start；无 start 行 = NaN
    var rowD = new Array(rows.length);   // 每行 duration
    var rowN = new Array(rows.length);   // 驻留 name（null = 无）
    var rowSh = new Array(rows.length);  // Input Shapes 原文（无列 = ''）
    var hasShapes = map.has && map.has('shapes');

    for (var ri = 1; ri < rows.length; ri++) {
      var row = rows[ri];
      if (!row) { rowS[ri] = NaN; rowSh[ri] = ''; continue; }
      var nm = map.getTrim(row, nameKey);
      rowN[ri] = nm ? (intern ? intern(nm) : nm) : null;
      var s = csv.num(map.get(row, startKey));
      rowS[ri] = (s === null) ? NaN : s;
      if (s !== null && s < minStart) minStart = s;
      rowD[ri] = csv.num(map.get(row, durKey));
      rowSh[ri] = hasShapes ? (map.get(row, 'shapes') || '') : '';
    }
    var nKernels = 0, nWithTime = 0;
    for (var ri2 = 1; ri2 < rows.length; ri2++) {
      if (rowN[ri2] === null) continue;
      nKernels++;
      if (!isNaN(rowS[ri2])) nWithTime++;
    }
    if (!isFinite(minStart)) minStart = 0;
    for (var ri3 = 1; ri3 < rows.length; ri3++) {
      if (!isNaN(rowS[ri3])) rowS[ri3] -= minStart;
    }

    // --- 事件扫描（层标记 + Cast/ArgMax；三方案：HcPre/HcPost、GLM 算子链、Qwen 模块链）---
    /* 事件种类 k：1=HcPre 2=HcPost 3=Cast 4=ArgMaxV2(精确) 5=ArgMax(子串)
     *   6=GLM Slice 7=GLM RmsNorm 8=AddRmsNormBias(GLM/Qwen 共用) 9=GLM QuantBatchMatmulV3
     *   10=GLM MatmulCommon_MatMulV2 11=GLM MoE 提示算子 12=Qwen GemmaRmsNorm
     *   13=hc 前处理锚 aclnnIndex_IndexAiCore_Index（markers.hc.preStart）
     *   14=GLM AddRmsNorm FFN 起（非 Bias） 15=GLM QuantMatmul（FFN 后半）
     *   16=_compute_slot_mapping_kernel（Index 后的跨族 chunk 起点） */
    var evs = []; // {ri, s, k}
    var nHc = 0, nGlmNorm = 0, nGlmAddNorm = 0, nGlmTail = 0, nGemma = 0, nQwenAnb = 0, nQbm3 = 0, nMm3Sa = 0, nQwenLa = 0;
    var nStepFused = 0, nStepSfa = 0, nStepRope = 0;
    for (var ri4 = 1; ri4 < rows.length; ri4++) {
      var nm4 = rowN[ri4];
      if (!nm4) continue;
      var s4 = rowS[ri4];
      if (isNaN(s4)) continue;
      var k4 = 0;
      if (isLayerStartName(nm4, sem)) k4 = 1;
      else if (isLayerEndName(nm4, sem)) k4 = 2;
      else if (isMainStartName(nm4, sem)) k4 = 3;
      else if (isMainEndName(nm4, sem)) k4 = 4;
      else if (isAnyArgMaxName(nm4, sem)) k4 = 5;
      else if (isGlmSliceName(nm4, sem)) k4 = 6;
      else if (isQwenGemmaName(nm4, sem)) { k4 = 12; nGemma++; } // 须先于 k=7（GemmaRmsNorm 含 RmsNorm 子串）
      else if (isGlmNormName(nm4, sem)) { k4 = 7; nGlmNorm++; }
      else if (isGlmAddNormName(nm4, sem) || isQwenAnbName(nm4, sem)) {
        k4 = 8; nGlmAddNorm++;
        if (isQwenAnbName(nm4, sem)) nQwenAnb++;
      }
      else if (isGlmFfnNormName(nm4, sem)) k4 = 14; // DSA+FFN 半层界（须后于 Bias）
      else if (isGlmQbm3Name(nm4, sem)) { k4 = 9; nQbm3++; }
      else if (isGlmMm2Name(nm4, sem)) { k4 = 10; nGlmTail++; }
      else if (isGlmMoeHintName(nm4, sem)) k4 = 11;
      else if (isGlmFfnHintName(nm4, sem)) k4 = 15;
      else if (isSlotMapName(nm4, sem)) k4 = 16;
      else if (isHcPreStartName(nm4, sem)) k4 = 13; // hc/GLM5.2 前处理锚
      if (isMm3SaName(nm4, sem)) nMm3Sa++; // MiniMax SA 证据（独立于 k 分类，mm3 机器自扫描行）
      if (isQwenLaName(nm4, sem)) nQwenLa++; // GDN 线性注意：有则优先 Qwen，避免 27B 投机 mrope 误入 mm3
      if (isStepFusedName(nm4, sem)) nStepFused++;
      if (isStepSfaName(nm4, sem)) nStepSfa++;
      if (isStepRopeName(nm4, sem)) nStepRope++;
      if (k4 === 1 || k4 === 2) nHc++;
      if (k4) evs.push({ ri: ri4, s: s4, k: k4 });
    }
    evs.sort(function (a, b) { return a.s - b.s || a.k - b.k; });

    /* 方案选择：有 HcPre/HcPost → DeepSeek 工具链 LIFO 配对；
     * 否则 fused_add_rms_norm_cast + rope/SFA 证据 → A5-Step 模块链（无 Gemma/ANB，
     *   优先于 MiniMax/Qwen/GLM，避免首层 RmsNorm 误入 GLM）；
     * 否则 GemmaRmsNorm+AddRmsNormBias+SA 证据齐 → MiniMax 模块链（优先于 Qwen ——
     *   两工具链同用 GemmaRmsNorm/AddRmsNormBias，mm3 以 SA 证据算子区分）；
     * 否则 GemmaRmsNorm+AddRmsNormBias 齐 → Qwen 模块链（优先于 GLM ——
     *   GLM 尾算子 MatmulCommon_MatMulV2 为通用算子，不能单独定性）；
     * 否则 GLM 链完整 → A3 双 ANB 层链（两个 AddRmsNormBias 之间无 RmsNorm，
     *   实测每层 2 个 ANB）优先于 A2 算子链（RmsNorm + ANB + 尾算子）；
     * 均无 → noMarkers 退化。 */
    var useHc = nHc > 0;
    var useStep = !useHc && nStepFused > 0 && (nStepSfa > 0 || nStepRope > 0);
    var useMm3 = !useHc && !useStep && nGemma > 0 && nQwenAnb > 0 && nMm3Sa > 0 && nQwenLa === 0;
    var useQwen = !useHc && !useStep && !useMm3 && nGemma > 0 && nQwenAnb > 0;
    // A3 判别：k8(ANB) 后未见 k7(RmsNorm) 又现 k8 = 双 ANB 层（A2 每层仅 1 个 ANB）；
    // GLM5.2 DSA+FFN 的 AddRmsNorm（k=14）亦作半层界，计入 anbOpen
    var nAnbPair = 0, anbOpen = false;
    for (var pi2 = 0; pi2 < evs.length; pi2++) {
      var kk = evs[pi2].k;
      if (kk === 7) anbOpen = false;
      else if (kk === 8 || kk === 14) { if (anbOpen) nAnbPair++; anbOpen = true; }
    }
    var useGlmA3 = !useHc && !useStep && !useMm3 && !useQwen && nGlmNorm > 0 && nGlmAddNorm > 0 && nAnbPair > 0;
    var useGlm = !useHc && !useStep && !useMm3 && !useQwen && !useGlmA3 && nGlmNorm > 0 && nGlmAddNorm > 0 && nGlmTail > 0;
    // 方案标记 + 普查（诊断用：noMarkers 时自报缺哪类标记；diag.js 同源复用）
    var scheme = useHc ? 'hc' : (useStep ? 'step' : (useMm3 ? 'mm3' : (useQwen ? 'qwen' : ((useGlmA3 || useGlm) ? 'glm' : null))));
    var probe = { hc: nHc, gemma: nGemma, norm: nGlmNorm, anb: nGlmAddNorm, qbm3: nQbm3, tail: nGlmTail, anbPair: nAnbPair, mm3Sa: nMm3Sa, qwenLa: nQwenLa,
                  stepFused: nStepFused, stepSfa: nStepSfa, stepRope: nStepRope };

    var wins = [];
    var stack = []; // LIFO：兼容嵌套与串行两种形态；串行时等价 FIFO
    var unpairedPre = [], unpairedPost = [];
    var cast = [], argMaxExact = [], argMaxAll = [], hcPreStart = [], slotMap = [];
    for (var ei = 0; ei < evs.length; ei++) {
      var ev = evs[ei];
      var mEnd = ev.s + (rowD[ev.ri] || 0); // 结束 = Start + Duration
      if (ev.k === 3) cast.push({ s: ev.s, e: mEnd, ri: ev.ri });
      else if (ev.k === 4) { argMaxExact.push({ s: ev.s, e: mEnd, ri: ev.ri }); argMaxAll.push({ s: ev.s, e: mEnd, ri: ev.ri }); }
      else if (ev.k === 5) argMaxAll.push({ s: ev.s, e: mEnd, ri: ev.ri });
      else if (ev.k === 13) hcPreStart.push({ s: ev.s, e: mEnd, ri: ev.ri });
      else if (ev.k === 16) {
        var smLast = slotMap.length ? slotMap[slotMap.length - 1] : null;
        var prevEv = ei > 0 ? evs[ei - 1] : null;
        if (smLast && ((prevEv && prevEv.k === 16) || ev.s <= smLast.e + SLOT_FRAG_SLACK)) {
          smLast.e = Math.max(smLast.e, mEnd);
        } else {
          slotMap.push({ s: ev.s, e: mEnd, ri: ev.ri });
        }
      }
      else if (useHc) {
        if (ev.k === 1) { stack.push(ev); continue; }
        if (ev.k === 2) {
          if (!stack.length) { unpairedPost.push(ev); continue; }
          var pre = stack.pop();
          var d = mEnd - pre.s;
          wins.push({ k: wins.length, s: pre.s, e: mEnd,
                      d: d, short: false, kind: null, role: null, preIdx: pre.ri, postIdx: ev.ri });
        }
      }
    }
    if (useHc && stack.length) unpairedPre = stack;

    // --- GLM 算子链状态机（A3 双 ANB 层链 / A2 Dense 单窗 + DSA+MoE 对窗）---
    if (useGlmA3) wins = glmA3ChainWindows(evs, rowS, rowD, warnings);
    else if (useGlm) wins = glmChainWindows(evs, rowS, rowD, warnings);

    // --- Qwen 模块链状态机（注意+FFN 对窗；ArgMax 断链/投机）---
    if (useQwen) wins = qwenChainWindows(rowN, rowS, rowD, sem, warnings);

    // --- A5-Step 模块链状态机（DSA+FFN / SFA+MoE 对窗）---
    if (useStep) wins = stepChainWindows(rowN, rowS, rowD, sem, warnings);

    // --- MiniMax 模块链状态机（FA 单窗 + SA/MoE 对窗 + 投机单窗）---
    if (useMm3) wins = mm3ChainWindows(rowN, rowS, rowD, sem, warnings);

    var mode = wins.length ? 'layered' : 'noMarkers';
    if (wins.length) {
      if (useHc && (unpairedPre.length || unpairedPost.length)) {
        warnings.push('HcPre/HcPost 配对不完整：未配 pre=' + unpairedPre.length +
                      '，未配 post=' + unpairedPost.length);
      }
    } else {
      // 退化自诊断：普查命中标记 + 指明差哪条链（见 noMarkersWarnings）
      warnings.push.apply(warnings, noMarkersWarnings(probe, scheme));
    }

    if (!argMaxExact.length && argMaxAll.length) {
      warnings.push('未命中精确 ArgMaxV2 名称，按 ArgMax 子串回退（主模型结束定位或受影响）');
    }

    // --- 层窗类型提示（抽样扫描窗内行，最多 400 行/窗）---
    for (var wi = 0; wi < wins.length; wi++) {
      var w = wins[wi];
      var hints = {};
      var scanned = 0;
      // hc 方案：窗内层型/MoE 形态证据（DeepSeek-V4 结构识别；旧数据无该类算子时
      // 字段缺席/为假，下游行为不变。抽样同 400 行上限——均窗 ~33 行远未触顶）
      var hEv = (scheme === 'hc')
        ? { idx: false, comp: false, sa: false, mega: false, unp: false, dfc: false, disp: false, comb: false }
        : null;
      var gEv = (scheme === 'glm')
        ? { dsa: false, sfa: false, ffn: false, moe: false, mega: false, unp: false, dfc: false, disp: false, comb: false }
        : null;
      var sEv = (scheme === 'step')
        ? { dsa: false, sfa: false, ffn: false, moe: false, mega: false, unp: false, dfc: false, disp: false, comb: false }
        : null;
      // 行号区间 [preIdx, postIdx] 的行即窗内容（文件按时间序时精确）
      var lo = Math.min(w.preIdx, w.postIdx), hi = Math.max(w.preIdx, w.postIdx);
      for (var rj = lo + 1; rj < hi && scanned < 400; rj++) {
        var n5 = rowN[rj];
        if (!n5) continue;
        hints[n5] = (hints[n5] || 0) + 1;
        if (hEv) {
          if (isHcIndexerName(n5, sem)) hEv.idx = true;
          if (isHcCompressorName(n5, sem)) hEv.comp = true;
          if (isHcSparseAttnName(n5, sem)) hEv.sa = true;
          hcMoeFormEv(n5, hEv, sem);
        }
        if (gEv) {
          if (isGlmIndexerName(n5, sem)) gEv.dsa = true;
          if (isGlmSfaName(n5, sem)) gEv.sfa = true;
          if (isGlmFfnHintName(n5, sem)) gEv.ffn = true;
          if (isGlmMoeHintName(n5, sem)) gEv.moe = true;
          glmMoeFormEv(n5, gEv, sem);
        }
        if (sEv) {
          if (isStepDsaName(n5, sem)) sEv.dsa = true;
          if (isStepSfaName(n5, sem)) sEv.sfa = true;
          if (isStepFfnName(n5, sem)) sEv.ffn = true;
          if (isStepMoeHintName(n5, sem)) sEv.moe = true;
          stepMoeFormEv(n5, sEv, sem);
        }
        scanned++;
      }
      w.kind = windowKindHint(hints);
      // GLM/Qwen 方案窗：算子名无提示时按 role 定阶段（attn/moe）
      if (!w.kind && (w.role === 'attn' || w.role === 'moe')) w.kind = w.role;
      if (hEv) {
        // 层型证据（dataset.hcStructureCheck 按层型序校验：Indexer→C4A/Compressor→C128A）
        w.idx = hEv.idx; w.comp = hEv.comp; w.sa = hEv.sa;
        // MoE 实测形态（窗级优先级：MegaMoE 全融合 > MoeTokenUnpermute >
        // DispatchFFNCombine > Dispatch+Combine 两算子同窗 = MC2 未启用）
        w.moeForm = hEv.mega ? 'MegaMoE' : hEv.unp ? 'MoeTokenUnpermute'
          : hEv.dfc ? 'DispatchFFNCombine' : (hEv.disp && hEv.comb) ? 'Dispatch+Combine' : null;
        // kind 补强：全局 KIND_HINTS 未命中时按 hc 证据定阶段（裸 Dispatch/Combine
        // 子串对全局表过宽不入表，仅此处受控使用；不覆盖已有判定）
        if (!w.kind) {
          if (w.moeForm) w.kind = 'moe';
          else if (hEv.idx || hEv.comp || hEv.sa) w.kind = 'attn';
        }
      }
      if (gEv) {
        w.dsa = gEv.dsa;
        w.sfa = gEv.sfa;
        if (gEv.ffn) w.ffn = true;
        if (gEv.moe) w.moe = true;
        w.moeForm = gEv.mega ? 'MegaMoE' : gEv.unp ? 'MoeTokenUnpermute'
          : gEv.dfc ? 'DispatchFFNCombine' : (gEv.disp && gEv.comb) ? 'Dispatch+Combine' : (w.moeForm || null);
        if (!w.kind) {
          if (w.moeForm || gEv.moe || (w.ffn && w.role === 'moe')) w.kind = 'moe';
          else if (gEv.dsa || gEv.sfa) w.kind = 'attn';
        }
      }
      if (sEv) {
        w.dsa = !!(w.dsa || sEv.dsa);
        w.sfa = !!(w.sfa || sEv.sfa);
        if (sEv.ffn) w.ffn = true;
        if (sEv.moe) w.moe = true;
        if (sEv.dsa) w.fa = true;
        w.moeForm = sEv.mega ? 'MegaMoE' : sEv.unp ? 'MoeTokenUnpermute'
          : sEv.dfc ? 'DispatchFFNCombine' : (sEv.disp && sEv.comb) ? 'Dispatch+Combine' : (w.moeForm || null);
        if (!w.kind) {
          if (w.moeForm || sEv.moe || (w.ffn && w.role === 'moe')) w.kind = 'moe';
          else if (sEv.dsa || sEv.sfa) w.kind = 'attn';
        }
      }
    }

    // --- chunk（处理片）切分 ---
    var passes = [];
    if (wins.length) {
      wins.sort(function (a, b) { return a.s - b.s || a.k - b.k; });
      // 重新编号
      for (var wi2 = 0; wi2 < wins.length; wi2++) wins[wi2].k = wi2;
      var slotCuts = collectChunkCuts(rowN, rowS, sem, rowD);
      applyChunkCutBreaks(wins, slotCuts);
      // 切 chunk 只认 `_compute_slot_mapping_kernel`（跳过已标投机的窗，硬断落在其后首个主模型窗）。
      // ArgMax 断链 / 层间大间隙不再切开：无该算子 → 整段同一 chunk；投机并入本 chunk。
      // PP 不靠切分，而靠「相邻两次 slot_mapping 之间层数 < 整模型」推断（如 12/48 → PP4）。
      var slotBrkAt = {};
      if (wins.length && slotCuts.length) {
        var w0s = wins[0].s;
        for (var sc = 0; sc < slotCuts.length; sc++) {
          if (slotCuts[sc] <= w0s) continue;
          for (var sw = 1; sw < wins.length; sw++) {
            if (wins[sw].s >= slotCuts[sc] && !wins[sw].spec) { slotBrkAt[sw] = true; break; }
          }
        }
      }
      var gaps = [];
      for (var gi = 1; gi < wins.length; gi++) gaps.push(wins[gi].s - wins[gi - 1].e);
      gaps.sort(function (a, b) { return a - b; });
      var sp = sem.splitProfile || {};
      var T = 0;
      if (gaps.length) {
        T = Math.max(pct(gaps, 0.9) * (sp.K1 != null ? sp.K1 : 2.5),
                     pct(gaps, 0.5) + (sp.K2 != null ? sp.K2 : 100));
      }
      // 短窗阈值：文件级众数窗耗时（仅 Hc 方案无 role 窗 —— GLM/Qwen 模块窗
      // 耗时天然悬殊（GDN≪FFN），误剔会破坏对窗配对，采样/投机由 chunk 级兜底）
      var durs = wins.map(function (w) { return w.d; });
      var modalDur = median(durs);
      var frac = (sp.shortWindowFrac != null) ? sp.shortWindowFrac : 0.3;
      for (var wj = 0; wj < wins.length; wj++) {
        if (!wins[wj].role && wins[wj].d < modalDur * frac) wins[wj].short = true;
      }
      // 切 chunk：仅 slot_mapping 打上的 slotBrkAt（不再用窗 brk / 间隙 T）
      var cur = { k: 0, winLo: 0, winHi: -1, s: wins[0].s, e: wins[0].e };
      for (var wk = 0; wk < wins.length; wk++) {
        if (wk > 0 && slotBrkAt[wk]) {
          cur.winHi = wk - 1;
          finalizePass(cur, wins);
          passes.push(cur);
          cur = { k: passes.length, winLo: wk, winHi: -1, s: wins[wk].s, e: wins[wk].e,
                  brkStart: true };
        }
        cur.e = Math.max(cur.e, wins[wk].e);
      }
      cur.winHi = wins.length - 1;
      finalizePass(cur, wins);
      passes.push(cur);

      // --- chunk 边界佐证：间隙区内无 Cast/Index/slot_mapping 的切分并回前一 chunk ---
      // 同一文件混含 prefill/decode chunk 时，decode chunk 内窗间间隙可达 prefill 的 5-7×，
      // T 被占多数的 prefill 间隙标定过低 → decode chunk 被切碎。合法 chunk 起点 =
      // Cast 或 Index 后的 _compute_slot_mapping_kernel。仅限 GLM（Hc 采样突发段独立
      // 校准不得合并）。标记 < 2 或不足 chunk 数一半不启用。
      var nStartMk = cast.length + hcPreStart.length + slotMap.length;
      if (scheme === 'glm' && nStartMk >= 2 && nStartMk * 2 >= passes.length && passes.length > 1) {
        function markInGap(arr, lo, hi) {
          for (var gi2 = 0; gi2 < arr.length; gi2++) {
            if (arr[gi2].s >= lo && arr[gi2].s <= hi) return true;
          }
          return false;
        }
        var merged = [passes[0]];
        for (var mi = 1; mi < passes.length; mi++) {
          var prevP = merged[merged.length - 1], nxtP = passes[mi];
          if (nxtP.brkStart) { merged.push(nxtP); continue; }
          var gzLo = wins[prevP.winHi].e, gzHi = wins[nxtP.winLo].s;
          var hit = markInGap(cast, gzLo, gzHi) || markInGap(hcPreStart, gzLo, gzHi) ||
                    markInGap(slotMap, gzLo, gzHi);
          if (hit) merged.push(nxtP);
          else {
            prevP.winHi = nxtP.winHi;
            prevP.e = Math.max(prevP.e, nxtP.e);
            finalizePass(prevP, wins);
          }
        }
        for (var ri3 = 0; ri3 < merged.length; ri3++) merged[ri3].k = ri3;
        passes = merged;
      }

      // DeepSeek-V4（hc）MTP：主 ArgMax 后 SWA+MoE 短窗组逐步标记 spec
      if (scheme === 'hc') hcSpecSteps(wins, passes, argMaxExact.length ? argMaxExact : argMaxAll);
      // 全局补标：主 ArgMax 后短尾 / 下一 chunk 短头（Qwen GDN、GLM A2、MiniMax 等）
      markSpecByArgMax(wins, passes, argMaxExact.length ? argMaxExact : argMaxAll);
      peelLeadingSpecPasses(wins, passes);

      // chunk 级两分类（兜底）：chunk 总耗时 < 中位 chunk 总耗时×samplingPassFrac → 整个 chunk 为采样/投机 chunk
      // （cc192 pp3：12 chunk ≈100-160ms vs 12 采样 chunk ≈3-4ms；个别采样窗时长可越过窗级短窗
      //   阈值混入，chunk 级判定修正——采样 chunk 所有窗一律 short，不贡献模型层数）。
      // Decode 主模型耗时 ≪ Prefill，但层窗数与 Prefill 同量级 → 不得当采样。
      var totals = passes.map(function (p) { return p.d; });
      totals.sort(function (a, b) { return a - b; });
      var medTotal = pct(totals, 0.5);
      var pFrac = (sp.samplingPassFrac != null) ? sp.samplingPassFrac : 0.5;
      var maxNWin = 0;
      for (var pn = 0; pn < passes.length; pn++) {
        if (passes[pn].nWin > maxNWin) maxNWin = passes[pn].nWin;
      }
      for (var pi = 0; pi < passes.length; pi++) {
        if (passes[pi].d < medTotal * pFrac) {
          if (maxNWin >= 8 && passes[pi].nWin * 2 >= maxNWin) continue;
          passes[pi].sampling = true;
          for (var wl = passes[pi].winLo; wl <= passes[pi].winHi; wl++) wins[wl].short = true;
        }
      }

      // MiniMax chunk 级两分类：投机 chunk 为单短窗（mm3 状态机 short 标记），其 chunk 总耗时即投机
      // 耗时 —— decode 文件投机 chunk 可占多数（实测 87/116），中位 chunk 总耗时被拉到投机量级，
      // 上方时长阈值失效；改按「chunk 内全部窗均 short」判定（主 chunk 60 层窗 + tail 恒非全短）。
      if (scheme === 'mm3') {
        for (var piM = 0; piM < passes.length; piM++) {
          if (passes[piM].sampling) continue;
          var allShort = true;
          for (var wlM = passes[piM].winLo; wlM <= passes[piM].winHi; wlM++) {
            if (!wins[wlM].short) { allShort = false; break; }
          }
          if (allShort) passes[piM].sampling = true;
        }
      }

      // 全方案：整个 chunk 窗均 spec → 强制采样 chunk，并透出步号供 UI 分组。
      if (scheme === 'qwen' || scheme === 'hc' || scheme === 'glm' || scheme === 'mm3' || scheme === 'step') {
        for (var piQ = 0; piQ < passes.length; piQ++) {
          var nSpec = 0, nAll = 0, stepQ = 0;
          for (var wlQ = passes[piQ].winLo; wlQ <= passes[piQ].winHi; wlQ++) {
            nAll++;
            if (wins[wlQ].spec) { nSpec++; stepQ = wins[wlQ].specStep || stepQ; }
          }
          if (nAll && nSpec === nAll) {
            passes[piQ].sampling = true;
            passes[piQ].mtp = true;
            passes[piQ].specStep = stepQ;
            for (var wlQs = passes[piQ].winLo; wlQs <= passes[piQ].winHi; wlQs++) {
              wins[wlQs].short = true;
            }
          }
        }
      }

      // Prefill/Decode 含主模型 + 投机：全 spec 的 MTP chunk 并回上一主 chunk。
      // 切界只靠 slot_mapping（及间隙/Cast 合并），不把投机单独成组。
      passes = absorbSpecPasses(wins, passes);

      // --- chunk 相位（Prefill/Decode）：算子名证据 + Input Shapes 首维 + 时长兜底 ---
      // prefill 证据（如 GDN 分块扫描 Chunk*）优先于 decode：vLLM chunked prefill
      // 迭代可同时携带 decode token（Chunk*+Recurrent* 并存，实测归 Prefill）；
      // 仅 decode 证据（Recurrent*）→ decode；两者皆无 → 形状/时长兜底。
      // 相位算子只扫主模型段（投机窗可能含 Indexer/SFA，不能把 Decode 标成 Prefill）。
      // Input Shapes 序列维大 → 锁 Prefill（时长不得因某一个异常偏长的 Prefill
      //   把其余大 shape chunk 改成 Decode）；序列维很小 → Decode。
      // 时长只填尚未标注的 chunk，且用中位数抗异常长尾。
      var ph = sem.phaseHints || {};
      var preK = ph.prefill || [], decK = ph.decode || [];
      for (var ppi = 0; ppi < passes.length; ppi++) {
        var span = mainSpanOfPass(passes[ppi], wins);
        passes[ppi].phase = (preK.length || decK.length) ?
          phaseOfPass(span, rowN, rowS, preK, decK) : null;
      }
      refinePhaseByShape(passes, rowS, rowSh, wins, sp.decodeShapeDimMax);
      refinePhaseByDuration(passes, sp.phaseDurRatio, sp.decodeShapeDimMax);
      ensurePhase(passes); // 主模型 chunk 必标 Prefill/Decode（现有+未来模型同一规则）
    }

    var repeatMatch = null;
    var layerRepeat = g.PA && g.PA.layerRepeat;
    if (!layerRepeat && typeof require === 'function') {
      try { layerRepeat = require('./layer-repeat.js'); } catch (eLR) { layerRepeat = null; }
    }
    var repeatCut = false;
    if (layerRepeat && nKernels >= 80) {
      var timedLR = [];
      for (var lri = 1; lri < rowN.length; lri++) {
        if (!rowN[lri] || isNaN(rowS[lri])) continue;
        var durLR = rowD[lri] || 0;
        timedLR.push({ name: rowN[lri], s: rowS[lri], e: rowS[lri] + durLR });
      }
      timedLR.sort(function (a, b) { return a.s - b.s; });
      try { repeatMatch = layerRepeat.analyze(timedLR); } catch (eAn) { repeatMatch = null; }
    }
    // 层界仍是标记窗。这里只记下重复算子切分，供标记方案对不上模型时再用。
    if (repeatMatch && repeatMatch.cuts && repeatMatch.cuts.length) {
      var c0 = repeatMatch.cuts[0];
      var cN = repeatMatch.cuts[repeatMatch.cuts.length - 1];
      var phCut = (sem && sem.phaseHints) || {};
      var preCut = phCut.prefill || [], decCut = phCut.decode || [];
      var spanCut = { s: c0.s, e: cN.e };
      repeatMatch.phase = (preCut.length || decCut.length)
        ? phaseOfPass(spanCut, rowN, rowS, preCut, decCut) : null;
      if (!repeatMatch.phase) repeatMatch.phase = 'prefill';
    }

    return {
      map: map, rows: rows,
      nKernels: nKernels, nWithTime: nWithTime, minStart: minStart,
      windows: wins, passes: passes,
      markers: { cast: cast, argMaxExact: argMaxExact, argMaxAll: argMaxAll, hcPreStart: hcPreStart, slotMap: slotMap },
      unpairedPre: unpairedPre.length, unpairedPost: unpairedPost.length,
      mode: mode, scheme: scheme, probe: probe, warnings: warnings,
      repeatMatch: repeatMatch, repeatCut: repeatCut
    };
  }

  function finalizePass(p, wins) {
    var nShort = 0, total = 0;
    for (var i = p.winLo; i <= p.winHi; i++) {
      total++;
      if (wins[i].short) nShort++;
    }
    p.nWin = total;
    p.nShort = nShort;
    p.sampling = false;
    p.d = p.e - p.s;
  }

  /** chunk 是否整段投机窗（MTP 草稿，不计模型层） */
  function passAllSpec(wins, p) {
    if (!p || p.winLo == null || p.winHi < p.winLo) return false;
    var n = 0, nSpec = 0;
    for (var i = p.winLo; i <= p.winHi; i++) {
      n++;
      if (wins[i] && wins[i].spec) nSpec++;
    }
    return n > 0 && nSpec === n;
  }

  /** 全 spec 的 MTP chunk 并入上一主模型 chunk：Prefill/Decode = 主模型+投机，
   *  切界靠 slot_mapping，不把投机单独成组。 */
  function absorbSpecPasses(wins, passes) {
    if (!passes || passes.length < 2) return passes;
    var out = [passes[0]];
    for (var i = 1; i < passes.length; i++) {
      var p = passes[i];
      var prev = out[out.length - 1];
      var specOnly = !!(p && (p.mtp || passAllSpec(wins, p)));
      var prevMain = prev && !prev.mtp && !passAllSpec(wins, prev);
      if (specOnly && prevMain) {
        prev.winHi = p.winHi;
        prev.e = Math.max(prev.e, p.e);
        finalizePass(prev, wins);
        prev.sampling = false;
        prev.mtp = false;
        prev.specStep = undefined;
      } else {
        out.push(p);
      }
    }
    for (var k = 0; k < out.length; k++) out[k].k = k;
    return out;
  }

  /** 主模型时间域：投机窗之前。相位/形状判定只用这段，避免 MTP 的 Indexer/SFA
   *  把 Decode 标成 Prefill；chunk 总耗时仍含投机（Prefill ≫ Decode）。 */
  function mainSpanOfPass(p, wins) {
    var e = p.e;
    if (wins && p.winLo != null) {
      for (var i = p.winLo; i <= p.winHi; i++) {
        if (wins[i] && wins[i].spec) { e = wins[i].s; break; }
      }
    }
    return { s: p.s, e: e };
  }

  /** chunk 相位判定：chunk 时间域 [p.s, p.e] 内算子名证据计数 —— prefill 证据（GDN 分块
   *  扫描 Chunk* 等）命中 → 'prefill'（chunked prefill 迭代可混 decode 算子，取
   *  prefill 优先）；否则 decode 证据（Recurrent* 等）→ 'decode'；皆无 → null。 */
  function phaseOfPass(p, rowN, rowS, preK, decK) {
    var nPre = 0, nDec = 0;
    for (var ri = 1; ri < rowN.length; ri++) {
      var s = rowS[ri];
      if (isNaN(s) || s < p.s || s > p.e) continue;
      var nm = rowN[ri];
      if (!nm) continue;
      for (var a = 0; a < preK.length; a++) {
        if (nm.indexOf(preK[a]) >= 0) { nPre++; break; }
      }
      for (var b = 0; b < decK.length; b++) {
        if (nm.indexOf(decK[b]) >= 0) { nDec++; break; }
      }
    }
    return nPre > 0 ? 'prefill' : (nDec > 0 ? 'decode' : null);
  }

  /** Decode 前处理+主模型+投机明显短于「典型」Prefill：只填尚未标注的 chunk。
   *  用中位数抗异常长尾（某一个 Prefill 卡住变很长时，其余大耗时差不得改成 Decode）。
   *  Input Shapes 序列维已经很大的 chunk 锁 Prefill，时长不得覆盖。 */
  function refinePhaseByDuration(passes, ratio, maxDec) {
    ratio = ratio != null ? ratio : 5;
    maxDec = maxDec != null ? maxDec : 16;
    var idxs = [];
    var durs = [];
    for (var i = 0; i < passes.length; i++) {
      if (!passes[i].sampling && !passes[i].mtp) { idxs.push(i); durs.push(passes[i].d); }
    }
    if (idxs.length < 2) return;
    var medD = median(durs);
    if (!(medD > 0)) return;
    var lock = maxDec * 4;
    for (var k = 0; k < idxs.length; k++) {
      var p = passes[idxs[k]];
      if (p.shapeMed != null && p.shapeMed > lock) {
        if (!p.phase) p.phase = 'prefill';
        continue;
      }
      if (p.phase) continue;
      if (p.d < medD / ratio) p.phase = 'decode';
      else p.phase = 'prefill';
    }
  }

  /** 主模型 chunk 必须落到 Prefill 或 Decode。算子/形状/时长之后仍未标的：
   *  相对中位时长明显更短 → Decode；其余默认 Prefill。不覆盖已有相位。采样/MTP 不标。 */
  function ensurePhase(passes, ratio) {
    ratio = ratio != null ? ratio : 1.5;
    var idxs = [];
    var durs = [];
    for (var i = 0; i < passes.length; i++) {
      if (!passes[i].sampling && !passes[i].mtp) { idxs.push(i); durs.push(passes[i].d); }
    }
    if (!idxs.length) return;
    var medD = median(durs);
    if (idxs.length >= 2 && medD > 0) {
      for (var k = 0; k < idxs.length; k++) {
        var p = passes[idxs[k]];
        if (p.phase) continue;
        p.phase = p.d < medD / ratio ? 'decode' : 'prefill';
      }
    }
    for (var m = 0; m < idxs.length; m++) {
      if (!passes[idxs[m]].phase) passes[idxs[m]].phase = 'prefill';
    }
  }

  /** Input Shapes 第一维（token 维）。`2048,128` / `(1, 4096)` / `1` → 数字。 */
  function firstShapeDim(sh) {
    if (sh == null || sh === '') return null;
    var m = String(sh).match(/(\d+)/);
    if (!m) return null;
    var n = +m[1];
    return isFinite(n) && n > 0 ? n : null;
  }
  /** 各操作数第一维的最大值（`1,128;2048,64` → 2048）。Decode 常是 batch/token=1 在前，
   *  Prefill 的序列维会出现在另一个操作数的第一维。 */
  function tokenShapeDim(sh) {
    if (sh == null || sh === '') return null;
    var parts = String(sh).split(/[;|]/);
    var best = null;
    for (var i = 0; i < parts.length; i++) {
      var d = firstShapeDim(parts[i]);
      if (d != null && (best == null || d > best)) best = d;
    }
    return best;
  }

  /** Decode 算子 Input Shapes 序列维通常很小。中位数 ≤ maxDec → decode；
   *  明显大于 maxDec → 锁 prefill（时长不得再改）。同文件大/小维差 ≥8× 时短侧 decode。 */
  function refinePhaseByShape(passes, rowS, rowSh, wins, maxDec) {
    maxDec = maxDec != null ? maxDec : 16;
    if (!rowSh || !rowS) return;
    var idxs = [], meds = [];
    for (var i = 0; i < passes.length; i++) {
      if (passes[i].sampling || passes[i].mtp) continue;
      var span = mainSpanOfPass(passes[i], wins);
      var dims = [];
      for (var ri = 1; ri < rowSh.length; ri++) {
        var s = rowS[ri];
        if (isNaN(s) || s < span.s || s > span.e) continue;
        var d = tokenShapeDim(rowSh[ri]);
        if (d != null) dims.push(d);
      }
      if (!dims.length) continue;
      idxs.push(i);
      meds.push(median(dims));
    }
    if (!idxs.length) return;
    var maxM = 0, minM = Infinity;
    for (var j = 0; j < meds.length; j++) {
      if (meds[j] > maxM) maxM = meds[j];
      if (meds[j] < minM) minM = meds[j];
    }
    var split = idxs.length >= 2 && minM > 0 && maxM >= Math.max(maxDec * 4, minM * 8);
    var lock = maxDec * 4;
    for (var k = 0; k < idxs.length; k++) {
      var p = passes[idxs[k]];
      p.shapeMed = meds[k];
      if (meds[k] > lock) p.phase = 'prefill';
      else if (meds[k] <= maxDec) p.phase = 'decode';
      else if (split && meds[k] < Math.sqrt(maxM * minM)) p.phase = 'decode';
      else if (split && !p.phase) p.phase = 'prefill';
    }
  }

  return {
    parse: parse,
    isLayerStartName: isLayerStartName,
    isLayerEndName: isLayerEndName,
    isMainStartName: isMainStartName,
    isMainEndName: isMainEndName,
    isAnyArgMaxName: isAnyArgMaxName,
    isGlmSliceName: isGlmSliceName,
    isGlmNormName: isGlmNormName,
    isGlmAddNormName: isGlmAddNormName,
    isGlmQbm3Name: isGlmQbm3Name,
    isGlmMm2Name: isGlmMm2Name,
    isGlmMoeHintName: isGlmMoeHintName,
    isGlmFfnNormName: isGlmFfnNormName,
    isGlmFfnHintName: isGlmFfnHintName,
    isGlmIndexerName: isGlmIndexerName,
    isGlmSfaName: isGlmSfaName,
    isQwenGemmaName: isQwenGemmaName,
    isQwenAnbName: isQwenAnbName,
    isQwenFaName: isQwenFaName,
    isQwenLaName: isQwenLaName,
    isQwenFfnName: isQwenFfnName,
    isQwenMoeHintName: isQwenMoeHintName,
    isQwenSlotMapName: isQwenSlotMapName,
    isSlotMapName: isSlotMapName,
    isMm3SaName: isMm3SaName,
    isStepFusedName: isStepFusedName,
    isStepLayerNormName: isStepLayerNormName,
    isStepRopeName: isStepRopeName,
    isStepDsaName: isStepDsaName,
    isStepSfaName: isStepSfaName,
    isStepFfnName: isStepFfnName,
    isStepMoeHintName: isStepMoeHintName,
    isHcPreStartName: isHcPreStartName,
    isHcIndexerName: isHcIndexerName,
    isHcCompressorName: isHcCompressorName,
    isHcSparseAttnName: isHcSparseAttnName,
    isHcMoeHintName: isHcMoeHintName,
    windowKindHint: windowKindHint,
    phaseOfPass: phaseOfPass,
    refinePhaseByDuration: refinePhaseByDuration,
    refinePhaseByShape: refinePhaseByShape,
    ensurePhase: ensurePhase,
    firstShapeDim: firstShapeDim,
    tokenShapeDim: tokenShapeDim,
    absorbSpecPasses: absorbSpecPasses,
    markSpecByArgMax: markSpecByArgMax,
    KIND_HINTS: KIND_HINTS,
    pct: pct, median: median
  };
});

/* ===== js/stats.js ===== */
/* stats.js — 算子统计聚合（纯函数；window.PA.stats / Node 双挂载）
 *
 * 口径（需求 3.2 表格 + 阶段0 校准）：
 *   - 分组键 = (Name 精确值, Input Shapes 截断值)；Count=组内行数
 *   - Duration 总 = Σ(有效 dur)；dur 缺失行计 0 并角标缺省数；平均 = 总/Count
 *   - tableCols 中 kind='time' 的 util 列 → SUM；kind='ratio' 的 util 列 →
 *     时长加权平均 Σ(ratio×dur)/Σdur，ratio/dur 缺失行剔除（不参与和与权重）；
 *     组内该列全无可加行 → null（UI 显 '—'）。ratio 值域实测 [0,1]，
 *     存原值由 UI 按 0-100% 显示。
 *   - 作用域 scope（描述对象，避免函数引用比较）：
 *       {type:'all'}                    全文件全部行（含无时间行、窗间/前处理/采样段）
 *       {type:'window', w}              单个层窗 [w.s, w.e)
 *       {type:'windows', wins:[...]}    多个层窗（模型层 = attn窗+moe窗 合并作用域）
 *       {type:'pass', p}                chunk（含 chunk 内窗间间隙的通信行）[p.s, p.e]
 */
(function (root, factory) {
  var api = factory();
  root.PA = root.PA || {};
  root.PA.stats = api;
  if (typeof module !== 'undefined' && module.exports) { module.exports = api; }
})(typeof globalThis !== 'undefined' ? globalThis
  : typeof window !== 'undefined' ? window
  : typeof self !== 'undefined' ? self
  : this,
function () {
  'use strict';

  var g = typeof globalThis !== 'undefined' ? globalThis
        : typeof window !== 'undefined' ? window
        : typeof self !== 'undefined' ? self : this;
  var csv = (typeof module !== 'undefined' && module.exports)
    ? require('./csv.js') : (g.PA && g.PA.csv);
  if (!csv) throw new Error('stats.js: 未找到 PA.csv（请先加载 js/csv.js）');

  function scopeAll() { return { type: 'all' }; }
  function scopeWindow(w) { return { type: 'window', w: w }; }
  function scopeWindows(ws) { return { type: 'windows', wins: ws }; }
  function scopePass(p) { return { type: 'pass', p: p }; }

  /** 时间归属判定（sRel 为归零后 start；null 仅 all 作用域接纳） */
  function inScope(scope, sRel) {
    if (scope.type === 'all') return true;
    if (sRel === null || sRel === undefined || !(sRel >= 0)) return false;
    if (scope.type === 'window') {
      var w = scope.w;
      return sRel >= w.s && sRel < w.e;
    }
    if (scope.type === 'windows') {
      var ws = scope.wins;
      for (var i = 0; i < ws.length; i++) {
        if (sRel >= ws[i].s && sRel < ws[i].e) return true;
      }
      return false;
    }
    if (scope.type === 'pass') {
      var p = scope.p;
      return sRel >= p.s && sRel <= p.e;
    }
    return true;
  }

  /**
   * aggregate({ rows, map, minStart, scope, sem, opts })
   *   rows: 原始行数组（含表头）；map: 对应 HeaderMap；minStart: 归零基准（seg 结果字段）
   *   opts.shapeCap 截断长度（默认 SEMANTICS.ui.maxShapeLen）
   * 返回：
   * {
   *   nRows, groups: [{ name, shapes, count, durTotal, missDur, avg:{v,n},
   *                     util: {key:{v,n}} }] 按 durTotal 降序,
   *   totals: { count, durTotal, missDur, avg, util },
   *   present: [存在且非空值行的 util key], cols: 需求列定义
   * }
   * util.v 语义：kind time → SUM；kind ratio → 时长加权平均（无权重→算术平均）；全缺→null
   */
  function aggregate(o) {
    o = o || {};
    var rows = o.rows, map = o.map, minStart = o.minStart || 0;
    var sem = o.sem;
    var scope = o.scope || { type: 'all' };
    var shapeCap = o.shapeCap != null ? o.shapeCap
                 : (sem && sem.ui && sem.ui.maxShapeLen) || 300;
    var utilDefs = sem && sem.utilCols ? sem.utilCols : null;

    var present = [];
    if (utilDefs) {
      for (var i = 0; i < utilDefs.tableCols.length; i++) {
        var c = utilDefs.tableCols[i];
        if (c.kind && map.has(c.key)) present.push(c.key);
      }
    }

    var groups = Object.create(null);
    var order = [];
    var nameK = map.has('name'), shapeK = map.has('shapes');
    var durK = map.has('dur'), startK = map.has('start');

    function getGroup(name, shapes) {
      var key = name + ' ' + shapes;
      var grp = groups[key];
      if (!grp) {
        grp = { name: name, shapes: shapes, count: 0, durTotal: 0, missDur: 0,
                avgN: 0, util: Object.create(null) };
        groups[key] = grp;
        order.push(grp);
      }
      return grp;
    }

    for (var ri = 1; ri < rows.length; ri++) {
      var row = rows[ri];
      if (!row) continue;
      var nm = nameK ? map.getTrim(row, 'name') : null;
      if (nm === null || nm === undefined || nm === '') continue;

      var sRel = null;
      if (startK) {
        var s0 = csv.num(map.get(row, 'start'));
        if (s0 !== null) sRel = s0 - minStart;
      }
      if (!inScope(scope, sRel)) continue;

      var sh = shapeK ? (map.getTrim(row, 'shapes') || '') : '';
      if (sh.length > shapeCap) sh = sh.slice(0, shapeCap) + '…';
      var dur = durK ? csv.num(map.get(row, 'dur')) : null;

      var grp2 = getGroup(nm, sh);
      grp2.count++;
      if (dur !== null) { grp2.durTotal += dur; grp2.avgN++; }
      else grp2.missDur++;

      if (utilDefs && utilDefs.kindOf) {
        for (var pi = 0; pi < present.length; pi++) {
          var key = present[pi];
          var v = csv.num(map.get(row, key));
          if (v === null) continue;
          var kind = utilDefs.kindOf(key);
          var cell = grp2.util[key] || (grp2.util[key] = { sum: 0, n: 0, ws: 0, wsum: 0 });
          if (kind === 'time') { cell.sum += v; cell.n++; }
          else {
            cell.wsum += v * (dur !== null ? dur : 0);
            cell.ws += (dur !== null ? dur : 0);
            cell.n++;
          }
        }
      }
    }

    // 归一 util：time → SUM；ratio → 时长加权均值（权重全缺 → null，UI 显 '—'）
    function normUtil(cell, kind) {
      if (!cell) return { v: null, n: 0 };
      if (kind === 'time') return { v: cell.sum, n: cell.n };
      var v = (cell.ws > 0) ? cell.wsum / cell.ws : null;
      return { v: v, n: cell.n };
    }
    var defs = utilDefs ? utilDefs.tableCols : [];

    order.sort(function (a, b) { return b.durTotal - a.durTotal || b.count - a.count; });

    var totals = { count: 0, durTotal: 0, missDur: 0, avgN: 0, util: Object.create(null) };
    for (var oi = 0; oi < order.length; oi++) {
      var gr = order[oi];
      // 平均 = 总/Count（缺失 dur 按 0 计入分母，角标 missDur 标注）
      gr.avg = { v: gr.count ? gr.durTotal / gr.count : null, n: gr.count };
      for (var di = 0; di < defs.length; di++) {
        var dc = defs[di];
        if (!dc.kind) continue;
        var cell = gr.util[dc.key];
        gr.util[dc.key] = normUtil(cell, dc.kind);
        var tcell = totals.util[dc.key] || (totals.util[dc.key] = { sum: 0, n: 0, ws: 0, wsum: 0 });
        if (cell) {
          if (dc.kind === 'time') { tcell.sum += cell.sum; tcell.n += cell.n; }
          else { tcell.wsum += cell.wsum; tcell.ws += cell.ws; tcell.n += cell.n; }
        }
      }
      totals.count += gr.count;
      totals.durTotal += gr.durTotal;
      totals.missDur += gr.missDur;
      totals.avgN += gr.avgN;
    }
    totals.avg = { v: totals.count ? totals.durTotal / totals.count : null, n: totals.count };
    for (var di2 = 0; di2 < defs.length; di2++) {
      var dc2 = defs[di2];
      if (!dc2.kind) continue;
      totals.util[dc2.key] = normUtil(totals.util[dc2.key], dc2.kind);
    }

    return { nRows: totals.count, groups: order, totals: totals,
             present: present, cols: defs };
  }

  /** 供 CSV 表头映射使用的合并 wanted 定义：kernel 语义列 + 全部利用率列。
   * 调用方（worker/UI）建 map 时应使用本函数（aggregate 用同一 map 查 util key）。 */
  function headerWanted(sem) {
    var w = {};
    var kern = sem.headers.kernel;
    Object.keys(kern).forEach(function (k) { w[k] = kern[k]; });
    var byKey = sem.utilCols && sem.utilCols.byKey;
    if (byKey) {
      Object.keys(byKey).forEach(function (k) { w[k] = byKey[k]; });
    }
    return w;
  }

  return {
    aggregate: aggregate,
    headerWanted: headerWanted,
    scopeAll: scopeAll,
    scopeWindow: scopeWindow,
    scopeWindows: scopeWindows,
    scopePass: scopePass,
    inScope: inScope
  };
});

/* ===== js/dataset.js ===== */
/* dataset.js — 数据集语义组装：形态判定、模型匹配、跨 pp 级层重建（纯函数）
 *
 * 输入：各 rank/整模型的 seg.parse 结果 + 目录信息 + PA_MODELS
 * 输出：DatasetRecord（纯 JSON 结构，无函数、无原始行——可直接序列化入 IndexedDB）
 *
 * 窗→层规则（阶段0 校准，probe-report.md 结论段）：
 *   - 模型层（结构单元）= 注意力半层窗 + MoE 半层窗 = 2 个 HcPre..HcPost 窗（pair 形态）；
 *     兼容整模型单文件里每层仅 1 窗（single 形态，层内同时含 attn+moe 算子）。
 *   - 分卡 run：每 stage 的 chunk 按序号 k 跨卡对齐（stage 文件内剔除采样 chunk），
 *     第 k chunk 全模型层窗总数 Σ_s == 模型层数 → exact；恒定但不等 → unknown(实测 N)；
 *     随 k 漂移 / 层窗奇偶破坏 → weak（放弃整模型重建，仅逐卡逐 chunk 视图）。
 *   - 层区间按「连续切分假设」分配全局层号：stage0 起 1..n1、stage1 n1+1..n1+n2 …
 *   - 采样/投机 chunk（seg.passes[].sampling）不贡献模型层；整模型形态下 primary 主采样
 *     锚点之后、下一主模型 chunk 之前的每个 ArgMax = 1 次投机推理（多 chunk 不跨 chunk 累计）。
 */
(function (root, factory) {
  var api = factory();
  root.PA = root.PA || {};
  root.PA.dataset = api;
  if (typeof module !== 'undefined' && module.exports) { module.exports = api; }
})(typeof globalThis !== 'undefined' ? globalThis
  : typeof window !== 'undefined' ? window
  : typeof self !== 'undefined' ? self
  : this,
function () {
  'use strict';

  /** 组装引擎版本戳：解析/组装语义升级（如 Qwen 模型尾窗剔除、chunk 相位）时 +1。
   *  记录在导入时刻由当时的引擎组装并固化进 IndexedDB——旧记录不会自动重组装，
   *  打开时按 _ver 比对，不符则用缓存 CSV 重解析迁移（main.js migrateRecord）。
   *  1 = 无版本戳时代（尾窗/相位修复前，35B 会组出 41 单位/未知模型）；
   *  2 = Qwen 模型尾窗 tail 剔除 + chunk 相位 phase + 版本戳引入；
   *  3 = GLM A3 双 ANB 层链识别（此前 A3 工具链 GLM 数据退化 noMarkers）+
   *      退化 whole 记录 schema 补全（passes/layerRefs/markers/primaryIdx）；
   *  4 = PP 前缀分片模型识别（单卡 whole 实测层数 = 整模型前 ceil(layers/s) 层
   *      且形态/链族吻合 → 命中整模型，此前一律 unknown）；
   *  5 = chunk 相位证据扩充（phaseHints 补 GLM/DeepSeek 实测 prefill 算子：
   *      SparseFlashAttention/SparseAttnSharedkv/LightningIndexer——此前仅 Qwen
   *      算子，GLM/DeepSeek chunk 全部无相位）；
   *  6 = MiniMax-M3 模块链（mm3 方案）接入 + 模型匹配链族门控（MiniMax-M3 与
   *      Qwen3.5-397B 同为 60 层 MoE，run/whole 两路按 seg.scheme 隔离，此前跨族
   *      误报）+ 投机计数上界（多 chunk 文件 specCount 只数到下一主模型 chunk 起点）；
   *  7 = Qwen3.5-35B MTP 投机步（主链后短链 FA+MoE：GemmaRmsNorm → FIA →
   *      AddRmsNormBias 为 attention/MoE 界 → 下一 ANB 至 ArgMax 为本步后处理，
   *      ArgMax 至下一 Gemma 为下一步前处理；窗/chunk 打 spec/mtp，不计主模型层）；
   *  8 = Qwen3.5-27B 结构口径：前处理 = Cast~GemmaRmsNorm；层序校验 12×(LA×3+FA×1)；
   *      后处理 = 链末 AddRmsNormBias~ArgMax（tail 窗起）；LA 窗打 la（ChunkGateDelta/Conv1D）；
   *  9 = DeepSeek-V4 结构口径：hc 前处理 = IndexAiCore_Index~首窗 HcPre（缺则回退
   *      Cast，合法版本差异不告警）；层型证据校验（Indexer→C4A/Compressor→C128A，
   *      仅告警不降级匹配）；MoE 实测形态识别（4 形态，Dispatch+Combine = MC2 未
   *      启用）；hc MTP 投机步（主 ArgMax 后 SWA+MoE 小窗组逐 ArgMax 闭合标记
   *      spec，不计层数）；
      *  10 = GLM5.2 结构口径：78 层全对窗 3×(DSA+FFN)+18×(SFA×3+DSA)+SFA×3 与
   *      GLM5.1（3 单窗 Dense+75 对窗）互斥；AddRmsNorm（非 Bias）FFN 半层界；
   *      层型证据 Indexer→DSA / 仅 SFA→SFA（周期校验）；前处理 Index~首 RmsNorm；
   *      ArgMax 后模糊 MTP；MoE 形态同 hc；
   *  11 = GLM5.1/5.2 互斥收紧：LightningIndex 模糊命中（含 LightningIndexer）；
   *      5.1 混合形态亦走 DSA/SFA 周期（SFA 无 Indexer → 拒 5.1）；5.2 允许前
   *      leadingSingles 层 FFN 未切开仍为单窗；
   *  12 = GLM5.2 主 ArgMax 后 MTP 硬断 chunk（brk+spec），不并入下一 chunk（否则
   *      78+投机步=81 层导致整模型未识别）；下一 chunk 以 Cast/Index 或 DSA+FFN 起；
   *  13 = GLM5.2 MTP 收紧：ArgMax 后仅 MoE 层标投机；无 MoE 的 DSA+FFN 单窗亦为
   *      下一主 chunk；匹配允许剥掉首/尾 1..8 层 MoE 投机残留（81→78）；
   *  14 = Qwen3.5-27B 结构口径：前处理 Index~Gemma（缺则 Cast）；chunk 起点 =
   *      Index 后 _compute_slot_mapping_kernel；投机 FA+FFN（GQA/QuantMatmul/
   *      split_qkv_rmsnorm_mrope）不并入下一 chunk；
   *  15 = 跨族 chunk 起点：Index 后 _compute_slot_mapping_kernel 对随后首窗打 brk
   *      （GLM/Qwen/hc/mm3 共用）；GLM 不再用 Cast 结束 MTP（Cast 夹在 ArgMax 与
   *      投机之间会把 MTP 并进下一 chunk，81 层无法识别）；
   *  16 = Prefill 投机粘连：Index+slot 在 MTP 之前时保持 afterMain，投机标 spec 后
   *      再硬断主 chunk（否则 78+3=81）；Qwen GDN 优先于 MiniMax（mrope ≠ rope），
   *      避免 27B 被 mm3 切成约 61 层未知。
   *  17 = Qwen3.5-35B：10×(3×(GDN+MoE)+1×(GQA+MoE))=40 层；slot_mapping 单独即切
   *      下一 Prefill chunk / Decode；Decode 层窗数同 Prefill 不得当采样；Prefill/
   *      Decode = 算子名 + 时长（Decode 明显短于 Prefill）；GQA = FusedInferAttentionScore
   *      （Prefill/Decode 同算子）；
   *  18 = Prefill/Decode 含主模型+投机，全 spec 的 MTP 并入上一主 chunk；
   *  19 = chunk 只按 `_compute_slot_mapping_kernel` 切开（无该算子则同一 chunk；
   *      层间间隙/ArgMax 不再切）；相邻两次之间层数不足整模型才判 PP
   *      （如 27B 48 层、slot 间 12 层 → PP4）。
   *  20 = 切分规则升为全局不变量（现有+未来模型）；主模型 chunk 必标 Prefill/Decode
   *      并画方块（无算子/形状证据时按时长或默认 Prefill）；
   *  21 = Qwen 链内 `IndexAiCore_Index` 不再断链（35B 层内上千次 Index 会把每个
   *      chunk 掐成 1 窗）；切 chunk 只认 slot_mapping。LA 证据补 CausalConv1d /
   *      fused_gdn_gating / recompute_w_u_fwd。
   *  22 = 连续 `_compute_slot_mapping_kernel`（算子被断开成多段）合成一次切点。
   *  23 = 主 ArgMax 后投机按 Gemma→ArgMax 收一步（步内多 Gemma 不当新层）；
   *      投机不得污染下一主 chunk 层数；前缀层符合结构即可大胆标模型。
   *  24 = Prefill/Decode：Input Shapes 序列维大则锁 Prefill，时长不得因某一个
   *      异常偏长的 Prefill 把其余大 shape chunk 改成 Decode。
   *  25 = 投机规则覆盖所有模型（Qwen GDN+FFN / GLM A2 / MiniMax 与 35B/A3/hc
   *      同一口径：主 ArgMax 后至下一步 ArgMax 为一步，不得并入前后 chunk 层数）。
   *  26 = 模型库加入 Qwen3.6-27B（16×(LA×3+FA×1)=64 层 Dense，与 3.5-27B 同结构）。
   *  27 = Qwen3.6-27B 与 3.5 同一套投机规则；chunk 前/后缀符合结构即可大胆标模型
   *      （对窗残层最多剥 16，不再卡在 6 层导致 64+MTP 未识别）。
   *  28 = 主链完整 FFN 后再见 GemmaRmsNorm（ArgMax 尚未到）视为投机起；连续 Gemma
   *      并入同一注意窗（单独 Gemma 窗 + Gemma+MatMulV3 窗不再拆成层）。
   *  29 = 模型库加入 A5-Step（11×(DSA×3+SFA)+DSA×3 = 47 层）；step 模块链
   *      （首层 RmsNorm + fused_add_rms_norm_cast 交替注意/FFN·MoE）；前处理 =
   *      slot_mapping ~ 首个 RmsNorm；后处理 = 末层至下一 slot_mapping。
   *  30 = 重复出现的算子先切层，再按结构路径对单层（融合算子外层 profile 与 inner
   *      两条路都算同一步）。层数对不上模型库、但路径对上时，按其中一次前向标注。
   *  31 = 这条切分命中时，层界直接用它，不再用标记窗。标记切分只在没有切分结果时保留。
   *  32 = 标记切层优先。标记窗对上模型（含同一 chunk 内整段重复）时保持原层界；
   *      只有标记方案对不上模型库时，才改用重复算子的层界。 */
  var ENGINE_VER = 32;

  /** rankKey 与解析结果的紧凑封装（由调用方扫描产出） */
  function normRank(rank) {
    // rank: { key, dir, dp,pp,tp,dcp,ep,rn, seg } 或 { key, dir, seg, err }
    if (!rank.seg) rank.mode = 'error';
    return rank;
  }

  /** 取一 chunk 内「模型窗」（非采样 chunk、非短窗、非模型尾窗、非 MTP 投机窗）。
   *  tail 窗 = Qwen 链末奇数模块（主模型 final norm + lm_head，seg 置标记）——
   *  不算层结构，耗时归后处理（buildWhole postUs 用同口径末窗）。
   *  spec 窗 = 主模型止后的 FA+MoE 投机步，不计层。 */
  function modelWindowsOfPass(seg, pass) {
    var out = [];
    for (var i = pass.winLo; i <= pass.winHi; i++) {
      var w = seg.windows[i];
      if (!w.short && !w.tail && !w.spec) out.push(w);
    }
    return out;
  }

  /** MTP 投机步汇总（Qwen FA+MoE / hc SWA+MoE 通用）：按 specStep 聚合前处理 /
   *  FA(注意) / MoE / 后处理耗时。注意/ MoE 归因：Qwen 按 role+fa/moe 窗标记；
   *  hc 窗无 role → 按 kind（seg 层型证据补强产出）归因。 */
  function specStepsOf(seg) {
    var by = {}, order = [];
    var ws = (seg && seg.windows) || [];
    for (var i = 0; i < ws.length; i++) {
      var w = ws[i];
      if (!w.spec || !w.specStep) continue;
      var st = by[w.specStep];
      if (!st) {
        st = by[w.specStep] = { step: w.specStep, preUs: 0, faUs: 0, moeUs: 0, postUs: 0 };
        order.push(st);
      }
      if (w.specPreS != null && w.specPreE != null) {
        st.preUs = Math.max(0, w.specPreE - w.specPreS);
      }
      if (w.specPost) st.postUs = w.d;
      else if (w.specPostS != null && w.specPostE != null) {
        st.postUs = Math.max(0, w.specPostE - w.specPostS);
      }
      if (w.role === 'attn' && !w.specPost) st.faUs = w.d;
      else if (w.role === 'single' && (w.fa || w.la) && !w.specPost) st.faUs = w.d;
      else if (w.role === 'moe') st.moeUs = w.d;
      else if (!w.role && w.kind === 'attn' && !w.specPost) st.faUs = w.d; // hc SWA 注意窗
      else if (!w.role && w.kind === 'moe') st.moeUs = w.d;                // hc MoE 窗
    }
    return order;
  }

  /** chunk 内模型窗 → 层单位。带 role 的窗（GLM/Qwen 方案）：'single' 独立成层，
   *  'attn'+'moe' 相邻配对成层，孤窗降级单窗层；无 role（Hc 方案）走奇偶
   *  交替校验：pair 形态 2 窗/层；single 形态 1 窗/层。
   *  返回 { units: [{ kind:'pair', w0, w1 } | { kind:'single', w0 }], nPair, nWin, altOk } */
  function unitsOfWindows(ws) {
    var units = [];
    var n = ws.length;
    if (ws.some(function (w) { return w.role; })) {
      // GLM 形态感知路径：role 逐窗定形（Dense 单窗层 + DSA+MoE 对窗层可混排）
      for (var i = 0; i < n; i++) {
        var w = ws[i];
        if (w.role === 'attn') {
          var nxt = i + 1 < n ? ws[i + 1] : null;
          if (nxt && nxt.role === 'moe') { units.push({ kind: 'pair', w0: w, w1: nxt }); i++; }
          else units.push({ kind: 'single', w0: w }); // MoE 半层缺失/被剔 → 孤立注意窗
        } else {
          // 'single'（Dense 整层）或孤立 'moe' → 单窗层
          units.push({ kind: 'single', w0: w });
        }
      }
      var nPairR = units.filter(function (u) { return u.kind === 'pair'; }).length;
      return { units: units, nPair: nPairR, nWin: n, pairForm: nPairR > 0 };
    }
    // 交替校验（pair 形态前提）：相邻窗 kind 应 (attn|moe|?)(moe|attn|?) 相异或未知
    var allPair = n % 2 === 0;
    var alt = true;
    for (var i2 = 0; i2 + 1 < n && allPair; i2 += 2) {
      var a = ws[i2].kind, b = ws[i2 + 1].kind;
      if (a && b && a === b) { alt = false; break; }
    }
    var pairForm = allPair && (alt || ws.every(function (w) { return !w.kind; }));
    if (pairForm) {
      for (var j = 0; j + 1 < n; j += 2) {
        units.push({ kind: 'pair', w0: ws[j], w1: ws[j + 1] });
      }
    } else {
      for (var k = 0; k < n; k++) units.push({ kind: 'single', w0: ws[k] });
    }
    return { units: units, nPair: pairForm ? units.length : 0, nWin: n, pairForm: pairForm };
  }

  /** 模型匹配（整模型一个 chunk 或 run 的第 k chunk Σ）
   *  - matchModel(count, models, ffnForm)：仅按层数（run 路径 / 兼容旧调用）；
   *    ffnForm='moe'|'dense'（run 路径按各 stage 对窗 w1 的 MoE 证据多数表决）可
   *    跳过后半模块形态矛盾的模型（48 层 Qwen3.5-27B Dense vs 122B MoE）；
   *  - matchModel(units, models)：数组形态 → 层数 + 单位形态双重校验（whole 路径）。
   *    声明了 _unitKinds 的模型须形态吻合：GLM5.1 = 3 单窗 Dense + 75 对窗 DSA
   *    （混合形态逐位置校验）；Qwen3.5 系列 = 全对窗（unitForm:'pair'，实测须全
   *    对窗）且 denseFFN/moeFFN 模型按对窗 w1 的 MoE 证据算子多数表决（27B Dense
   *    FFN vs 35B/122B/397B MoE；27B 与 122B 同为 48 层，正靠此区分）。
   *    未声明形态的模型（DeepSeek 系列）仅按层数命中（兼容整模型单窗/对窗两种实测形态）；
   *  - matchModel(units, models, ffnForm, { scheme, sem })：整模型未命中且给了
   *    seg 方案 → PP 前缀分片回退（ppPrefixMatch，单卡 whole 开 PP 场景）。
   *    命中时 layers 返回整模型层数并附 ppPrefix: { stage, layers, total }。
   *    opts.noPpPrefix：run 多卡路径禁止该回退（缺卡 = 不完整 run，不是单卡分片）。 */
  function matchModel(unitCount, models, ffnForm, opts) {
    opts = opts || {};
    var units = null;
    if (Array.isArray(unitCount)) { units = unitCount; unitCount = units.length; }
    for (var i = 0; i < models.length; i++) {
      var m = models[i];
      if (m.layers !== unitCount) continue;
      if (opts.scheme && m.chain && m.chain !== opts.scheme) continue; // 链族门控（count/units 两路；MiniMax-M3 与 Qwen3.5-397B 同为 60 层 MoE，仅凭层数+形态会跨族误报）
      if (ffnForm === 'moe' && m.denseFFN) continue;   // 实测 MoE 证据过半 → 排除 Dense 模型
      if (ffnForm === 'dense' && m.moeFFN) continue;   // 实测无 MoE 证据 → 排除 MoE 模型
      if (units && !formMatches(m, units)) continue;
      return { model: m, layers: unitCount };
    }
    // 整模型层数多 1..16：MTP 投机层并入本 chunk 时剥掉头/尾再配。
    // 有结构声明的模型：前/后精确 layers 位形态吻合即可大胆命中（投机识别不准时
    // 仍按前缀标模型）；无结构声明的（DeepSeek）仍要求剥掉段像 MTP。
    if (units) {
      var stripped = matchMtpStrip(units, models, ffnForm, opts);
      if (stripped) return stripped;
    }
    // 整模型未命中 → PP 前缀分片回退（仅数组形态 = whole 路径，且需 seg 方案做链族门控）
    if (units && opts.scheme && !opts.noPpPrefix) {
      var pp = ppPrefixMatch(units, models, ffnForm, opts);
      if (pp) return pp;
    }
    return { model: null, layers: unitCount };
  }
  /** 投机残留层：已打 spec，或同时有 Indexer + MoE（MTP = Indexer+SFA+MoE）。
   *  DSA+FFN 无 MoE、SFA 无 Indexer 都不剥，避免把 5.2 末 3 层 SFA+MoE 当 MTP。 */
  function looksLikeMtpUnit(u) {
    if (!u) return false;
    if ((u.w0 && u.w0.spec) || (u.w1 && u.w1.spec)) return true;
    var moe = (u.w1 && u.w1.moe) || (u.w0 && u.w0.moe);
    return !!(moe && u.w0 && u.w0.dsa);
  }
  /** 有层型/单位形态声明 → 前缀吻合即可大胆标模型（不依赖投机窗是否打上 spec）。 */
  function hasStructGate(m) {
    if (m._unitKinds) return true;
    var exp = m._expanded;
    if (!exp) return false;
    for (var t = 1; t <= exp.layers; t++) {
      var ty = exp[t] && exp[t].type;
      if (ty === 'LA' || ty === 'FA' || ty === 'DSA' || ty === 'SFA') return true;
    }
    return false;
  }
  function looksLikeSpecExtra(u) {
    if (looksLikeMtpUnit(u)) return true;
    if (!u) return false;
    if (u.w0 && (u.w0.spec || u.w0.short) && (u.w1 || u.kind === 'single')) return true;
    // 未打 spec 时：Qwen GQA/GDN 对窗、DeepSeek SWA、GLM DSA 草稿
    if (u.w0 && u.w0.fa && u.w1 && (u.w1.moe || u.w1.ffn || u.kind === 'pair')) return true;
    if (u.w0 && u.w0.la && u.w1) return true;
    if (u.kind === 'single' && u.w0 && u.w0.role === 'attn') return true;
    return !!(u.w0 && (u.w0.sa || u.w0.dsa) && u.w1);
  }
  function leftoverOk(xs, extra, maxBold, maxExtra, bold) {
    if (!xs.length) return true;
    if (xs.every(looksLikeSpecExtra)) return true;
    // 裸单窗（无投机证据）不剥：否则 47 对+1 单会误贴 A5-Step（或 35B）。
    // 有结构的模型：残层是对窗（投机未打 spec 时常如此）且层数不多 → 前/后缀吻合即可大胆标。
    if (!bold) return false;
    if (xs.some(function (u) { return u && u.kind === 'single' && !looksLikeSpecExtra(u); })) return false;
    if (extra <= maxBold) return true;
    return extra <= maxExtra && xs.every(function (u) { return u && u.kind === 'pair'; });
  }
  function matchMtpStrip(units, models, ffnForm, opts) {
    var maxExtra = 16;
    var maxBold = 6; // 无投机形态、且残层不是整齐对窗时最多按前缀剥这么多层
    var best = null;
    for (var i = 0; i < models.length; i++) {
      var m = models[i];
      var extra = units.length - m.layers;
      if (extra < 1 || extra > maxExtra) continue;
      if (opts.scheme && m.chain && m.chain !== opts.scheme) continue;
      if (ffnForm === 'moe' && m.denseFFN) continue;
      if (ffnForm === 'dense' && m.moeFFN) continue;
      var bold = hasStructGate(m);
      var head = units.slice(0, m.layers);
      var suf = units.slice(m.layers);
      if (formMatches(m, head) && leftoverOk(suf, extra, maxBold, maxExtra, bold)) {
        var recT = { model: m, layers: m.layers, skipTail: extra };
        if (!best || extra < best.extra || (extra === best.extra && m.layers > best.rec.layers)) {
          best = { extra: extra, rec: recT };
        }
        continue;
      }
      var pre = units.slice(0, extra);
      var rest = units.slice(extra);
      if (formMatches(m, rest) && leftoverOk(pre, extra, maxBold, maxExtra, bold)) {
        var recH = { model: m, layers: m.layers, skipHead: extra };
        if (!best || extra < best.extra || (extra === best.extra && m.layers > best.rec.layers)) {
          best = { extra: extra, rec: recH };
        }
      }
    }
    return best ? best.rec : null;
  }
  /** PP 前缀/末段分片匹配（matchModel 整模型未命中后的回退；单卡 whole 开 PP 场景）：
   *  单卡 profiling 只含一个 stage 的层。首 stage（pp0）= 整模型前缀：实测
   *  L ∈ [floor(layers/s)-slack, ceil(layers/s)+slack]（覆盖均分 / 首段多一层两种
   *  切分 + 按层型配载的不均切分——MiniMax-M3 PP2 = 28+32 ≠ 30+30，slack 取
   *  splitProfile.ppSlack）且单位形态与模型前 L 层一致 → 命中整模型；
   *  末 stage（卡内含 ArgMax＝采样头所在）= 整模型后缀：形态与模型末 L 层一致 →
   *  命中并标记 tail（形态声明的模型方可区分前后缀）。
   *  候选择优：同一 L 可落多个 (模型, 级数) 容差区（20 层同时在 DeepSeek-Pro 的
   *  61/3 与 Flash 的 43/2 区内）→ 取 |L − layers/s| 最贴近均分者；同偏差保序，
   *  后缀候选先入列（末段卡优先尾形态）。
   *  链族门控：模型声明 chain 时须与 seg.scheme 同族（DeepSeek=hc / GLM=glm /
   *  Qwen=qwen / MiniMax=mm3 / A5-Step=step）——仅靠层数会跨族误报。中段 stage 不做猜测（无
   *  ArgMax 时只试前缀；全对窗中段与前缀形态不可区分）。返回
   *  { model, layers: 整模型层数, ppPrefix: { stage, layers, total, tail? } } 或 null。 */
  function ppPrefixMatch(units, models, ffnForm, opts) {
    var L = units.length;
    if (L <= 0) return null;
    var sp = (opts.sem && opts.sem.splitProfile) || {};
    var stages = sp.ppStages || [2, 3, 4, 6, 8, 16];
    var slack = sp.ppSlack != null ? sp.ppSlack : 2;
    var best = null; // { dev, model, s, tail }
    function offer(m, s, tail) {
      var dev = Math.abs(L - m.layers / s);
      if (!best || dev < best.dev - 1e-9) best = { dev: dev, model: m, s: s, tail: tail };
    }
    for (var i = 0; i < models.length; i++) {
      var m = models[i];
      if (!(m.layers > L)) continue;                   // 分片层数必须少于整模型
      if (m.chain && m.chain !== opts.scheme) continue; // 链族门控
      if (ffnForm === 'moe' && m.denseFFN) continue;
      if (ffnForm === 'dense' && m.moeFFN) continue;
      // 末段（卡内含 ArgMax）且模型声明了形态且末 L 层逐位吻合 → 后缀候选
      var canTail = !!(opts.tailCard && m._unitKinds && suffixFormMatches(m, units));
      for (var si = 0; si < stages.length; si++) {
        var s = stages[si];
        if (L < Math.floor(m.layers / s) - slack || L > Math.ceil(m.layers / s) + slack) continue;
        if (canTail) offer(m, s, true);
        if (prefixFormMatches(m, units)) offer(m, s, false);
      }
    }
    if (!best) return null;
    return { model: best.model, layers: best.model.layers,
             ppPrefix: best.tail ? { stage: best.s, layers: L, total: best.model.layers, tail: true }
                                 : { stage: best.s, layers: L, total: best.model.layers } };
  }
  function formMatches(m, units) {
    var uk = m._unitKinds;
    if (!uk) return true; // 模型未声明形态 → 仅层数匹配
    var nS = 0, nP = 0, i;
    for (i = 0; i < units.length; i++) units[i].kind === 'pair' ? nP++ : nS++;
    var mS = 0, mP = 0;
    for (i = 0; i < uk.length; i++) uk[i] === 'single' ? mS++ : mP++;
    if (mS > 0 && mP > 0) { // 混合形态模型（GLM5.1）
      if (nS === 0 || nP === 0) return false;      // 齐整形态实测 → 不匹配
      if (units.length !== uk.length) return false;
      for (var j = 0; j < uk.length; j++) {
        if (uk[j] !== (units[j].kind === 'pair' ? 'pair' : 'single')) return false;
      }
      // GLM5.1 每层 DSA 均有 LightningIndex：SFA 无 Indexer 的 5.2 周期不得命中 5.1
      if (!attnCycleOk(m, units, 0)) return false;
    } else if (mP > 0) { // 全对窗声明（Qwen3.5 系列 / GLM5.2）
      if (nS > 0 && !leadingSinglesOk(m, units, 0)) return false;
      if (!ffnEvidenceOk(m, units)) return false;
      if (!attnCycleOk(m, units, 0)) return false;
    } else if (mS > 0) { // 全单窗声明 → 实测须全单窗
      if (nP > 0) return false;
    }
    return true;
  }
  /** 前缀形态校验（ppPrefixMatch 用）：与 formMatches 同口径，但只校验前 units.length 位
   *  ——分片是模型的前缀，后段未覆盖不参与。FFN 形态证据同样按分片内的对窗表决。 */
  function prefixFormMatches(m, units) {
    var uk = m._unitKinds;
    if (!uk) return true; // 未声明形态 → 仅层数
    var nS = 0, nP = 0, i;
    for (i = 0; i < units.length; i++) units[i].kind === 'pair' ? nP++ : nS++;
    var mS = 0, mP = 0;
    for (i = 0; i < uk.length; i++) uk[i] === 'single' ? mS++ : mP++;
    if (mS > 0 && mP > 0) { // 混合形态（GLM5.1）：前 L 位逐位校验
      if (units.length > uk.length) return false;
      for (var j = 0; j < units.length; j++) {
        if (uk[j] !== (units[j].kind === 'pair' ? 'pair' : 'single')) return false;
      }
      if (!attnCycleOk(m, units, 0)) return false;
    } else if (mP > 0) { // 全对窗声明：分片须全对窗（GLM5.2 允许前缀 FFN 单窗）+ 周期
      if (nS > 0 && !leadingSinglesOk(m, units, 0)) return false;
      if (!ffnEvidenceOk(m, units)) return false;
      if (!attnCycleOk(m, units, 0)) return false;
    } else if (mS > 0) {
      if (nP > 0) return false;
    }
    return true;
  }
  /** 后缀形态校验（ppPrefixMatch 末段分片用）：分片须与模型「末 L 层」逐位一致
   *  （MiniMax-M3 末段 = 全对窗 SA 层；与任何前缀形态不同）。FFN 形态证据按分片
   *  内对窗表决（同前缀口径）。 */
  function suffixFormMatches(m, units) {
    var uk = m._unitKinds;
    if (!uk) return true; // 未声明形态 → 仅层数（与前缀不可区分，由前缀路径处理）
    var L = units.length;
    if (L > uk.length) return false;
    for (var j = 0; j < L; j++) {
      if (uk[uk.length - L + j] !== (units[j].kind === 'pair' ? 'pair' : 'single')) return false;
    }
    var fromIdx = uk.length - L;
    if (m.unitForm === 'pair') {
      var nSufS = 0;
      for (var si = 0; si < units.length; si++) if (units[si].kind !== 'pair') nSufS++;
      if (nSufS > 0 && !leadingSinglesOk(m, units, fromIdx)) return false;
    }
    return ffnEvidenceOk(m, units) && attnCycleOk(m, units, fromIdx);
  }
  /** GLM5.2 前 leadingSingles 层允许单窗（DSA+FFN 未切成对窗，形态会像 5.1）。
   *  fromIdx = 展开表 0 基偏移：仅全局层 1..leadingSingles 可单窗，其余必须对窗。 */
  function leadingSinglesOk(m, units, fromIdx) {
    var lead = m.leadingSingles || 0;
    if (!lead) return false;
    fromIdx = fromIdx || 0;
    for (var i = 0; i < units.length; i++) {
      if (units[i].kind === 'pair') continue;
      if (fromIdx + i >= lead) return false;
    }
    return true;
  }
  /** 对窗 w1 的 MoE 证据表决（Qwen 系 Dense FFN vs MoE 变体判别；整模型/前缀两路复用）：
   *  seg 置 w.moe（MoeGatingTopK/DispatchFFNCombine…），MoE 声明 → 证据须过半；
   *  Dense 声明 → 证据须不过半；无 w1（非链方案合成单位）视为无证据。 */
  function ffnEvidenceOk(m, units) {
    if (!(m.moeFFN || m.denseFFN)) return true;
    var ev = 0, wtot = 0;
    for (var q = 0; q < units.length; q++) {
      if (!units[q].w1) continue;
      wtot++;
      if (units[q].w1.moe) ev++;
    }
    if (m.moeFFN && ev * 2 <= wtot) return false;
    if (m.denseFFN && ev * 2 > wtot) return false;
    return true;
  }
  /** Qwen LA/FA 周期 + GLM5.2 DSA/SFA 周期：模型展开表层型与窗证据对照。
   *  27B = 12×(LA×3+FA×1)；GLM5.2 = DSA×3 + 18×(SFA×3+DSA) + SFA×3。
   *  无 LA/FA/DSA/SFA 层型的模型直接通过。无窗级证据的层跳过（算子改名不误拒）。
   *  fromIdx = 展开表 0 基偏移（整模型/前缀 = 0，PP 末段 = total-L）。 */
  function attnCycleOk(m, units, fromIdx) {
    var exp = m._expanded;
    if (!exp) return true;
    var need = false, t;
    for (t = 1; t <= exp.layers; t++) {
      var ty0 = exp[t] && exp[t].type;
      if (ty0 === 'LA' || ty0 === 'FA' || ty0 === 'DSA' || ty0 === 'SFA') { need = true; break; }
    }
    if (!need) return true;
    fromIdx = fromIdx || 0;
    for (var i = 0; i < units.length; i++) {
      var spec = exp[fromIdx + i + 1];
      if (!spec) return false;
      var ty = spec.type;
      var w0 = units[i].w0;
      if (!w0) continue;
      if (ty === 'FA') { if (!w0.fa) return false; }
      else if (ty === 'LA') { if (w0.fa) return false; }
      else if (ty === 'DSA') { if (w0.sfa && !w0.dsa) return false; } // 仅 SFA 证据、无 Indexer
      else if (ty === 'SFA') { if (w0.dsa) return false; }            // 有 Indexer → 不是 SFA
    }
    return true;
  }
  /** DeepSeek（hc 链）层型证据校验（仅告警，不降级匹配/置信）：
   *  记录级证据门：units 的 w0 全无 idx/comp（旧工具链算子名不含 Indexer/Compressor）
   *  → 直接返回，行为与旧版一致；逐层：w0.idx → 证据型 'C4A'、否则 w0.comp →
   *  'C128A'、两者皆无 → 跳过该层（SWA 层无正向证据，算子改名的 C4A/C128A 层
   *  亦不误报）；证据型 ≠ 模型展开表层型 → 记不符（层号取全局层号，PP 末段分片
   *  由 fromIdx 偏移）。fromIdx = 展开表 0 基偏移（整模型 0 / PP 末段 total-L）。 */
  function hcStructureCheck(model, units, fromIdx, warnings) {
    var exp = model._expanded;
    if (!exp) return;
    var any = false;
    for (var i = 0; i < units.length; i++) {
      if (units[i].w0 && (units[i].w0.idx || units[i].w0.comp)) { any = true; break; }
    }
    if (!any) return; // 记录级证据门：无层型证据 → 不校验（旧数据零扰动）
    fromIdx = fromIdx || 0;
    var bad = [];
    for (var j = 0; j < units.length; j++) {
      var w0 = units[j].w0;
      if (!w0) continue;
      var evTy = w0.idx ? 'C4A' : (w0.comp ? 'C128A' : null);
      if (!evTy) continue; // 无证据层不校验（SWA 无正向证据）
      var spec = exp[fromIdx + j + 1];
      if (spec && spec.type !== evTy) bad.push({ g: fromIdx + j + 1, exp: spec.type, ev: evTy });
    }
    if (!bad.length) return;
    var MAX = 10; // 明细上限（超出折叠），汇总行给全量层数
    var lines = [];
    for (var b = 0; b < Math.min(bad.length, MAX); b++) {
      var x = bad[b];
      var evTxt = x.ev === 'C4A' ? '（检出 Indexer+Compressor）' : '（检出 Compressor、缺 Indexer）';
      var hint = x.exp === 'SWA'
        ? '——前 2 层应为纯稀疏注意（SWA），检出层型证据疑层序错位（或 markers.hc 误配）'
        : (x.exp === 'C4A' && x.ev === 'C128A')
          ? '——疑 Indexer 算子名变更（校准 markers.hc.indexer）或层序错位'
          : '——疑层序错位或 markers.hc 证据误配';
      lines.push('层 ' + x.g + ' 预期 ' + x.exp + '，窗口证据为 ' + x.ev + evTxt + hint);
    }
    if (bad.length > MAX) lines.push('…另有 ' + (bad.length - MAX) + ' 层不符（略）');
    warnings.push('结构证据校验：与 ' + model.id + ' 层型序不符共 ' + bad.length +
      ' 层（匹配按层数保持，仅告警；明细见下）');
    warnings.push.apply(warnings, lines);
  }
  /** GLM5.2 层型/FFN 证据校验（仅告警，不降级）：DSA = Indexer，SFA = 仅 SparseFlashAttention；
   *  前 3 层后半应为 FFN（非 MoE），其后后半应为 MoE。无证据层跳过。 */
  function glmStructureCheck(model, units, fromIdx, warnings) {
    var exp = model._expanded;
    if (!exp) return;
    var any = false;
    for (var i = 0; i < units.length; i++) {
      if (units[i].w0 && (units[i].w0.dsa || units[i].w0.sfa)) { any = true; break; }
    }
    if (!any) return;
    fromIdx = fromIdx || 0;
    var bad = [];
    for (var j = 0; j < units.length; j++) {
      var spec = exp[fromIdx + j + 1];
      if (!spec) continue;
      var w0 = units[j].w0, w1 = units[j].w1;
      var g = fromIdx + j + 1;
      var evTy = w0 && w0.dsa ? 'DSA' : (w0 && w0.sfa ? 'SFA' : null);
      if (evTy && spec.type !== evTy) {
        bad.push({ g: g, exp: spec.type, ev: evTy, why: 'attn' });
      }
      if (w1 && spec.type === 'DSA' && g <= 3 && w1.moe && !w1.ffn) {
        bad.push({ g: g, exp: 'FFN', ev: 'MoE', why: 'ffn' });
      }
      if (w1 && g > 3 && w1.ffn && !w1.moe && (spec.type === 'SFA' || spec.type === 'DSA')) {
        bad.push({ g: g, exp: 'MoE', ev: 'FFN', why: 'moe' });
      }
    }
    if (!bad.length) return;
    var MAX = 10, lines = [];
    for (var b = 0; b < Math.min(bad.length, MAX); b++) {
      var x = bad[b];
      var hint = x.why === 'ffn' ? '——前 3 层应为 DSA+FFN（后半非 MoE）'
        : x.why === 'moe' ? '——该层后半应为 MoE（SFA+MoE / Indexer+SFA+MoE）'
        : (x.exp === 'DSA' ? '——疑缺 LightningIndexer（或误判为 SFA）'
          : '——检出 Indexer，该层应为无 Indexer 的 SFA');
      lines.push('层 ' + x.g + ' 预期 ' + x.exp + '，窗口证据为 ' + x.ev + hint);
    }
    if (bad.length > MAX) lines.push('…另有 ' + (bad.length - MAX) + ' 层不符（略）');
    warnings.push('结构证据校验：与 ' + model.id + ' 层型序不符共 ' + bad.length +
      ' 层（匹配按层数/形态保持，仅告警；明细见下）');
    warnings.push.apply(warnings, lines);
  }
  /** A5-Step 层型/FFN 证据校验（仅告警，不降级）：DSA = FusedInferAttentionScore，
   *  SFA = sparse_attn_prefill / indexer；DSA 后半应为 FFN，SFA 后半应为 MoE。 */
  function stepStructureCheck(model, units, fromIdx, warnings) {
    var exp = model._expanded;
    if (!exp) return;
    var any = false;
    for (var i = 0; i < units.length; i++) {
      if (units[i].w0 && (units[i].w0.dsa || units[i].w0.sfa)) { any = true; break; }
    }
    if (!any) return;
    fromIdx = fromIdx || 0;
    var bad = [];
    for (var j = 0; j < units.length; j++) {
      var spec = exp[fromIdx + j + 1];
      if (!spec) continue;
      var w0 = units[j].w0, w1 = units[j].w1;
      var g = fromIdx + j + 1;
      var evTy = w0 && w0.dsa ? 'DSA' : (w0 && w0.sfa ? 'SFA' : null);
      if (evTy && spec.type !== evTy) {
        bad.push({ g: g, exp: spec.type, ev: evTy, why: 'attn' });
      }
      if (w1 && spec.type === 'DSA' && w1.moe && !w1.ffn) {
        bad.push({ g: g, exp: 'FFN', ev: 'MoE', why: 'ffn' });
      }
      if (w1 && spec.type === 'SFA' && w1.ffn && !w1.moe) {
        bad.push({ g: g, exp: 'MoE', ev: 'FFN', why: 'moe' });
      }
    }
    if (!bad.length) return;
    var MAX = 10, lines = [];
    for (var b = 0; b < Math.min(bad.length, MAX); b++) {
      var x = bad[b];
      var hint = x.why === 'ffn' ? '——DSA 层后半应为 Dense FFN（swiglustep，非 MoE）'
        : x.why === 'moe' ? '——SFA 层后半应为 MoE（MoeGatingTopK / GroupedMatmul）'
        : (x.exp === 'DSA' ? '——疑缺 FusedInferAttentionScore（或误判为 SFA）'
          : '——检出 FIA，该层应为 SFA（sparse_attn_prefill / indexer）');
      lines.push('层 ' + x.g + ' 预期 ' + x.exp + '，窗口证据为 ' + x.ev + hint);
    }
    if (bad.length > MAX) lines.push('…另有 ' + (bad.length - MAX) + ' 层不符（略）');
    warnings.push('结构证据校验：与 ' + model.id + ' 层型序不符共 ' + bad.length +
      ' 层（匹配按层数/形态保持，仅告警；明细见下）');
    warnings.push.apply(warnings, lines);
  }
  /** MoE 实测形态聚合（众数）：各卡 MoE 窗 moeForm 计数取最大（DeepSeek hc 链，
   *  seg 窗证据；无形态证据 → null，旧数据/非 hc 链不展示）。 */
  function dominantMoeForm(segs) {
    var by = Object.create(null), best = null;
    for (var si = 0; si < segs.length; si++) {
      var ws = (segs[si] && segs[si].windows) || [];
      for (var wi = 0; wi < ws.length; wi++) {
        var f = ws[wi].moeForm;
        if (!f) continue;
        by[f] = (by[f] || 0) + 1;
        if (!best || by[f] > by[best]) best = f;
      }
    }
    return best;
  }
  /** 单位形态摘要文本：'3 单窗+75 对窗'（接受 _unitKinds 字符串数组或 units 对象数组；零计数段省略） */
  function unitFormText(uk) {
    if (!uk || !uk.length) return '对窗';
    var s = 0, p = 0;
    for (var i = 0; i < uk.length; i++) {
      var k = typeof uk[i] === 'string' ? uk[i] : uk[i].kind;
      if (k === 'single') s++; else p++;
    }
    var parts = [];
    if (s) parts.push(s + ' 单窗');
    if (p) parts.push(p + ' 对窗');
    return parts.join('+');
  }

  /** 连续切分假设：stage 层数 [n1,n2,...] → 每 stage 全局层号范围 [[start,end],...] */
  function globalRanges(stageCounts) {
    var acc = 0, out = [];
    for (var i = 0; i < stageCounts.length; i++) {
      out.push([acc + 1, acc + stageCounts[i]]);
      acc += stageCounts[i];
    }
    return { ranges: out, total: acc };
  }

  /** ---------- 整模型单文件组装 ---------- */
  /** 标记窗对不上模型时，改用重复算子已经切好的一份前向。 */
  function installRepeatCut(seg) {
    var rm = seg.repeatMatch;
    if (seg.repeatCut || !rm || !rm.cuts || !rm.cuts.length) return false;
    var wins = [];
    for (var ci = 0; ci < rm.cuts.length; ci++) {
      var cut = rm.cuts[ci];
      wins.push({
        k: ci, s: cut.s, e: cut.e, d: cut.e - cut.s, short: false,
        kind: null, role: 'single', fa: false, la: false, moe: false,
        ffn: false, brk: false, spec: false, tail: false
      });
    }
    var pass = {
      k: 0, winLo: 0, winHi: wins.length - 1,
      s: wins[0].s, e: wins[wins.length - 1].e,
      nWin: wins.length, nShort: 0, sampling: false,
      phase: rm.phase || 'prefill', mtp: false
    };
    pass.d = pass.e - pass.s;
    seg.windows = wins;
    seg.passes = [pass];
    if (rm.chain) seg.scheme = rm.chain;
    seg.repeatCut = true;
    return true;
  }

  function buildWhole(rank, models, sem) {
    var seg = rank.seg;
    var warnings = (seg.warnings || []).slice();
    function consider() {
    var modelPasses = [], samplingPasses = [];
    for (var pi = 0; pi < seg.passes.length; pi++) {
      var p = seg.passes[pi];
      // 携带原 seg.passes 下标：primaryIdx 以 seg.passes 下标为准
      (p.sampling ? samplingPasses : modelPasses).push({ pi: pi, p: p });
    }
    // primary = 首个「层数+形态匹配」的 chunk；无匹配则取首个 chunk（unknown）；
    // 整模型未命中时尝试 PP 前缀分片（单卡 whole 开 PP：L = 整模型前 ceil(layers/s) 层）
    var primary = null, primaryIdx = 0, best = null;
    var layers = null, matched = null, ppPrefix = null;
    var skipHead = 0, skipTail = 0, repeated = 0;
    for (var qi = 0; qi < modelPasses.length; qi++) {
      var ws = modelWindowsOfPass(seg, modelPasses[qi].p);
      var u = unitsOfWindows(ws);
      var mm = null;
      var rmCut = seg.repeatCut && seg.repeatMatch && seg.repeatMatch.cuts &&
        u.units.length === seg.repeatMatch.layers;
      if (rmCut) {
        mm = { model: null };
        for (var rmc = 0; rmc < models.length; rmc++) {
          if (models[rmc].id !== seg.repeatMatch.modelId || models[rmc].layers !== seg.repeatMatch.layers) continue;
          mm = { model: models[rmc], layers: seg.repeatMatch.layers, repeats: seg.repeatMatch.repeats || 1 };
          break;
        }
      } else {
        mm = matchModel(u.units, models, null, {
          scheme: seg.scheme, sem: sem,
          tailCard: (seg.markers.argMaxAll || []).length > 0 // 含采样头 = 末 stage 卡（后缀分片判别用）
        }); // 数组形态：层数 + 单位形态 + PP 前/末段分片
      }
      if (!mm.model && !rmCut && seg.repeatMatch && seg.repeatMatch.modelId) {
        var rm = seg.repeatMatch;
        for (var rmi = 0; rmi < models.length; rmi++) {
          if (models[rmi].id !== rm.modelId || models[rmi].layers !== rm.layers) continue;
          if (u.units.length > rm.layers && u.units.length % rm.layers === 0) {
            var head = u.units.slice(0, rm.layers);
            if (formMatches(models[rmi], head)) {
              mm = {
                model: models[rmi],
                layers: rm.layers,
                skipTail: u.units.length - rm.layers,
                repeats: u.units.length / rm.layers
              };
            }
          }
          break;
        }
      }
      if (!layers && mm.model) { // 首个匹配的 chunk = primary
        primary = modelPasses[qi].p; primaryIdx = modelPasses[qi].pi; layers = mm.model.layers;
        matched = mm.model;
        ppPrefix = mm.ppPrefix || null;
        skipHead = mm.skipHead || 0;
        skipTail = mm.skipTail || 0;
        repeated = mm.repeats || 0;
        best = u;
        if (skipHead) best = { units: u.units.slice(skipHead), nPair: u.nPair, nWin: u.nWin, pairForm: u.pairForm };
        else if (skipTail) best = { units: u.units.slice(0, u.units.length - skipTail), nPair: u.nPair, nWin: u.nWin, pairForm: u.pairForm };
        break;
      }
      if (!best) { best = u; primary = modelPasses[qi].p; primaryIdx = modelPasses[qi].pi; }
    }
    return {
      modelPasses: modelPasses, samplingPasses: samplingPasses,
      primary: primary, primaryIdx: primaryIdx, best: best,
      layers: layers, matched: matched, ppPrefix: ppPrefix,
      skipHead: skipHead, skipTail: skipTail, repeated: repeated
    };
    }
    var got = consider();
    if (!got.matched && installRepeatCut(seg)) got = consider();
    var modelPasses = got.modelPasses, samplingPasses = got.samplingPasses;
    var primary = got.primary, primaryIdx = got.primaryIdx, best = got.best;
    var layers = got.layers, matched = got.matched, ppPrefix = got.ppPrefix;
    var skipHead = got.skipHead, skipTail = got.skipTail, repeated = got.repeated;
    if (!primary) { // 无任何 chunk（全采样 chunk 或空）→ 退化
      return {
        form: 'whole', mode: 'degraded',
        model: null, layers: 0, confidence: 'weak',
        // 保留 seg 侧自诊断（标记普查/近似命中提示）——退化视图警告条直接可读缺哪类标记
        warnings: ['无模型 chunk（全为采样 chunk 或无层标记）'].concat(seg.warnings || []),
        summary: { nPass: seg.passes.length }, primary: null,
        // schema 与分层形态对齐（空集合）：UI/迁移路径按统一字段集读取
        primaryIdx: 0, passes: [], layerRefs: [],
        markers: {
          castN: (seg.markers && seg.markers.cast) ? seg.markers.cast.length : 0,
          argMaxExactN: (seg.markers && seg.markers.argMaxExact) ? seg.markers.argMaxExact.length : 0,
          argMaxAllN: (seg.markers && seg.markers.argMaxAll) ? seg.markers.argMaxAll.length : 0
        },
        ranks: [{
          key: rank.key, dir: rank.dir || null, dp: rank.dp || 0, pp: rank.pp || 0,
          tp: rank.tp || 0, dcp: rank.dcp || 0, ep: rank.ep || 0, rn: rank.rn || 0,
          mode: seg.mode, err: null, nKernels: seg.nKernels || 0,
          warnings: seg.warnings || []
        }]
      };
    }
    var conf;
    if (layers) conf = 'exact';
    else {
      layers = best.units.length;
      conf = 'unknown';
      // 层数相同但形态不符（如 78 全对窗 ≠ GLM5.1 的 3 单窗+75 对窗）→ 提示差异
      var sameCnt = [];
      for (var mi = 0; mi < models.length; mi++) {
        if (models[mi].layers === layers) {
          sameCnt.push(models[mi].id + ' 需 ' + unitFormText(models[mi]._unitKinds));
        }
      }
      warnings.push('整模型实测层数 ' + layers + '（' + unitFormText(best.units) +
        '），未命中模型库（可在 models.js 扩展）' +
        (sameCnt.length ? '；层数与 ' + sameCnt.join('/') + ' 相同但单位形态不符' : '') +
        '；若该卡开启了 PP（流水线并行）则仅含部分层（前缀/末段分片未命中），' +
        '导入同 run 全部 stage 卡目录可按各 stage 层数之和重建整模型');
    }
    if (repeated > 1 && matched) {
      warnings.push('同一 chunk 内 ' + matched.id + ' 完整重复 ' + repeated +
        ' 次（没有 slot_mapping 切开），按其中一次的 ' + matched.layers + ' 层识别');
    }
    if (ppPrefix) { // PP 前缀分片命中：单卡只含一个 stage 的层，整模型按推断标注
      // 末 stage 判别：lm_head/采样头只在末 stage 执行 → 卡内含 ArgMax 即尾部分片
      // （首/中段 stage 无采样算子；GLM 中后段因前缀形态不符本就不命中）
      ppPrefix.tail = (seg.markers.argMaxAll || []).length > 0;
      var covLo = ppPrefix.tail ? (matched.layers - ppPrefix.layers + 1) : 1;
      var covHi = ppPrefix.tail ? matched.layers : ppPrefix.layers;
      warnings.push('单卡为 PP ' + (ppPrefix.tail ? '末段' : '') + '分片：仅覆盖 ' + matched.id +
        ' 层 ' + covLo + '-' + covHi + '（' + (ppPrefix.tail ? '后' : '前') + ' ' + ppPrefix.layers +
        '/' + matched.layers + ' 层，推断 PP≥' + ppPrefix.stage + ' 级）；统计与层窗仅含该段，' +
        '架构图淡格为未覆盖层，导入同 run 全部 stage 卡目录可得完整结构');
    }
    // hc 层型证据校验（DeepSeek-V4）：Indexer→C4A / Compressor→C128A 逐层比对模型
    // 展开表（PP 末段分片按全局层号偏移）；仅告警不降级，无证据记录（旧工具链）跳过
    if (conf === 'exact' && matched && matched.chain === 'hc') {
      var offS = (ppPrefix && ppPrefix.tail) ? (matched.layers - best.units.length) : 0;
      hcStructureCheck(matched, best.units, offS, warnings);
    }
    if (conf === 'exact' && matched && matched.chain === 'step' && matched._expanded) {
      var offT = (ppPrefix && ppPrefix.tail) ? (matched.layers - best.units.length) : 0;
      stepStructureCheck(matched, best.units, offT, warnings);
    }
    if (conf === 'exact' && matched && matched.chain === 'glm' && matched._expanded) {
      var hasSfa = false;
      for (var ts = 1; ts <= matched._expanded.layers; ts++) {
        if (matched._expanded[ts].type === 'SFA') { hasSfa = true; break; }
      }
      if (hasSfa) {
        var offG = (ppPrefix && ppPrefix.tail) ? (matched.layers - best.units.length) : 0;
        glmStructureCheck(matched, best.units, offG, warnings);
      }
    }
    // 主模型语义（需求 3.1；seg 时间已归零）。实测锚点均落在层窗外：
    //   Cast 每个 chunk 1 个在首窗前（前处理尾部）；ArgMax 采样簇在末窗 HcPost 之后。
    var mk = seg.markers;
    var pLo = primary.winLo, pHi = primary.winHi;
    // 主模型窗（剔除短窗/投机窗）：MTP 并入 Prefill/Decode 后 chunk 末窗是投机，
    // 结束锚点仍取「末模型窗之后的首个 ArgMax」（主采样），其后才是投机 ArgMax。
    var primWs = modelWindowsOfPass(seg, primary);
    var firstW = primWs.length ? primWs[0] : seg.windows[pLo];
    var lastW = primWs.length ? primWs[primWs.length - 1] : seg.windows[pHi];
    // 结束锚点：优先精确 ArgMaxV2 名，回退子串。取「末窗结束后的首个 ArgMax」（主采样）；
    // 若不存在则取主 chunk 窗界内最后一个（罕见）
    var argIn = mk.argMaxExact.length ? mk.argMaxExact : mk.argMaxAll;
    var anchor = null;
    for (var ai = 0; ai < argIn.length; ai++) {
      if (argIn[ai].s >= lastW.e) { anchor = argIn[ai]; break; }
    }
    if (!anchor) {
      for (var aj = argIn.length - 1; aj >= 0; aj--) {
        if (argIn[aj].s <= lastW.e && argIn[aj].s >= firstW.s) { anchor = argIn[aj]; break; }
      }
    }
    // 起始锚点：Cast 每个 chunk 1 个、位于该 chunk 首窗之前（前处理尾部）——取「首窗之前的
    // 最后一个 Cast」＝primary chunk 的前处理尾（primary 非首 chunk 时 cast[0] 属于更早 chunk，
    // 会错记前处理起点；单 chunk/首 chunk 场景与 cast[0] 等价）
    var anchorCast = null;
    for (var ci = 0; ci < mk.cast.length; ci++) {
      if (mk.cast[ci].s <= firstW.s) anchorCast = mk.cast[ci];
      else break;
    }
    if (!anchorCast && mk.cast.length) anchorCast = mk.cast[0]; // 全部晚于首窗 → 取最早
    // hc（DeepSeek-V4）：前处理锚 = 首窗前最后 aclnnIndex_IndexAiCore_Index（前处理
    // 头；IndexCheck 名不含该子串不误判），缺则回退 Cast（合法版本差异，不告警）
    var anchorIdx = null;
    var useIdx = seg.scheme === 'hc' || seg.scheme === 'qwen' || (matched && matched.preIndex);
    var useSlotPre = seg.scheme === 'step';
    if (useIdx) {
      var mIdx = mk.hcPreStart || [];
      for (var ii = 0; ii < mIdx.length; ii++) {
        if (mIdx[ii].s <= firstW.s) anchorIdx = mIdx[ii];
        else break;
      }
    }
    var anchorSlot = null;
    if (useSlotPre) {
      var mSlot = mk.slotMap || [];
      for (var si = 0; si < mSlot.length; si++) {
        if (mSlot[si].s <= firstW.s) anchorSlot = mSlot[si];
        else break;
      }
    }
    var preAnchor = anchorSlot || anchorIdx || anchorCast; // step=slot；hc/qwen=Index；Cast 回退
    var mainStart = preAnchor ? preAnchor.s : firstW.s;
    var mainEnd = anchor ? anchor.e : lastW.e;
    if (preAnchor === null) {
      warnings.push((useIdx ? '未找到 Cast/Index 前处理起始锚点' : '未找到 Cast 主模型起始锚点') +
        '，以首窗 HcPre 起点代替');
    }
    if (anchor === null) warnings.push('未找到 ArgMax 结束锚点，以末窗 HcPost 结束代替');
    var modelEnd = mainEnd;
    // 投机计数上界 = 下一主模型 chunk 起点：多 chunk 文件后续 chunk 的 ArgMax 属各自 chunk 的主采样，
    // 不得计入本 chunk 投机（MiniMax-M3 decode 多 chunk：每个 chunk modelEnd 后至下一 chunk 前恰 4 个）
    var nextModelS = Infinity;
    for (var npi = 0; npi < modelPasses.length; npi++) {
      if (modelPasses[npi].pi > primaryIdx) { nextModelS = modelPasses[npi].p.s; break; }
    }
    // 后处理末界 = 主 chunk 末个「模型窗」（短窗/模型尾窗剔除同口径）——Qwen 模型尾
    // （final norm + lm_head）窗的耗时归后处理，不算层
    var lastUnitW = primWs.length ? primWs[primWs.length - 1] : lastW;
    // Qwen：前处理 = Index ~ 首层 GemmaRmsNorm（缺 Index 回退 Cast）；
    // 后处理 = 链末 ANB（tail）~ ArgMax。
    // hc（DeepSeek-V4）：前处理 = Index 锚 ~ 首窗 HcPre（有 Index 时带宽口径同 Qwen：
    // 前处理带 ⊂ 主模型时段，modelStartUs = 锚点起点）。
    // 其它链保持 [0, Cast) 与 (末模型窗, ArgMax]。
    var preUs = mainStart;
    var postLo = lastUnitW.e;
    if (seg.scheme === 'qwen') {
      var qPre = anchorIdx || anchorCast;
      if (qPre) preUs = Math.max(0, firstW.s - qPre.s);
      for (var ti = primary.winHi; ti >= primary.winLo; ti--) {
        var tw = seg.windows[ti];
        if (tw && tw.tail && !tw.spec) { postLo = tw.s; break; }
      }
    } else if (seg.scheme === 'step' && anchorSlot) {
      preUs = Math.max(0, firstW.s - anchorSlot.s);
    } else if ((seg.scheme === 'hc' || (matched && matched.preIndex)) && anchorIdx) {
      preUs = Math.max(0, firstW.s - anchorIdx.s);
    }
    // 投机推理 = 主模型结束锚点之后、下一主模型 chunk 之前的每个 ArgMax（每多一个计 1 次）
    var argAfter = argIn.filter(function (a) { return a.s > modelEnd && a.s < nextModelS; });
    var specSteps = specStepsOf(seg);
    return {
      form: 'whole',
      mode: 'layered',
      confidence: conf,
      model: conf === 'exact' ? matched : null,
      layers: layers,
      ppPrefix: ppPrefix,
      warnings: warnings,
      primaryIdx: primaryIdx,
      summary: {
        nModelPass: modelPasses.length,
        nSamplingPass: samplingPasses.length,
        modelStartUs: mainStart,           // 归零时间
        modelEndUs: mainEnd,
        preUs: preUs,                      // Qwen = Index~Gemma（缺则 Cast）；其余 = [0, Cast)
        postUs: mainEnd - postLo,          // Qwen 有 tail 时从末 ANB 起；否则末模型窗末
        specCount: argAfter.length,        // 主 chunk 结束锚点之后的 ArgMax = 投机推理次数
        argMaxTotal: argIn.length,
        mtpN: specSteps.length,            // FA+MoE / SWA+MoE 投机步数（结构口径；无则 0）
        specSteps: specSteps,
        moeForm: dominantMoeForm([seg])    // MoE 实测形态（众数；hc 链无证据时 null）
      },
      passes: seg.passes.map(function (p, i) {
        var ws = modelWindowsOfPass(seg, p);
        var u = unitsOfWindows(ws);
        var isPrimary = i === primaryIdx;
        return {
          k: i + 1, sampling: !!p.sampling, isPrimary: isPrimary, phase: p.phase || null,
          mtp: !!p.mtp, specStep: p.specStep || 0,
          nWin: p.nWin, nShort: p.nShort, s: p.s, e: p.e, d: p.d,
          layerUnits: (function () {
            var nU = u.units.length;
            if (isPrimary && skipHead) nU -= skipHead;
            else if (isPrimary && skipTail) nU -= skipTail;
            return nU;
          })(), pairForm: u.pairForm
        };
      }),
      // UI 树层节点数据源（primary chunk）：层号 = 全局层号（末段分片 j → total-L+j，前缀 1 起）
      layerRefs: (function () {
        var ws = modelWindowsOfPass(seg, primary);
        var u = unitsOfWindows(ws);
        var units = u.units;
        if (skipHead) units = units.slice(skipHead);
        else if (skipTail) units = units.slice(0, units.length - skipTail);
        var off = (ppPrefix && ppPrefix.tail) ? (ppPrefix.total - units.length) : 0;
        return units.map(function (unit, j) {
          return { j: j + 1 + off, kind: unit.kind, w0: unit.w0.k, w1: unit.w1 ? unit.w1.k : -1 };
        });
      })(),
      markers: {
        castN: mk.cast.length,
        argMaxExactN: mk.argMaxExact.length,
        argMaxAllN: mk.argMaxAll.length
      },
      ranks: [{
        key: rank.key, dir: rank.dir || null, dp: rank.dp || 0, pp: rank.pp || 0,
        tp: rank.tp || 0, dcp: rank.dcp || 0, ep: rank.ep || 0, rn: rank.rn || 0,
        mode: seg.mode, err: null, nKernels: seg.nKernels || 0,
        warnings: seg.warnings || []
      }]
    };
  }

  /** ---------- 分卡 run 组装 ---------- */
  function buildRun(ranks, models, sem) {
    var warnings = [];
    var stageMap = new Map(); // pp -> { pp, ranks:[...], rep }
    for (var i = 0; i < ranks.length; i++) {
      var r = ranks[i];
      if (r.err) {
        warnings.push(r.dir + ': 解析失败（' + r.err + '）');
        continue;
      }
      var s = stageMap.get(r.pp);
      if (!s) { s = { pp: r.pp, ranks: [] }; stageMap.set(r.pp, s); }
      s.ranks.push(r);
    }
    var stages = Array.from(stageMap.values()).sort(function (a, b) { return a.pp - b.pp; });
    // 每 stage 代表卡：mode==='layered' 且层窗最多的 rank 中最小的 rank 号；全 error/noMarkers → 无
    var stageReps = [], stageLayerCounts = [];
    var evWin = 0, evMoe = 0; // 对窗 w1 MoE 证据累计（Qwen 系 Dense/MoE 同层数变体判别）
    for (var si = 0; si < stages.length; si++) {
      var st = stages[si];
      var reps = st.ranks.filter(function (r) {
        return r.seg && r.seg.mode === 'layered';
      }).sort(function (a, b) { return (b.seg ? b.seg.windows.length : 0) - (a.seg ? a.seg.windows.length : 0) || a.rn - b.rn; });
      var rep = reps[0] || null;
      stageReps.push(rep);
      if (!rep) {
        var wmsg = 'pp' + st.pp + ' 无分层标记（可能为纯通信卡），不参与层重建';
        // 检出疑似层标记但未成形（算子名与 markers 不符或链不完整）→ 附普查提示
        var prR = null;
        for (var pri = 0; pri < st.ranks.length; pri++) {
          if (st.ranks[pri].seg) { prR = st.ranks[pri].seg; break; }
        }
        if (prR && prR.probe) {
          var prNz = [];
          if (prR.probe.hc) prNz.push('HcPre/HcPost×' + prR.probe.hc);
          if (prR.probe.gemma) prNz.push('GemmaRmsNorm×' + prR.probe.gemma);
          if (prR.probe.norm) prNz.push('RmsNorm×' + prR.probe.norm);
          if (prR.probe.anb) prNz.push('AddRmsNormBias×' + prR.probe.anb);
          if (prR.probe.tail) prNz.push('MatmulCommon_MatMulV2×' + prR.probe.tail);
          if (prNz.length) wmsg += '；检出疑似标记 ' + prNz.join('/') +
            '（组合不齐或算子名与 js/models.js markers 不符，链未成形）';
        }
        warnings.push(wmsg);
        stageLayerCounts.push(0);
        continue;
      }
      // 该 stage 各 chunk 的层单位数（剔除采样 chunk 与短窗）；同时累计对窗 w1 的
      // MoE 证据（非 Qwen 方案窗无 moe 标记 → 恒 0，不影响 DeepSeek/GLM 匹配）
      var altStages = [], passPhases = [], passUnits = [];
      rep.seg.passes.forEach(function (p) {
        if (p.sampling) return;
        var ws = modelWindowsOfPass(rep.seg, p);
        var u = unitsOfWindows(ws);
        for (var ui = 0; ui < u.units.length; ui++) {
          if (!u.units[ui].w1) continue;
          evWin++;
          if (u.units[ui].w1.moe) evMoe++;
        }
        if (u.units.length > 0) {
          altStages.push(u.units.length);
          passPhases.push(p.phase || null);
          passUnits.push(u.units);
        }
      });
      // 一致性：多数 chunk 须同单位数
      var tally = Object.create(null);
      for (var t = 0; t < altStages.length; t++) tally[altStages[t]] = (tally[altStages[t]] || 0) + 1;
      var bestN = 0, bestC = 0;
      for (var k2 in tally) {
        if (tally[k2] > bestC) { bestC = tally[k2]; bestN = +k2; }
      }
      if (altStages.length && bestC / altStages.length < 0.8) {
        warnings.push('pp' + st.pp + '（' + rep.dir + '）各 chunk 层数不稳定，整模型重建置信降级');
      }
      var modalUnits = null;
      for (var pu = 0; pu < passUnits.length; pu++) {
        if (passUnits[pu].length === bestN) { modalUnits = passUnits[pu]; break; }
      }
      stageLayerCounts.push(bestN);
      st._perPass = altStages;
      st._phases = passPhases;
      st._modalN = bestN;
      st._modalUnits = modalUnits;
      st._rep = rep;
    }
    var totalLayers = stageLayerCounts.reduce(function (a, b) { return a + b; }, 0);
    // 链族门控方案：取首个可用代表卡的 seg.scheme（同一 run 各卡同工具链；无分层卡
    // scheme=null 不过滤——门控仅对声明了 chain 的模型生效）
    var runScheme = null;
    for (var rs = 0; rs < stageReps.length; rs++) {
      if (stageReps[rs] && stageReps[rs].seg && stageReps[rs].seg.scheme) {
        runScheme = stageReps[rs].seg.scheme;
        break;
      }
    }
    // 后半模块形态表决（仅影响声明了 denseFFN/moeFFN 的 Qwen 系模型；无对窗证据
    // （Hc 方案窗）→ null 不过滤，DeepSeek/GLM 按层数照常匹配）
    var ffnForm = evWin > 0 && evMoe * 2 > evWin ? 'moe' : (evWin > 0 ? 'dense' : null);
    // 跨 stage 拼接模态 chunk 单位（GLM5.1 混合形态 vs GLM5.2 全对窗同 78 层；拼接失败回退计数）
    var runUnits = [];
    for (var ru = 0; ru < stages.length; ru++) {
      if (stages[ru]._modalUnits) runUnits.push.apply(runUnits, stages[ru]._modalUnits);
    }
    var mm = (runUnits.length === totalLayers && runUnits.length > 0)
      ? matchModel(runUnits, models, ffnForm, { scheme: runScheme, sem: sem, noPpPrefix: true })
      : matchModel(totalLayers, models, ffnForm, { scheme: runScheme, sem: sem });
    var conf = mm.model ? 'exact' : 'unknown';
    if (totalLayers === 0) conf = 'weak';
    // chunk 间一致性（exact/weak 判定）：Σ_s perPass[k] 对所有 k 恒等？个别 chunk 因 profiler
    // 丢行层数不完整（实测 MiniMax rank 卡 29 模型 chunk 中 1-2 chunk 缺 7-16 层）——对齐 chunk
    // 占比 ≥80%（与模态层数判定同阈值）时剔除残 chunk 保 exact 仅告警；否则 weak 放弃重建
    var Pmin = Infinity;
    for (var si2 = 0; si2 < stages.length; si2++) {
      var rep2 = stageReps[si2];
      if (!rep2) continue;
      Pmin = Math.min(Pmin, stages[si2]._perPass.length);
    }
    if (!isFinite(Pmin)) Pmin = 0;
    var badKs = [];
    if (Pmin > 0) {
      for (var ck = 0; ck < Pmin; ck++) {
        var sum = 0;
        for (var si3 = 0; si3 < stages.length; si3++) {
          if (!stageReps[si3]) continue;
          sum += stages[si3]._perPass[ck];
        }
        if (sum !== totalLayers) badKs.push(ck);
      }
    }
    if (badKs.length && Pmin > 0 && badKs.length / Pmin < 0.2) {
      for (var si4 = 0; si4 < stages.length; si4++) { // 各 stage 同步剔除残 chunk（保持序号对齐）
        if (!stageReps[si4]) continue;
        var keep = [], keepPh = [];
        for (var ck2 = 0; ck2 < Pmin; ck2++) {
          if (badKs.indexOf(ck2) >= 0) continue;
          keep.push(stages[si4]._perPass[ck2]);
          keepPh.push((stages[si4]._phases || [])[ck2] || null);
        }
        stages[si4]._perPass = keep;
        stages[si4]._phases = keepPh;
      }
      warnings.push(badKs.length + '/' + Pmin + ' 个 chunk 层数不完整（Σ≠' + totalLayers +
        '，疑似 profiler 丢行），已剔除不参与层对齐');
      Pmin -= badKs.length; // 对齐 chunk 数（summary.chunkN/Pmin 用剔除后口径）
      badKs = [];
    }
    var allConsistent = Pmin > 0 && !badKs.length;
    if (!allConsistent) {
      conf = 'weak';
      warnings.push('各 stage chunk 序号无法对齐到恒定层数（Σ_s≠层数或 chunk 数不齐），放弃整模型重建，仅逐卡视图');
    }
    if (!mm.model && totalLayers > 0) {
      warnings.push('分卡实测总层数 ' + totalLayers + '，未命中模型库（可在 models.js 扩展）');
    }
    var ranges = globalRanges(stageLayerCounts);

    // 组装 stageBlocks 树数据
    var stagesOut = [];
    for (var so = 0; so < stages.length; so++) {
      var s2 = stages[so], rp = stageReps[so];
      stagesOut.push({
        pp: s2.pp,
        nRank: s2.ranks.length,
        repKey: rp ? rp.key : null,
        repDir: rp ? rp.dir : null,
        layerRange: conf === 'weak' ? [0, 0] : ranges.ranges[so],
        modalLayers: s2._modalN || 0,
        perPass: s2._perPass || [],
        passPhases: s2._phases || [],   // 各模型 chunk 相位（'prefill'|'decode'|null，与 perPass 同序）
        commOnly: !rp,
        altKeys: rp ? s2.ranks.filter(function (x) { return x !== rp; })
                          .map(function (x) { return { key: x.key, dir: x.dir, mode: x.seg ? x.seg.mode : 'error' }; })
                    : []
      });
    }
    var sampleInfo = [];
    for (var s2i = 0; s2i < stages.length; s2i++) {
      var rp2 = stageReps[s2i];
      if (!rp2) continue;
      var nSamp = 0, nArg = 0;
      for (var pj = 0; pj < rp2.seg.passes.length; pj++) {
        if (rp2.seg.passes[pj].sampling) nSamp++;
      }
      nArg = rp2.seg.markers.argMaxAll.length;
      sampleInfo.push({ pp: stages[s2i].pp, nSamplingPass: nSamp, argMaxN: nArg });
    }

    return {
      form: 'run',
      mode: totalLayers === 0 ? 'degraded' : 'layered',
      confidence: conf,
      model: mm.model || null,
      layers: mm.model ? mm.layers : totalLayers,
      warnings: warnings,
      summary: {
        nStage: stages.length,
        Pmin: Pmin,
        chunkN: Pmin,
        perStage: sampleInfo,
        moeForm: dominantMoeForm(stageReps.map(function (rp) { return rp ? rp.seg : null; }))
      },
      stages: stagesOut,
      stageCounts: stageLayerCounts,
      ranges: ranges.ranges,
      ranks: ranks.map(function (r) {
        return {
          key: r.key, dir: r.dir, dp: r.dp, pp: r.pp, tp: r.tp, dcp: r.dcp, ep: r.ep, rn: r.rn,
          mode: r.seg ? r.seg.mode : 'error', err: r.err || null,
          nKernels: r.seg ? r.seg.nKernels : 0,
          warnings: r.seg ? (r.seg.warnings || []) : []
        };
      })
    };
  }

  /** ---------- 汇总入口（worker/主线程解析完成后调用一次） ----------
   * opts: { form:'whole'|'run', ranks:[...rank 输入], models, sem }
   * rank 输入: { key, dir, dp,pp,tp,dcp,ep,rn, seg|err }
   */
  function assemble(opts) {
    var ranks = (opts.ranks || []).map(normRank);
    var rec = opts.form === 'run'
      ? buildRun(ranks, opts.models, opts.sem)
      : buildWhole(ranks[0], opts.models, opts.sem);
    if (rec.form === 'run') rec.name = opts.name || null;
    else rec.name = opts.name || (ranks[0] ? ranks[0].dir : null);
    rec.form = opts.form;
    rec._ver = ENGINE_VER; // 引擎版本戳：旧记录打开时据此触发自动迁移
    return rec;
  }

  return {
    assemble: assemble,
    buildWhole: buildWhole,
    buildRun: buildRun,
    modelWindowsOfPass: modelWindowsOfPass,
    unitsOfWindows: unitsOfWindows,
    specStepsOf: specStepsOf,
    matchModel: matchModel,
    ppPrefixMatch: ppPrefixMatch,
    globalRanges: globalRanges,
    unitFormText: unitFormText,
    hcStructureCheck: hcStructureCheck,
    glmStructureCheck: glmStructureCheck,
    dominantMoeForm: dominantMoeForm,
    ENGINE_VER: ENGINE_VER
  };
});

/* ===== js/parse.worker.js ===== */
/* parse.worker.js — classic Web Worker：kernel_details.csv → seg 精简核心
 *
 * 为什么 classic：file://下 ES module worker 被禁（CORS），importScripts 可用。
 * 主线程 <script> 载入 util→csv→models→seg→stats 后，再 new Worker('parse.worker.js')，
 * 本文件用 importScripts 相对路径再载入同一批公共脚本（浏览器按需去重执行）。
 *
 * 协议（onmessage / postMessage）：
 *   {cmd:'parse-rank', id, dir, key, text}   → {id, ok:true, seg:<精简 seg>}
 *                                             | {id, ok:false, err:<文案>}
 *   seg 精简核心：windows/passes/markers/… 纯数据（无 rows/map 大引用），
 *   直接满足 dataset.assemble 的 rank.seg 输入；算子明细统计由主线程
 *   解压 gzip blob 后重新聚合（stats.js），不驻留 worker。
 */
'use strict';

/* 相对路径按 parse.worker.js 所在目录（js/）解析 */
var BASE = '';
if (typeof importScripts === 'function') {
  importScripts('util.js', 'csv.js', 'models.js', 'structure-path.js', 'layer-repeat.js', 'seg.js', 'stats.js');
} else if (typeof require === 'function') {
  // Node 测试直调 parseText（不启用 worker 运行时）
  var csv = require('./csv.js');
  var models = require('./models.js');
  require('./structure-path.js');
  require('./layer-repeat.js');
  var segMod = require('./seg.js');
  var stats = require('./stats.js');
}

function ctx() {
  if (typeof require === 'function' && typeof importScripts !== 'function') {
    return { csv: csv, models: models, seg: segMod, stats: stats };
  }
  var g = typeof self !== 'undefined' ? self : (typeof globalThis !== 'undefined' ? globalThis : window);
  return { csv: g.PA.csv, models: g.PA.models, seg: g.PA.seg, stats: g.PA.stats };
}

/** 精简 seg 结果 → 可投递纯数据（去掉 rows/map/preIdx/postIdx/ri） */
function slimSeg(seg) {
  return {
    nKernels: seg.nKernels,
    nWithTime: seg.nWithTime,
    minStart: seg.minStart,
    mode: seg.mode,
    scheme: seg.scheme || null,
    probe: seg.probe || null,
    unpairedPre: seg.unpairedPre,
    unpairedPost: seg.unpairedPost,
    warnings: seg.warnings || [],
    windows: seg.windows.map(function (w) {
      return { k: w.k, s: w.s, e: w.e, d: w.d, short: w.short, kind: w.kind || null,
               role: w.role || null, moe: !!w.moe, fa: !!w.fa, la: !!w.la, ffn: !!w.ffn,
               brk: !!w.brk, tail: !!w.tail,
               spec: !!w.spec, specStep: w.specStep || 0, specPost: !!w.specPost,
               specPreS: w.specPreS != null ? w.specPreS : null,
               specPreE: w.specPreE != null ? w.specPreE : null,
               specPostS: w.specPostS != null ? w.specPostS : null,
               specPostE: w.specPostE != null ? w.specPostE : null,
               idx: !!w.idx, comp: !!w.comp, sa: !!w.sa,          // hc 层型证据
               dsa: !!w.dsa, sfa: !!w.sfa,                       // GLM5.2 / A5-Step 层型证据
               moeForm: w.moeForm || null };                       // hc/GLM MoE 实测形态
    }),
    passes: seg.passes.map(function (p) {
      return { k: p.k, s: p.s, e: p.e, d: p.d, nWin: p.nWin, nShort: p.nShort,
               sampling: !!p.sampling, winLo: p.winLo, winHi: p.winHi,
               phase: p.phase || null, mtp: !!p.mtp, specStep: p.specStep || 0 };
    }),
    markers: {
      cast: seg.markers.cast.map(function (m) { return { s: m.s, e: m.e }; }),
      argMaxExact: seg.markers.argMaxExact.map(function (m) { return { s: m.s, e: m.e }; }),
      argMaxAll: seg.markers.argMaxAll.map(function (m) { return { s: m.s, e: m.e }; }),
      hcPreStart: (seg.markers.hcPreStart || []).map(function (m) { return { s: m.s, e: m.e }; }),
      slotMap: (seg.markers.slotMap || []).map(function (m) { return { s: m.s, e: m.e }; })
    },
    repeatMatch: seg.repeatMatch || null,
    repeatCut: !!seg.repeatCut
  };
}

/** 完整解析（rows/map 保留；UI 主线程算子条带/统计表用）。text → seg 或抛异常 */
function parseFull(text, dir) {
  var C = ctx();
  var sem = C.models && C.models.SEMANTICS;
  var rows = C.csv.parseCsvText(text);
  if (!rows.length) return { rows: rows, err: '文件为空' };
  var map = C.csv.buildHeaderMap(rows[0], C.stats.headerWanted(sem));
  var seg = C.seg.parse(rows, map, sem, {});
  seg.rows = rows; seg.map = map;
  return seg;
}

/** 纯函数入口（Node 测试 / 主线程回退共用）：text → {seg 精简} 或 {err} */
function parseText(text, dir) {
  try {
    var seg = parseFull(text, dir);
    if (seg.err) return { err: seg.err };
    return { seg: slimSeg(seg) };
  } catch (e) {
    return { err: (dir || '') + ' 解析异常：' + (e && e.message ? e.message : e) };
  }
}

if (typeof importScripts === 'function' && typeof self !== 'undefined') {
  self.onmessage = function (e) {
    var msg = e.data || {};
    if (msg.cmd === 'shutdown') { self.close(); return; }
    if (msg.cmd !== 'parse-rank') { self.postMessage({ id: msg.id, ok: false, err: '未知命令 ' + msg.cmd }); return; }
    var r = parseText(msg.text || '', msg.dir || '');
    self.postMessage({ id: msg.id, ok: !r.err, seg: r.seg || null, err: r.err || null });
  };
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = { parseText: parseText, parseFull: parseFull };
} else if (typeof importScripts !== 'function') {
  // 主线程 classic <script> 场景：直接暴露 parseText/parseFull
  // （Node/worker 分支上方已各自 return）
  var gMain = typeof globalThis !== 'undefined' ? globalThis
            : typeof self !== 'undefined' ? self : window;
  (gMain.PA = gMain.PA || {}).parse = { parseText: parseText, parseFull: parseFull };
}
