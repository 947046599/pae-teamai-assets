---
name: pae-html-workload
description: 当用户要求把昇腾 Profiling 的 kernel_details CSV、ZIP 或 JSON 数据生成可离线交互的单文件 HTML 负载分析报告时使用。复用原页面引擎与界面，不手写简化公式，不依赖 npm、Docker、后端或外网。
---

# PAE 离线负载分析 HTML

把一份 Profiling 数据生成可直接用 Chrome / Edge 打开的单文件 HTML，保留原平台 AI 负载分析页的结构树、模块耗时、模型架构图、算子时间条带、统计表和详情抽屉。

## 强制约束

- 解析、结构识别、统计与绘图必须使用 `vendor/` 中的原页面代码，禁止在生成脚本或 HTML 中重写公式。
- 页面样式和 DOM 骨架来自原 `frontend/workload-analysis`，使用相同 CSS 变量、三栏布局和 Canvas 绘制逻辑。
- 生成器只使用 Node.js 标准库；不执行 `npm install`，不启动 Docker、后端或网络服务。
- 输入数据只在本地处理。生成后的 HTML 不发起网络请求，也不依赖原平台。
- 不把完整 ZIP、全部 CSV 行或全部模型 JSON 读进对话上下文；只运行脚本并读取命令输出的摘要。
- 没有输入数据时直接报错，不生成空壳或伪造实测数据。

## 生成流程

1. 先确认输入文件类型。支持 `kernel_details.csv`、JSON 和 Profiling ZIP。JSON 结构见 `references/input-format.md`。
2. 多 rank ZIP 先看轻量索引，不展开 CSV：
   ```text
   node scripts/generate.mjs --input <data.zip> --list-ranks
   ```
   用户只关心单卡/单个 stage 时传入 `--rank <key|dir|rn|#序号>`；需要整模型 run 分析时省略 `--rank`。
3. 已知模型时先查轻量模型索引，再只加载命中的定义：
   ```text
   node scripts/list-models.mjs --query <模型关键字>
   node scripts/generate.mjs --input <data> --model <slug> --out <report.html>
   ```
   模型未知或需要自动识别时省略 `--model`。生成器先预检链族，只把同链候选写入 HTML（如 DeepSeek 2 个、GLM 2 个、Qwen 5 个）；只有链族无法确定时才回退 11 个轻量定义。
4. 生成离线单文件：
   ```text
   node scripts/generate.mjs --input <data.json|data.zip|data.csv> --out <report.html>
   ```
   可用 `--title`、`--name` 设置页面标题和数据集名；`--no-compress` 仅用于调试。
5. 命令会先用内置原引擎预检，再写入 HTML，并输出命中的模型、层数、置信度、rank 数和文件大小。把 HTML 路径与这些摘要汇报给用户。

生成入口输出的 HTML 已内联数据、计算引擎、模型定义、样式与页面代码，可直接离线双击打开。

## 模型与数据按需加载

- 上下文预算：正常生成只读取本 `SKILL.md`，并直接运行本 Skill 规定的索引或生成命令；不要搜索工作区、历史会话、`.teamai`、`.codex`、旧 HTML 或其它模块目录。
- 轻量模型索引：`vendor/models/index.json`，只包含 11 个模型的 ID、slug、层数、链族和形态标志。
- 单模型定义：`vendor/models/<slug>.json`；传 `--model` 时 HTML 只嵌入该文件。
- 自动识别：先在生成端按命中链族裁剪候选；例如命中 `hc` 时只嵌入 `DeepSeek-V4-Flash/Pro`。链族未知时才嵌入全部 11 个轻量定义。不嵌入大型权重、模板或 Profiling 样例。
- 多 rank ZIP：`--rank` 只解压并嵌入选中的那一个 `kernel_details*.csv`；其他压缩包条目不会解压。
- 传给 `generate.mjs` 的单个输入数据会完整嵌入 HTML，这是离线计算所必需的唯一大对象；载荷默认 gzip+base64 压缩。

## 离线交互

- 结构树、模型架构图、模块耗时汇总条、Prefill/Decode 重型切换与 chunk 明细均可点击联动。
- 算子条带由原 Canvas 逻辑绘制，支持悬浮提示与点击打开原始列详情。
- 统计表支持范围切换、列排序、Name / Input Shapes 筛选、复制 TSV、下载 CSV 与 JSON。
- 生成页为只读快照：刷新按钮可重绘当前数据；导入、删除和原平台分析助手入口不提供离线写入能力。
- 可通过 `?theme=dark` 或 `?theme=light` 打开暗色/亮色主题。

## 错误处理

- 缺少 `--input`：退出码 1，明确提示必须提供输入。
- ZIP 无 `ASCEND_PROFILER_OUTPUT`、无 `kernel_detail*.csv` 或多个 rank 名不匹配：复用原页面错误口径，例如「该目录缺少 kernel_detail*.csv，无法解析」。
- JSON 非法、rank 缺少 CSV/rows、CSV 解析失败或结构组装失败：退出码 1，仅输出可定位的错误，不写入半成品 HTML 到目标路径。
- 离线 HTML 在旧浏览器无法解压 gzip 载荷时，会在页面内提示使用新版 Chrome / Edge。

详细输入格式见 `references/input-format.md`；引擎复用与对拍口径见 `references/engine-and-parity.md`。
