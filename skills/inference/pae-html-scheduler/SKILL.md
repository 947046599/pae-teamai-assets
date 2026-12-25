---
name: pae-html-scheduler
description: 当用户要求把 vLLM/vllm-ascend 请求调度仿真生成可离线运行的单文件 HTML、对本地请求分布做 TTFT/TPOT/吞吐 what-if 或交付调度仿真页面时使用。直接复用原平台 engine/parser/charts/app，不重写近似模型。
---

# PAE 调度仿真离线 HTML

把原平台 `frontend/vllm-scheduler` 的调度仿真原样打包为单个可离线打开的 HTML。页面沿用原站 `pae-embed` 嵌入态（隐藏工作台导入栏），保留原 CSS、数据集选择、指标卡、参数面板、请求时间线、并发、每步 token、KV、TTFT/TPOT 分布和全部交互，不依赖 npm、Docker、后端或运行时外网。

## 强制规则

- `vendor/engine.js`、`parser.js`、`charts.js`、`app.js`、`demo-data.js`、`query-bridge.js` 是原平台源码快照，禁止手改或重写公式。
- 生成器只负责校验本地输入、写入覆盖参数并拼装单文件；仿真必须继续由 `vendor/engine.js` 执行。
- 不得把完整数据集、`vendor/` 源码或 `templates/scheduler.html` 读入模型上下文；只把本地路径传给生成器。
- 不在页面、脚本或文档中引入外链脚本、样式、字体、图片、接口或远程资源。
- 不凭印象补默认值。未覆盖的参数沿用原页面初始化规则；覆盖参数只写用户明确修改的字段。
- 仿真结果是模型 what-if，不能宣称为线上精确性能预测。页面会保留原模型局限说明。

## 上下文加载机制

- 上下文预算：正常生成只读取本 `SKILL.md`，并直接运行本 Skill 规定的生成命令；不要搜索工作区、历史会话、`.teamai`、`.codex`、旧 HTML 或其它模块目录。
1. 本 Skill 的轻量入口只有 `SKILL.md`、`scripts/generate.mjs` 和两份 `references/` 文档。
2. 数据集由生成器在本地文件系统直接读取，再嵌入生成的 HTML。Agent 上下文只接收输出文件名、模式、请求数和覆盖参数数量。
3. 需要解释参数或指标时再读取 `references/parameters-and-metrics.md`；需要说明隐私或异常行为时读取 `references/privacy-and-errors.md`。不要一次加载整个目录。
4. `vendor/` 由主项目 `tools/pae-html-scheduler/build-assets.mjs` 从源页面同步，生成阶段不再访问主项目。

## 无输入行为

- 不带 `--input` 且不带 `--demo` 时，生成器打印用法并返回非零状态，不创建 HTML，也不会擅自使用示例数据。
- 要生成内置示例，必须显式传 `--demo`。
- `--input` 与 `--demo` 互斥；同时出现时直接报错。
- 不传 `--out` 时输出到当前目录的 `pae-vllm-scheduler.html`。

## 生成命令

本地 JSON 或 aisbench Plotly HTML：

```bash
node scripts/generate.mjs \
  --input /path/to/dataset.json \
  --overrides '{"mnbt":4096,"mns":64,"mode":"closed"}' \
  --out scheduler-what-if.html
```

内置示例：

```bash
node scripts/generate.mjs --demo --out scheduler-demo.html
```

查看帮助：

```bash
node scripts/generate.mjs --help
```

输入格式、参数名、默认值、指标与图表口径见 `references/parameters-and-metrics.md`。支持的关键覆盖参数包括 `mnbt`、`mns`、`mml`、`kvTokens`、`blockSize`、`chunked`、`longTh`、`policy`、`srfTh`、`longMaxWaitMs`、`prefixCache`、`prefixHit`、`mode`、`rate`、`clientC`、`reqNum`、`pdMode`、`pParallel`、`dParallel`、`isl`、`osl`、`islCv`、`tpot`、`fixedRatio`。未知字段会报错，不会静默忽略。

## 数据隐私

- 生成器只读本地 `--input` 文件，不发起网络请求。
- 输出 HTML 会包含所选数据集名称、逐请求时序、并发曲线和覆盖参数；这些内容可能敏感，分享 HTML 前应先确认或脱敏。
- 生成器不在输出中写入输入文件的绝对路径；终端摘要也只显示文件名或相对输出路径。
- 不把数据上传到外部服务，不启动平台或 Docker，不生成运行时下载依赖。

## 错误处理

- 参数、JSON、字段类型、取值范围、输出路径等问题由生成器以清晰中文错误写入 stderr，并返回非零状态。
- 运行时参数桥若失败，页面顶部会显示“初始参数应用失败”，并保留原始页面供排查。
- 调度本身出现 `stalled`、`max_steps`、`max_time` 或长度截断时，原页面告警、横幅和指标卡会如实显示，不得改写成成功结论。

## 交付检查

1. 确认 stdout 给出 `generated ...`、`mode`、`dataset`、`overrides`、`bytes`。
2. 确认生成 HTML 中没有 `<script src=` 或外链样式。
3. 需要核对结果时，用 `window.VPA.getState()` 或 `window.VPA.applyParams(...)` 读取页面状态；核心指标必须来自页面原引擎，不手算或用文案代替。
4. 若在仓库内维护本资产，修改源页面后运行 `node tools/pae-html-scheduler/build-assets.mjs` 同步 `vendor/` 与模板，并运行 `node --test test/pae-html-scheduler/generator.test.mjs`。

## 不做什么

- 不重写调度、步时、抢占、前缀缓存或标定公式。
- 不把大型数据集拆碎后粘贴到对话中。
- 不引入 npm 包、后端服务、Docker、CDN 或在线字体。
- 不改 `manifest`，不声称本 Skill 负责平台部署或真实 vLLM 服务启动。
