---
name: pae-workload
description: 当用户要分析或评审昇腾 Profiling 的模型、层数、模块耗时、热算子、通信、chunk、多卡差异、快慢卡、Host 接口或相位耗时时使用。所有数字必须由内置原引擎直接计算；没有数据时只能给排查方法，不得猜测。
---

# PAE 负载分析

本 Skill 提供纯分析入口：运行 `scripts/analyze.mjs`，直接得到结构化聚合结果并回答；不生成 HTML、不启动页面。

## 首步硬规则

正常分析任务的第一条工具调用必须直接执行下面的命令。命令执行前不得列目录、搜索工作区、读取参考文档、脚本、模板、`vendor`、历史会话或旧报告；只有脚本报错后才定位必要文件。

## 直接分析

用户只要数字、结论、排名、瓶颈或对比，直接运行：

```text
node scripts/analyze.mjs --input <data.json|data.zip|data.csv|dir> --action <动作> [选项]
```

最常用的完整分析：

```text
node scripts/analyze.mjs --input <data> --action snapshot --top 10 --scope file
```

`snapshot` 一次返回 `overview`、`phases`、`modules`、`hot_ops`，并附带 `form`、`rank`、模型、层数、置信度等输入上下文。按具体问题可选择：

| 动作 | 用途 |
| --- | --- |
| `snapshot` | 概览、相位、模块、热算子一次取齐，默认动作 |
| `overview` | 模型、层数、置信度、卡/stage 列表、当前范围 |
| `phases` | Prefill / Decode 相位耗时、无耗时条目数 |
| `modules` | 模块耗时、占比、次数；传 `--chunk <n>` 看指定 chunk |
| `hot` | Top N 热算子 |
| `search` | 按算子名或 shape 子串搜索 |
| `comm` | 通信算子汇总 |
| `cards` | 卡和默认卡 |
| `chunks` | 比较两个 chunk，使用 `--a`、`--b` |
| `compare-cards` | 跨卡比较，使用 `--cards` 或 `--a/--b` |
| `compare-card-chunks` | 按 chunk 跨卡比较快慢 |
| `instances` / `align` | 算子实例与跨卡对齐 |
| `get-host-apis` | 某张卡 Host API 耗时 Top N 汇总，可用 `--level` 过滤 `acl` / `node` / `communication` |
| `search-host-apis` | 在某张卡按 API 名子串搜索，使用 `--q` |
| `compare-host-apis` | 跨卡比较总耗时或同一 API，使用 `--cards` / `--q` |

常用选项：`--rank <selector>` 选择 ZIP / 目录中的单个 rank，`--model <id|slug>` 指定模型定义，`--card <name|key>` 指定卡，`--top <n>` 限制 Top N，`--level <name>` 过滤 Host API 层级，`--scope current|file` 控制统计范围，`--args '<json>'` 透传原查询 API 参数。完整列表运行 `--help` 或 `--list-actions`。

输出是 JSON：`{ ok, action, input: { file, kind, bytes, form, ranks, selectedRank, model, layers, confidence }, result }`。`result` 中的每个数字都必须带范围解释：

- `input.ranks` 是整个输入中的 rank 数量；`input.selectedRank` 只是当前代表分析的 rank，不要混用。
- `result.overview` 给出模型、层数、`stages`、`chunks`、相位摘要、卡片范围和 `defaultCard`。
- `result.modules` / `result.hot_ops` 等带 `scope`、`card`、`cardKey`、`chunkCount` 时才表示对应统计范围。
- `cards[]` 里的 `pp/tp/ep/dp` 是目录名里的 rank 下标（如 `pp=0/1` 表示 stage 序号），不是并行度；并行规模看 `input` / 目录名含义。
- `scope=file` 或 `scope=current` 只作用于当前代表卡（未传 `--card` 时为 `defaultCard`）；跨卡结论必须用 `compare-cards` / `compare-card-chunks` 并确认各卡 `pp` 相同。
- 热算子并列时按原查询返回顺序列出，回答中应说明“并列”而不是强行区分名次。
- Top N 边界可能截断同耗时并列项；需要确认并列时先把 `--top` 放大（例如 10）再复核。

执行规则：

- 只读取本 `SKILL.md` 和 `analyze.mjs` 的 JSON 输出，不读取原始 CSV、完整 ZIP 或其它大文件。
- 回答必须引用 JSON 里的数值、范围、card、chunk 和 phase，不得自行重算百分比或估算缺失字段。
- 查询返回 `ok=false` 时按其错误回答，不能换一种算法猜结果。
- 用户没有提供数据文件或目录时，明确索要本地 Profiling 路径；没有实际聚合数据时只能给排查步骤和所需证据，不要编造数据或空结果。
- 用户要排查结论时，按本文“排查顺序”“证据规则与常见误判”和“排查输出要求”执行；用户要界面时，可视化能力已独立，不要在本技能里生成 HTML。

## 排查顺序

