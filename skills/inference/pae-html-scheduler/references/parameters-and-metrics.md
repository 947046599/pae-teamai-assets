# 调度仿真的输入、参数、指标与图表

## 输入数据格式

`--input` 支持两种本地文件：

- JSON 数据集，推荐结构：

```json
{
  "name": "可选显示名",
  "requests": [[0, 1.06, 196.1], [0.08, 1.65, 192.4]],
  "conc": [[0, 1], [1, 3]]
}
```

- aisbench Plotly HTML；生成器调用 `vendor/parser.js` 的 `parseAisbenchHtml` 解析，口径与 `tools/pae-local` 一致。

字段口径：

- `requests`：必填且非空，每项是 `[arrival, ttft, decode]`，单位均为秒。`arrival` 是相对到达时刻，`ttft` 是首 token 延迟，`decode` 是首 token 后的生成时长。
- `conc`：可选，每项是 `[time, concurrency]`；缺失时原引擎根据请求起止事件推导并发。
- `name`：可选；缺失时使用“自定义数据集 · 文件名”。

生成器会校验有限数字和非负时长，并按到达时刻排序请求。绝对输入路径不会写入 HTML。

## 覆盖参数

`--overrides` 是 JSON 对象。可以只写要改的字段，未知字段和冲突别名会报错。下表是规范名、兼容别名与原页面默认规则。

### 服务化与高级参数

| 规范名 | 兼容别名 | 原页面默认 | 作用 |
|---|---|---|---|
| `mnbt` | `max_num_batched_tokens` | 标定建议值 `suggest.mnbt` | 每步 prefill + decode 共享 token 预算 |
| `mns` | `max_num_seqs` | 观测峰值并发 `C0` | RUNNING 队列上限 |
| `mml` | `max_model_len` | `suggest.mml` | 单请求 `ISL + OSL` 上限，超出截断 |
| `kvTokens` | `kv_tokens`, `kv_cache_tokens` | `suggest.kvTokens` | KV cache token 容量 |
| `blockSize` | `block_size` | `16` | KV block 粒度 |
| `chunked` | `chunked_prefill`, `enable_chunked_prefill` | `true` | chunked prefill 开关 |
| `longTh` | `long_prefill_token_threshold` | `0` | 单请求单步 chunk 上限，0 为不限 |
| `maxPP` | `max_num_partial_prefills` | 固定 `1` | 昇腾强制值；只允许传 `1` |
| `policy` | `scheduling_policy` | `fcfs` | `fcfs` 或 `srf` 短请求优先 |
| `srfTh` | `srf_threshold` | 初始标定 `round(ISL)`；`pae-local` 基例为 `256` | SRF 短请求 ISL 阈值 |
| `longMaxWaitMs` | `long_max_wait_ms` | `0` | SRF 长请求等待上限，毫秒，0 为不限 |
| `prefixCache` | `prefix_cache`, `enable_prefix_caching` | `true` | 前缀缓存开关，仅作用于抢占恢复起点 |
| `prefixHit` | `prefix_cache_hit` | `0.8` | 抢占恢复时可复用的前缀比例，范围 0..1 |
| `pdMode` | — | `colocated` | 页面展示的 `colocated` / `disagg` 部署形态 |
| `pParallel` | `p_parallel` | `{dp:1,tp:1,pp:1,ep:1}` | P 节点并行展示字段，可只给部分键 |
| `dParallel` | `d_parallel` | 同 P 节点 | D 节点并行展示字段；混部时引擎参数仍取 P |

### 压测与到达参数

| 规范名 | 兼容别名 | 原页面默认 | 作用 |
|---|---|---|---|
| `isl` | `inputLength` | `3500` | 平均输入 token；修改后重新标定 |
| `osl` | `outputLength` | `0`（自动） | 固定输出 token；0 或 null 表示按 Decode/TPOT 推导 |
| `rate` | `requestRate` | 初始观测 `round(λ×100)/100` | `mode=rate` 时的请求到达速率 req/s |
| `clientC` | `maxConcurrency`, `max_concurrency` | 初始观测 `C0` | `mode=closed` 时客户端在途并发上限 |
| `reqNum` | `requestNum`, `totalRequests` | `0`（全部） | 截断数据集前 N 个请求；0 表示全部 |
| `mode` | `arrivalMode` | `closed` | `closed` 闭环、`open` 回放观测到达、`rate` 均匀到达 |

