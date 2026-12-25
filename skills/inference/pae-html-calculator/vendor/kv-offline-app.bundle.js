/* PAE KV 离线页面交互 bundle
 * sourceSha256=8af61e5fd66980be4ef7901b1cbe1d01c3279e2014d024e0e5e88a49b28e8a80
 */
/* source: frontend/kv-calculator/js/views/kpi.js */
/* 结果卡片始终按 Prefill、Decode 顺序展示两种容量。 */
;(function (global) {
  "use strict";
  const KVC = (global.KVC = global.KVC || {});
  const F = KVC.format;

  function tileHtml(label, body, muted) {
    return `<div class="kpi${muted ? " muted" : ""}">` +
      `<span class="kpi-label">${F.escapeHtml(label)}</span>${body}</div>`;
  }

  function valueRow(value, mid = false) {
    return `<div class="kpi-row"><span class="kpi-value${mid ? " mid" : ""}">${F.escapeHtml(value)}</span></div>`;
  }

  function capacityRow(label, value) {
    const display = value === null ? "无有限上限" : String(value ?? "—");
    return `<div class="kpi-row kpi-capacity"><span>${label}:</span> ` +
      `<strong class="kpi-value">${F.escapeHtml(display)}</strong></div>`;
  }

  function renderTiles(size, perToken, prefill, decode, muted = false) {
    document.getElementById("kpi-tiles").innerHTML = [
      tileHtml("KV Cache Size", valueRow(size, true), muted),
      tileHtml("Per Token Size", valueRow(perToken), muted),
      tileHtml("Max Concurrency", capacityRow("Prefill", prefill) + capacityRow("Decode", decode), muted),
    ].join("");
  }

  function render(kv) {
    if (KVC.app?.state?.zeroMode) {
      renderTiles("0", "0 B", 0, 0);
      return;
    }
    const c = kv.combinations[0];
    const bpt = c.runtime_meta?.rank_page_bytes_per_token ?? kv.kv_bytes_per_token;
    const pd = c.runtime_meta?.feasibility?.feasible === false ? null : c.pd_concurrency;
    renderTiles(F.fmtTokens(c.kv_cache_size), F.fmtBytes(bpt),
      pd?.prefill?.total_concurrency, pd?.decode?.total_concurrency);
  }

  function renderError() {
    renderTiles("—", "—", "—", "—", true);
  }

  KVC.kpi = { render, renderError };
})(globalThis);


/* source: frontend/kv-calculator/js/views/kv_memory.js */
/* kv_memory.js — KV Cache Memory 预估面板:显存构成环形图 + 瀑布式预算链(每卡)。
   口径单值:有日志且对齐=日志实测链;参数偏离=混合链(逐行标注 日志/预估/推算);
   无日志=名义预估链。环形图配色按 dataviz 调色板固定槽位(KV Cache Memory=slot1 蓝,
   与全工具语义一致;剩余=表面灰,去强调角色),片间 2px 表面色间隔,扇区带原生
   title 悬停;超预算时按各部分合计归一化并注明超支。
   hover 凸显:悬停扇区上浮(translateY + 投影,其余扇区退隐,CSS :hover/:has);图例行与扇区双向联动。 */
;(function (global) {
  "use strict";
  const KVC = (global.KVC = global.KVC || {});
  const F = KVC.format;
  const { numOrNull: num } = KVC.util;

  function esc(s) { return F.escapeHtml(String(s)); }

  // 环形扇区 path(角度弧度,-π/2 起 = 12 点方向)
  function arcPath(cx, cy, rO, rI, a0, a1) {
    const p = (r, a) => [cx + r * Math.cos(a), cy + r * Math.sin(a)];
    const large = (a1 - a0) > Math.PI ? 1 : 0;
    const [x0, y0] = p(rO, a0), [x1, y1] = p(rO, a1);
    const [x2, y2] = p(rI, a1), [x3, y3] = p(rI, a0);
    return `M${x0.toFixed(2)},${y0.toFixed(2)} A${rO},${rO} 0 ${large} 1 ${x1.toFixed(2)},${y1.toFixed(2)}` +
      ` L${x2.toFixed(2)},${y2.toFixed(2)} A${rI},${rI} 0 ${large} 0 ${x3.toFixed(2)},${y3.toFixed(2)} Z`;
  }

  /** 扇区/图例 hover 双向联动:src 侧自身高亮由 CSS 承担,这里只点亮对方。 */
  function syncPair(donut, i, src, on) {
    donut.querySelectorAll('[data-i="' + i + '"]').forEach((n) => {
      const isSlice = n.classList.contains("donut-slice");
      if (isSlice && src !== "slice") n.classList.toggle("lifted", on);
      if (!isSlice && src !== "legend") n.classList.toggle("hover", on);
    });
  }

  function allocatedGiB(c) {
    return c.runtime_meta?.allocated_bytes != null
      ? c.runtime_meta.allocated_bytes / 2 ** 30 : Number(c.available_kv_gb) || 0;
  }

  function donutHtml(kv, c, zeroMode) {
    const consumers = [
      { label: "权重(每卡)", value: Number(c.weight_per_npu_gb) || 0, color: "var(--pie-weight)" },
      { label: "KV Cache Memory", value: allocatedGiB(c), color: "var(--pie-kv)" },
      { label: "peak activation", value: Number(c.peak_activation_gb) || 0, color: "var(--pie-act)" },
      { label: "non-torch", value: Number(c.non_torch_gb) || 0, color: "var(--pie-nontorch)" },
      { label: "NPU graph memory", value: Number(c.npu_graph_gb) || 0, color: "var(--pie-os)" },
      { label: "OS 预留", value: Number(c.os_reserved_gb) || 0, color: "var(--pie-device-os, var(--seq-3))" },
    ];
    const sum = consumers.reduce((a, p) => a + p.value, 0);
    const rest = (kv.npu_hbm_gb || 0) - sum;
    const over = rest < -0.01;
    // 消费者按大小降序;「剩余未分配」仅当非超支且 >0.01(或加载中占位)时追加到末尾
    consumers.sort((a, b) => b.value - a.value);
    const parts = (!over && (rest > 0.01 || zeroMode))
      ? consumers.concat([{ label: "剩余未分配", value: Math.max(0, rest), color: "var(--pie-rest)" }])
      : consumers;
    const total = parts.reduce((a, p) => a + p.value, 0);   // 正常 = HBM;超支 = 各部分合计

    const cx = 105, cy = 100, rO = 88, rI = 55;
    let angle = -Math.PI / 2;
    let arcs = "";
    const legendRows = [];
    let idx = 0;
    for (const p of parts) {
      // 加载中:保留同一套图例(数值 0),不画扇区
      if (!zeroMode && p.value <= 0.001) continue;
      const frac = total > 0 ? p.value / total : 0;
      const a1 = angle + frac * 2 * Math.PI;
      if (!zeroMode) {
        arcs += `<path d="${arcPath(cx, cy, rO, rI, angle, a1)}" fill="${p.color}"` +
          ` stroke="var(--surface)" stroke-width="2" class="donut-slice" data-i="${idx}">` +
          `<title>${esc(p.label)}:${F.fmtGiB(p.value)}(${F.fmtNum(frac * 100, 1)}%)</title></path>`;
      }
      legendRows.push(
        `<div class="legend-item" data-i="${idx}"><span class="swatch" style="background:${p.color}"></span>` +
        `<span class="lg-name">${esc(p.label)}</span>` +
        `<span class="lg-val">${F.fmtGiB(p.value)}</span>` +
        `<span class="lg-pct">${F.fmtNum(frac * 100, 1)}%</span></div>`);
      angle = a1;
      idx++;
    }
    return `<div class="kv-donut">
      <svg viewBox="0 0 210 200" role="img" aria-label="每卡显存构成环形图" class="donut-svg">
        ${arcs}
        <text x="${cx}" y="${cy - 4}" text-anchor="middle" class="donut-center-val">${F.fmtNum(kv.npu_hbm_gb, 0)}</text>
        <text x="${cx}" y="${cy + 14}" text-anchor="middle" class="donut-center-lbl">GiB · 每卡 HBM</text>
      </svg>
      <div class="donut-legend">${legendRows.join("")}</div>
    </div>`;
  }

  /** 预算链公式块(正常/加载中复用同一结构,加载中各项为 0)。 */
  function budgetFormulaHtml(v) {
    // 各项 2 位小数；结果（KV Cache Memory）3 位小数，避免小值被舍入成 0/重复
    const g = (x) => `${F.fmtNum(x, 2)} GiB`;
    const gr = (x) => `${F.fmtNum(x, 3)} GiB`;
    const overNote = (v.over > 0.01)
      ? `<div class="bf-note" style="color:var(--danger)">⚠ 超出单卡 HBM +${F.fmtNum(v.over, 2)} GiB（已按总占用归一化显示）</div>`
      : "";
    return `<div class="budget-formula">` +
      `<div class="bf-head">KV Cache Memory</div>` +
      `<div class="bf-expr">= (hbm_memory(${g(v.hbm)}) − device_os_reserved(${g(v.os)}))`
      + ` × gpu_memory_utilization(${F.fmtNum(v.util, 2)})`
      + `<br>&nbsp;&nbsp;− weight_per_npu(${g(v.weight)})`
      + `<br>&nbsp;&nbsp;− peak_activation(${g(v.act)})`
      + `<br>&nbsp;&nbsp;− non_torch(${g(v.nt)})</div>` +
      `<div class="bf-result">= ${gr(v.kvAvail)}</div>` +
      `<div class="bf-note">其中 non_torch(${g(v.nt)}) = hccl(${g(v.memC.hccl)})`
      + ` + cann(${g(v.memC.cann)})</div>` +
      overNote +
      `</div>`;
  }

  /** 环形图扇区/图例 hover 双向联动。 */
  function bindDonutHover(host) {
    const donut = host.querySelector(".kv-donut");
    if (!donut) return;
    donut.addEventListener("mouseover", (e) => {
      const t = e.target.closest("[data-i]");
      if (!t || !donut.contains(t)) return;
      syncPair(donut, t.dataset.i, t.classList.contains("donut-slice") ? "slice" : "legend", true);
    });
    donut.addEventListener("mouseout", (e) => {
      const t = e.target.closest("[data-i]");
      if (!t || !donut.contains(t)) return;
      const rel = e.relatedTarget && e.relatedTarget.closest
        ? e.relatedTarget.closest("[data-i]") : null;
      if (rel && donut.contains(rel) && rel.dataset.i === t.dataset.i) return;
      syncPair(donut, t.dataset.i, t.classList.contains("donut-slice") ? "slice" : "legend", false);
    });
  }

  function render(kv) {
    const host = document.getElementById("kv-memory");
    if (!host) return;
    const zero = Boolean(KVC.app && KVC.app.state && KVC.app.state.zeroMode);
    // 权重清单加载中:沿用同一套环形图 + 公式结构,数值全部为 0
    if (zero) {
      const zc = {
        weight_per_npu_gb: 0, available_kv_gb: 0, peak_activation_gb: 0,
        non_torch_gb: 0, npu_graph_gb: 0, os_reserved_gb: 0,
      };
      host.innerHTML = donutHtml({ npu_hbm_gb: 0 }, zc, true) +
        budgetFormulaHtml({
          hbm: 0, os: 0, util: 0, weight: 0, nt: 0, act: 0, kvAvail: 0, over: 0,
          memC: { hccl: 0, aclgraph: 0, cann: 0 },
        });
      bindDonutHover(host);
      return;
    }
    const c = kv.combinations[0];

    // 手动指定的 KV Cache Memory:跳过预算链
    const kvMemOverride = (KVC.app && KVC.app.state) ? num(KVC.app.state.kvMemOverride) : null;
    let html;

    if (kvMemOverride !== null) {
      // 手动指定 KV Cache Memory:预算链不参与,直接按该值展示
      const bRow = (name, val) =>
        `<tr><td style="text-align:left">${esc(name)}</td><td>${esc(val)}</td></tr>`;
      html = donutHtml(kv, c) +
        `<table class="data"><thead><tr><th style="text-align:left">项目</th><th>数值</th></tr></thead><tbody>` +
        bRow("KV Cache Memory(每卡)", F.fmtGiB(kvMemOverride)) +
        bRow("= KV Cache Memory", F.fmtGiB(c.available_kv_gb)) +
        bRow("num_gpu_blocks", F.fmtTokens(c.num_blocks)) +
        `</tbody></table>`;
    } else {
      const memC = c.mem_components || (KVC.app && KVC.app.state && KVC.app.state.memComponents) || null;
      const hbm = Number(kv.npu_hbm_gb) || 0;
      const os = Number(c.os_reserved_gb) || 0;
      const util = Number(c.gpu_memory_utilization) || 0;
      const weight = Number(c.weight_per_npu_gb) || 0;
      const act = Number(c.peak_activation_gb) || 0;
      const nt = Number(c.non_torch_gb) || 0;
      const graph = Number(c.npu_graph_gb) || 0;
      const kvAvail = Number(c.available_kv_gb) || 0;
      const over = Math.max(0, (weight + allocatedGiB(c) + act + nt + graph + os) - hbm);
      html = donutHtml(kv, c) + budgetFormulaHtml({
        hbm: hbm, os: os, util: util, weight: weight, nt: nt, act: act, kvAvail: kvAvail, over: over,
        memC: memC || { hccl: 0, aclgraph: 0, cann: 0 },
      });
    }

    const rm = c.runtime_meta || {};
    const check = rm.feasibility;
    if (check) {
      if (rm.auto_budget_gib < 0) {
        html += '<div class="conc-note">自动预算缺口 ' + F.fmtGiB(-rm.auto_budget_gib, 3) + '</div>';
      }
      html += '<div class="conc-note">规划预算 ' + F.fmtGiB(rm.planner_bytes / 2 ** 30, 3)
        + ' · 物理分配 ' + F.fmtGiB(rm.allocated_bytes / 2 ** 30, 3)
        + ' · 含图捕获后最小余量 ' + F.fmtGiB(check.headroom_gib, 3)
        + (check.feasible ? '' : ' · 仅供理论试算') + '</div>';
    }
    host.innerHTML = html;
    bindDonutHover(host);
  }

  KVC.kvMemory = { render };
})(globalThis);


/* source: frontend/kv-calculator/js/views/structure.js */
/* structure.js — 权重分片表(逐模块:模块/计算式/全模型 B/分片/每卡 B)。
   所有模型统一从 ModelScope 读取 checkpoint 的 safetensors header,按模块汇总真实字节
   (see js/checkpoint.js)。结构推导已删除(方案 A,2026-11-17):读不到 checkpoint 时
   直接显示失败原因,不再回退到硬编码常量表。engram 记 host(每卡 0),实读结果经
   endWeightLoad 回流到预算链,保证「KV Cache Memory 预估」与「显存构成」同源。 */
