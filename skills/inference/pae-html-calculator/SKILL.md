---
name: pae-html-calculator
description: 当用户要求生成 KV Cache 等可离线运行的单文件 HTML 计算器、交互式参数页面或计算报告时使用。未指定模型时直接生成与原站同结构的交互页（厂商/模型/权重级联、完整参数分组）；计算必须调用内置 PAE 引擎，禁止让 AI 手写公式。
---

# PAE HTML 计算器生成

根据用户问题生成单文件离线 KV Cache 计算器。当前只接入 KV Cache；其它能力未接入时不要假装支持。

## 首步硬规则

正常生成任务的第一条工具调用必须直接执行“最短路径”中的生成命令。命令执行前不得列目录、搜索工作区、读取参考文档、脚本、模板、`vendor`、历史会话或旧 HTML；只有脚本报错后才定位必要文件。

## 最短路径

1. 用户说“我自己填写参数”“先给我一个计算器”或没有指定模型：
   ```text
   node scripts/generate.mjs --interactive --out kv-cache.html
   ```
   直接生成与原站 `#kv-calculator` 同结构的交互页：12 个厂商、85 个模型、186 个权重变体、6 组参数与线上逐项一致，**不要追问模型，不要查看其它文件**。
2. 用户指定了模型：
   ```text
   node scripts/list-templates.mjs --model <关键词>
   ```
   取得唯一 `status=verified` 的 ID 后生成：
   ```text
   node scripts/generate.mjs --template <id> --out kv-cache.html
   ```
3. 用户明确给出覆盖参数时，加 `--overrides`：
   ```text
   node scripts/generate.mjs --template <id> --overrides '{"input_len":8192,"output_len":1024}' --out kv-cache.html
   ```
4. 生成成功后只汇报：输出路径、引擎版本/hash、可用 KV、并发。不要读取或复述生成的 HTML。

## 上下文预算（强制）

- 首轮上下文只加载本 `SKILL.md` 和脚本的紧凑 stdout；指定模型时最多再保留一次 `list-templates.mjs` 的筛选结果。
- 不要读取 `vendor/`、`templates/`、`catalog/templates/`、`catalog/weights/`、`catalog/variants.json.gz`、生成后的 HTML、原平台源码或完整模型 config。
- 不要搜索工作区、历史会话、`.teamai`、`.codex` 或旧 HTML 来寻找示例；生成器已经封装这些信息。
- 不要批量读取模板文件；只有排查资产损坏时才读取命中的单个模板。
- 不要把完整模型列表、模板 JSON 或日志原文放进回答；脚本 stdout 已是紧凑摘要。
- 只有明确需要固定模型时，才用 `--template <id>`；未指定模型时优先用 `--interactive`，避免为了选模型多做搜索。

## 强制规则

- AI 只负责调用生成器、传入少量覆盖参数、汇报结果。
- 禁止在生成脚本或 HTML 中重写显存、KV 池、权重量化、block 或并发公式。
- 所有计算必须调用 `vendor/kv-engine.bundle.js`。
- 页面样式必须使用 `vendor/kv-style.css`（来自原 `frontend/kv-calculator/assets/style.css`），不要另写主题。
- 页面保留原图表：显存构成环形图、KV Cache block 分配图、P 节点阶段占用柱状图、输入长度与最大并发趋势折线图，以及 P/D 页签。
- 模型默认值来自 `catalog/templates/<id>.json`，权重切片来自 `catalog/weights/<id>.json.gz`，全部权重变体来自 `catalog/variants.json.gz`；不要凭印象补默认参数。
- 生成页复用原站 `index.html`、样式、表单编排和视图代码，仅把 ModelScope 配置/权重读取替换为内嵌的 186 个变体摘要；页面支持厂商→模型→权重级联切换。以上均由生成器内部处理，禁止把模板或权重摘要读入 Agent 上下文。
- 不依赖 npm、Docker、后端服务或外网；生成的 HTML 必须离线可打开。
- 引擎返回错误时原样说明缺少或不合法的输入，不能猜测结果。

## 网站默认口径

- `gpu_memory_utilization=0.9`、`aclgraph_count=5`、`cann_gb=1`
- 默认 chat + thinking；`input_len` 已折算原网站校准的模板 token 增量
- `enable_prefix_caching=true`；`enable_dsa_cp` 默认开启，除非模型明确为 `false`
- `kv_cache_memory_gb` 默认空白；`max_model_len` 来自生效 config 的 `max_position_embeddings`
- 芯片、量化、默认权重仓库、TP/DP/EP、专家精度和异步 config 合并均按原网站规则生成

## 可选说明

- 需要解释控件或模型目录时，只按需读取 `references/capabilities.md` 或 `references/template-catalog.md`，不要把整份目录注入上下文。
- 旧 `--list-presets` / `--preset` 仅用于兼容，新任务优先用 `--interactive` 或 `--template`。
- 只有用户提供自定义完整 config 时才用 `--config` 或 `--spec`。

## 不做什么

- 不生成新公式，不修改权重或计算结果。
- 不搜索历史会话来猜用户想用哪个模型。
- 不把完整模板目录、vendor 源码或生成 HTML 注入上下文。
- 不启动原可视化平台或 Docker。
- 不声称支持调度仿真、Profiling 或 Host HTML。
