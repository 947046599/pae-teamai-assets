# PAE KV / 显存计算能力说明

## 入口

```text
node scripts/analyze.mjs [--model <模型名|ID>] [--template <模板 ID>] [--overrides '<json>']
node scripts/list-templates.mjs [--model <关键字>] [--family <家族>] [--quant <量化>] [--device <设备>]
node scripts/validate-catalog.mjs
```

`scripts/analyze.mjs` 只依赖 Node.js 标准库，加载 `vendor/kv-engine.bundle.js` 与 `catalog/` 中打包的模板、权重摘要和变体数据，直接输出结构化 JSON；不生成 HTML，不依赖 npm、Docker、后端或外网。

## 模板目录

- `catalog/index.json`：85 个可见模型的轻量索引，包含 `id`、`name`、`family`、`model`、`quant`、`device`、`status`
- `catalog/templates/<id>.json`：单个模型的默认配置与权重仓库
- `catalog/weights/<id>.json.gz`：checkpoint 张量权重摘要，用于按 TP/EP/DSA CP/spec 重切片
- `catalog/variants.json.gz`：全部权重变体摘要

Agent 只读取 `analyze.mjs` 或 `list-templates.mjs` 的输出，不整份读取模板、权重或变体目录。

## 覆盖参数

`--overrides` 使用网站参数语义，当前支持以下键。
未知键、错误类型或非法值会直接返回 `ok=false`，不会静默回退到默认值。

| 分组 | 键 | 类型 / 语义 |
| --- | --- | --- |
| 硬件 | `device_type` | 设备类型；默认 `950DT`，A2 传 `"A2"` |
| 硬件 | `npu_hbm_gb` | 单卡 HBM 总量 GiB；手动覆盖设备默认值 |
| 硬件 | `hbm_is_visible` | 布尔或 `0/1`；`true` 时按整卡可见 HBM 口径 |
| 硬件 | `aclgraph_count` | ACL Graph 数量；默认 `5` |
| 硬件 | `cann_gb` | CANN 预留显存 GiB；默认 `1` |
| 并行 | `num_npus` | 总 NPU 卡数 |
| 并行 | `tp` | Tensor Parallel 大小 |
| 并行 | `dp` | Data Parallel 大小；未传时按 `num_npus`、`tp`、PP 推导或校验 |
| 并行 | `ep` | Expert Parallel 大小；`0` 表示关闭专家并行 |
| 并行 | `pp` | Pipeline Parallel 大小 |
| 并行 | `pipeline_parallel_size` | `pp` 的别名 |
| 并行 | `pp_layer_partition` | 每 stage 的层数分配；整数数组或逗号分隔字符串；段数须等于 PP，层数总和须等于模型主干层数 |
| 显存/KV | `gpu_memory_utilization` | 可用 HBM 比例；默认 `0.9` |
| 显存/KV | `kv_cache_memory_gb` | 手工指定 KV 预算 GiB；`null` / `""` 表示按预算链自动计算 |
| 显存/KV | `kv_cache_dtype` | KV Cache dtype；`auto` 按权重和设备规则选择 |
| 显存/KV | `indexer_kv_dtype` | Lightning Indexer 的 KV dtype；仅含 Indexer 的模型生效 |
| 显存/KV | `block_size` | KV block size |
| 显存/KV | `enable_dsa_cp` | 是否开启 DSA CP；默认开启，模型明确 `false` 时除外 |
| 负载 | `input_len` | 原始输入长度；引擎按 chat template 口径校准 |
| 负载 | `output_len` | 输出长度 |
| 负载 | `max_model_len` | 最大上下文长度；未传时取模型配置 |
| 负载 | `max_num_batched_tokens` | 单批 token 预算 |
| 负载 | `chat_mode` | `"chat"` 启用 chat template token 折算；其他值不启用 |
| 负载 | `thinking_mode` | chat 模板模式，取 `"on"` / `"off"`；默认 `"on"` |
| 投机 | `spec_type` | 投机方式，支持 `none` / `mtp` / `dspark` |
| 投机 | `num_speculative_tokens` | 投机 token 数；非负整数 |

