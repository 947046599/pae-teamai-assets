---
name: pae-local-tools
description: 当需要通过本地 MCP 或 CLI 运行 PAE 的 Host trace 分析、KV Cache 估算、调度仿真或查询模型结构时使用。
---

# PAE 本地执行工具

PAE 提供 `tools/pae-local/`，把浏览器里的计算结果复用到命令行 Agent。工具不依赖第三方 npm 包，直接调用仓库内现有引擎。

## 可用工具

- `pae_host_analyze`：解析本地 ftrace、perf script 或 Chrome tracing JSON。
- `pae_kv_estimate`：用 preset 或完整 config 估算显存预算与 KV 并发。
- `pae_kv_presets`：列出内置 KV preset。
- `pae_scheduler_simulate`：根据请求数据集运行 vLLM 调度 what-if。
- `pae_model_list`：列出模型结构可视化支持的模型。

## CLI 用法

```text
node tools/pae-local/cli.mjs host test/host-analysis/fixtures/sample.ftrace --top 5
node tools/pae-local/cli.mjs kv-presets
node tools/pae-local/cli.mjs kv --preset dsv4-flash-w8a8-mtp-a2-16k1k --overrides '{"max_num_seqs":64}'
node tools/pae-local/cli.mjs scheduler --dataset-path path/to/dataset.json --overrides '{"mns":32}'
node tools/pae-local/cli.mjs models
```

## MCP 方式

把本 Skill 的 `references/mcp-template.yaml` 中的 `__PAE_REPO__` 替换为仓库路径，把 `__PAE_ROOTS__` 替换为允许访问的数据目录，再交给 TeamAI 下发 MCP 配置。

## 数据边界

- 文件路径必须位于 `PAE_LOCAL_ROOTS` 指定目录内；未设置时默认只允许当前工作目录。
- 工具只返回聚合结果和 Top N，不返回原始文件内容。
- KV 缺少 checkpoint 实测权重时可使用内置 catalog 权重推导，结果中会注明 `weight_source`；需要精确预算时应传入 `checkpoint_weight_gb_per_npu`。
- 模型仍可能收到工具输出的聚合数字；涉及敏感数据时先确认团队策略。

如果用户需要图表、交互式调参或可交付报告，使用 `pae-visualization-guide` 按问题选择对应的 `pae-html-*` Skill 生成离线 HTML；如果只要命令行聚合结果或 MCP 调用，直接使用本 Skill，不要把全部页面模板一次加载进上下文。
