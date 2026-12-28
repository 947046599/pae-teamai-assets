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

## 常用覆盖参数

`--overrides` 使用网站参数语义，支持：

- 硬件与拓扑：`device_type`、`num_npus`、`tp`、`dp`、`pp`、`ep`
- 负载与预算：`input_len`、`output_len`、`max_model_len`、`max_num_batched_tokens`、`kv_cache_memory_gb`
- 运行参数：`gpu_memory_utilization`、`block_size`、`spec_type`、`num_speculative_tokens`、`kv_cache_dtype`、`indexer_kv_dtype`、`enable_dsa_cp`

只传 `tp` 而没传 `dp` 时，按模板的 `num_npus`（默认 8 卡）推导 `dp`；同时传 `tp` 和 `dp` 时按传入值校验。默认设备为 `950DT`，A2 需要 `"device_type":"A2"`。`input_len` 会按站点口径折算模板 token 增量，实际值看 `assumptions.input_len_effective`。

## 输出字段

- `result.gib`：`available_kv`、`budget_per_rank`、`weight_per_rank`、`peak_activation`、`non_torch`、`npu_graph` 等 GiB 预算链
- `result.pool`：`tokens`、`num_blocks`、`usable_blocks`、`block_size`、`kv_bytes_per_token`
- `result.concurrency`：`effective`（最大有效并发）、`effective_per_rank`、`memory`、`memory_per_rank`、`steady_end`、`max_num_seqs`
- `result.feasibility`：`feasible`、`physical_fit`、`startup_fit`、`headroom_gib`、`reasons`
- `result.warnings`、`result.assumptions`：告警与生效参数

回答只引用上述字段；脚本返回 `ok=false` 时只转述 `error`，不猜数字。

## 正确性与口径

- 引擎 bundle 来自主项目 KV 引擎源码，由资产构建步骤打包；不要在 Agent 或脚本中重写显存、KV 池、量化、block 或并发公式。
- `gpu_memory_utilization=0.9`、`aclgraph_count=5`、`cann_gb=1`；默认 chat + thinking；`enable_prefix_caching=true`；`enable_dsa_cp` 默认开启，除非模型明确为 `false`。
- 模板默认权重来自 `catalog/weights/<id>.json.gz`；`weight_source` 标明来源。
- 模板状态 `verified` 才可计算；`needs_config` 模板返回明确错误。

## 不支持

- 不生成 HTML 页面；可视化已与计算能力拆分。
- 不支持调度仿真、Profiling 负载分析或 Host 分析。
