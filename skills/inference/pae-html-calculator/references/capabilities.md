# PAE HTML 计算器能力与 spec

## 当前能力

当前只接入 KV Cache 引擎，来源为主项目的 `frontend/kv-calculator/js/engine/`。

能力入口：

```text
node scripts/list-templates.mjs --model <关键字>
node scripts/list-templates.mjs --family <家族> --quant <量化> --device <设备>
node scripts/generate.mjs --list-templates
node scripts/generate.mjs --interactive --out kv-cache.html
node scripts/generate.mjs --template <id> [--overrides '<json>'] --out kv-cache.html
node scripts/generate.mjs --list-presets
node scripts/generate.mjs --spec spec.json --out kv-cache.html
```

模板目录包含原网站当前全部 12 个模型家族的 85 个可见模型。每个模板对应网站选中该模型后自动选择的默认权重变体、线上 `config.json` 合并结果与表单默认值。`catalog/index.json` 只保存轻量索引；完整输入保存在 `catalog/templates/<id>.json`，按需读取。checkpoint 张量摘要保存在 `catalog/weights/<id>.json.gz`，由生成器自动加载，不需要 Agent 读取。

用户没有指定模型或说“我自己填写参数”时，直接执行 `--interactive`。生成器在内部加载 12 个厂商、85 个模型、186 个权重变体的配置与 checkpoint 摘要，输出与原站 `#kv-calculator` 同结构的单文件 HTML；厂商、模型、权重三级下拉以及芯片/并行/服务/负载/运行时参数列表和默认值均与线上一致。Agent 不需要读取模板、变体目录或追问模型，所有切换与重算都在浏览器本地完成。

生成器会先在 Node 中调用同一份浏览器引擎校验模板或 spec，再写出单文件 HTML；浏览器打开后可以离线交互重算。

页面沿用原 KV 页面样式和图表：显存构成环形图、KV Cache block 分配、P 节点阶段占用柱状图、输入长度与最大并发趋势折线图，以及 P/D 并发切换页签。

## 模板筛选

```text
node scripts/list-templates.mjs --family DeepSeek
node scripts/list-templates.mjs --model Qwen3.5
node scripts/list-templates.mjs --quant w8a8 --device 950DT --status verified
node scripts/list-templates.mjs --limit 10
```

输出字段只有：

```text
id name family model quant device status
```

不要把 `catalog/templates/` 下全部 JSON 读入上下文。先按索引定位 `id`，再直接使用 `--template <id>`。

## spec.json

```json
{
  "title": "Qwen3.5-27B KV Cache 估算",
  "subtitle": "沿用原网站默认配置，输入 8K / 输出 1K",
  "template": "qwen3-5-27b",
  "overrides": {
    "input_len": 8192,
    "output_len": 1024
  },
  "controls": [
    "device_type",
    "num_npus",
    "tp",
    "dp",
    "input_len",
    "output_len"
  ],
  "cards": [
    "available_kv",
    "budget_per_rank",
    "effective_concurrency",
    "kv_pool_tokens"
  ]
}
```

`template`、`preset`、`config` 三选一。`template` 用于网站默认模型配置；`config` 用于用户提供的完整模型和部署配置 JSON。`overrides` 只写用户明确修改的参数。

## 模板默认值口径

- 模板复现 `frontend/kv-calculator/js/app.js` 的模型初始化结果，并合并默认权重仓库当前的 ModelScope `config.json`，不直接复制 `models.js` 原始 defaults。
- `gpu_memory_utilization` 固定为 `0.9`，`aclgraph_count` 为 `5`，`cann_gb` 为 `1`。
- 默认请求方式为 chat + thinking，`input_len` 已包含原网站校准的模板 token 增量。
- `enable_prefix_caching` 固定开启；`enable_dsa_cp` 默认开启，除非模型明确为 `false`。
- `kv_cache_memory_gb` 默认空白；`max_model_len` 来自当前生效 config 的 `max_position_embeddings`。
- 默认设备、量化、权重仓库、TP/DP/EP 和专家精度按原网站默认变体与线上配置推导；`max_num_seqs` 等已从网站表单移除的键不会出现在模板 `serving` 中。
- 每卡权重来自实际 checkpoint 张量摘要，并按当前 TP/EP、DSA CP、spec 开关重新切片；不再把仓库总权重直接除以 TP。
- `scripts/validate-catalog.mjs` 会批量调用内置引擎验证所有模板，并检查上述固定默认值。

## 可用 controls

```text
device_type num_npus tp dp pp ep input_len output_len max_model_len
max_num_seqs max_num_batched_tokens gpu_memory_utilization
num_speculative_tokens kv_cache_dtype block_size checkpoint_weight_gb_per_npu
```

## 可用 cards

```text
available_kv budget_per_rank weight_per_rank peak_activation
effective_concurrency memory_concurrency kv_pool_tokens max_model_len
```

## 正确性与权重口径

- 引擎 bundle 由 `tools/pae-html-calculator/build-kv-engine.mjs` 从主项目 KV 引擎构建。
- 模板目录由 `tools/pae-html-calculator/build-template-catalog.mjs` 从网站模型目录和表单默认逻辑构建。
- `vendor/kv-style.css` 直接同步原 KV 页面的 `frontend/kv-calculator/assets/style.css`，模板沿用原页面的 `site-header`、`control-card`、`hero-card`、`kpi-tiles`、`mem-stack`、`budget-formula` 等结构。
- HTML 记录 `engineVersion` 和 `engineHash`，生成器会先校验计算成功再写文件。
- `checkpoint_weight_gb_per_npu` 只有在用户显式手改或配置中给出正值时才作为固定每卡权重使用，来源显示为 `input.checkpoint_weight_gb_per_npu`。
- 模板和生成 HTML 默认用 `catalog/weights/<id>.json.gz` 的 checkpoint 摘要按当前 TP/EP、DSA CP、spec 动态重切片，并显示 `weight_source=checkpoint:...`。只有无摘要的旧 preset/自定义配置才可能回退到量化匹配的内置 catalog 总量并按 TP/PP 缩放，来源显示为 `weight_source=catalog:...`。

## 不支持

- 调度仿真 HTML 尚未接入。
- Profiling 和 Host HTML 尚未接入。
- 不允许用 AI 生成新的数学公式或修改 `vendor/kv-engine.bundle.js`。