;(function (global) {
  "use strict";
  const KVC = (global.KVC = global.KVC || {});
  const F = KVC.format;
  const { dget, innerConfig: utilInnerConfig, isMoeConfig } = KVC.util;

  const GIB = 1024 * 1024 * 1024;
  let renderSeq = 0;
  let inFlightKey = null;
  let pendingOpts = null;

  function esc(s) { return F.escapeHtml(String(s)); }
  function byteStr(v) {
    if (v === null || v === undefined) return "—";
    return Math.trunc(Number(v || 0)).toLocaleString("en-US");
  }
  function gibStr(v, digits) {
    if (v === null || v === undefined) return "—";
    return F.fmtGiB(Number(v) / GIB, digits === undefined ? 3 : digits);
  }

  function innerConfig() {
    const st = KVC.app && KVC.app.state;
    if (!st) return null;
    if (KVC.catalog && KVC.catalog.activeInnerConfig) {
      const cfg = KVC.catalog.activeInnerConfig(st.currentModel, st);
      return (cfg && Object.keys(cfg).length) ? cfg : null;
    }
    const raw = (st.currentModel && st.currentModel.model_config)
      || (st.currentVariant && st.currentVariant.config) || null;
    return raw ? utilInnerConfig(raw) : null;
  }

  // ---------- 渲染 ----------
  const HEAD =
    `<table class="data"><colgroup><col style="width:22%"><col style="width:32%">` +
    `<col style="width:15%"><col style="width:15%"><col style="width:16%"></colgroup>` +
    `<thead><tr><th style="text-align:left">模块</th>` +
    `<th style="text-align:left">计算公式</th><th>模块权重</th>` +
    `<th style="text-align:left">分片</th><th>每卡权重</th></tr></thead><tbody>`;

  function tableHtml(rows, totalFullBytes, totalPerBytes) {
    const body = rows.map((r) =>
      `<tr><td style="text-align:left">${esc(r.module)}</td>` +
      `<td style="text-align:left"><code>${esc(r.formula || "")}</code></td>` +
      `<td>${byteStr(r.full_bytes)}</td>` +
      `<td style="text-align:left">${esc(String(r.shard || "").replace(/复制/g, "全量"))}</td>` +
      `<td>${byteStr(r.per_bytes)}</td></tr>`).join("");
    const totalW = `<tr class="total-row"><td style="text-align:left">合计</td><td></td>` +
      `<td>${byteStr(totalFullBytes)}（${gibStr(totalFullBytes, 3)}）</td>` +
      `<td></td><td>${byteStr(totalPerBytes)}（${gibStr(totalPerBytes, 4)}）</td></tr>`;
    return HEAD + body + totalW + `</tbody></table>`;
  }

  /** spec/draft 行:checkpoint 读取的行带 category=MTP;引擎兜底行用 MTP/DSpark 前缀。 */
  function isSpecRow(r) {
    if (!r) return false;
    if (r.category === "MTP") return true;
    return /^(MTP|DSpark)\b/i.test(String(r.module || ""));
  }

  function sumRows(rows, key) {
    return rows.reduce((a, r) => a + (Number(r[key]) || 0), 0);
  }

  /** 权重分片分两块(Main weight / Spec weight),均默认折叠、点击展开。 */
  function renderBlocks(host, rows) {
    const mainRows = rows.filter((r) => !isSpecRow(r));
    // spec 关闭时引擎兜底表仍会带全 0 的 MTP 行,这里剔除,走空态提示
    const specRows = rows.filter((r) => isSpecRow(r))
      .filter((r) => (Number(r.full_bytes) || 0) !== 0 || (Number(r.per_bytes) || 0) !== 0);
    const block = (title, rs, empty) => {
      const full = sumRows(rs, "full_bytes");
      const per = sumRows(rs, "per_bytes");
      const fullKnown = rs.some((r) => r.full_bytes !== null && r.full_bytes !== undefined
        && Number.isFinite(Number(r.full_bytes)));
      const body = rs.length
        ? tableHtml(rs, full, per)
        : `<p class="weight-block-empty">${esc(empty)}</p>`;
      const fullText = rs.length ? (fullKnown ? gibStr(full, 3) : "—") : gibStr(0, 3);
      return `<details class="weight-block">` +
        `<summary><span class="wb-title">${esc(title)}</span>` +
        `<span class="wb-meta">每卡 ${gibStr(per, 3)} · 全模型 ${fullText}</span></summary>` +
        `${body}</details>`;
    };
    host.innerHTML =
      block("Main weight", mainRows, "无主干权重") +
      block("Spec weight", specRows, "当前未启用 spec（spec tokens = 0）或权重中不含 draft 张量");
  }

  /** 权重读取失败时的错误提示（不再回退到结构推导——已删除）。 */
  function renderError(host, reason) {
    const msg = String(reason || "未知原因");
    host.innerHTML = `<div class="weight-block-error">` +
      `<div class="wb-error-title">无法读取权重</div>` +
      `<div class="wb-error-body">${esc(msg)}</div>` +
      `<div class="wb-error-hint">每卡权重只来自 checkpoint 实读（ModelScope safetensors header 求和）。` +
      `请检查网络、模型仓库是否存在，或稍后重试。</div>` +
      `</div>`;
  }

  // ---------- checkpoint 读取 ----------
  function isMoeFromConfig(cfg, kv) {
    const bd = dget(kv, "weight_breakdown", null) || {};
    if (Number(bd.routed_experts_params_b) > 0) return true;
    return isMoeConfig(cfg);
  }

  function checkpointOptions(kv, c) {
    const cfg = innerConfig() || {};
    const st = (KVC.app && KVC.app.state) || {};
    return {
      tp: Number(c.tp) || 1,
      ep: Number(c.ep) || Number(c.tp) || 1,
      isMoe: isMoeFromConfig(cfg, kv),
      mainLayers: Math.trunc(Number(cfg.num_hidden_layers) || 0),
      enableMtp: Number(kv.num_speculative_tokens) > 0,
      // attention 分片规则按模型族查表（checkpoint.js ATTENTION_SUBMODULE）
      numExperts: cfg.n_routed_experts || cfg.num_experts || cfg.num_local_experts || cfg.moe_num_experts,
      enableEp: c.runtime_meta?.enable_expert_parallel ?? c.enable_expert_parallel ?? (global.document?.getElementById("f-ep")?.value !== "0"),
      modelType: String(cfg.model_type || ""),
      numKeyValueHeads: cfg.num_key_value_heads, numAttentionHeads: cfg.num_attention_heads,
      isMla: Boolean(cfg.kv_lora_rank || cfg.compress_ratios),
      // DSA CP：开 = wq_b 复制，关 = ÷TP（deepseek_v41/model.py:407）
      dsaCp: st.enableDsaCp !== false,
      useSequenceParallelMoe: Boolean(st.useSequenceParallelMoe),
    };
  }

  function totalPer(rows) {
    return rows.reduce((a, r) => a + (Number(r.per_bytes) || 0), 0);
  }

  function loadCheckpoint(kv, c, host, opts, owner, repo) {
    const key = `${owner}/${repo}`;
    const st = KVC.app && KVC.app.state;
    // 同一仓库已在拉取中:仅更新最新参数，不取消已发出请求也不重置进度条
    if (inFlightKey === key && st && st.weightStatus === "loading") {
      pendingOpts = opts;
      return;
    }
    const seq = ++renderSeq;
    inFlightKey = key;
    pendingOpts = opts;
    host.innerHTML = "";
    const app = KVC.app || {};
    if (app.beginWeightLoad) app.beginWeightLoad(owner, repo);
    let lastPaint = 0;
    KVC.checkpoint.moduleRowsFor(owner, repo, opts, (p) => {
      const now = Date.now();
      if (now < lastPaint + 120 && p.done < p.total) return;
      lastPaint = now;
      if (seq === renderSeq && app.weightLoadProgress) app.weightLoadProgress(p.done, p.total);
    }).then((res) => {
      if (seq !== renderSeq || st?.currentVariant?.repo !== repo || st?.currentVariant?.owner !== owner) return;
      inFlightKey = null;
      const latest = (pendingOpts && KVC.checkpoint.rowsFromCache)
        ? (KVC.checkpoint.rowsFromCache(owner, repo, pendingOpts) || res)
        : res;
      if (!latest || !latest.rows.length) {
        if (app.endWeightLoad) app.endWeightLoad({ error: true });
        return;
      }
      renderBlocks(host, latest.rows);
      if (latest.caps && app.onWeightCaps) app.onWeightCaps(latest.caps);
      if (app.endWeightLoad) {
        app.endWeightLoad({ owner: owner, repo: repo, fullBytes: latest.totalFullBytes,
          perBytes: totalPer(latest.rows) });
      }
    }).catch((err) => {
      if (seq !== renderSeq || st?.currentVariant?.repo !== repo || st?.currentVariant?.owner !== owner) return;
      inFlightKey = null;
      const reason = (err && err.message) ? err.message : String(err);
      renderError(host, reason);
      if (app.endWeightLoad) app.endWeightLoad({ error: true, reason: reason });
    });
  }

  // ---------- 入口 ----------
  function renderWeightSplit(kv) {
    const host = document.getElementById("weight-split");
    if (!host) return;
    const c = (kv.combinations && kv.combinations[0]) || null;
    if (!c) { host.innerHTML = ""; return; }
    const st = KVC.app && KVC.app.state;
    const variant = st && st.currentVariant;
    const owner = (variant && variant.owner) || "Eco-Tech";
    const repo = variant && variant.repo;
    if (!repo || !KVC.checkpoint) {
      renderSeq += 1;
      inFlightKey = null;
      const reason = !repo
        ? `该模型在目录中没有权重仓库（model=${kv.model || c.model || "?"}），无法实读权重。`
        : "checkpoint 模块未加载。";
      renderError(host, reason);
      if (KVC.app && KVC.app.endWeightLoad) KVC.app.endWeightLoad({ error: true, reason: reason });
      return;
    }
    const opts = checkpointOptions(kv, c);
    const cached = KVC.checkpoint.rowsFromCache(owner, repo, opts);
    if (cached && cached.rows.length) {
      renderSeq += 1;
      inFlightKey = null;
      renderBlocks(host, cached.rows);
      if (cached.caps && KVC.app && KVC.app.onWeightCaps) KVC.app.onWeightCaps(cached.caps);
      if (KVC.app && KVC.app.endWeightLoad) {
        KVC.app.endWeightLoad({ owner: owner, repo: repo,
          fullBytes: cached.totalFullBytes, perBytes: totalPer(cached.rows) });
      }
      return;
    }
    loadCheckpoint(kv, c, host, opts, owner, repo);
  }

  KVC.structure = { renderWeightSplit };
})(globalThis);


/* source: frontend/kv-calculator/js/views/host_memory.js */
/* host_memory.js — 单卡显存构成(移植 Eco-Sphere/infer-memory-visualizer 的显存台账)。
 *
 * 原工具口径:权重(safetensors header 求和)+ KV 需求(tokens×并发)+ peak activation + HCCL
 *   + NPU graph memory + CANN + Device OS。
 * 本页按 vLLM worker 的实际记账口径修正:
 *   权重      → 逐模块结构推导(vLLM-Ascend 并行类),不用通用 ÷TP;
 *   KV        → vLLM 块池(num_gpu_blocks × 每 block 字节),不用 tokens×并发需求;
 *   peak activation → 引擎实测校准值(原公式漏 attention workspace / draft);
 *   非 torch  → 引擎 non-torch(已含 CANN/HCCL/torch 非托管),HCCL 各项作参考明细;
 *   NPU graph → 按 npu_graph_count÷5×0.27 GB(实测 950DT 8 卡 ≈3.89 GiB);
 *   Device OS → 引擎 OS 预留(名义 HBM − 设备可见);
 * 并在末尾给出 prefix cache = 0 的最大并发推导(原工具没有并发预估)。 */
