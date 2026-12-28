---
name: pae-html-calculator
description: 当用户询问 KV Cache、显存占用、每卡权重、KV 池、并发或调参结果时使用（技能名为历史名，当前仅提供纯数值计算能力，不生成 HTML）。数值必须由内置 PAE 引擎直接计算；禁止 AI 手写公式。
---

# PAE KV 与显存计算

本 Skill 提供纯数值计算入口：运行 `scripts/analyze.mjs`，直接得到结构化 JSON 并回答；不生成 HTML、不写文件、不启动页面。

## 首步硬规则

正常计算任务的第一条工具调用必须直接执行下面的命令。命令执行前不得列目录、搜索工作区、读取参考文档、脚本、模板、`vendor`、历史会话或旧文件；只有脚本报错后才定位必要文件。

## 直接计算

用户问可用 KV、每卡权重、显存预算、并发、修改 TP/DP/EP/PP、设备、长度、量化、spec 或 KV 预算后的结果时，直接运行：

```text
node scripts/analyze.mjs [--model <模型名|ID>] [--overrides '<json>']
```

示例：

```text
node scripts/analyze.mjs
node scripts/analyze.mjs --model DeepSeek-V4-Flash --overrides '{"tp":4,"input_len":8192,"output_len":512}'
node scripts/analyze.mjs --model DeepSeek-V4-Flash-0731 --overrides '{"tp":4,"input_len":8192,"output_len":512,"device_type":"A2"}'
node scripts/analyze.mjs --template deepseek-v4-flash-0731 --overrides '{"input_len":8192,"output_len":512}'
```

参数说明：

- 未指定模型时使用默认模板 `DeepSeek-V4-Flash-0731`；`--model` 接收模型名称或模板 ID，也可用 `--template`、`--preset`、`--config`。
- `--overrides` 是与离线页面一致的网站参数语义。常用键：`device_type`、`num_npus`、`tp`、`dp`、`ep`、`pp`、`input_len`、`output_len`、`max_model_len`、`max_num_batched_tokens`、`gpu_memory_utilization`、`block_size`、`spec_type`、`num_speculative_tokens`、`kv_cache_dtype`、`enable_dsa_cp`、`kv_cache_memory_gb`。
- 只传 `tp` 且未传 `dp` 时，会按模板默认卡数 `num_npus` 推导 DP（例如默认 8 卡、`tp=4` 得到 `dp=2`）；同时传 `tp` 与 `dp` 时按给定值校验。
- 默认设备是 `950DT`；A2 机器需要显式传 `"device_type":"A2"`，默认 HBM 为 64 GiB。
- `input_len` 是原始请求长度（见 `overrides.input_len`），引擎会按模板口径校准；`assumptions.input_len` 与 `assumptions.input_len_effective` 是校准后值。
- 需要模型目录时运行 `node scripts/list-templates.mjs --model <关键词>`（或运行 `node scripts/analyze.mjs --list-templates`），只读取命中的条目。

输出是 JSON：`{ ok, template, model, variant, engine, overrides, weight_source, result }`。`result` 中的关键字段：

- `result.gib.available_kv`：每卡可用 KV 显存（GiB）
- `result.gib.weight_per_rank`：每卡权重显存（GiB）
- `result.pool.tokens`：KV 池 token 数；`result.pool.num_blocks` / `usable_blocks`
- `result.concurrency.effective`：最大有效并发；`effective_per_rank` 为每卡口径；`memory` 为显存口径
- `result.feasibility`：`feasible`、`physical_fit`、`startup_fit`、`reasons`
- `result.warnings` 与 `assumptions`：告警与生效参数（含设备、`num_npus`、`tp`、`input_len_effective`、`max_model_len`、`gpu_memory_utilization`）
- `result.combo`：`dp`/`tp`/`ep` 组合（`assumptions` 不重复列 `dp`/`ep`，看 `combo`）

回答只引用 JSON 中的这些字段，不要自行估算、重算百分比或补造缺失字段；计算失败或返回 `ok=false` 时原样转述 `error`，不猜结果。

## 上下文预算（强制）

- 正常计算只读取本 `SKILL.md` 和 `analyze.mjs` 的 JSON 输出；不要读取 `vendor/`、`catalog/` 下的完整模板、权重、变体或原平台源码。
- 不要搜索工作区、历史会话、`.teamai`、`.codex` 或旧 HTML；生成器/资产已经封装这些信息。
- 不要批量读取模板或权重文件；只有排查资产损坏时才读取命中的单个模板。
- 不要把完整模型列表、模板 JSON 或日志原文放进回答；需要列表时只返回命中的少量条目。

## 强制规则

- AI 只负责调用分析器、传入少量覆盖参数、汇报结果。
- 所有计算必须调用 `vendor/kv-engine.bundle.js`；禁止另写显存、KV 池、权重量化、block 或并发公式。
- 模型默认值来自 `catalog/templates/<id>.json`，权重切片来自 `catalog/weights/<id>.json.gz`，全部权重变体来自 `catalog/variants.json.gz`；不要凭印象补默认参数。
- 不依赖 npm、Docker、后端服务或外网。
- 引擎返回错误时原样说明缺少或不合法的输入，不能猜测结果。

## 网站默认口径

- `gpu_memory_utilization=0.9`、`aclgraph_count=5`、`cann_gb=1`
- 默认 chat + thinking；`input_len` 会折算原网站校准的模板 token 增量
- `enable_prefix_caching=true`；`enable_dsa_cp` 默认开启，除非模型明确为 `false`
- `kv_cache_memory_gb` 默认空白；`max_model_len` 来自生效 config 的 `max_position_embeddings`
- 芯片、量化、默认权重仓库、TP/DP/EP、专家精度和异步 config 合并均按原网站规则生成

## 可选说明

- 需要解释控件或模型目录时，只按需读取 `references/capabilities.md` 或 `references/template-catalog.md`，不要把整份目录注入上下文。
- 旧 `--list-presets` / `--preset` 仅用于兼容；只有用户提供自定义完整 config 时才用 `--config`。

## 不做什么

- 不生成新公式，不修改权重或计算结果。
- 不生成 HTML 可视化页面；可视化能力已与计算能力分离。
- 不搜索历史会话来猜用户想用哪个模型。
- 不启动原可视化平台或 Docker。
- 不声称支持调度仿真、Profiling 或 Host 分析。
