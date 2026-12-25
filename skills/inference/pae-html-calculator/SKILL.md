---
name: pae-html-calculator
description: 当用户要求生成 KV Cache 等可离线运行的单文件 HTML 计算器、交互式参数页面或计算报告时使用。优先按原网站默认模板生成；计算必须调用内置 PAE 引擎，禁止让 AI 手写公式。
---

# PAE HTML 计算器生成

根据用户问题生成单文件 HTML。当前已接入 **KV Cache 计算**；其它能力未接入时不要假装支持。

## 强制规则

- AI 只负责选择能力、选择模板、收集覆盖参数、配置页面标题/控件/展示卡片。
- 禁止在生成脚本或 HTML 中重写显存、KV 池、权重量化、block 或并发公式。
- 所有计算必须调用本 Skill 的 `vendor/kv-engine.bundle.js`。
- 页面样式必须使用 `vendor/kv-style.css`（来自原 `frontend/kv-calculator/assets/style.css`），不要另写一套主题。
- 页面必须保留原图表：显存构成环形图、KV Cache block 分配图、P 节点阶段占用柱状图、输入长度与最大并发趋势折线图，以及 P/D 页签。
- 模型默认值必须来自 `catalog/templates/<id>.json`。模板已经按原网站“模型 + 默认权重变体 + 线上 config.json + 表单初始化”生成，禁止凭印象补默认参数。
- 不依赖 npm、Docker、后端服务或外网；生成的 HTML 必须能离线打开。
- 引擎返回错误时原样说明缺少或不合法的输入，不能猜测结果。

## 生成步骤

1. 先在轻量索引中筛选模型，不要把整个目录读进上下文：
   ```text
   node scripts/list-templates.mjs --model <模型关键字>
   node scripts/list-templates.mjs --family <模型家族> --quant <量化>
   ```
2. 选择 `status=verified` 的模板 ID。只有命中模型需要补充信息时，才读取对应的 `catalog/templates/<id>.json`。
3. 用户没有特殊要求时直接使用模板默认值；用户明确修改的参数写入 `overrides`，不要重复抄写整份默认配置。
4. 直接按模板生成：
   ```text
   node scripts/generate.mjs --template <id> --out kv-cache-<name>.html
   ```
   需要调参时：
   ```text
   node scripts/generate.mjs --template <id> --overrides '{"input_len":8192,"output_len":1024}' --out kv-cache-<name>.html
   ```
5. 也可以用临时 `spec.json`，字段包括：
   - `title`、`subtitle`
   - `template`；或 `preset`、完整 `config` 二选一
   - `overrides`：覆盖设备、卡数、TP/DP/EP、输入输出长度、并发、KV 精度、实测每卡权重等
   - `controls`：页面显示的输入项
   - `cards`：页面顶部指标卡
6. 执行生成的 spec：
   ```text
   node scripts/generate.mjs --spec spec.json --out kv-cache-<name>.html
   ```
7. 生成器成功后会输出文件路径、引擎版本、hash、可用 KV 和并发。向用户汇报这些关键结果。
8. 如果用户要改参数重新生成，只改 `overrides` 后重新执行生成器，不要手工编辑公式。

## 网站默认口径

模板由主项目 `frontend/kv-calculator/js/app.js` 的初始化逻辑生成，并合并默认权重仓库当前的 ModelScope `config.json`。每卡权重来自 `catalog/weights/<id>.json.gz` 的 checkpoint 张量摘要，支持按当前 TP/EP、DSA CP 和 spec 开关重新切片。关键默认值：

- `gpu_memory_utilization=0.9`、`aclgraph_count=5`、`cann_gb=1`
- 默认 chat + thinking；`input_len` 已折算原网站校准的 chat 模板 token 增量
- `enable_prefix_caching=true`；`enable_dsa_cp` 默认开启，除非模型明确覆盖为关闭
- `kv_cache_memory_gb` 默认空白，由预算链推导
- `max_model_len` 来自当前模型配置的 `max_position_embeddings`
- 芯片、量化、默认权重仓库、TP/DP/EP 和专家精度按原网站默认变体规则推导

完整模板说明见 `references/template-catalog.md`。旧 `--list-presets` / `--preset` 仅保留兼容，新任务优先用 `--template`。

## 常用控件与卡片

控件、卡片和 spec 示例见 `references/capabilities.md`，完整示例见 `examples/kv-qwen3.5-27b.spec.json`。

## 参数不足时先问

至少确认模型；若使用模板，未提到的参数全部沿用网站默认值。只有用户要求自定义配置时，才需要确认完整 config、量化、设备、卡数、并行配置等字段。用户没有提供实测每卡权重时可以留空，由模板内的 checkpoint 摘要动态切片，结果会标记 `weight_source=checkpoint:...`；需要固定值时再显式填写 `checkpoint_weight_gb_per_npu`。

## 不做什么

- 不生成新的计算公式。
- 不把完整模板目录一次性注入模型上下文或 HTML。
- 不把用户数据发送到网络。
- 不启动原可视化平台或 Docker。
- 不声称支持尚未接入的调度仿真、Profiling 或 Host 计算能力。