补充口径：

- 只传 `tp` 而没传 `dp` 时，按模板的 `num_npus`（默认 8 卡）推导 `dp`；同时传 `tp` 和 `dp` 时按传入值校验。
- `pp_layer_partition` 的实际分层体现为 `result.pool.pp_stages[].layers` 与 `layer_range`，不是 `result.assumptions.pp_layer_partition`。
- `input_len` 会按站点口径折算模板 token 增量，实际值看 `assumptions.input_len_effective`；`chat_mode` / `thinking_mode` 的改变也应通过该字段确认。

## 输出字段

顶层 JSON 为 `{ ok, template, model, variant, engine, overrides, weight_source, result }`。

- `result.gib`：显存预算链，含 `npu_hbm`、`os_reserved`、`free_hbm`、`vllm_budget`、`weight_per_rank`、`peak_activation`、`non_torch`、`npu_graph`、`budget_per_rank`、`available_kv` 等 GiB 字段
- `result.pool`：`tokens`、`num_blocks`、`usable_blocks`、`block_size`、`bytes_per_block`、`kv_bytes_per_token`、`logical_bytes_per_token`、`allocated_bytes`、`physical_bytes_per_block`、`planner_bytes`、`single_max_tokens`
- `result.pool.pp_stages`：PP>1 时为每个 stage 的对象数组，含 `index`、`layers`、`layer_range`、`weight_per_npu_gb`、`available_kv_gb`、`num_blocks`、`local_num_blocks`、`allocated_bytes`、`feasibility`、`max_concurrency_memory`、`max_concurrency_vllm`、`kv_cache_size`；PP=1 时通常为 `null`
- `result.pool.pp_binding_stage` / `pp_pool_binding_stage`：KV 池绑定 stage；存在时引用 stage 的 `index`
- `result.concurrency`：`effective`（最大有效并发）、`effective_per_rank`、`steady_end`、`admission_wave1`、`memory`、`memory_per_rank`、`vllm`、`max_model_len_vllm`、`max_num_seqs`、`max_num_seqs_per_rank`、`blocks`
- `result.concurrency.prefill` / `decode`：存在时分别给出 P/D 并发口径；`prefill` 含 `total`、`per_rank`、`admission_blocks`、`resident_blocks`、`single_max_tokens`，`decode` 含 `total`、`per_rank`、`remote_adm_blocks`、`peak_held_blocks`、`token_budget_ref_per_rank`、`single_max_tokens`。P/D 并发不可相加
- `result.combo`：`dp`、`tp`、`ep`、`label`；`label` 含 PP，例如 `DP1TP2PP2`
- `result.assumptions`：模型、权重仓库、量化、设备、`num_npus`、`tp`、`input_len` / `input_len_effective`、`output_len`、`max_model_len`、`gpu_memory_utilization` 等生效参数；不重复列 `dp` / `ep` / `pp`
- `result.feasibility`：`feasible`、`physical_fit`、`startup_fit`、`headroom_gib`、`reasons`
- `result.warnings`：告警列表；`result.caliber` 为结果口径

回答只引用上述字段；脚本返回 `ok=false` 时只转述 `error`，不猜数字。

## 正确性与口径

- 引擎 bundle 来自主项目 KV 引擎源码，由资产构建步骤打包；不要在 Agent 或脚本中重写显存、KV 池、量化、block 或并发公式。
- `gpu_memory_utilization=0.9`、`aclgraph_count=5`、`cann_gb=1`；默认 chat + thinking；`enable_prefix_caching=true`；`enable_dsa_cp` 默认开启，除非模型明确为 `false`。
- 模板默认权重来自 `catalog/weights/<id>.json.gz`；`weight_source` 标明来源。
- 模板状态 `verified` 才可计算；`needs_config` 模板返回明确错误。

## 不支持

- 不生成 HTML 页面；可视化已与计算能力拆分。
- 不支持调度仿真、Profiling 负载分析或 Host 分析。