### 工作负载标定参数

| 规范名 | 兼容别名 | 原页面默认 | 作用 |
|---|---|---|---|
| `islCv` | `inputLengthCv` | `0.2` | ISL 变异系数，决定长短请求混合 |
| `tpot` | `tpotMs`（毫秒别名） | 空（自动） | TPOT 锚，单位秒；`tpotMs` 会除以 1000 |
| `fixedRatio` | `fixedOverheadRatio` | `0.5` | 步时固定开销占比，范围 0.05..0.95 |

## 初始化与覆盖语义

生成页面先执行与原页面一致的 `init()`：加载数据集、按默认 ISL/OSL/CV 标定、填入建议参数并运行第一次仿真。随后启动桥把覆盖值写入同一批 DOM 控件，再调用原 `VPA.applyParams` 重标定和重仿真。未显式设置的建议值不会因覆盖 `isl`/`osl` 自动重算，这与用户在页面里手动改这些输入框的行为一致。

`tpot` 在覆盖对象中使用秒，与原引擎和 `pae-local` 一致；页面输入框显示毫秒，启动桥会乘 1000。`mode` 不会因只传 `rate` 或 `clientC` 被偷偷改变，需要切换到达模式时请显式传 `mode`。

## 标定与仿真指标

原 `engine.js` 输出的核心字段：

- 完成情况：`n`、`done`、`capped`、`preempts`、`breakReason`、`simDur`。
- TTFT：`ttftMean`、`ttftP50`、`ttftP90`、`ttftP99`。
- TPOT：`tpotMean`、`tpotP50`、`tpotP90`、`tpotP99`。
- 单请求端到端：`e2eMean`、`e2eP50`、`e2eP90`、`e2eP99`。
- 吞吐：`outTok`、`throughput`（输出 token / `simDur`）。
- 运行诊断：`wallMs` 只记录本次墙钟耗时，不属于确定性对拍字段。

排队没有单独的标量字段。它通过 TTFT 分位数、请求时间线中的 WAITING 段、并发图中的“等待队列”线和 `breakReason` 体现。`breakReason=all_done` 表示全部完成；`stalled`、`max_steps`、`max_time` 表示未正常收敛。

界面指标卡展示 TTFT、TPOT、E2EL、输出吞吐、总时长、完成数、抢占和仿真耗时，并支持设为基线后的 Δ% 对比。

## 图表与面板

生成的单文件保留原页面以下内容：

1. aisbench 请求分布统计：总体、TTFT/Decode/E2EL 分位数、TPOT/OSL 来源。
2. aisbench 实测结果面板与锚定信息（导入实测文本后生效）。
3. 请求时间线 Gantt：WAITING、Prefill、Decode、抢占重算、观测首字包络，支持缩放、拖拽、双击复位和悬停。
4. 并发曲线：客户端在途、服务端运行、等待队列、观测并发、基线。
5. 每步 token 构成：prefill、decode、`mnbt` 预算。
6. KV cache 使用率与抢占标记。
7. TTFT 分布：仿真 vs 观测。
8. TPOT 分布：仿真。
9. 左侧完整参数区、警示、基线对比、模块复位和全局复位。

## 与原引擎及 pae-local 的关系

- 生成的 HTML 直接执行随资产交付的原 `engine.js`、`parser.js`、`charts.js`、`app.js`，不是近似重实现。
- `pae-local` 的 `pae_scheduler_simulate` 也调用同一 `frontend/vllm-scheduler/js/engine.js`，参数名与本 Skill 的规范名对齐。
- 唯一不参与逐项对拍的是墙钟耗时 `wallMs`；其余核心字段对同一数据集和有效参数应完全相等。