;(function (global) {
  "use strict";
  const KVC = (global.KVC = global.KVC || {});
  const F = KVC.format;
  const { dget, numOrNull: num, innerConfig: utilInnerConfig, isMoeConfig } = KVC.util;

  let activePdTab = "prefill";
  let lastRenderedKv = null;
  let concDetailsOpen = false;

  function getActiveTab() { return activePdTab; }

  function setActiveTab(tab) {
    const next = tab === "decode" ? "decode" : "prefill";
    if (next === activePdTab) return;
    activePdTab = next;
    if (lastRenderedKv) {
      if (KVC.kpi && typeof KVC.kpi.render === "function") KVC.kpi.render(lastRenderedKv);
      render(lastRenderedKv);
    }
  }

  function bindConcurrencyTabs(cc) {
    if (!cc || cc.__pdTabBound || typeof cc.addEventListener !== "function") return;
    cc.__pdTabBound = true;
    cc.addEventListener("click", (e) => {
      const sum = e && e.target && typeof e.target.closest === "function"
        ? e.target.closest("details.conc-details > summary") : null;
      if (sum) {
        const det = sum.parentElement;
        if (det) concDetailsOpen = !Boolean(det.open);
        return;
      }
      const t = e && e.target && typeof e.target.closest === "function"
        ? e.target.closest("[data-pd-tab]") : null;
      if (!t) return;
      const tab = t.getAttribute ? t.getAttribute("data-pd-tab") : (t.dataset && t.dataset.pdTab);
      if (tab) setActiveTab(tab);
    });
  }

  function activeInnerCfg() {
    const st = KVC.app && KVC.app.state;
    if (!st) return {};
    if (KVC.catalog && KVC.catalog.activeInnerConfig) return KVC.catalog.activeInnerConfig(st.currentModel, st);
    const raw = (st.currentModel && st.currentModel.model_config)
      || (st.currentVariant && st.currentVariant.config) || null;
    return raw ? utilInnerConfig(raw) : {};
  }

  /** Max Concurrency 之后的显存组成卡片:与 KPI 同在一个 4 列栅格里,幂等替换原有 .mem-kpi 卡片。
   *  item = [label, value, color, display?]，display 可覆盖默认的 GiB 格式。 */
  function renderMetrics(items) {
    const host = document.getElementById("kpi-tiles");
    if (!host) return;
    // 幂等清理：先移除上次 renderMetrics 追加的 .mem-kpi 卡片，避免单独调用 hostMemory.render 时重复累加
    if (typeof host.querySelectorAll === "function") {
      const prev = host.querySelectorAll(".mem-kpi");
      if (prev && prev.length) {
        prev.forEach((node) => {
          if (node && typeof node.remove === "function") node.remove();
          else if (node && node.parentNode) node.parentNode.removeChild(node);
        });
      }
    }
    const cards = items.map((it) => {
      const label = String(it[0]);
      const val = Number(it[1]) || 0;
      const color = it[2];
      const display = it[3] !== undefined ? String(it[3])
        : F.fmtNum(val, 3) + " GiB";
      return `<div class="kpi mem-kpi" style="--accent:${F.escapeAttr(color)}">` +
        `<span class="kpi-label">${F.escapeHtml(label)}</span>` +
        `<div class="kpi-row"><span class="kpi-value mid">${F.escapeHtml(display)}</span></div>` +
        `</div>`;
    }).join("");
    if (typeof host.insertAdjacentHTML === "function") host.insertAdjacentHTML("beforeend", cards);
    else host.innerHTML += cards;
  }

  /** 最大并发预估(步骤表):PD 分离双 Sheet（P 节点 / D 节点），使用纯数学 LaTeX 公式（= 处自动换行）与通俗中文说明。zero=true 时置 0 占位。 */
  function renderConcurrency(kv, c, zero) {
    const cc = document.getElementById("concurrency");
    if (!cc) return;
    const ec = dget(c, "effective_concurrency", null);
    const sw0 = ec && ec.sweep && ec.sweep.length ? ec.sweep[0] : null;
    const rm = dget(c, "runtime_meta", null) || {};
    const pd = (!zero && c.pd_concurrency) ? c.pd_concurrency : null;
    const isV4 = Boolean(c.v4_layout);
    const isV41 = Boolean(c.v41_layout);
    const dpEff = Math.max(1, Math.trunc(c.dp || 1));
    const nb = zero ? 0 : (num(c.num_blocks) || 0);
    const bs = zero ? 0 : (num(c.block_size) || 0);
    const bpb = zero ? 0 : (num(c.bytes_per_block) || 0);
    const usableNb = zero ? 0 : (nb > 0 ? nb - 1 : 0);
    const inputLen = zero ? 0 : (num(kv.input_len) || 0);
    const outputLen = zero ? 0 : (num(kv.output_len) || 0);
    const mml = zero ? 0 : (num(kv.max_model_len) || num(c.max_model_len) || 0);
    const specTok = zero ? 0 : Math.max(0, Math.trunc(num(kv.num_speculative_tokens) || 0));
    const numTxt = (v) => Number(v || 0).toLocaleString("en-US");
    const availGb = zero ? 0 : (rm.planner_bytes != null ? rm.planner_bytes / 2 ** 30 : num(c.available_kv_gb) || 0);
    const L = KVC.latex || null;
    const texInline = (t) => (L ? L.render(t) : `<code>${F.escapeHtml(t)}</code>`);
    const texBlock = (t) => {
      const isCont = /^\s*[=+]/.test(String(t || ""));
      const cls = isCont ? "kvc-math-line m-cont" : "kvc-math-line";
      return L
        ? `<div class="${cls}">${L.render(t, { display: true })}</div>`
        : `<div class="${cls}"><code>${F.escapeHtml(t)}</code></div>`;
    };

    const step = (name, desc, texLines, valueHtml, opts) => {
      const o = opts || {};
      const cls = o.strong ? ' class="budget-strong"' : "";
      const mathHtml = (texLines || []).map((t) => texBlock(t)).join("");
      const body =
        (desc ? `<div class="conc-step-desc">${F.escapeHtml(desc)}</div>` : "")
        + (mathHtml ? `<div class="conc-math-group">${mathHtml}</div>` : "")
        + (o.subnoteHtml ? `<div class="conc-subnote">${o.subnoteHtml}</div>` : "");
      return `<tr${cls}><td style="text-align:left">${F.escapeHtml(name)}</td>`
        + `<td style="text-align:left">${body}</td>`
        + `<td>${valueHtml}</td></tr>`;
    };

    function sumPartsLines(lhsSym, parts, totalVal) {
      const nz = parts.filter((x) => x.val > 0);
      const list = nz.length ? nz : [parts[0]];
      const symExpr = list.map((x) => x.sym).join(" + ");
      const numExpr = list.map((x) => numTxt(x.val)).join(" + ");
      const lines = [
        `${lhsSym} = ${symExpr}`,
        `= ${numExpr} = ${numTxt(totalVal)}`,
      ];
      const legend = list.map((x) => `${x.label} (${numTxt(x.val)} 块)`).join("、");
      return { lines, legend };
    }

    function fitConcurrencyTex(roleSub, admVal, heldVal, fitRankVal, totalVal) {
      const admSym = `B_{${roleSub},\\text{adm}}`;
      const heldSym = roleSub === "P" ? `B_{P,\\text{hold}}` : `B_{D,\\text{peak}}`;
      const rankSym = `C_{${roleSub},\\text{rank}}`;
      const totSym = `C_{${roleSub}}`;
      const baseFormula = `${rankSym} = \\min\\left(1 + \\left\\lfloor \\frac{N_{\\text{avail}} - ${admSym}}{${heldSym}} \\right\\rfloor,\\, \\left\\lfloor \\frac{N_{\\text{avail}}}{${heldSym}} \\right\\rfloor\\right)`;
      if (zero || heldVal <= 0 || usableNb <= 0 || usableNb < admVal || usableNb < heldVal) {
        let subnote = "";
        if (!zero && usableNb < admVal) {
          subnote = `可用块数（${numTxt(usableNb)}）小于准入所需块数（${numTxt(admVal)}），无法准入，单卡并发为 0。`;
        } else if (!zero && (heldVal <= 0 || usableNb < heldVal)) {
          subnote = `可用块数（${numTxt(usableNb)}）不足以容纳单请求峰值（${numTxt(heldVal)}），单卡并发为 0。`;
        }
        return {
          lines: [
            baseFormula,
            `= 0`,
            `${totSym} = ${rankSym} \\times \\text{DP} = 0 \\times ${numTxt(dpEff)} = ${numTxt(totalVal)}`,
          ],
          subnote,
        };
      }
      return {
        lines: [
          baseFormula,
          `= \\min\\left(1 + \\left\\lfloor \\frac{${numTxt(usableNb)} - ${numTxt(admVal)}}{${numTxt(heldVal)}} \\right\\rfloor,\\, \\left\\lfloor \\frac{${numTxt(usableNb)}}{${numTxt(heldVal)}} \\right\\rfloor\\right) = ${numTxt(fitRankVal)}`,
          `${totSym} = ${rankSym} \\times \\text{DP} = ${numTxt(fitRankVal)} \\times ${numTxt(dpEff)} = ${numTxt(totalVal)}`,
        ],
        subnote: "",
      };
    }

    const tabBar = `<div class="pd-tabs" role="tablist" aria-label="PD 分离并发预估切换">` +
      `<button type="button" class="pd-tab${activePdTab === "prefill" ? " active" : ""}" role="tab" aria-selected="${activePdTab === "prefill" ? "true" : "false"}" data-pd-tab="prefill">P 节点最大并发预估</button>` +
      `<button type="button" class="pd-tab${activePdTab === "decode" ? " active" : ""}" role="tab" aria-selected="${activePdTab === "decode" ? "true" : "false"}" data-pd-tab="decode">D 节点最大并发预估</button>` +
      `</div>`;

    const rows = [];
    const bpbMib = bpb > 0 ? F.fmtNum(bpb / (1024 * 1024), 2) : "0";
    const poolLines = !zero && c.pp_stages ? [
      'N_{\\text{total}} = \\min_{i \\in PP} N_i = ' + numTxt(nb),
      'N_{\\text{avail}} = ' + numTxt(usableNb),
    ] : bpb > 0
      ? [
        `N_{\\text{total}} = \\left\\lfloor \\frac{M_{\\text{kv}}}{S_{\\text{blk}}} \\right\\rfloor`,
        `= \\left\\lfloor \\frac{${F.fmtNum(availGb, 2)}\\text{ GiB}}{${bpbMib}\\text{ MiB}} \\right\\rfloor = ${numTxt(nb)}`,
        `N_{\\text{avail}} = \\max(0,\\, N_{\\text{total}} - 1) = \\max(0,\\, ${numTxt(nb)} - 1) = ${numTxt(usableNb)}`,
      ]
      : [
        `N_{\\text{total}} = 0`,
        `N_{\\text{avail}} = 0`,
      ];
    rows.push(step(
      "KV Cache block数",
      "将单卡可用 KV 显存（M_kv）按单块大小（S_blk）切分得总块数（N_total），再扣除 1 个系统保留空块得可调度块数（N_avail）。",
      poolLines,
      `<b>${numTxt(nb)} 块</b><div class="conc-subval">可用 ${numTxt(usableNb)} 块</div>`
    ));

    let smValue = 0;
    let smLabel = "可容纳最长token";
    let smFormulaHtml = "";
    let smNoteHtml = "";

    if (activePdTab === "prefill") {
      const p = pd && pd.prefill ? pd.prefill : null;
      const effPrompt = zero ? 0 : (p ? p.effective_prompt_tokens : inputLen);
      const truncated = Boolean(p && p.truncated);
      const pAdm = zero ? 0 : (p ? p.admission_required_blocks : 0);
      const chk1 = zero ? 0 : (p ? p.check1_blocks : 0);
      const chk2 = zero ? 0 : (p ? p.check2_blocks : 0);
      const mChunk = zero ? 0 : (p ? (p.multi_chunk_gate_blocks ?? p.multi_chunk_peak_blocks) : 0);
      const pHeld = zero ? 0 : (p ? p.resident_held_blocks : 0);
      const rd = (p && p.resident_detail) ? p.resident_detail : { full_blocks: 0, swa_blocks: 0, state_blocks: 0, overhead_blocks: 0 };
      const pFitRank = zero ? 0 : (p ? p.blocks_fit_per_rank : 0);
      const pTotal = zero ? 0 : (p ? p.total_concurrency : 0);

      rows.push(step(
        "P 节点有效输入长度",
        truncated
          ? "有状态模型（压缩缓存或线性注意力）需将输入末尾 1 个 token 留给 D 节点续算，因此 P 节点有效输入长度（L_P）比输入长度（L_in）少 1。"
          : "P 节点只计算输入提示词（L_in），不包含输出长度。",
        [
          truncated
            ? `L_P = L_{\\text{in}} - 1 = ${numTxt(inputLen)} - 1 = ${numTxt(effPrompt)}`
            : `L_P = L_{\\text{in}} = ${numTxt(effPrompt)}`,
        ],
        `<b>${numTxt(effPrompt)} tokens</b>`
      ));

      rows.push(step(
        "P 节点准入峰值占用",
        "取全序列准入（B_full）、首块分配（B_chunk1）与分块准入检查峰值（B_peak）中的最大值作为准入峰值。",
        [
          `B_{P,\\text{adm}} = \\max(B_{\\text{full}},\\, B_{\\text{chunk1}},\\, B_{\\text{peak}})`,
          `= \\max(${numTxt(chk1)},\\, ${numTxt(chk2)},\\, ${numTxt(mChunk)}) = ${numTxt(pAdm)}`,
        ],
        `<b>${numTxt(pAdm)} 块</b>`
      ));

      const pureFullRes = !zero && bs > 0
        && rd.swa_blocks === 0 && rd.state_blocks === 0 && rd.overhead_blocks === 0
        && pHeld === Math.ceil(effPrompt / bs);
      let resLines;
      let resSubnote = "";
      if (pureFullRes) {
        resLines = [
          `B_{P,\\text{hold}} = \\left\\lceil \\frac{L_P}{b} \\right\\rceil = \\left\\lceil \\frac{${numTxt(effPrompt)}}{${numTxt(bs)}} \\right\\rceil = ${numTxt(pHeld)}`,
        ];
      } else {
        const summed = sumPartsLines("B_{P,\\text{hold}}", [
          { sym: "B_{\\text{full}}", label: "全量层", val: rd.full_blocks },
          { sym: "B_{\\text{swa}}", label: "滑窗层", val: rd.swa_blocks },
          { sym: "B_{\\text{state}}", label: "状态块", val: rd.state_blocks },
          { sym: "B_{\\text{lin}}", label: "线性状态", val: rd.overhead_blocks },
        ], pHeld);
        resLines = summed.lines;
        resSubnote = `组成明细：${summed.legend}。`;
      }
      const resDesc = rd.swa_blocks > 0
        ? `Prefill 完成后自动回收滑动窗口外的旧块（单块容量 b = ${numTxt(bs)} tokens），其余 KV 暂留显存直至 D 节点拉取结束。`
        : `Prefill 完成后输入 KV 继续常驻显存（单块容量 b = ${numTxt(bs)} tokens），等待 D 节点拉取完毕后释放。`;
      rows.push(step("Prefill 待传输常驻占用", resDesc, resLines, `<b>${numTxt(pHeld)} 块</b>`, { subnoteHtml: resSubnote }));

      const pFit = fitConcurrencyTex("P", pAdm, pHeld, pFitRank, pTotal);
      rows.push(step(
        "P 节点预估最大并发",
        "单卡并发 C_{P,rank} 需同时满足：末位请求准入时不超准入峰值，且全部在途请求常驻块总和不超过可用块数；再乘以 DP 副本数得到整机并发。",
        pFit.lines,
        `<b>${numTxt(pTotal)} 个</b>`,
        { strong: true, subnoteHtml: F.escapeHtml(pFit.subnote) }
      ));

      smLabel = "P 节点可容纳最长token";
      const smP = (p && p.single_max_detail) ? p.single_max_detail : null;
      smValue = zero ? 0 : (p && p.single_max_tokens != null ? p.single_max_tokens : 0);
      if (!zero && smP && smP.max_tokens !== undefined) {
        const mmlCond = mml > 0 ? ",\\quad L \\le L_{\\max}" : "";
        smFormulaHtml =
          `<div class="conc-step-desc">满足准入峰值与常驻占用均不超过可用块数的最大序列长度 L：</div>`
          + texBlock(`B_{P,\\text{adm}}(L) \\le N_{\\text{avail}},\\quad B_{P,\\text{hold}}(L) \\le N_{\\text{avail}}${mmlCond}`)
          + texBlock(`L_{\\max,P} = ${numTxt(smValue)}`);
        smNoteHtml = `当 L = ${numTxt(smValue)} tokens 时：准入峰值 ${numTxt(smP.adm_blocks)} 块、待传输常驻 ${numTxt(smP.held_blocks)} 块（均 ≤ 可用 ${numTxt(usableNb)} 块`
          + (mml > 0 ? `，且上限 max_model_len = ${numTxt(mml)}` : "") + "）。";
      } else {
        const poolTokens = nb * bs;
        smFormulaHtml = texBlock(
          mml > 0
            ? `L_{\\max,P} = \\min(N_{\\text{total}} \\times b,\\, L_{\\max}) = \\min(${numTxt(poolTokens)},\\, ${numTxt(mml)}) = ${numTxt(smValue)}`
            : `L_{\\max,P} = N_{\\text{total}} \\times b = ${numTxt(nb)} \\times ${numTxt(bs)} = ${numTxt(smValue)}`
        );
      }
    } else {
      const d = pd && pd.decode ? pd.decode : null;
      const steady = zero ? 0 : (d ? d.end_held_blocks : (sw0 ? num(sw0.steady_blocks) || 0 : (num(c.per_request_blocks) || 0)));
      const dAdm = zero ? 0 : (d ? d.remote_adm_blocks : 0);
      const extComp = zero ? 0 : (d ? d.ext_computed_tokens : inputLen);
      const dd = (d && d.remote_adm_detail) ? d.remote_adm_detail : { full_blocks: 0, swa_blocks: 0, state_blocks: 0, overhead_blocks: 0 };
      const dStart = zero ? 0 : (d ? d.start_held_blocks : steady);
      const dEnd = zero ? 0 : (d ? d.end_held_blocks : steady);
      const dPeak = zero ? 0 : (d ? d.peak_held_blocks : steady);
      const peakCtx = zero ? 0 : (d ? d.peak_context_len : (inputLen + outputLen));
      const sawDelta = zero ? 0 : (d ? d.sawtooth_delta : 0);
      const dFitRank = zero ? 0 : (d ? d.blocks_fit_per_rank : 0);
      const dTotal = zero ? 0 : (d ? d.total_concurrency : 0);
      const finalCtx = zero ? 0 : (d ? d.final_context_tokens : (inputLen + outputLen));

      const pureFullAdm = !zero && bs > 0
        && dd.swa_blocks === 0 && dd.state_blocks === 0 && dd.overhead_blocks === 0
        && dAdm === (extComp > 0 ? Math.ceil(extComp / bs) : 0);
      let admLines;
      let admSubnote = "";
      if (pureFullAdm) {
        const lenSym = extComp !== inputLen ? "L_{\\text{ext}}" : "L_{\\text{in}}";
        admLines = [
          `B_{D,\\text{adm}} = \\left\\lceil \\frac{${lenSym}}{b} \\right\\rceil = \\left\\lceil \\frac{${numTxt(extComp)}}{${numTxt(bs)}} \\right\\rceil = ${numTxt(dAdm)}`,
        ];
      } else {
        const summedAdm = sumPartsLines("B_{D,\\text{adm}}", [
          { sym: "B_{\\text{full}}", label: "全量层", val: dd.full_blocks },
          { sym: "B_{\\text{swa}}", label: "滑窗保留", val: dd.swa_blocks },
          { sym: "B_{\\text{state}}", label: "状态块", val: dd.state_blocks },
          { sym: "B_{\\text{lin}}", label: "线性状态", val: dd.overhead_blocks },
        ], dAdm);
        admLines = summedAdm.lines;
        admSubnote = `组成明细：${summedAdm.legend}。`;
      }
      rows.push(step(
        "接收远端 KV 时的准入占用",
        `异步拉取 P 节点传来的 ${numTxt(extComp)} tokens 历史 KV（单块容量 b = ${numTxt(bs)}），准入时不预留前瞻槽位，滑窗层直接跳过窗口外旧块。`,
        admLines,
        `<b>${numTxt(dAdm)} 块</b>`,
        { subnoteHtml: admSubnote }
      ));

      const capped = mml > 0 && finalCtx + 2 * specTok > mml;
      const slotLen = capped ? mml : finalCtx + 2 * specTok;
      const specSym = capped ? "" : specTok > 0 ? " + 2\\cdot\\text{spec}" : "";
      const slotTex = capped ? "L_{\\max}" : "L_{\\text{total}}" + specSym;
      const specVal = capped ? "" : specTok > 0 ? ` + 2 \\times ${numTxt(specTok)}` : "";
      let endDesc = `生成结束时总上下文长度 L_total = ${numTxt(finalCtx)} tokens（输入 ${numTxt(inputLen)} + 输出 ${numTxt(outputLen)}）`
        + (specTok > 0 ? `，开启推测解码时需额外预留 2 × ${numTxt(specTok)} 个前瞻槽位。` : "。");
      if (capped) endDesc += " 分配长度已截断到 max_model_len。";
      let endTexLines = [];
      let endSubnoteHtml = "";

      if (isV41) {
        const v41 = c.v41_layout || {};
        const asyncOnV41 = "async_scheduling" in v41 ? Boolean(v41.async_scheduling) : true;
        const stateTerm = zero ? 0 : (num(v41.state_blocks_per_request) || 0);
        const swaGroups = zero ? 0 : (num(v41.sliding_window_groups) || 0);
        const win = zero ? 0 : (num(v41.sliding_window) || 128);
        const needSlot = zero ? 0 : slotLen;
        const alloc = (bs > 0 && needSlot > 0) ? Math.ceil(needSlot / bs) : 0;
        const proc = zero ? 0 : Math.max(0, asyncOnV41 ? (finalCtx - 2 - specTok) : (finalCtx - 1));
        const skipped = (bs > 0 && win > 0) ? Math.floor(Math.max(0, proc - win + 1) / bs) : 0;
        endDesc += ` 全量层与环形状态（B_state）保留全部块，G_swa = ${numTxt(swaGroups)} 组滑窗层自动回收窗口（W = ${numTxt(win)} tokens）外的旧块。`;
        const stateSym = stateTerm > 0 ? " + B_{\\text{state}}" : "";
        const stateNum = stateTerm > 0 ? ` + ${numTxt(stateTerm)}` : "";
        endTexLines = [
          `B_{D,\\text{end}} = \\left\\lceil \\frac{${slotTex}}{b} \\right\\rceil${stateSym}`,
          `+ G_{\\text{swa}} \\cdot \\left(\\left\\lceil \\frac{${slotTex}}{b} \\right\\rceil - \\left\\lfloor \\frac{\\max(0,\\, L_{\\text{proc}} - W + 1)}{b} \\right\\rfloor\\right)`,
          `= ${numTxt(alloc)}${stateNum} + ${numTxt(swaGroups)} \\times (${numTxt(alloc)} - ${numTxt(skipped)}) = ${numTxt(dEnd)}`,
        ];
        const boundaryTex = asyncOnV41
          ? `L_{\\text{proc}} = L_{\\text{total}} - 2 - \\text{spec} = ${numTxt(finalCtx)} - 2 - ${numTxt(specTok)} = ${numTxt(proc)}`
          : `L_{\\text{proc}} = L_{\\text{total}} - 1 = ${numTxt(finalCtx)} - 1 = ${numTxt(proc)}`;
        endSubnoteHtml = `${asyncOnV41 ? "异步" : "同步"}调度回收边界：${texInline(boundaryTex)}`;
      } else if (isV4) {
        const asyncOnV4 = "async_scheduling" in rm ? Boolean(rm.async_scheduling) : true;
        const inFlight = asyncOnV4 ? (1 + specTok) : 0;
        endDesc += " 对 6 个分组分别按各自块大小（b_g）向上取整分配，并减去 4 个带窗口分组中已滑出窗口的旧块（S_g）。";
        endTexLines = [
          `B_{D,\\text{end}} = \\sum_{g=1}^{6} \\left(\\left\\lceil \\frac{${slotTex}}{b_g} \\right\\rceil - S_g\\right)`,
          `= ${numTxt(dEnd)}`,
        ];
        const sd = dget(c.v4_layout, "steady_dims", null) || {};
        const gb = (v) => numTxt(num(v) || 0);
        if (sd.mla_block) {
          endSubnoteHtml = `各分组块大小：主 MLA c4（${gb(sd.mla_block * 4)} tokens）、主 MLA c128（${gb(sd.mla_block * 128)} tokens）、`
            + `SWA（${gb(sd.swa_block)} tokens，2 组，窗口 ${gb(sd.window)}）、`
            + `c4 状态（${gb(sd.c4_block)} tokens，窗口 ${gb(sd.c4_window)}）、`
            + `c128 状态（${gb(sd.c128_block)} tokens，窗口 ${gb(sd.c128_window)}）；${asyncOnV4 ? "异步" : "同步"}在飞保护 ${numTxt(inFlight)} tokens。`;
        }
      } else {
        const overheadRt = zero ? 0 : (num(rm.overhead_runtime) || 0);
        const swMeta = (!zero && rm.sliding_window) ? rm.sliding_window : null;
        if (swMeta) {
          const fg = num(swMeta.full_groups) || 1;
          const sg = num(swMeta.sliding_groups) || 0;
          const swaHeld = num(swMeta.swa_held_per_group) || 0;
          const win = num(swMeta.window) || 512;
          const fullAlloc = bs > 0 ? Math.ceil(slotLen / bs) : 0;
          const ohSym = overheadRt > 0 ? " + B_{\\text{lin}}" : "";
          const ohNum = overheadRt > 0 ? ` + ${numTxt(overheadRt)}` : "";
          endDesc += ` 其中全量注意分组数 G_full = ${numTxt(fg)}，滑窗分组数 G_swa = ${numTxt(sg)}，单组滑窗当前持有 B_swa,1 = ${numTxt(swaHeld)} 块。`;
          endTexLines = [
            `B_{D,\\text{end}} = G_{\\text{full}} \\cdot \\left\\lceil \\frac{${slotTex}}{b} \\right\\rceil + G_{\\text{swa}} \\cdot B_{\\text{swa},1}${ohSym}`,
            `= ${numTxt(fg)} \\times ${numTxt(fullAlloc)} + ${numTxt(sg)} \\times ${numTxt(swaHeld)}${ohNum} = ${numTxt(dEnd)}`,
          ];
          endSubnoteHtml = `每组滑窗窗口 ${numTxt(win)} tokens，每块 ${numTxt(bs)} tokens`
            + (swMeta.kv_backing_mode === "v1_per_layer_scaled"
              ? `；已按 V1 非共享池系数 ×${swMeta.kv_budget_scale} 折算可用块数` : "");
        } else {
          const ohSym = overheadRt > 0 ? " + B_{\\text{lin}}" : "";
          const ohNum = overheadRt > 0 ? ` + ${numTxt(overheadRt)}` : "";
          if (overheadRt > 0) endDesc += ` 另含固定线性状态占用 B_lin = ${numTxt(overheadRt)} 块。`;
          endTexLines = [
            `B_{D,\\text{end}} = \\left\\lceil \\frac{${slotTex}}{b} \\right\\rceil${ohSym}`,
            `= \\left\\lceil \\frac{${capped ? numTxt(slotLen) : numTxt(inputLen) + " + " + numTxt(outputLen)}${specVal}}{${numTxt(bs)}} \\right\\rceil${ohNum} = ${numTxt(dEnd)}`,
          ];
        }
      }
      rows.push(step("单请求生成结束时的 KV 占用", endDesc, endTexLines, `<b>${numTxt(dEnd)} 块</b>`, { subnoteHtml: endSubnoteHtml }));

      rows.push(step(
        "生成全过程单请求最高占用",
        sawDelta > 0
          ? "从输入长度（L_in）增长到生成结束（L_total）期间，滑窗块释放前会出现短暂高点，按全程最高占用计算可避免触发抢占。"
          : "从输入长度（L_in）增长到生成结束（L_total）期间占用量单调上升，在生成结束时达到最高值。",
        [
          `B_{D,\\text{peak}} = \\max_{L \\in [${numTxt(inputLen)},\\, ${numTxt(finalCtx)}]} B(L) = ${numTxt(dPeak)}`,
        ],
        `<b>${numTxt(dPeak)} 块</b>`,
        {
          subnoteHtml: `峰值出现在 L = ${numTxt(peakCtx)} tokens；起始占用 ${numTxt(dStart)} 块 → 终态占用 ${numTxt(dEnd)} 块`
            + (sawDelta > 0 ? `（过程中高出终态 +${numTxt(sawDelta)} 块）` : ""),
        }
      ));

      const dFit = fitConcurrencyTex("D", dAdm, dPeak, dFitRank, dTotal);
      rows.push(step(
        "D 节点预估最大并发",
        "单卡并发 C_{D,rank} 需同时保证：新请求接收准入时有足够空闲块，且所有请求同时达到全过程最高占用时不超限；再乘以 DP 副本数得到整机并发。",
        dFit.lines,
        `<b>${numTxt(dTotal)} 个</b>`,
        { strong: true, subnoteHtml: F.escapeHtml(dFit.subnote) }
      ));

      smLabel = "D 节点可容纳最长token";
      const smD = (d && d.single_max_detail) ? d.single_max_detail : null;
      smValue = zero ? 0 : (d && d.single_max_tokens != null ? d.single_max_tokens : 0);
      if (!zero && smD && smD.max_tokens !== undefined) {
        const mmlCond = mml > 0 ? ",\\quad L \\le L_{\\max}" : "";
        smFormulaHtml =
          `<div class="conc-step-desc">固定当前输入，接收准入和连续解码全程峰值均不超过可用块数的最大总长度 L：</div>`
          + texBlock(`B_{D,\\text{adm}}(L) \\le N_{\\text{avail}},\\quad B_{D,\\text{dec}}(L) \\le N_{\\text{avail}}${mmlCond}`)
          + texBlock(`L_{\\max,D} = ${numTxt(smValue)}`);
        smNoteHtml = `当 L = ${numTxt(smValue)} tokens 时：接收准入 ${numTxt(smD.adm_blocks)} 块、解码峰值 ${numTxt(smD.held_blocks)} 块（均 ≤ 可用 ${numTxt(usableNb)} 块`
          + (mml > 0 ? `，且上限 max_model_len = ${numTxt(mml)}` : "") + "）。";
      } else {
        const poolTokens = nb * bs;
        smFormulaHtml = texBlock(
          mml > 0
            ? `L_{\\max,D} = \\min(N_{\\text{total}} \\times b,\\, L_{\\max}) = \\min(${numTxt(poolTokens)},\\, ${numTxt(mml)}) = ${numTxt(smValue)}`
            : `L_{\\max,D} = N_{\\text{total}} \\times b = ${numTxt(nb)} \\times ${numTxt(bs)} = ${numTxt(smValue)}`
        );
      }
    }

    if (!zero && smValue === 0) {
      smNoteHtml = activePdTab === "decode"
        ? "当前输入无法完成接收准入或容纳首步解码。"
        : "当前池无法容纳单个预填充请求。";
    }
    const tplTok = (!zero && KVC.app && KVC.app.state)
      ? Math.max(0, Math.trunc(Number(KVC.app.state.chatTemplateTokens) || 0))
      : 0;
    const displayInputLen = (!zero && tplTok > 0 && inputLen > tplTok) ? (inputLen - tplTok) : inputLen;

    const vizHtml = KVC.concurrencyCharts
      ? KVC.concurrencyCharts.render({
        kv, c, pd, activeTab: activePdTab, dp: dpEff,
        nb, usableNb, bs, bpb, availGb, inputLen, displayInputLen, templateTokens: tplTok, outputLen, mml, zero,
      })
      : "";

    cc.innerHTML =
      tabBar +
      vizHtml +
      `<div class="conc-note">仅按显存估算，P 与 D 容量独立，不能相加。混部容量 ${zero ? 0 : c.max_concurrency_memory ?? '无有限上限'}</div>` +
      `<details class="conc-details"${concDetailsOpen ? " open" : ""}>` +
      `<summary>详细计算公式</summary>` +
      `<table class="data budget-table conc-table"><colgroup><col style="width:22%"><col style="width:60%">` +
      `<col style="width:18%"></colgroup><thead><tr>` +
      `<th style="text-align:left">计算步骤</th><th style="text-align:left">公式与过程说明</th>` +
      `<th>结果</th></tr></thead><tbody>${rows.join("")}</tbody></table>` +
      `<div class="single-max">` +
      `<div class="sm-head">${F.escapeHtml(smLabel)}</div>` +
      `<div class="sm-value">${numTxt(smValue)}</div>` +
      `<div class="sm-formula">${smFormulaHtml}</div>` +
      (smNoteHtml ? `<div class="conc-subnote">${F.escapeHtml(smNoteHtml)}</div>` : "") +
      `</div>` +
      `</details>`;
    bindConcurrencyTabs(cc);
  }

  function render(kv) {
    lastRenderedKv = kv;
    const host = document.getElementById("host-memory");
    if (!host) return;
    const c = (kv.combinations && kv.combinations[0]) || null;
    if (!c) { host.innerHTML = ""; return; }
    const zero = Boolean(KVC.app && KVC.app.state && KVC.app.state.zeroMode);

    const mc = (!zero && c.mem_components) ? c.mem_components : null;
    const rm = dget(c, "runtime_meta", null) || {};
    const cfg = activeInnerCfg();
    const dp = mc ? mc.dp : Math.max(1, Math.trunc(c.dp || 1));
    const tp = mc ? mc.tp : Math.max(1, Math.trunc(c.tp || 1));
    const ep = mc ? mc.ep : Math.max(1, Math.trunc(c.ep || c.tp || 1));
    const deviceHbm = num(kv.npu_hbm_gb) || 0;
    const GIB = 1024 * 1024 * 1024;
    const mnbts = zero ? 0 : (mc ? mc.mnbts : (num(rm.max_num_batched_tokens) || 8192));
    const mc2Depth = mc?.mc2BufferDepth ?? 64;

    const hidden = zero ? 0 : (mc ? mc.hidden : (num(cfg.hidden_size) || 0));
    const topk = mc ? mc.topk : (num(cfg.num_experts_per_tok) || num(cfg.moe_topk)
      || num(cfg.num_experts_per_token) || num(cfg.moe_top_k) || 0);
    const nExp = mc ? mc.nExp : (num(cfg.n_routed_experts) || num(cfg.num_experts)
      || num(cfg.num_local_experts) || num(cfg.moe_num_experts) || 0);
    const isMoeModel = mc ? Boolean(mc.isMoe) : isMoeConfig(cfg);
    const enableEp = mc ? Boolean(mc.enableEp) : isMoeModel;
    const localExp = nExp ? nExp / Math.max(1, ep) : 0;
    // 物理池只计一次。单请求块占用是池内的逻辑份额。
    const stride = rm.physical_bytes_per_block || c.bytes_per_block || 0;
    const kvIndex = zero ? 0 : (rm.allocated_bytes ?? (c.num_blocks || 0) * stride) / GIB;

    const zeroMem = {
      activation: 0, activationBaseBytes: 0, activationMoeBytes: 0,
      hccl: 0, hcclDP: 0, hcclTP: 0, hcclEP: 0, hcclMC2: 0,
      aclgraph: 0, cann: 0, os: 0, graphCount: 0, cannGB: 0,
    };
    const mem = zero ? zeroMem : (mc || (KVC.memModel
      ? KVC.memModel.compute({
        hidden, topk, nExp, dp, tp, ep, mnbts, graphCount: 5, cannGB: 1,
        isMoe: isMoeModel, enableEp, deviceType: kv.device_type || "",
      })
      : zeroMem));

    const graphCount = zero ? 0 : (mem.graphCount !== undefined ? mem.graphCount : 5);
    const cannGB = zero ? 0 : (mem.cannGB !== undefined ? mem.cannGB : mem.cann);
    const aclBaseGiB = (KVC.memModel && KVC.memModel.ACLGRAPH_BASE_GIB)
      ? KVC.memModel.ACLGRAPH_BASE_GIB : (0.27 * 1e9 / GIB);
    const activation = zero ? 0 : (num(c.peak_activation_gb) !== null ? num(c.peak_activation_gb) : mem.activation);
    const hccl = mem.hccl;
    const graph = zero ? 0 : (num(c.npu_graph_gb) ?? mem.aclgraph);
    const cann = mem.cann;
    const osReserved = zero ? 0 : (num(c.os_reserved_gb) !== null ? num(c.os_reserved_gb) : mem.os);

    const weight = zero ? 0 : (num(c.weight_per_npu_gb) || 0);
    const total = weight + kvIndex + activation + hccl + graph + cann + osReserved;
    const poolBlocks = num(c.num_blocks) || 0;
    const poolBlockSize = num(c.block_size) || 0;
    const maxModelLen = num(kv.max_model_len) || num(c.max_model_len) || 0;
    const poolTokens = poolBlocks * poolBlockSize;
    const pdSingleMax = (!zero && c.pd_concurrency && c.pd_concurrency[activePdTab]
      && c.pd_concurrency[activePdTab].single_max_tokens != null)
      ? c.pd_concurrency[activePdTab].single_max_tokens : null;
    const singleMaxTokens = zero ? 0
      : (pdSingleMax !== null ? pdSingleMax
        : (num(c.single_max_tokens) !== null ? num(c.single_max_tokens)
          : (maxModelLen > 0 ? Math.min(poolTokens, maxModelLen) : poolTokens)));
    const g = (x) => F.fmtGiB(x, 3);
    const pct = deviceHbm ? ((total / deviceHbm) * 100).toFixed(1) : "—";

    {
      const hero = document.getElementById("hero-memory");
      if (hero) {
        const kvMem = zero ? 0 : (Number(c.available_kv_gb) || 0);
        hero.innerHTML =
          `<span class="hero-eyebrow">Estimated KV Cache Memory</span>` +
          `<div class="hero-total"><strong>${F.fmtNum(kvMem, 2)}</strong><span>GiB</span></div>`;
      }
    }

    const gibv = (x) => `${F.fmtNum(x, 3)} GiB`;
    const steps = [];
    {
      const pd = c.pd_concurrency;
      const st = [
        ["每 rank 分配池", F.fmtTokens(poolBlocks) + " 块 × " + F.fmtTokens(stride) + " B", gibv(kvIndex)],
      ];
      const layout = !zero && c.glm5_next_layout;
      if (layout) {
        st.push(["主页面（MLA / KDA）", layout.main_slots + " × " + F.fmtTokens(layout.main_page_bytes) + " B",
          F.fmtTokens(layout.main_slots * layout.main_page_bytes) + " B / 块"]);
        st.push(["索引与尾部页面", layout.small_slots + " × " + F.fmtTokens(layout.small_page_bytes) + " B",
          F.fmtTokens(layout.small_slots * layout.small_page_bytes) + " B / 块"]);
      }
      if (!zero && pd) {
        for (const [label, blocks] of [
          ["P 单请求驻留", pd.prefill.resident_held_blocks],
          ["D 单请求峰值", pd.decode.peak_held_blocks],
        ]) {
          st.push([label, blocks + " 块 × " + c.bytes_per_block + " B（池内逻辑份额）",
            gibv(blocks * c.bytes_per_block / GIB)]);
        }
      }
      steps.push({ label: "KV + Index Cache", value: kvIndex, color: "var(--pie-kv)", steps: st });
    }
    {
      const actBase = mem.activationBaseBytes !== undefined ? mem.activationBaseBytes : (2 * 2 * hidden * mnbts);
      const actMoe = mem.activationMoeBytes !== undefined ? mem.activationMoeBytes
        : (topk > 0 ? (enableEp ? 4 * 2 * dp * mnbts * topk / Math.max(1, ep) * hidden : 4 * 2 * mnbts * topk / Math.max(1, tp) * hidden) : 0);
      const actFfn = zero ? 0 : (mem.activationFfnBytes || 0);
      const actVision = zero ? 0 : (mem.activationVisionBytes || 0);
      const st = [["① 基础项",
        `hidden_residual_buffers(2) × activation_dtype_bytes(2 B)`
        + ` × hidden_size(${hidden}) × max_num_batched_tokens(${mnbts})`,
        gibv(actBase / GIB)]];
      if (isMoeModel) {
        st.push(["② MoE 路由项",
          enableEp
            ? `moe_activation_buffers(4) × activation_dtype_bytes(2 B) × DP(${dp})`
              + ` × max_num_batched_tokens(${mnbts}) × top_k(${topk}) ÷ EP(${ep}) × hidden_size(${hidden})`
            : `moe_activation_buffers(4) × activation_dtype_bytes(2 B)`
              + ` × max_num_batched_tokens(${mnbts}) × top_k(${topk}) ÷ TP(${tp}) × hidden_size(${hidden}) (EP=0)`,
          gibv(actMoe / GIB)]);
      } else if (actFfn > 0) {
        const interSz = (mc && mc.intermediateSize) || num(cfg.intermediate_size) || 0;
        st.push(["② Dense FFN 激活项",
          `ffn_swiglu_buffers(2) × activation_dtype_bytes(2 B)`
          + ` × (intermediate_size(${interSz}) ÷ TP(${tp})) × max_num_batched_tokens(${mnbts})`,
          gibv(actFfn / GIB)]);
      }
      if (actVision > 0) {
        const vh = (mc && mc.visionHidden) || 1152;
        const vi = (mc && mc.visionInter) || 4304;
        const vheads = (mc && mc.visionHeads) || 16;
        const vtok = (mc && mc.visionTokens) || 1024;
        const stepIdx = st.length === 1 ? "②" : "③";
        st.push([`${stepIdx} 视觉编码器激活项`,
          `vit_dummy(tokens=${vtok}, hidden=${vh}, inter=${vi}, heads=${vheads} ÷ TP(${tp}))`,
          gibv(actVision / GIB)]);
      }
      steps.push({ label: "peak activation", value: activation, color: "var(--pie-act)", steps: st });
    }
    {
      const dpGiB = zero ? 0 : (mem.hcclDP || 0);
      const tpGiB = zero ? 0 : (mem.hcclTP || 0);
      const epGiB = zero ? 0 : (mem.hcclEP || 0);
      const mc2GiB = zero ? 0 : (mem.hcclMC2 || 0);
      const st = [
        ["① DP buffer",
          dp > 1
            ? `max(⌈(DP(${dp}) + 1) × 4 B ÷ 1 MiB⌉, 50) × 1 MiB`
            : `DP(${dp}) ≤ 1 → 无 DP 通信域`, gibv(dpGiB)],
        ["② TP buffer",
          tp > 1 ? `hccl_tp_buffer(200 MiB)` : `TP(${tp}) ≤ 1 → 无 TP 通信域`, gibv(tpGiB)],
        ["③ EP buffer",
          (isMoeModel && enableEp && ep > 1)
            ? `hccl_ep_buffer(200 MiB)` : `未启用 EP(ep=${ep}) → 0`, gibv(epGiB)],
      ];
      if (isMoeModel) {
        st.push(["④ MC2 buffer",
          (enableEp && ep > 1)
            ? `mc2_buffer_count(2) × (local_experts(${localExp}) × MC2 缓冲深度(${mc2Depth}) × EP(${ep})`
              + ` × align512(align32(2 B × hidden(${hidden})) + 64)`
              + ` + top_k(${topk}) × MC2 缓冲深度(${mc2Depth}) × align512(2 B × hidden(${hidden})))`
            : `未启用 EP(ep=${ep}) → 0`,
          gibv(mc2GiB)]);
        st.push(["⑤ 合计", `① + ② + ③ + ④`, gibv(dpGiB + tpGiB + epGiB + mc2GiB)]);
      } else {
        st.push(["④ 合计", `① + ② + ③`, gibv(dpGiB + tpGiB + epGiB)]);
      }
      steps.push({ label: "HCCL buffer", value: hccl, color: "var(--pie-nontorch)", steps: st });
    }
    steps.push({ label: "NPU graph memory", value: graph, color: "var(--pie-os)",
      steps: [["① 图捕获",
        `npu_graph_base_gib(${F.fmtNum(aclBaseGiB, 3)} GiB) ÷ npu_graph_base_graphs(5 张)`
        + ` × npu_graph_count(${graphCount})`,
        gibv(graph)]] });
    steps.push({ label: "CANN + PTA + 算子", value: cann, color: "var(--seq-2)",
      steps: [["① 常量项", `CANN context + PTA + 算子（预估 ${F.fmtNum(cannGB, 2)} GiB）`, gibv(cann)]] });
    steps.push({ label: "Device OS", value: osReserved, color: "var(--pie-device-os, var(--seq-3))",
      steps: [["① 常量项", `Device OS 预留`, gibv(osReserved)]] });

    renderMetrics([["权重占用", weight, "var(--pie-weight)"]]
      .concat(steps.map((d) => [d.label, d.value, d.color]))
      .concat([["可容纳最长token", singleMaxTokens, "var(--seq-3)",
        F.fmtTokens(singleMaxTokens)]]));
    const segs = [
      ["权重", weight, "var(--pie-weight)"],
      ["KV + Index", kvIndex, "var(--pie-kv)"],
      ["peak activation", activation, "var(--pie-act)"],
      ["HCCL", hccl, "var(--pie-nontorch)"],
      ["NPU graph", graph, "var(--pie-os)"],
      ["CANN", cann, "var(--seq-2)"],
      ["Device OS", osReserved, "var(--pie-device-os, var(--seq-3))"],
    ].filter((s) => s[1] > 0 && total > 0);
    const stackHtml = `<div class="mem-stack" aria-label="显存构成比例">` +
      segs.map((s) => `<div style="width:${(s[1] / total * 100).toFixed(2)}%;background:${s[2]}" title="${F.escapeAttr(s[0])}: ${F.escapeAttr(g(s[1]))}"></div>`).join("") +
      `</div><div class="mem-legend">` +
      segs.map((s) => `<span><i style="background:${s[2]}"></i>${F.escapeHtml(s[0])} ${F.escapeHtml(g(s[1]))}</span>`).join("") +
      `</div>`;
    const boxHtml = `<div class="mem-details">` + steps.map((d) => {
      const stepRows = d.steps.map((st) =>
        `<div class="md-step"><span class="md-step-k">${F.escapeHtml(st[0])}</span>` +
        `<code>${F.escapeHtml(st[1])}</code>` +
        `<span class="md-step-v">${F.escapeHtml(st[2])}</span></div>`).join("");
      return `<div class="mem-detail">` +
        `<div class="md-head"><span class="md-label"><i style="background:${d.color}"></i>${F.escapeHtml(d.label)}</span>` +
        `<span class="md-value">${F.fmtNum(d.value, 3)} GiB</span></div>` +
        stepRows +
        `</div>`;
    }).join("") + `</div>`;
    const mt = document.getElementById("mem-total");
    if (mt) mt.textContent = `${F.fmtNum(total, 3)} GiB · ${pct}%`;
    const wt = document.getElementById("weight-split-total");
    if (wt) wt.textContent = `${F.fmtNum(weight, 3)} GiB`;
    renderConcurrency(kv, c, zero);
    const stackHost = document.getElementById("mem-stack");
    if (stackHost) stackHost.innerHTML = stackHtml;
    host.innerHTML = boxHtml;
  }

  KVC.hostMemory = { render, getActiveTab, setActiveTab };
})(globalThis);


