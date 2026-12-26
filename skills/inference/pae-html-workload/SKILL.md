---
name: pae-html-workload
description: 当用户要分析昇腾 Profiling 的模型、层数、模块耗时、热算子、通信、chunk 或多卡差异，或要把数据生成离线 HTML 报告时使用。所有数字必须由内置原引擎直接计算；没有数据时不得猜测。
---

# PAE 负载分析

本 Skill 同时提供两种入口：

- 纯分析问题：运行 `scripts/analyze.mjs`，直接得到结构化聚合结果并回答。
- 可视化需求：运行 `scripts/generate.mjs`，生成可离线打开的单文件 HTML。

## 直接分析（优先）

用户只要数字、结论、排名、瓶颈或对比，不要先生成 HTML。直接运行：

```text
node scripts/analyze.mjs --input <data.json|data.zip|data.csv> --action <动作> [选项]
```

最常用的完整分析：

```text
node scripts/analyze.mjs --input <data> --action snapshot --top 10 --scope file
```

`snapshot` 一次返回 `overview`、`phases`、`modules`、`hot_ops`，并附带 form、rank、模型、层数、置信度等输入上下文。按具体问题可选择：

| 动作 | 用途 |
| --- | --- |
| `snapshot` | 概览、相位、模块、热算子一次取齐 |
| `overview` | 模型、层数、置信度、卡列表 |
| `phases` | Prefill / Decode 耗时 |
| `modules` | 模块耗时、占比、次数；传 `--chunk <n>` 看指定 chunk |
| `hot` | Top N 热算子 |
| `search` | 按算子名或 shape 子串搜索 |
| `comm` | 通信算子汇总 |
| `cards` | 卡和默认卡 |
| `chunks` | 比较两个 chunk，使用 `--a`、`--b` |
| `compare-cards` | 跨卡比较，使用 `--cards` 或 `--a/--b` |
| `compare-card-chunks` | 按 chunk 跨卡比较快慢 |
| `instances` / `align` | 算子实例与跨卡对齐 |

常用选项：`--rank <selector>` 选择 ZIP 中的单个 rank，`--model <id|slug>` 指定模型定义，`--card <name|key>` 指定卡，`--top <n>` 限制 Top N，`--scope current|file` 控制统计范围，`--args '<json>'` 透传原查询 API 参数。完整列表运行 `--help` 或 `--list-actions`。

执行规则：

- 只读取本 `SKILL.md` 和 `analyze.mjs` 的 JSON 输出，不读取原始 CSV、完整 ZIP 或其它大文件。
- 回答必须引用 JSON 里的数值、范围、card、chunk 和 phase，不得自行重算百分比或估算缺失字段。
- 查询返回 `ok=false` 时按其错误回答，不能换一种算法猜结果。
- 用户没有提供数据文件时，明确索要本地 Profiling 路径；不要生成空壳或编造数据。

## 生成离线 HTML

只有用户明确要页面、图表、交互界面或可交付报告时，才使用本流程。生成页仍使用同一套原引擎和原页面代码。

### 生成流程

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

## 强制约束

- 解析、结构识别、统计、查询和绘图必须使用 `vendor/` 中的原页面代码，禁止在脚本或回答中重写近似公式。
- 数字查询统一走 `analyze.mjs`；页面生成统一走 `generate.mjs`。
- 页面样式和 DOM 骨架来自原 `frontend/workload-analysis`，使用相同 CSS 变量、三栏布局和 Canvas 绘制逻辑。
- 只使用 Node.js 标准库；不执行 `npm install`，不启动 Docker、后端或网络服务。
- 输入数据只在本地处理。生成后的 HTML 不发起网络请求，也不依赖原平台。
- 不把完整 ZIP、全部 CSV 行或全部模型 JSON 读进对话上下文。
- 没有输入数据时直接报错，不生成空壳或伪造实测数据。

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

- `analyze.mjs` 查询错误、无效 card/chunk 或没有数据时输出 `ok=false` 和明确 `error`，退出码非 0。
- 缺少 `--input`：退出码 1，明确提示必须提供输入。
- ZIP 无 `ASCEND_PROFILER_OUTPUT`、无 `kernel_detail*.csv` 或多个 rank 名不匹配：复用原页面错误口径，例如「该目录缺少 kernel_detail*.csv，无法解析」。
- JSON 非法、rank 缺少 CSV/rows、CSV 解析失败或结构组装失败：退出码 1，仅输出可定位的错误，不写入半成品 HTML 到目标路径。
- 离线 HTML 在旧浏览器无法解压 gzip 载荷时，会在页面内提示使用新版 Chrome / Edge。

详细输入格式见 `references/input-format.md`；引擎复用与对拍口径见 `references/engine-and-parity.md`。
