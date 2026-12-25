# PAE HTML 计算器能力与 spec

## 当前能力

当前只接入 KV Cache 引擎，来源为主项目的 `frontend/kv-calculator/js/engine/`。

能力入口：

```text
node scripts/generate.mjs --list-presets
node scripts/generate.mjs --spec spec.json --out kv-cache.html
```

生成器会先在 Node 中调用同一份浏览器引擎校验 spec，再写出单文件 HTML。HTML 内嵌引擎 bundle 和初始结果，浏览器打开后可以离线交互重算。

页面沿用原 KV 页面样式和图表：显存构成环形图、KV Cache block 分配、P 节点阶段占用柱状图、输入长度与最大并发趋势折线图，以及 P/D 并发切换页签。

## spec.json

```json
{
  "title": "Qwen3.5-27B KV Cache 估算",
  "subtitle": "A2 × 2，w8a8，8K / 1K",
  "preset": "qwen3.5-27b-w8a8-mtp-a2-2card-16k1k",
  "overrides": {
    "input_len": 8192,
    "max_num_seqs": 64
  },
  "controls": [
    "device_type",
    "num_npus",
    "tp",
    "dp",
    "input_len",
    "output_len",
    "max_num_seqs"
  ],
  "cards": [
    "available_kv",
    "budget_per_rank",
    "effective_concurrency",
    "kv_pool_tokens"
  ]
}
```

`preset` 和 `config` 二选一。`config` 用于用户提供的完整模型和部署配置 JSON。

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
- `vendor/kv-style.css` 直接同步原 KV 页面的 `frontend/kv-calculator/assets/style.css`，模板沿用原页面的 `site-header`、`control-card`、`hero-card`、`kpi-tiles`、`mem-stack`、`budget-formula` 等结构。
- HTML 记录 `engineVersion` 和 `engineHash`，生成器会先校验计算成功再写文件。
- `checkpoint_weight_gb_per_npu` 是实测每卡权重时，结果直接使用该值。
- 未提供实测权重时，按内置 catalog 权重字节数和 TP/PP 分片推导，并显示 `weight_source=catalog:...`。

## 不支持

- 调度仿真 HTML 尚未接入。
- Profiling 和 Host HTML 尚未接入。
- 不允许用 AI 生成新的数学公式或修改 `vendor/kv-engine.bundle.js`。