1. 确认范围：调用 `analyze.mjs --action overview` / `snapshot`，确认模型、层数、阶段、参数（`pp`/`tp`/`dp`/`ep`）、卡数、默认卡、`form` 和当前 `scope`。
2. 先看卡与阶段是否可比：调用 `--action cards` 或 `compare-cards`，检查每张卡的 `pp`、`tp`、`ep`。不同 `pp`（不同 stage）不能直接比较整段 `totalUs`；只有同 stage/同配置的卡才适合做快慢卡对比。
3. 比较同 chunk 下的卡：用 `--action compare-card-chunks`（或比较 `compare-cards` 输出的 `commUs`、`commCount`、算子差异），区分计算、通信、等待与 Host 下发间隙。
4. 再看 chunk 分布：用 `--action chunks`、`modules --chunk <n>`、`hot`，观察差异是否集中在少数 chunk 或少数算子。
5. 定位算子：先用 `--action hot --top N --scope file`；需要具体算子用 `search`、`instances`、`align`。
6. 涉及通信时用 `--action comm`；判断 Host 接口下发时，用 `get-host-apis` 看慢卡/快卡汇总，用 `search-host-apis --q <接口名> --level <层级>` 下钻，再用 `compare-host-apis --q <接口名> --cards <卡列表>` 比较同一接口。

## 证据规则与常见误判

- 每个数字必须带来源范围：卡、chunk、层、phase 或 scope。
- `totalUs` 最大不等于慢卡，更不等于通信瓶颈；先确认同 stage 可比性、调用次数和通信核。
- 同一模型下调用次数差异（例如某卡算子调用次数是另一卡的 3 倍）应归为负载偏斜，不能直接说成“该卡更慢”。
- `commUs=0` / 没有通信算子、没有对比数据时，不能宣称存在通信瓶颈；通信瓶颈需要通信耗时、跨卡同步或对齐证据。
- `api_statistic.csv` 是整个 Profiling 的 Host API 汇总，没有逐次时间，不能按 `align_op` 的序号对应到某一次调用，也不能替代 ftrace 的线程分析。
- 不同卡的 Host API 总耗时接近，不能单独否定按段 `hostGap`；轮转时不同时间段的差异可能互相抵消。
- `aclrtSynchronizeStream` 或名称含 `Synchronize` 的接口可能包含等待设备的时间，不适合直接当作下发耗时。
- 不根据模型名猜测耗时、带宽、MFU 或设备空闲率。
- 区分“已观测事实”和“待验证假设”，假设必须写出需要哪项数据或哪个 `analyze.mjs` 动作来验证。

## 排查输出要求

- 先给结论，再给证据表；每条证据标注卡、chunk、层/phase 和单位。
- 无法确认时写出缺少的数据和下一步查询，不用文字掩盖缺失。
- 只引用 `analyze.mjs` 返回的字段；需要时给出下一步可执行的命令/动作名称（如 `compare-card-chunks`、`modules --chunk 2`、`comm`）。
- 完整排查清单见 `references/triage.md`。

## 强制约束

- 解析、结构识别、统计和查询必须使用 `vendor/` 中的原页面计算代码，禁止在脚本或回答中重写近似公式。
- 只使用 Node.js 标准库；不执行 `npm install`，不启动 Docker、后端或网络服务。
- 输入数据只在本地处理，不把完整 ZIP、全部 CSV 行或全部模型 JSON 读进对话上下文。
- 没有输入数据时直接报错，不生成空壳或伪造实测数据。

## 模型与数据按需加载

- 上下文预算：正常分析只读取本 `SKILL.md`，并直接运行 `analyze.mjs`；不要搜索工作区、历史会话、`.teamai`、`.codex`、旧报告或其它模块目录。
- 轻量模型索引：`vendor/models/index.json`，只包含 11 个模型的 ID、slug、层数、链族和形态标志。
- 单模型定义：`vendor/models/<slug>.json`；传 `--model` 时只加载命中的定义；模型未知时自动识别。
- 多 rank ZIP / 目录：`--rank` 只读取并分析选中的单个 rank，不展开无关大文件。
- Host API：ZIP 或目录中与同一 `kernel_detail*.csv` 同目录的 `api_statistic.csv` 会自动读取；JSON 输入可在 rank 上提供 `api_text`。缺少该文件只影响 Host API 查询，不影响其他查询。
- 原始 CSV 不进入模型上下文；所有输出均为聚合 JSON。

## 错误处理

- `analyze.mjs` 查询错误、无效 card/chunk 或没有数据时输出 `ok=false` 和明确 `error`，退出码非 0。
- 缺少 `--input`：退出码 1，明确提示必须提供输入。
- ZIP 无 `ASCEND_PROFILER_OUTPUT`、无 `kernel_detail*.csv` 或多个 rank 名不匹配：复用原页面错误口径，例如「该目录缺少 kernel_detail*.csv，无法解析」。
- 目录无 `ASCEND_PROFILER_OUTPUT`：明确提示未找到该目录；找到输出目录但无 `kernel_detail*.csv` 时沿用同一错误口径。
- JSON 非法、rank 缺少 CSV/rows、CSV 解析失败或结构组装失败：退出码 1，仅输出可定位的错误。

详细输入格式见 `references/input-format.md`；排查清单见 `references/triage.md`；引擎复用与对拍口径见 `references/engine-and-parity.md`。