/* source: frontend/kv-calculator/js/app.js */
/* app.js — UI 编排:模型家族→模型级联选择、表单构建/绑定、重算、错误条、chips、主题、壳 postMessage。 */
;(function (global) {
  "use strict";
  const KVC = (global.KVC = global.KVC || {});
  const F = KVC.format;
  const { dget } = KVC.util;
  const D = KVC.device;
  const C = KVC.catalog;
  const QUANT_OPTIONS = C ? C.QUANT_OPTIONS : ["bf16", "w8a8", "w4a8", "fp8", "fp4"];

  const state = {
    currentModel: null,   // KVC.MODELS.families[].models[] 条目
    result: null,
    error: null,
    profiling: null,      // Profiling 并行摘要(不含日志锚点)
    prefillSource: null,  // 最近一次预填来源: "servicelog" | "profiling" | null(仅提示用)
    currentVariant: null, // 权重仓库({ owner, repo, kind, quant, weightBytes, config })
    variantOptions: [],   // 当前模型的权重仓库候选(原始 + Eco-Tech 量化)
    quantInfo: null,      // 由仓库推导的 { quant, expertDtype }
    weightCaps: null,     // 仅对当前仓库有效，以张量清单为准
    repoConfig: null,     // ModelScope 仓库的 config.json(目录模型用它替代拍平 config)
    deviceBeforeA5: null, // 选 FP8/FP4 仓库时临时切 950DT,换回时恢复
    epAuto: true,         // EP 未被手动修改时,跟随「总卡数」= DP×TP
    dpAuto: true,         // DP 未被手动修改时,切设备后按「参考卡数×die ÷ TP」重算
    specCaps: { mtp: false, dspark: false }, // 当前权重里有没有 MTP / DSpark 张量
    promptTokens: null,   // 实际送进引擎的 prompt 长度(= 输入长度 + 模板增量)
    kvMemOverride: null,  // 手动指定的 KV Cache Memory(GiB/卡);null=按预算链
    enableDsaCp: true,    // DSA CP 当前值(权重分片视图读；wq_b 复制/÷TP 取决于它)
    // 权重读取状态机：loading（读中，不计算）/ ready（已就绪，可计算）/ failed（读失败）
    // null = 尚未发起（首次执行前）。recompute 只在 ready 时才真正跑引擎。
    weightStatus: null,
    weightError: null,
  };

  // ---------- 表单字段定义 ----------
  const BASIC_FIELDS = [
    { key: "kv_cache_dtype", label: "KV 缓存精度", type: "select",
      options: [
        { value: "auto", label: "auto" },
        { value: "fp8", label: "fp8" },
        { value: "int8", label: "int8" },
        { value: "bf16", label: "bf16" },
      ],
      title: "V4.1 的 packed 布局取决于设备能力。V4 在 A5 上显式选择 bf16 时使用 BF16 页表。" },
    { key: "indexer_kv_dtype", label: "DSA 索引精度", type: "select",
      options: ["auto", "int8", "fp8", "mxfp4"] },
    { key: "device_type", label: "芯片选择", type: "select", options: ["A2", "A3", "950PR", "950DT"] },
    { key: "npu_hbm_gb", label: "芯片显存 (GiB)", type: "number", min: 1, step: 0.01,
      title: "默认填写标称容量。填写运行时可见总显存时，请勾选下方选项以免重复扣除系统预留。" },
    { key: "hbm_is_visible", label: "已扣除系统预留", type: "check" },
    { key: "input_len", label: "输入长度 (tokens)", type: "number", min: 1, step: 1 },
    { key: "output_len", label: "输出长度 (tokens)", type: "number", min: 0, step: 1 },
    { key: "kv_cache_memory_gb", label: "KV Cache Memory(GiB)", type: "number", min: 0, step: 0.1,
      },
    { key: "aclgraph_count", label: "NPU graph 个数", type: "number", min: 0, step: 1 },
    { key: "cann_gb", label: "CANN + PTA + 算子 (GiB)", type: "number", min: 0, step: 0.1,
      title: "CANN + PTA + 算子预估(GiB)" },
    { key: "chat_mode", label: "请求方式", type: "select", options: [
      { value: "chat", label: "chat" },
      { value: "none", label: "非 chat" },
    ] },
    { key: "thinking_mode", label: "thinking（chat 时生效）", type: "select", options: [
      { value: "on", label: "开" },
      { value: "off", label: "关" },
    ] },
  ];
  const SERVING_FIELDS = [
    { key: "tp", label: "TP", type: "number", min: 1, step: 1 },
    { key: "ep", label: "EP", type: "number", min: 0, step: 1 },
    { key: "dp", label: "DP", type: "number", min: 1, step: 1 },
    { key: "max_model_len", label: "max_model_len", type: "number", step: 1 },
    { key: "max_num_batched_tokens", label: "max_num_batched_tokens", type: "number", step: 1 },
    { key: "gpu_memory_utilization", label: "gpu_memory_utilization", type: "number", min: 0.1, max: 0.99, step: 0.01 },
    { key: "block_size", label: "block_size", type: "number", step: 1 },
    { key: "spec_type", label: "spec 方式", type: "select", options: [
      { value: "none", label: "不开 spec" },
      { value: "mtp", label: "MTP" },
      { value: "dspark", label: "DSpark" },
    ] },
    { key: "num_speculative_tokens", label: "spec tokens", type: "number", min: 0, step: 1 },
    // DSA CP:开(默认)= wq_b 复制;关 = wq_b 走 ColumnParallel,按 TP 切分
    { key: "enable_dsa_cp", label: "DSA CP", type: "select", options: [
      { value: "on", label: "开" },
      { value: "off", label: "关" },
    ], title: "开=wq_b 复制(DSV4 默认);关=wq_b 按 TP 切分" },
  ];

  // 表单分组:模型配置 / 芯片设置 / 并行策略 / 服务参数 / 负载参数 / 运行时
  const byKey = (arr, keys) => keys.map((k) => arr.find((f) => f.key === k)).filter(Boolean);
  const MODEL_FIELDS = byKey(BASIC_FIELDS, []);
  const DEVICE_FIELDS = byKey(BASIC_FIELDS, ["device_type", "npu_hbm_gb", "hbm_is_visible"]);
  const LOAD_FIELDS = byKey(BASIC_FIELDS, ["input_len", "output_len", "chat_mode", "thinking_mode"]);
  const PARALLEL_FIELDS = byKey(SERVING_FIELDS, ["tp", "ep", "dp"]);
  // 运行时:KV Cache Memory 手动值 / NPU graph 张数 / CANN+PTA+算子预估
  const KVRT_FIELDS = byKey(BASIC_FIELDS, ["kv_cache_memory_gb", "aclgraph_count", "cann_gb"]);
  const KV_DTYPE_FIELD = byKey(BASIC_FIELDS, ["kv_cache_dtype", "indexer_kv_dtype"]);
  const RUNTIME_FIELDS = byKey(SERVING_FIELDS, ["max_model_len",
    "max_num_batched_tokens", "gpu_memory_utilization"])
    .concat(byKey(SERVING_FIELDS, ["block_size", "spec_type", "num_speculative_tokens"]))
    .concat(KV_DTYPE_FIELD)
    .concat(byKey(SERVING_FIELDS, ["enable_dsa_cp"]));

  // ---------- DOM helpers ----------
  function el(id) { return document.getElementById(id); }
  function fieldHtml(f) {
    // 输入框下的提示(optional / derived)已按需求去掉,只保留 label + 控件
    if (f.type === "check") {
      // 勾选行:框与文字内联、垂直居中;不设顶部 label,整行可点
      return `<div class="field check-field" id="fw-${f.key}">` +
        `<label class="check-row" for="f-${f.key}"><input type="checkbox" id="f-${f.key}">` +
        `<span>${F.escapeHtml(f.label)}</span></label></div>`;
    }
    let input;
    if (f.type === "select") {
      input = `<select id="f-${f.key}">` + f.options.map((o) => {
        const v = typeof o === "object" ? o.value : o;
        const l = typeof o === "object" ? o.label : o;
        return `<option value="${F.escapeAttr(v)}">${F.escapeHtml(l)}</option>`;
      }).join("") + `</select>`;
    } else if (f.type === "tri") {
      input = `<select id="f-${f.key}">` + f.triLabels.map((l, i) => `<option value="${i}">${F.escapeHtml(l)}</option>`).join("") + `</select>`;
    } else {
      input = `<input type="${f.type === "number" ? "number" : "text"}" id="f-${f.key}"` +
        (f.placeholder ? ` placeholder="${F.escapeAttr(f.placeholder)}"` : "") +
        (f.title ? ` title="${F.escapeAttr(f.title)}"` : "") +
        (f.min !== undefined ? ` min="${f.min}"` : "") +
        (f.max !== undefined ? ` max="${f.max}"` : "") +
        (f.step !== undefined ? ` step="${f.step}"` : "") + `>`;
    }
    return `<div class="field" id="fw-${f.key}"><label for="f-${f.key}">${F.escapeHtml(f.label)}</label>${input}</div>`;
  }

  function buildForm() {
    el("form-model").innerHTML = MODEL_FIELDS.map(fieldHtml).join("");
    el("form-device").innerHTML = DEVICE_FIELDS.map(fieldHtml).join("");
    el("form-load").innerHTML = LOAD_FIELDS.map(fieldHtml).join("");
    el("form-kvrt").innerHTML = KVRT_FIELDS.map(fieldHtml).join("");
    el("form-parallel").innerHTML = PARALLEL_FIELDS.map(fieldHtml).join("");
    el("form-runtime").innerHTML = RUNTIME_FIELDS.map(fieldHtml).join("");
    const handler = () => scheduleRecompute();
    el("f-max_model_len").addEventListener("input", () => { state.manualLength = true; });
    el("f-npu_hbm_gb").addEventListener("input", () => { state.manualHbm = true; });
    // 芯片选择变化时,芯片显存跟随该芯片的标称值(可再手改)
    el("f-kv_cache_dtype").addEventListener("change", () => { state.manualKvDtype = true; });
    const devNode = el("f-device_type");
    if (devNode) devNode.addEventListener("change", syncChipHbm);
    const epNode = el("f-ep");
    if (epNode) {
      const markManual = () => { state.epAuto = false; };
      epNode.addEventListener("input", markManual);
      epNode.addEventListener("change", markManual);
    }
    // 手动填过 DP → 不再随设备/模型自动重算(与 EP 同构:只提示不自纠)
    const dpNode = el("f-dp");
    if (dpNode) {
      const markManual = () => { state.dpAuto = false; };
      dpNode.addEventListener("input", markManual);
      dpNode.addEventListener("change", markManual);
    }
    const specTypeNode = el("f-spec_type");
    if (specTypeNode) specTypeNode.addEventListener("change", ensureSpecTokens);
    for (const f of [...BASIC_FIELDS, ...SERVING_FIELDS]) {
      const node = el("f-" + f.key);
      node.addEventListener("change", handler);
      if (f.type === "text" || f.type === "number") node.addEventListener("input", handler);
    }
    // 并行字段(TP/DP/EP)在手动填写时保持独立;未手填前按自动派生规则随模型/设备刷新
  }

  // ---------- 模型家族 → 模型 级联 ----------
  let FAMILIES = [];
  function buildModelSelects() {
    FAMILIES = C.visibleFamilies();
    const fams = FAMILIES;
    el("family-select").innerHTML = fams.map((f) =>
      `<option value="${F.escapeAttr(f.name)}">${F.escapeHtml(f.name)}</option>`).join("");
    el("family-select").addEventListener("change", onFamilyChange);
    el("model-select").addEventListener("change", onModelChange);
    el("weight-select").addEventListener("change", onVariantChange);
    if (fams.length) {
      // 默认优先 DeepSeek-V4-Flash-0731(目录顺序里在 DeepSeek 末尾),否则第一个模型
      const prefer = ["DeepSeek-V4-Flash-0731", "DeepSeek-V4-Flash", "DeepSeek-V4-Pro"];
      let pickFam = fams[0], pickModel = null;
      for (const want of prefer) {
        for (const f of fams) {
          const m = f.models.find((x) => x.name === want);
          if (m) { pickFam = f; pickModel = m; break; }
        }
        if (pickModel) break;
      }
      el("family-select").value = pickFam.name;
      fillModelOptions(pickFam);
      if (pickModel) {
        el("model-select").value = pickModel.name;
        onModelChange();
      }
    }
  }

  function variantKey(v) { return C.variantKey(v); }

  /** 若所选量化仅 950PR/950DT 支持则自动切 950DT;换回非 FP 仓库时恢复原设备。 */
  function syncDeviceForQuant(quant, allowSwitch) {
    if (!allowSwitch || !quant) return false;
    const needA5 = quant === "fp8" || quant === "fp4";
    const devEl = el("f-device_type");
    if (!devEl) return false;
    const isA5 = D.normalizeDeviceFamily(devEl.value) === "A5";
    let deviceChanged = false;
    if (needA5 && !isA5) {
      state.deviceBeforeA5 = devEl.value;
      devEl.value = "950DT";
      deviceChanged = true;
    } else if (!needA5 && isA5 && state.deviceBeforeA5) {
      devEl.value = state.deviceBeforeA5;
      state.deviceBeforeA5 = null;
      deviceChanged = true;
    }
    if (deviceChanged) syncChipHbm();
    return deviceChanged;
  }

  /** 仓库变化 → 解析 quantization / expert_dtype(config.json 优先,失败用仓库名)。 */
  function applyVariantInfo(v, autoDevice) {
    if (!v) { state.quantInfo = null; state.repoConfig = null; return; }
    state.repoConfig = null;
    state.quantInfo = {
      owner: v.owner, repo: v.repo,
      quant: KVC.repo ? KVC.repo.normalizeQuant(v.quant) : (v.quant || null),
      expertDtype: v.expertDtype || null,
    };
    if (!KVC.repo) return;
    const key = variantKey(v);
    KVC.repo.describe(v.owner, v.repo, v.quant).then((info) => {
      const cur = state.currentVariant;
      if (cur !== v || key !== variantKey(cur)) return;
      let changed = false;
      if (info.config && info.caps && !state.weightCaps) applySpecCaps(info.caps, false);
      if (info.config) {
        const hadNone = !state.repoConfig;
        state.repoConfig = info.config;
        syncModelLength();
        if (hadNone) changed = true;
      }
      const prev = state.quantInfo || {};
      if (prev.quant !== info.quant || (prev.expertDtype || null) !== (info.expertDtype || null)) {
        changed = true;
      }
      state.quantInfo = Object.assign({}, prev, {
        quant: info.quant, expertDtype: info.expertDtype,
      });
      if (syncDeviceForQuant(info.quant, autoDevice)) changed = true;
      if (changed) scheduleRecompute();
    }).catch(() => {});
  }

  /** 权重下拉:原始权重 + Eco-Tech 量化权重(默认取第一个量化仓库)。 */
  function fillVariantOptions(m, autoDevice) {
    const sel = el("weight-select");
    state.variantOptions = C.variantOptions(m);
    const vs = state.variantOptions;
    if (!vs.length) {
      sel.innerHTML = `<option value="">跟随模型</option>`;
      sel.disabled = true;
      state.currentVariant = null;
      applyVariantInfo(null);
      return;
    }
    sel.disabled = false;
    sel.innerHTML = vs.map((v) =>
      `<option value="${F.escapeAttr(variantKey(v))}">${F.escapeHtml(variantKey(v))}</option>`).join("");
    const pick = C.pickDefaultVariant(m, vs);
    sel.value = variantKey(pick);
    state.currentVariant = pick;
    applyVariantInfo(pick, autoDevice);
  }

  function onVariantChange() {
    const m = state.currentModel;
    if (!m) return;
    const key = el("weight-select").value;
    const v = (state.variantOptions || []).find((x) => variantKey(x) === key) || null;
    state.currentVariant = v;
    state.weightCaps = null;
    state.checkpointWeightBytes = null;   // 换仓库 → 旧的实读权重不再适用
    state.weightStatus = null;            // 回到「未发起」，由 recompute 触发读取
    state.weightError = null;
    applyVariantInfo(v, true);
    applySpecCaps(capsFromModel(m), true);
    syncModelLength();
    syncDeviceForQuant(state.quantInfo?.quant, true);
    syncKvDtype();
    scheduleRecompute();
  }

  function fillModelOptions(fam) {
    el("model-select").innerHTML = fam.models.map((m) =>
      `<option value="${F.escapeAttr(m.name)}">${F.escapeHtml(m.name)}</option>`).join("");
    if (fam.models.length) el("model-select").value = fam.models[0].name;
  }

  function currentFamily() {
    const name = el("family-select").value;
    const fams = FAMILIES.length ? FAMILIES : C.visibleFamilies();
    return fams.find((f) => f.name === name) || null;
  }

  function onFamilyChange() {
    const fam = currentFamily();
    if (fam) fillModelOptions(fam);
    onModelChange();
  }

  function onModelChange() {
    const fam = currentFamily();
    const name = el("model-select").value;
    state.currentModel = (fam && fam.models.find((m) => m.name === name)) || null;
    state.prefillMiss = null;   // 手动选择即解决未命中
    state.weightCaps = null;
    state.deviceBeforeA5 = null;
    state.checkpointWeightBytes = null;   // 换模型 → 旧的实读权重不再适用
    state.weightStatus = null;            // 回到「未发起」，由 recompute 触发读取
    state.weightError = null;
    fillVariantOptions(state.currentModel, true);
    fillFormFromModel();
    syncDeviceForQuant(state.quantInfo && state.quantInfo.quant, true);
    scheduleRecompute();
  }

  // ---------- 表单 ↔ input ----------
  // 存储的设备串(a2/a5/…)规范化为下拉显示值(A2/A3/950PR/950DT)
  /** 设备值 → 下拉框显示名。deviceHbmKey 已直接返回显示名,这里只做兜底（默认 950DT）。 */
  function deviceDisplay(v) {
    return KVC.device.deviceHbmKey(v || "950DT") || "950DT";
  }

  /** 所选芯片的标称 HBM(GiB),用于「芯片显存」默认值。 */
  function chipHbmGb(deviceDisplayValue) {
    const key = KVC.device.deviceHbmKey(deviceDisplayValue);
    const table = (KVC.common && KVC.common.DEVICE_HBM_GB) || {};
    const v = key && Object.prototype.hasOwnProperty.call(table, key) ? table[key] : null;
    return (v !== null && Number.isFinite(Number(v))) ? Number(v) : null;
  }

  /** 芯片选择变化/模型切换时,把「芯片显存」重置为该芯片的标称显存。 */
  /** 芯片选择变化时,芯片显存跟随该芯片的标称值(可再手改);
   *  A3 每卡 2 die,DP 若仍是自动值则按「参考卡数×die ÷ TP」重算,
   *  否则 world 会与卡数对不上(DP=1 + 1 卡 A3 → world=2)。 */
  function syncKvDtype() {
    const node = el("f-kv_cache_dtype");
    const flash = state.currentModel?.name === "GLM-5.3-Flash";
    const lightning = state.currentModel && KVC.common.hasLightningIndexer(modelInnerConfig(state.currentModel));
    el("fw-indexer_kv_dtype").style.display = lightning ? "" : "none";
    el("f-indexer_kv_dtype").disabled = !lightning;
    el("f-input_len").title = flash ? "请输入文字和图像 token 总数，模板开销另计" : "";
    for (const item of Array.from(node.options || [])) {
      if (item.value === "int8") item.hidden = item.disabled = !(flash || lightning);
    }
    if (!state.manualKvDtype) {
      node.value = C.defaultKvDtype(el("f-device_type").value, state.currentVariant);
    }
  }

  function syncChipHbm() {
    syncKvDtype();
    state.manualHbm = false;
    el("f-hbm_is_visible").checked = false;
    const node = el("f-npu_hbm_gb");
    if (node) {
      const v = chipHbmGb(el("f-device_type").value);
      if (v !== null) node.value = String(v);
    }
    if (state.dpAuto) syncDpFromRefCards();
  }

  /** DP = 参考卡数 × 每卡 die 数 ÷ TP(仅当 DP 未被手动修改)。 */
  function syncDpFromRefCards() {
    const m = state.currentModel;
    const d = (m && m.defaults) || {};
    const cards = Math.trunc(Number(d.num_npus) || 0);
    if (cards <= 0) return;
    const dies = KVC.device.diesPerCard(
      KVC.device.normalizeDeviceFamily(el("f-device_type").value)) || 1;
    const tpNow = Math.trunc(Number(numFromForm("tp")) || 1);
    const dp = (cards * dies) / tpNow;
    if (dp >= 1 && Number.isInteger(dp)) el("f-dp").value = String(dp);
  }

  /** 当前模型 config(含实读 repoConfig 与嵌套展开)。 */
  function modelInnerConfig(m) {
    return C ? C.activeInnerConfig(m, state) : KVC.util.innerConfig((m && m.model_config) || {});
  }

  /** 模型条目自带的 MTP / DSpark 能力(参考部署的 spec 方式也算)。 */
  function capsFromModel(m) {
    return C ? C.capsFromModel(m, state) : { mtp: false, dspark: false };
  }

  /** 合并能力并重建「spec 方式」选项:没有 MTP/DSpark 权重时只能选不开 spec。 */
  function applySpecCaps(caps, replace) {
    const cur = state.specCaps || { mtp: false, dspark: false };
    state.specCaps = replace
      ? { mtp: Boolean(caps && caps.mtp), dspark: Boolean(caps && caps.dspark) }
      : { mtp: Boolean(cur.mtp || (caps && caps.mtp)),
          dspark: Boolean(cur.dspark || (caps && caps.dspark)) };
    rebuildSpecOptions();
  }

  function rebuildSpecOptions() {
    const sel = el("f-spec_type");
    if (!sel) return;
    const prev = sel.value;
    const opts = [{ value: "none", label: "不开 spec" }];
    // 只保留 MTP(DSpark 选项已下线);有 draft 权重就能选 MTP
    if (state.specCaps.mtp || state.specCaps.dspark) opts.push({ value: "mtp", label: "MTP" });
    sel.innerHTML = opts.map((o) =>
      `<option value="${F.escapeAttr(o.value)}">${F.escapeHtml(o.label)}</option>`).join("");
    sel.value = opts.some((o) => o.value === prev) ? prev : "none";
    updateSpecAvailability();
    if (sel.value !== prev) scheduleRecompute();
  }

  /** checkpoint 表读完后回填能力(权重里真实存在 MTP/DSpark 张量)。 */
  function onWeightCaps(caps) {
    if (!caps) return;
    state.weightCaps = caps;
    applySpecCaps(caps, true);
  }

  function fillFormFromModel() {
    const m = state.currentModel;
    if (!m) return;
    const d = m.defaults || {};
    const serving = d.serving || {};
    // 量化格式 / 专家量化跟着权重仓库走(见 applyVariantInfo),不再有输入框
    state.manualKvDtype = false;
    el("f-indexer_kv_dtype").value = d.indexer_kv_dtype ?? serving.indexer_kv_dtype
      ?? (d.enable_sparse_li_c8 ? "int8" : "auto");
    el("f-device_type").value = deviceDisplay(d.device_type);
    syncChipHbm();   // 芯片显存默认跟随该芯片
    el("f-input_len").value = d.input_len !== undefined && d.input_len !== null ? d.input_len : "";
    el("f-output_len").value = d.output_len !== undefined && d.output_len !== null ? d.output_len : "";
    // chat 模板默认按 chat + thinking（DSV4 服务端 /v1/chat/completions 的默认行为）
    el("f-chat_mode").value = "chat";
    el("f-thinking_mode").value = "on";
    updateThinkingAvailability();
    for (const f of SERVING_FIELDS) {
      const node = el("f-" + f.key);
      if (f.type === "tri") { node.value = "0"; continue; }
      if (f.type === "check") {
        node.checked = Boolean(d[f.key]);
        continue;
      }
      const v = serving[f.key];
      node.value = (v !== undefined && v !== null) ? v : "";
    }
    // 两个字段不取模型参考部署值：
    //   · gpu_memory_utilization 默认固定 0.9
    //   · max_model_len 默认取 config.json 的 max_position_embeddings
    el("f-gpu_memory_utilization").value = "0.9";
    // NPU graph 张数 / CANN+PTA+算子预估:默认 5 张 / 1 GiB
    el("f-aclgraph_count").value = "5";
    el("f-cann_gb").value = "1";
    // DSA CP 默认开(vLLM DSV4 默认);模型条目可覆盖
    el("f-enable_dsa_cp").value = d.enable_dsa_cp === false ? "off" : "on";
    state.manualLength = false;
    syncModelLength();
    // spec 方式：先按模型/权重能力建选项(没有 MTP/DSpark 权重就只能「不开 spec」),
    // 官方 0731/0813 默认 DSpark；有 MTP 层且 spec tokens>0 默认 MTP；否则不开
    // （必须放在 SERVING_FIELDS 回填之后，否则 spec_type 会被清空）
    applySpecCaps(capsFromModel(m), true);
    {
      const want = (m.spec_method === "dspark" ? "mtp" : m.spec_method)
        || ((Number(serving.num_speculative_tokens) || 0) > 0 ? "mtp" : "none");
      const optList = el("f-spec_type").options;
      const has = optList ? Array.from(optList).some((o) => o.value === want) : true;
      el("f-spec_type").value = has ? want : "none";
    }
    updateSpecAvailability();
    // 并行字段:TP 取模型参考默认;DP 缺失时由参考卡数反推
    // (NPU 卡数不再输入,world = DP×TP,卡数 = world ÷ 每卡 die 数)
    state.dpAuto = true;   // 换模型 = DP 回到自动口径
    if (serving.dp === undefined || serving.dp === null) {
      syncDpFromRefCards();
    }
    // EP 默认 = 总卡数,且未手改时随 TP/DP 变化自动跟随
    state.epAuto = true;
    {
      const cards = Math.trunc(Number(d.num_npus) || 0);
      const tpNow = Math.trunc(Number(serving.tp) || 1);
      const dpRaw = Math.trunc(Number(serving.dp) || 0);
      const dpNow = dpRaw > 0 ? dpRaw
        : (cards > 0 ? Math.max(1, Math.trunc(cards * D.diesPerCard(D.normalizeDeviceFamily(el("f-device_type").value)) / tpNow)) : 1);
      const epDef = dpNow * tpNow;
      if (!el("f-ep").value) el("f-ep").value = String(Math.max(1, epDef));
    }
    // KV Cache Memory 默认留空 = 按预算链推导
    el("f-kv_cache_memory_gb").value = "";
  }

  /** config.json 的 max_position_embeddings（支持 text_config 等嵌套）；取不到返回 null。 */
  function syncModelLength() {
    if (state.manualLength) return;
    const cfg = C.activeModelConfig(state.currentModel, state);
    el("f-max_model_len").value = modelMaxPositionEmbeddings(cfg) ?? "";
  }

  function modelMaxPositionEmbeddings(cfg) {
    if (!cfg) return null;
    let inner = KVC.profile.unwrapModelConfig ? KVC.profile.unwrapModelConfig(cfg) : cfg;
    for (const nest of ["text_config", "llm_config", "language_config"]) {
      if (inner && typeof inner[nest] === "object" && inner[nest] !== null) { inner = inner[nest]; break; }
    }
    const v = Number(inner && inner.max_position_embeddings);
    return Number.isFinite(v) && v > 0 ? Math.trunc(v) : null;
  }

  function numFromForm(key) {
    const node = el("f-" + key);
    if (!node) return null;
    const raw = node.value;
    if (raw === "" || raw === null) return null;
    const v = Number(raw);
    return Number.isFinite(v) ? v : null;
  }

  function buildEffInput() {
    const m = state.currentModel;
    const base = (m && m.defaults) || {};
    const baseServing = base.serving || {};
    const serving = Object.assign({}, baseServing);
    // 数值字段:非空覆盖,空=删键(走引擎回退链);dp 空时引擎按 world÷TP 推导
    for (const k of ["max_model_len", "max_num_batched_tokens", "gpu_memory_utilization", "block_size", "dp"]) {
      const v = numFromForm(k);
      if (v !== null) serving[k] = v;
      else delete serving[k];
    }
    // 表单不再提供 PP / max_num_seqs / async_scheduling:清掉模型默认/导入数据里可能残留的键
    delete serving.pipeline_parallel_size;
    delete serving.pp_layer_partition;
    delete serving.max_num_seqs;
    delete serving.async_scheduling;
    const tp = numFromForm("tp");
    if (tp !== null) serving.tp = tp;
    // chat 模板:请求方式(chat / 非 chat)+ thinking 开关 → 模板 token 增量。
    // 增量按模型族(data):查表(common.js CHAT_TEMPLATE_TOKENS);未校准的族返回 null,
    // 按 0 计。原始值与增量记在 state 里给图表使用。
    const rawInput = numFromForm("input_len");
    const chatMode = el("f-chat_mode").value;             // chat | none
    const thinkingOn = el("f-thinking_mode").value === "on";
    const templateMode = chatMode === "chat"
      ? (thinkingOn ? "chat-thinking" : "chat-no-thinking")
      : "none";
    const innerForChat = modelInnerConfig(state.currentModel);
    const curModelType = (innerForChat && innerForChat.model_type)
      || (state.currentModel && state.currentModel.model_config && state.currentModel.model_config.model_type)
      || "";
    const templateTokensRaw = KVC.evaluate.chatTemplateTokens(templateMode, curModelType);
    const templateTokens = templateTokensRaw === null ? 0 : templateTokensRaw;
    state.chatTemplateTokens = templateTokens;
    state.promptTokens = rawInput === null ? null : rawInput + templateTokens;
    state.kvMemOverride = numFromForm("kv_cache_memory_gb");
    const specType = el("f-spec_type").value;            // none | mtp | dspark
    const spec = numFromForm("num_speculative_tokens");
    serving.num_speculative_tokens = specType === "none"
      ? 0 : (spec !== null ? spec : 0);
    // EP 独立输入:空=TP×DP(不发 ep 键,走引擎缺省口径,专家跨 TP×DP 组并行);
    // 0=无专家并行(专家按 TP 切分,权重口径同为 routed÷TP,发 ep=TP);
    // 显式值原样(引擎校验整除 DP×TP)
    const epVal = numFromForm("ep");
    serving.enable_expert_parallel = true;
    if (epVal === 0) {
      // EP=0 = 不开专家并行:专家按 TP 切分(routed÷TP,发 ep=TP,enable_expert_parallel=false)
      serving.enable_expert_parallel = false;
      serving.ep = Math.max(1, Math.trunc(serving.tp || 1));
    } else if (epVal !== null) {
      serving.ep = epVal;
    }
    // prefix caching 固定开启(表单不再提供开关)
    const enablePrefix = true;

    // 量化格式/专家量化:外部显式覆盖 > 所选权重仓库(config.json 优先,仓库名兜底) > 模型条目默认
    const qi = state.quantInfo || null;
    const quantFromRepo = qi && QUANT_OPTIONS.includes(qi.quant) ? qi.quant : null;
    const quantization = quantFromRepo
      || (QUANT_OPTIONS.includes(m && m.quantization_default) ? m.quantization_default : "bf16");
    // 选了仓库就以仓库为准(expert_dtype 允许为空 = 跟随量化格式);
    // 没有仓库(自定义 config)才用模型条目里的默认值
    const expertDtype = (state.currentVariant
        ? ((qi && qi.expertDtype) || null)
        : ((baseServing && baseServing.expert_dtype) || base.expert_dtype || null));
    // NPU 卡数 = DP×TP ÷ 每卡 die 数(卡数不再手填)
    const diesPerCard = KVC.device.diesPerCard(
      KVC.device.normalizeDeviceFamily(el("f-device_type").value)) || 1;
    const world = Math.trunc(serving.dp || 1) * Math.trunc(serving.tp || 1);
    // 激活 / 非 torch 用单一结构公式;这里也把图捕获数量和 CANN 传入 engineDefaults
    const inner = modelInnerConfig(m);
    const nExpForm = inner.n_routed_experts || inner.num_experts || inner.num_local_experts
      || inner.moe_num_experts || 0;
    const topkForm = inner.num_experts_per_tok || inner.moe_topk
      || inner.num_experts_per_token || inner.moe_top_k || 0;
    const isMoeForm = KVC.util.isMoeConfig(inner);
    const graphCountForm = numFromForm("aclgraph_count");
    const cannGbForm = numFromForm("cann_gb");
    const activeRawCfg = C ? C.activeModelConfig(m, state) : ((m && m.model_config) || null);
    const extraActDims = (KVC.memModel && KVC.memModel.extractActivationDims)
      ? KVC.memModel.extractActivationDims(activeRawCfg || inner, null) : {};
    const memC = KVC.memModel ? KVC.memModel.compute({
      hidden: inner.hidden_size,
      topk: topkForm,
      nExp: nExpForm,
      dp: serving.dp || 1, tp: serving.tp || 1,
      ep: isMoeForm ? (serving.ep || (serving.dp || 1) * (serving.tp || 1)) : 1,
      isMoe: isMoeForm,
      enableEp: isMoeForm && serving.enable_expert_parallel !== false,
      osGB: el("f-hbm_is_visible").checked ? 0 : undefined,
      deviceType: el("f-device_type").value,
      mnbts: serving.max_num_batched_tokens || 8192,
      graphCount: graphCountForm,
      cannGB: cannGbForm,
      intermediateSize: extraActDims.intermediateSize || 0,
      visionHidden: extraActDims.visionHidden || 0,
      visionInter: extraActDims.visionInter || 0,
      visionHeads: extraActDims.visionHeads || 0,
      visionTokens: extraActDims.visionTokens || 0,
    }) : null;
    state.memComponents = memC;
    const engineDefaults = Object.assign({}, (m && m.defaults && m.defaults.engine_defaults) || {});
    if (memC) {
      engineDefaults.npu_graph_gb = memC.aclgraph;
      engineDefaults.npu_graph_count = graphCountForm !== null ? graphCountForm : 5;
      engineDefaults.cann_gb = cannGbForm !== null ? cannGbForm : 1.0;
      engineDefaults.os_reserved_gb = memC.os;
    }
    return {
      model: (m && (m.compute_name || m.name)) || "",
      quantization: quantization,
      device_type: el("f-device_type").value,
      npu_hbm_override_gb: numFromForm("npu_hbm_gb"),
      manual_hbm: Boolean(state.manualHbm),
      hbm_is_visible: el("f-hbm_is_visible").checked,
      weight_repo: variantKey(state.currentVariant),
      manual_kv_dtype: Boolean(state.manualKvDtype),
      num_npus: Math.ceil(world / diesPerCard),
      input_len: state.promptTokens,
      output_len: numFromForm("output_len"),
      kv_cache_memory_gb: numFromForm("kv_cache_memory_gb"),
      kv_cache_dtype: el("f-kv_cache_dtype").value === "auto"
        ? null : el("f-kv_cache_dtype").value,
      expert_dtype: expertDtype,
      spec_method: specType === "none" ? null
        : (((m?.spec_method === "dspark" && (!state.currentVariant || inner.model_type === "deepseek_v41"))
            || (state.currentVariant && /dspark/i.test(String(state.currentVariant.repo || "")))
            || state.specCaps.dspark)
          ? "dspark" : specType),
      enable_dsa_cp: elsDsaCp(),
      defaults: Object.keys(engineDefaults).length ? engineDefaults : null,
      serving: serving,
      enable_prefix_caching: enablePrefix,
      enable_sparse_sfa_c8: D.normalizeDeviceFamily(el("f-device_type").value) !== "A5"
        && Boolean(base.enable_sparse_sfa_c8),
      indexer_kv_dtype: el("f-indexer_kv_dtype").disabled ? undefined : el("f-indexer_kv_dtype").value,
      model_config: C ? C.activeModelConfig(m, state) : ((m && m.model_config) || null),
      // 目录权重仓库的实测总量(GiB,全模型):引擎按自身分片比例缩放每卡权重
      weight_full_gb: (state.currentVariant && state.currentVariant.weightBytes)
        ? state.currentVariant.weightBytes / 1073741824 : null,
      // checkpoint 实读的每卡权重(GiB):权重清单加载完成后回填,引擎用它替代结构推导,
      // 保证「KV Cache Memory 预估」与「显存构成」的 weight_per_npu 是同一个数
      checkpoint_weight_gb_per_npu: (state.checkpointWeightBytes > 0)
        ? state.checkpointWeightBytes / 1073741824 : null,
      // peak activation / non-torch 结构估算的模型三维(显存构成用同一组入参)
      mem_model_dims: inner ? {
        hidden: Math.trunc(inner.hidden_size || 0),
        topk: Math.trunc(inner.num_experts_per_tok || inner.moe_topk
          || inner.num_experts_per_token || inner.moe_top_k || 0),
        nExp: Math.trunc(inner.n_routed_experts || inner.num_experts
          || inner.num_local_experts || inner.moe_num_experts || 0),
        intermediateSize: extraActDims.intermediateSize || 0,
        isVL: Boolean(extraActDims.isVL),
        visionHidden: extraActDims.visionHidden || 0,
        visionInter: extraActDims.visionInter || 0,
        visionHeads: extraActDims.visionHeads || 0,
        visionTokens: extraActDims.visionTokens || 0,
      } : null,
    };
  }

  // ---------- 权重清单加载状态(进度条 / ACTIVE MODEL / 隐藏结果) ----------
  function setResultsLoading(on) {
    const box = (typeof document.querySelector === "function")
      ? document.querySelector(".results") : null;
    if (box) box.classList.toggle("is-loading", Boolean(on));
  }

  function renderWeightProgress() {
    const box = el("weight-progress");
    const lbl = el("weight-progress-label");
    const bar = el("weight-progress-bar");
    if (!box) return;
    const w = state.weightLoading;
    if (!w) { box.hidden = true; return; }
    box.hidden = false;
    const track = box.querySelector(".wp-bar");
    const indeterminate = !(w.total > 0);
    if (track) track.classList.toggle("indeterminate", indeterminate);
    if (bar) {
      bar.style.width = indeterminate ? "" : Math.min(100, w.done / w.total * 100) + "%";
    }
    if (lbl) {
      lbl.textContent = w.total > 0
        ? `读取权重清单 ${w.done} / ${w.total}`
        : "读取权重清单…";
    }
  }

  function renderActiveModel() {
    const box = el("active-model");
    if (!box) return;
    const v = state.activeRepo;
    if (!v || state.weightLoading) { box.hidden = true; box.innerHTML = ""; return; }
    const label = `${v.owner}/${v.repo}`;
    box.hidden = false;
    box.innerHTML = `ACTIVE MODEL <a href="https://modelscope.cn/models/${F.escapeAttr(v.owner)}/${F.escapeAttr(v.repo)}" target="_blank" rel="noopener">${F.escapeHtml(label)}</a>`;
    renderModelMeta();
  }

  /** ACTIVE MODEL 下的模型结构信息(参考 infer-memory-visualizer)。 */
  function renderModelMeta() {
    const box = el("active-model-meta");
    if (!box) return;
    const kv = state.result;
    if (!state.activeRepo || state.weightLoading || state.zeroMode || !kv) {
      box.hidden = true; box.innerHTML = ""; return;
    }
    const cfg = modelInnerConfig(state.currentModel || {});
    const c = kv.combinations[0] || {};
    const experts = Number(cfg.n_routed_experts || cfg.num_experts || cfg.num_local_experts || cfg.moe_num_experts || 0);
    const topk = Number(cfg.num_experts_per_tok || cfg.moe_topk || cfg.num_experts_per_token || cfg.moe_top_k || 0);
    const isMoe = KVC.util.isMoeConfig(cfg);
    const epForm = Number(numFromForm("ep"));
    const epNo = epForm === 0;                       // EP=0:不开专家并行
    const ep = !isMoe ? 0 : (epNo ? 0 : Math.max(1, Math.trunc(c.ep || 1)));
    const tpMeta = Math.max(1, Math.trunc(c.tp || 1));
    const localExperts = experts ? (epNo ? experts : Math.ceil(experts / Math.max(1, ep))) : 0;
    const items = [
      ["Hidden size", cfg.hidden_size != null ? Number(cfg.hidden_size).toLocaleString("en-US") : "—"],
      ["层数", cfg.num_hidden_layers != null ? String(cfg.num_hidden_layers) : "—"],
      ["专家总数", experts ? String(experts) : "—"],
      ["MoE", isMoe ? "是" : "否"],
      ["TopK 专家", topk ? String(topk) : "—"],
      ["EP size", isMoe ? String(epNo ? 0 : ep) : "—"],
      ["本地专家数", experts ? String(localExperts) + (epNo && tpMeta > 1 ? ` (÷TP${tpMeta})` : "") : "—"],
    ];
    box.hidden = false;
    // 标题在上、数字在下
    box.innerHTML = items.map((it) =>
      `<div class="mi"><span>${F.escapeHtml(it[0])}</span><b>${F.escapeHtml(it[1])}</b></div>`).join("");
  }

  function beginWeightLoad(owner, repo) {
    state.activeRepo = owner && repo ? { owner: owner, repo: repo } : null;
    state.weightStatus = "loading";
    state.weightError = null;
    state.weightLoading = { done: 0, total: 0 };
    setResultsLoading(true);
    renderWeightProgress();
    renderActiveModel();
    // loading 期间以 0 占位刷新所有视图，避免残留上一个模型的旧数值
    renderResultViews(state.result || buildWeightLoadInput());
  }

  function weightLoadProgress(done, total) {
    if (!state.weightLoading) state.weightLoading = { done: 0, total: 0 };
    state.weightLoading.done = done;
    state.weightLoading.total = total;
    renderWeightProgress();
  }

  /** 加载结束(成功带 full/per 字节;失败 error=true):恢复结果区并同步显存构成。 */
  function endWeightLoad(res) {
    state.weightLoading = null;
    if (res && res.owner && res.repo) {
      state.activeRepo = { owner: res.owner, repo: res.repo };
    }
    let changed = false;
    const okBytes = (res && Number(res.perBytes) > 0) ? Number(res.perBytes) : 0;
    if (okBytes > 0) {
      const prev = (state.checkpointWeightBytes === null
        || state.checkpointWeightBytes === undefined) ? null : Number(state.checkpointWeightBytes);
      state.checkpointWeightBytes = okBytes;
      changed = (prev === null || Math.abs(okBytes - prev) > 1);
      state.weightStatus = "ready";
      state.weightError = null;
    } else if (res && res.error) {
      state.weightStatus = "failed";
      state.weightError = String(res.reason || "权重清单读取失败");
    }
    setResultsLoading(false);
    renderWeightProgress();
    renderActiveModel();
    if (state.weightStatus === "ready") {
      if (changed || state.result === null) recompute();
      else renderResultViews(state.result);
    } else {
      renderWeightNotReady();
    }
  }

  /** 权重未就绪（loading / failed）时的结果区渲染：不计算，只显示状态。 */
  function renderWeightNotReady() {
    const err = state.weightError;
    if (state.weightStatus === "failed") {
      el("error-bar").hidden = false;
      el("error-bar").textContent = "无法读取权重：" + (err || "未知原因");
      KVC.kpi.renderError();
      for (const v of ["kv-memory", "host-memory", "concurrency", "hero-memory", "mem-total", "mem-stack", "mem-metrics"]) {
        const node = el(v);
        if (node) node.innerHTML = "";
      }
      const host = el("weight-split");
      if (host) {
        host.innerHTML = `<div class="weight-block-error">`
          + `<div class="wb-error-title">无法读取权重</div>`
          + `<div class="wb-error-body">${F.escapeHtml(err || "未知原因")}</div>`
          + `<div class="wb-error-hint">每卡权重只来自 checkpoint 实读（ModelScope safetensors header 求和）。`
          + `请检查网络与该模型的权重仓库是否可访问。</div></div>`;
      }
    } else {
      el("error-bar").hidden = true;
      renderResultViews(state.result || buildWeightLoadInput());
    }
  }

  // ---------- 重算 ----------
  let rafPending = false;
  function scheduleRecompute() {
    if (rafPending) return;
    rafPending = true;
    requestAnimationFrame(() => { rafPending = false; recompute(); });
  }

  /** 选了 MTP / DSpark 但 spec tokens 还是 0/空时,补一个默认值,
   *  否则引擎与权重分片都不会计入 draft 权重(看起来像"没变化")。 */
  function ensureSpecTokens() {
    const mode = el("f-spec_type").value;
    const node = el("f-num_speculative_tokens");
    if (!mode || mode === "none" || !node) return;
    const v = Number(node.value);
    if (v > 0) return;
    const m = state.currentModel;
    const ref = Number(m && m.defaults && m.defaults.serving
      && m.defaults.serving.num_speculative_tokens) || 0;
    node.value = String(ref > 0 ? Math.trunc(ref) : (mode === "dspark" ? 3 : 1));
  }

  /** EP 未被手动修改时:EP = 总卡数 = DP×TP。 */
  function syncEpAuto() {
    if (!state.epAuto) return;
    const node = el("f-ep");
    if (!node) return;
    const tp = Math.trunc(Number(numFromForm("tp")) || 1);
    const dp = Math.trunc(Number(numFromForm("dp")) || 1);
    node.value = String(Math.max(1, dp * tp));
  }

  /** spec tokens 只在开启 spec（MTP / DSpark）时可填；选「不开 spec」时置灰。 */
  function updateSpecAvailability() {
    const on = el("f-spec_type").value !== "none";
    const node = el("f-num_speculative_tokens");
    if (node) {
      node.disabled = !on;
      node.title = on ? "" : "未开启 spec";
    }
    const w = el("fw-num_speculative_tokens");
    if (w) w.classList.toggle("is-disabled", !on);
  }

  /** 按模型/分支禁用不生效的控件,避免「改了没反应」的误导。
   *   - DSA CP:决定 V4 / V4.1 的 wq_b 并行类
   *       (vllm-ascend models/deepseek_v41/model.py:407 与 deepseek_v4 同款判断);
   *       GLM-DSA 与 legacy 没有 wq_b,禁用。
   *   - async scheduling / KV 缓存精度:对所有模型生效,不禁用。
   *  判定用模型的结构特征,与引擎分支选择同源。 */
  function updateControlAvailability() {
    const m = state.currentModel;
    const cfg = modelInnerConfig(m);
    const isV41 = Boolean(cfg.model_type && String(cfg.model_type).toLowerCase() === "deepseek_v41");
    const isV4 = !isV41 && Array.isArray(cfg.compress_ratios) && cfg.compress_ratios.length > 0;
    const gate = (id, enabled, why) => {
      const node = el(id);
      if (!node) return;
      node.disabled = !enabled;
      node.title = enabled ? "" : why;
      const w = el("fw-" + id.slice(2));
      if (w) w.classList.toggle("is-disabled", !enabled);
    };
    gate("f-enable_dsa_cp", isV4 || isV41,
      "DSA CP 只影响 DSV4 系列的 wq_b 并行类;该模型没有 wq_b");
  }

  /** thinking 开关只对 chat 请求方式生效:选「非 chat」时置灰(增量固定 0)。 */
  function updateThinkingAvailability() {
    const chat = el("f-chat_mode").value === "chat";
    const node = el("f-thinking_mode");
    if (node) {
      node.disabled = !chat;
      node.title = chat ? "" : "非 chat(裸 prompt)不走模板,thinking 不生效";
    }
    const w = el("fw-thinking_mode");
    if (w) w.classList.toggle("is-disabled", !chat);
  }

  /** DSA CP 当前值(表单) → state 供权重分片视图读取。
   *  开 = wq_b ReplicatedLinear(复制)，关 = ColumnParallelLinear(÷TP)，
   *  见 vllm_ascend/models/deepseek_v41/model.py:407。 */
  function elsDsaCp() {
    const node = el("f-enable_dsa_cp");
    const on = !node || node.value !== "off";
    state.enableDsaCp = on;
    return on;
  }

  function recompute() {
    syncEpAuto();
    updateSpecAvailability();
    updateThinkingAvailability();
    updateControlAvailability();
    elsDsaCp();
    if (state.weightStatus === "failed") {
      renderWeightNotReady();
      return;
    }
    const input = buildEffInput();
    const overrides = {};
    let result = null, error = null;
    try {
      result = KVC.evaluate.evaluateFromConfig(JSON.parse(JSON.stringify(input)), overrides);
    } catch (e) {
      error = String(e.message || e);
    }
    state.result = result;
    state.error = error;
    // 权重未就绪（首次进入 / 换模型 / 换仓库）：先启动或等待权重读取，算出结果等 endWeightLoad 再跑。
    if (state.weightStatus !== "ready") {
      el("error-bar").hidden = true;
      if (KVC.structure && KVC.structure.renderWeightSplit) {
        KVC.structure.renderWeightSplit(buildWeightLoadInput());
      }
      if (state.weightStatus === "loading") {
        renderResultViews(buildWeightLoadInput());
      }
      return;
    }
    if (error) {
      el("error-bar").hidden = false;
      el("error-bar").textContent = "计算失败:" + error;
      KVC.kpi.renderError();
      for (const v of ["kv-memory", "host-memory", "concurrency", "hero-memory", "mem-total", "mem-stack", "mem-metrics"]) {
        const node = el(v);
        if (node) node.innerHTML = "";
      }
    } else {
      const check = result.combinations[0].runtime_meta.feasibility;
      const messages = [...check.reasons, ...(result.combinations[0].runtime_meta.warnings || [])];
      el("error-bar").hidden = !messages.length;
      el("error-bar").textContent = messages.length ? "仅供理论试算 · " + messages.join("。") : "";
      renderResultViews(result);
      KVC.structure.renderWeightSplit(result);
    }
  }

  /** 权重读取/loading 0 占位上下文：携带完整 tp/ep/num_speculative_tokens，避免首轮漏算 MTP。 */
  function buildWeightLoadInput() {
    const m = state.currentModel;
    const tp = Math.max(1, Math.trunc(numFromForm("tp") || 1));
    const dp = Math.max(1, Math.trunc(numFromForm("dp") || 1));
    const epVal = numFromForm("ep");
    const ep = epVal === 0 ? tp : (epVal !== null && epVal > 0 ? Math.trunc(epVal) : dp * tp);
    const specType = el("f-spec_type") ? el("f-spec_type").value : "none";
    const specVal = numFromForm("num_speculative_tokens");
    const specTokens = specType === "none" ? 0 : (specVal !== null ? Math.trunc(specVal) : 0);
    return {
      model: (m && (m.compute_name || m.name)) || "",
      device_type: el("f-device_type") ? el("f-device_type").value : "950DT",
      num_speculative_tokens: specTokens,
      combinations: [{
        model: (m && (m.compute_name || m.name)) || "",
        tp: tp,
        dp: dp,
        ep: ep,
        enable_expert_parallel: epVal !== 0,
      }],
    };
  }

  /** 若当前权重仓库已缓存原始张量，按覆盖参数(tp/ep/spec/dsaCp)同步重切片计算每卡 GiB。 */
  function resliceCachedWeightGb(ov) {
    return resliceCachedWeights(ov)?.total ?? null;
  }

  function resliceCachedWeights(ov) {
    const v = state.currentVariant;
    if (!v || !KVC.checkpoint || !KVC.checkpoint.rowsFromCache) return null;
    const o = ov || {};
    const m = state.currentModel;
    const cfg = modelInnerConfig(m);
    const tp = Math.max(1, Math.trunc(o.tp || numFromForm("tp") || 1));
    const ep = Math.max(1, Math.trunc(o.ep || tp));
    const specTokens = Math.max(0, Math.trunc(o.num_speculative_tokens !== undefined
      ? o.num_speculative_tokens : (numFromForm("num_speculative_tokens") || 0)));
    const pp = o.pp || 1;
    const cached = KVC.checkpoint.rowsFromCache(v.owner, v.repo, {
      numKeyValueHeads: cfg.num_key_value_heads, numAttentionHeads: cfg.num_attention_heads,
      isMla: Boolean(cfg.kv_lora_rank || cfg.compress_ratios),
      tieWordEmbeddings: Boolean(cfg.tie_word_embeddings),
      ppPartition: pp > 1 ? KVC.pp.resolvePartition(o.partition, cfg.num_hidden_layers, pp) : null,
      tp: tp,
      ep: ep,
      isMoe: KVC.util.isMoeConfig(cfg),
      mainLayers: Math.trunc(Number(cfg.num_hidden_layers) || 0),
      enableMtp: specTokens > 0,
      numExperts: cfg.n_routed_experts || cfg.num_experts || cfg.num_local_experts || cfg.moe_num_experts,
      enableEp: o.enableEp ?? (numFromForm("ep") !== 0),
      modelType: String(cfg.model_type || ""),
      dsaCp: o.enable_dsa_cp !== undefined ? Boolean(o.enable_dsa_cp) : state.enableDsaCp !== false,
      useSequenceParallelMoe: o.use_sequence_parallel_moe !== undefined
        ? Boolean(o.use_sequence_parallel_moe) : Boolean(state.useSequenceParallelMoe),
    });
    if (!cached || !cached.rows || !cached.rows.length) return null;
    const perBytes = cached.rows.reduce((a, r) => a + (Number(r.per_bytes) || 0), 0);
    return perBytes > 0 ? { total: perBytes / 1073741824, stages: cached.stageBytes?.map(b => b / 1073741824) } : null;
  }

  /** 渲染结果区(KPI / 显存构成 / KV 估算);权重清单加载中时全部显示为 0。 */
  function renderResultViews(kv) {
    state.zeroMode = Boolean(state.weightLoading);
    if (!kv) return;
    KVC.kpi.render(kv);
    KVC.kvMemory.render(kv);
    if (KVC.hostMemory) KVC.hostMemory.render(kv);
    renderModelMeta();
  }


  // ---------- 主题 / 重置 / footer ----------
  function selectByName(name) {
    const want = String(name || "").trim();
    if (!want) return false;
    const fams = FAMILIES.length ? FAMILIES : C.visibleFamilies();
    const pick = (fam, m) => {
      el("family-select").value = fam.name;
      fillModelOptions(fam);
      el("model-select").value = m.name;
      onModelChange();
      return true;
    };
    for (let i = 0; i < fams.length; i++) {
      const fam = fams[i];
      const m = (fam.models || []).find((x) => x.name === want || x.compute_name === want);
      if (m) return pick(fam, m);
    }
    // 模糊回退:日志/Profiling 的模型名常带量化与 MTP 后缀(如
    // DeepSeek-V4-Flash-w8a8-mtp、glm5.1-w8a8-v2)。逐段去尾试匹配,最长前缀
    // 优先;精确比对(忽略大小写)之外再做去连字符/点符的宽松比对(glm5.1 ↔ GLM-5.1)。
    const norm = (s) => String(s).toLowerCase();
    const loose = (s) => norm(s).replace(/[^a-z0-9]/g, "");
    for (const fam of fams) {
      const m = fam.models.find(x => loose(x.name) === loose(want));
      if (m) return pick(fam, m);
    }
    let cur = want;
    while (cur.includes("-")) {
      cur = cur.replace(/-[^-]*$/, "");
      const nc = norm(cur), lc = loose(cur);
      for (const fam of fams) {
        const m = (fam.models || []).find((x) =>
          norm(x.name) === nc || norm(x.compute_name || "") === nc
          || loose(x.name) === lc || loose(x.compute_name || "") === lc);
        if (m) return pick(fam, m);
      }
    }
    return false;
  }

  // 当前设备 die 数(A3=2),applyData 由 dp×tp 反推卡数时用
  function diesNow() { return el("f-device_type").value === "A3" ? 2 : 1; }

  function queryBus() {
    try {
      if (window.parent && window.parent !== window && window.parent.PA && window.parent.PA.query) {
        return window.parent.PA.query;
      }
    } catch (e) { /* 跨域或独立打开 */ }
    return (window.PA && window.PA.query) || null;
  }

  function readServicelog() {
    const q = queryBus();
    if (!q || typeof q.get !== "function") return { ready: false, params: null, available: false };
    const api = q.get("servicelog");
    if (!api || typeof api.get_context !== "function") return { ready: false, params: null, available: false };
    try {
      const ctx = api.get_context() || { ready: false, params: null };
      ctx.available = true;
      return ctx;
    } catch (e) {
      return { ready: false, params: null, available: true };
    }
  }

  function hasLogPayload(data) {
    const src = data && data.source;
    if (src === "servicelog" || src === "servicelog+profiling") return true;
    return data.kv_tokens != null || data.max_conc != null || data.kv_avail_gib != null
      || data.npu_hbm_gib != null || data.weights_take_gib != null || data.non_torch_gib != null
      || (Array.isArray(data.weights_gb) && data.weights_gb.length)
      || (Array.isArray(data.mem_lines) && data.mem_lines.length)
      || data.world_size != null;
  }

  function extractProfilingState(data) {
    return {
      modelId: data.modelId || data.model || null,
      dp: data.dp, tp: data.tp, ep: data.ep,
      source: "profiling",
      // 挂载名(壳把数据组/目录名放 source/label;区分 'profiling'/'refresh' 等控制值)
      name: data.name || (data.source && data.source !== "profiling" && data.source !== "refresh"
        ? String(data.source) : null),
      layers: data.layers,
      form: data.form,
    };
  }

  function hasProfFields(msg) {
    if (!msg) return false;
    return !!(msg.modelId || msg.model || msg.dp != null || msg.tp != null
      || msg.ep != null || msg.layers != null);
  }

  /** 外部数据预填(壳 refresh 信号与查询层 apply 共用):
   *  按 Profiling 摘要 + 服务化日志参数 + 显式参数填充表单并重算。返回模型是否命中内置库。
   *  并行字段原样回填、不做派生/纠错;不自洽值交引擎校验报错。
   *  支持:modelId/model、dp+tp(卡数=dp×tp)、num_npus、ep、quantization、device_type、
   *  input_len、output_len、max_model_len、max_num_batched_tokens、
   *  gpu_memory_utilization、num_speculative_tokens、block_size;
   *  max_num_seqs、async_scheduling、prefix caching 已移除表单输入,不回填。
   *  预填来源记在 state.prefillSource(仅提示用)；Profiling 并行摘要存 state.profiling。 */
  function applyData(data) {
    if (!data || typeof data !== "object") return false;
    if (data.action === "cleared") {
      state.profiling = null;
      state.prefillSource = null;
      state.prefillMiss = null;
      fillFormFromModel();
      scheduleRecompute();
      return false;
    }
    const src = data.source || null;
    const logish = hasLogPayload(data);
    if (src === "servicelog") {
      state.profiling = null;
    } else if (src === "servicelog+profiling" || src === "profiling" || !logish) {
      state.profiling = extractProfilingState(data);
    } else {
      state.profiling = null;
    }
    state.prefillSource = logish ? "servicelog" : (src === "profiling" ? "profiling" : null);
    const modelId = data.modelId || data.model
      || (state.profiling && state.profiling.modelId);
    let modelHit = true;
    if (modelId) modelHit = selectByName(modelId);
    state.prefillMiss = (modelId && !modelHit) ? String(modelId) : null;
    // 先选仓库，再应用显式设备。两个 w8a8 变体通过 owner/repo 区分。
    if (modelHit && (data.weight_repo || (data.quantization && data.quantization !== state.quantInfo?.quant))) {
      const target = state.variantOptions.find(v => data.weight_repo
        ? variantKey(v) === data.weight_repo : v.quant === data.quantization);
      if (!target || (data.quantization && target.quant !== data.quantization)) {
        throw new Error("没有匹配 " + (data.weight_repo || data.quantization) + " 的权重仓库");
      }
      if (target !== state.currentVariant) {
        el("weight-select").value = variantKey(target);
        onVariantChange();
      }
    }
    if (data.device_type && deviceDisplay(String(data.device_type)) !== el("f-device_type").value) {
      el("f-device_type").value = deviceDisplay(String(data.device_type));
      syncChipHbm();
    }
    const tp = Number(data.tp);
    const dp = Number(data.dp);
    if (tp > 0) el("f-tp").value = String(Math.trunc(tp));
    if (dp > 0 && tp > 0) {
      // 外部 dp/tp 二元组:DP 回填,卡数由 DP×TP 推导
      el("f-dp").value = String(Math.trunc(dp));
      state.dpAuto = false;   // 外部显式给 DP → 不再随设备/参考卡数自动重算
      // 带 ep → 视为手动指定;未带 ep → 恢复自动(跟随总卡数)
      if (Number(data.ep) > 0) { el("f-ep").value = String(Math.trunc(Number(data.ep))); state.epAuto = false; }
      else { state.epAuto = true; el("f-ep").value = ""; }
    } else if (Number(data.num_npus) > 0) {
      // 只给卡数时反推 DP = 卡数×die ÷ TP(须在 device_type 更新后计算 diesNow)
      const tpNow = tp > 0 ? Math.trunc(tp) : Math.trunc(Number(el("f-tp").value) || 1);
      const dpFromCards = (Math.trunc(Number(data.num_npus)) * diesNow()) / tpNow;
      if (dpFromCards >= 1 && Number.isInteger(dpFromCards)) {
        el("f-dp").value = String(dpFromCards);
        state.dpAuto = false;
      }
    }
    if (data.hbm_is_visible != null) el("f-hbm_is_visible").checked = Boolean(data.hbm_is_visible);
    if (data.npu_hbm_override_gb != null) {
      state.manualHbm = true;
      el("f-npu_hbm_gb").value = String(data.npu_hbm_override_gb);
    }
    if (data.kv_cache_memory_gb != null) el("f-kv_cache_memory_gb").value = String(data.kv_cache_memory_gb);
    if (data.max_model_len != null) state.manualLength = true;
    if (data.indexer_kv_dtype != null) {
      const indexer = el("f-indexer_kv_dtype");
      if (indexer.disabled || !Array.from(indexer.options).some(o => o.value === data.indexer_kv_dtype)) {
        throw new Error("当前模型不支持索引精度 " + data.indexer_kv_dtype);
      }
      indexer.value = data.indexer_kv_dtype;
    }
    if (data.kv_cache_dtype != null) {
      const dtype = String(data.kv_cache_dtype);
      if (!["auto", "bf16", "fp8", "int8"].includes(dtype)
          || (dtype === "int8" && state.currentModel?.name !== "GLM-5.3-Flash" && el("f-indexer_kv_dtype").disabled)) {
        throw new Error("不支持的 KV 精度 " + dtype);
      }
      state.manualKvDtype = true;
      el("f-kv_cache_dtype").value = dtype;
    }
    if (Number(data.input_len) > 0) el("f-input_len").value = String(Math.trunc(Number(data.input_len)));
    if (data.output_len !== undefined && data.output_len !== null && Number(data.output_len) >= 0) {
      el("f-output_len").value = String(Math.trunc(Number(data.output_len)));
    }
    for (const k of ["max_model_len", "max_num_batched_tokens"]) {
      if (Number(data[k]) > 0 || (k === "max_model_len" && Number(data[k]) === -1)) el("f-" + k).value = String(data[k]);
    }
    // 服务化日志扩展参数:block_size;max_num_seqs、async_scheduling、前缀缓存已移除表单输入,不再回填
    if (Number(data.block_size) > 0) el("f-block_size").value = String(Math.trunc(Number(data.block_size)));
    if (Number(data.gpu_memory_utilization) > 0) {
      el("f-gpu_memory_utilization").value = String(Number(data.gpu_memory_utilization));
    }
    if (data.num_speculative_tokens !== undefined && data.num_speculative_tokens !== null) {
      const n = Math.trunc(Number(data.num_speculative_tokens));
      el("f-num_speculative_tokens").value = String(n);
      if (n <= 0) {
        el("f-spec_type").value = "none";
      } else if (el("f-spec_type").value === "none") {
        el("f-spec_type").value = "mtp";
      }
    }
    // EP 原样回填:携带 ep(含 0=无专家并行)即写入并关闭 epAuto,避免被 syncEpAuto 覆写
    if (data.ep !== undefined && data.ep !== null && data.ep !== ""
        && Number.isFinite(Number(data.ep)) && Number(data.ep) >= 0) {
      el("f-ep").value = String(Math.trunc(Number(data.ep)));
      state.epAuto = false;
    }
    scheduleRecompute();
    return modelHit;
  }

  /** 日志只来自 PA.query.get('servicelog')；Profiling 仍可走消息体非日志字段。 */
  function refreshPrefill(msg) {
    msg = (msg && typeof msg === "object") ? msg : {};
    if (msg.action === "cleared") return applyData({ action: "cleared" });
    const logCtx = readServicelog();
    const logReady = !!(logCtx && logCtx.ready && logCtx.params);
    let keepProf = state.profiling;
    if (msg.clearProfiling) keepProf = null;
    else if (hasProfFields(msg)) keepProf = extractProfilingState(msg);
    const data = {};
    if (keepProf) {
      if (keepProf.modelId) data.modelId = keepProf.modelId;
      if (keepProf.dp != null) data.dp = keepProf.dp;
      if (keepProf.tp != null) data.tp = keepProf.tp;
      if (keepProf.ep != null) data.ep = keepProf.ep;
      if (keepProf.layers != null) data.layers = keepProf.layers;
      if (keepProf.form) data.form = keepProf.form;
    }
    if (logReady) {
      Object.keys(logCtx.params).forEach((k) => { data[k] = logCtx.params[k]; });
      if (logCtx.name) data.name = logCtx.name;
      if (logCtx.slot) data.slot = logCtx.slot;
      data.source = keepProf ? "servicelog+profiling" : "servicelog";
    } else if (logCtx.available) {
      data.source = keepProf ? "profiling" : null;
      if (!keepProf) return applyData({ action: "cleared" });
    } else if (keepProf) {
      data.source = "profiling";
    } else {
      return applyData({ action: "cleared" });
    }
    return applyData(data);
  }

  /** 兼容旧名:壳 postMessage(pae-memory-init)转发。 */

  function initMisc() {
    // 主题无页内切换:嵌入态由壳下发(iframe 初始 ?theme= 参数 + pae-theme 消息),
    // 独立打开走 data-theme="auto" 跟随系统
    const qTheme = new URLSearchParams(location.search).get("theme");
    if (qTheme === "light" || qTheme === "dark") document.body.dataset.theme = qTheme;
    el("btn-reset").addEventListener("click", () => {
      // 有工作台挂载数据时,重置 = 回到挂载预填状态;否则回模型默认
      const prof = state.profiling;
      if (state.prefillSource || (prof && (prof.modelId || Number(prof.dp) > 0 || Number(prof.tp) > 0))) {
        refreshPrefill(prof ? Object.assign({ action: "refresh" }, prof) : { action: "refresh" });
        return;
      }
      fillFormFromModel();
      state.prefillMiss = null;
      scheduleRecompute();
    });
    window.addEventListener("message", (e) => {
      if (e.origin !== location.origin) return;
      const d = e.data;
      if (!d || typeof d !== "object") return;
      if (d.type === "pae-theme" && d.theme) {
        document.body.dataset.theme = d.theme === "dark" ? "dark" : "light";
      }
      if (d.type === "pae-memory-init") refreshPrefill(d);
    });
    try {
      if (window.parent && window.parent !== window) {
        window.parent.addEventListener("pae-query", () => refreshPrefill({ action: "refresh" }));
      }
    } catch (e) { /* 独立打开 */ }
  }

  function init() {
    C.installOfficialVariants();
    C.patchGeneratedModels();
    buildForm();
    buildModelSelects();
    initMisc();
    if (!state.currentModel) onModelChange();
  }

  KVC.app = {
    beginWeightLoad: beginWeightLoad,
    weightLoadProgress: weightLoadProgress,
    endWeightLoad: endWeightLoad,
    onWeightCaps: onWeightCaps,
    resliceCachedWeightGb, resliceCachedWeights,
    state, init, recompute, buildEffInput, selectModel: onModelChange,
    selectByName, applyData, refreshPrefill, readServicelog };
})(globalThis);



/* source: tools/pae-html-calculator/kv-offline-runtime.js */
;(function (global) {
  "use strict";

  const KVC = global.KVC;
  if (!KVC || !KVC.repo || !KVC.checkpoint) {
    throw new Error("离线 KV 运行时缺少基础模块");
  }

  const dataNode = document.getElementById("pae-offline-data");
  let variants = {};
  let configs = [];

  function decodeBase64(text) {
    const binary = atob(String(text || "").trim());
    const bytes = new Uint8Array(binary.length);
    for (let index = 0; index < binary.length; index += 1) {
      bytes[index] = binary.charCodeAt(index);
    }
    return bytes;
  }

  async function loadOfflineData() {
    const raw = dataNode ? String(dataNode.textContent || "").trim() : "{}";
    if (!raw || raw.startsWith("{")) return JSON.parse(raw || "{}");
    if (typeof DecompressionStream !== "function") {
      throw new Error("当前浏览器不支持离线数据解压");
    }
    const compressed = decodeBase64(raw);
    const stream = new Blob([compressed]).stream().pipeThrough(new DecompressionStream("gzip"));
    const text = await new Response(stream).text();
    return JSON.parse(text);
  }

  function keyOf(owner, repo) {
    return `${owner || ""}/${repo || ""}`;
  }

  function variantData(owner, repo) {
    return variants[keyOf(owner, repo)] || null;
  }

  function configFor(owner, repo) {
    const item = variantData(owner, repo);
    if (!item) return null;
    if (item.config && typeof item.config === "object") return item.config;
    if (Number.isInteger(item.configIndex) && configs[item.configIndex]) {
      return configs[item.configIndex];
    }
    return null;
  }

  function profileFor(owner, repo) {
    const item = variantData(owner, repo);
    return item && item.weightProfile ? item.weightProfile : null;
  }

  function rowsFor(owner, repo, opts) {
    const profile = profileFor(owner, repo);
    if (!profile || !Array.isArray(profile.groups) || !profile.groups.length) return null;
    const options = opts || {};
    const out = KVC.checkpoint.rowsFromTensors(profile.groups, options);
    out.caps = KVC.checkpoint.capabilitiesFromTensors(
      profile.groups,
      Math.trunc(Number(options.mainLayers) || 0),
    );
    if (out.totalFullBytes == null && profile.fullBytes != null) {
      out.totalFullBytes = profile.fullBytes;
    }
    return out;
  }

  KVC.repo.fetchConfig = function (owner, repo) {
    return Promise.resolve(configFor(owner, repo));
  };

  KVC.repo.describe = function (owner, repo, fallbackQuant) {
    const config = configFor(owner, repo);
    const fromConfig = KVC.repo.quantFromConfig(config);
    const quant = fromConfig.quant
      || KVC.repo.normalizeQuant(fallbackQuant)
      || KVC.repo.quantFromRepoName(repo);
    return Promise.resolve({
      owner: owner,
      repo: repo,
      quant: quant,
      expertDtype: fromConfig.expertDtype,
      caps: KVC.repo.capsFromConfig(config),
      config: config,
    });
  };

  KVC.checkpoint.moduleRowsFor = async function (owner, repo, opts, onProgress) {
    const item = variantData(owner, repo);
    if (item && item.unavailableReason) throw new Error(item.unavailableReason);
    const out = rowsFor(owner, repo, opts);
    if (!out) throw new Error(`离线资产缺少权重摘要: ${keyOf(owner, repo)}`);
    if (typeof onProgress === "function") onProgress({ done: 1, total: 1 });
    return out;
  };

  KVC.checkpoint.rowsFromCache = function (owner, repo, opts) {
    const item = variantData(owner, repo);
    if (item && item.unavailableReason) return null;
    return rowsFor(owner, repo, opts);
  };

  KVC.checkpoint.getCached = function (owner, repo) {
    const profile = profileFor(owner, repo);
    return profile ? { tensors: profile.groups || [], shards: [] } : null;
  };

  KVC.checkpoint.clearCache = function () {};

  function normalizeSelectValue(key, value) {
    if (key === "enable_dsa_cp") {
      if (value === false || value === "false" || value === "off") return "off";
      if (value === true || value === "true" || value === "on") return "on";
      return null;
    }
    if (key === "spec_type" && value === "dspark") return "mtp";
    return value == null ? "" : String(value);
  }

  const OVERRIDE_ORDER = [
    "device_type",
    "tp",
    "ep",
    "dp",
    "spec_type",
    "num_speculative_tokens",
    "kv_cache_dtype",
    "indexer_kv_dtype",
    "enable_dsa_cp",
    "chat_mode",
    "thinking_mode",
    "npu_hbm_gb",
    "hbm_is_visible",
    "input_len",
    "output_len",
    "max_model_len",
    "max_num_batched_tokens",
    "gpu_memory_utilization",
    "block_size",
    "kv_cache_memory_gb",
    "aclgraph_count",
    "cann_gb",
  ];

  function applyOverride(key, value) {
    const node = document.getElementById(`f-${key}`);
    if (!node) return;
    if (node.type === "checkbox") {
      node.checked = Boolean(value);
    } else {
      const normalized = normalizeSelectValue(key, value);
      if (normalized === null) return;
      if (node.tagName === "SELECT"
          && !Array.from(node.options).some((option) => option.value === normalized)) {
        return;
      }
      node.value = normalized;
    }
    node.dispatchEvent(new Event("input", { bubbles: true }));
    node.dispatchEvent(new Event("change", { bubbles: true }));
  }

  function applyOverrides(overrides) {
    const source = overrides && typeof overrides === "object" ? overrides : {};
    const seen = new Set();
    for (const key of OVERRIDE_ORDER) {
      if (!Object.prototype.hasOwnProperty.call(source, key)) continue;
      applyOverride(key, source[key]);
      seen.add(key);
    }
    for (const key of Object.keys(source)) {
      if (seen.has(key)) continue;
      applyOverride(key, source[key]);
    }
  }

  function selectInitialModel(spec) {
    const modelName = spec && spec.modelName;
    if (modelName && KVC.app && typeof KVC.app.selectByName === "function") {
      const current = document.getElementById("model-select");
      if (!current || current.value !== modelName) KVC.app.selectByName(modelName);
    }
    const variantKey = spec && spec.variantKey;
    const weightNode = document.getElementById("weight-select");
    if (variantKey && weightNode && weightNode.value !== variantKey) {
      if (Array.from(weightNode.options).some((option) => option.value === variantKey)) {
        weightNode.value = variantKey;
        weightNode.dispatchEvent(new Event("change", { bubbles: true }));
      }
    }
  }

  function bootInitialState() {
    const bootNode = document.getElementById("pae-bootstrap");
    const boot = bootNode ? JSON.parse(bootNode.textContent || "{}") : {};
    const spec = boot.spec || {};
    selectInitialModel(spec);
    applyOverrides(spec.overrides || {});
    if (KVC.app && typeof KVC.app.recompute === "function") KVC.app.recompute();
    global.PAE_OFFLINE_READY = true;
  }

  async function boot() {
    const offlineData = await loadOfflineData();
    variants = offlineData.variants || {};
    configs = Array.isArray(offlineData.configs) ? offlineData.configs : [];
    if (!KVC.app || typeof KVC.app.init !== "function") {
      throw new Error("离线页面交互模块未加载");
    }
    KVC.app.init();
    bootInitialState();
  }

  function startBoot() {
    boot().catch((error) => {
      const bar = document.getElementById("error-bar");
      if (bar) {
        bar.hidden = false;
        bar.textContent = `离线页面初始化失败：${error && error.message ? error.message : error}`;
      }
    });
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", startBoot);
  } else {
    startBoot();
  }
})(globalThis);

