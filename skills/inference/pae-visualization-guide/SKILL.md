---
name: pae-visualization-guide
description: 当用户想查看 PAE 的图表、交互式界面或把分析结果可视化时使用。团队不依赖在线平台，所有可视化都由对应的 pae-html-* Skill 生成可离线打开的单文件 HTML。
---

# PAE 离线可视化导航

PAE 不假设存在已部署网页。用户说“打开界面”“我想看图”“把结果可视化”“生成页面”时，不查找 URL、不猜 IP 或端口，也不引导到页面右侧助手；直接选择对应的 `pae-html-*` Skill，生成可离线打开的单文件 HTML。

## 按问题选择生成 Skill

| 用户想看的可视化 | 使用 Skill | 典型输入 |
| --- | --- | --- |
| 显存占用、KV Cache、并发、参数调优 | `pae-html-calculator` | 未指定模型时用 `--interactive`；指定模型时用模板 |
| 热算子、模块耗时、chunk、多卡负载 | `pae-html-workload` | Profiling JSON、CSV 或 ZIP |
| vLLM 调度 what-if、TTFT、TPOT | `pae-html-scheduler` | 调度 JSON 或 aisbench HTML |
| Host 线程、抢占、迁移、CPU 分核 | `pae-html-host` | ftrace、perf script、Chrome JSON、xlsx 或 csv |
| 模型结构、算子路径、输入输出关系 | `pae-html-model-structure` | 模型 ID |

## 执行规则

1. 先根据上表只选一个目标生成 Skill，再完整读取该 Skill 的 `SKILL.md`。
2. 禁止一次加载多个 `pae-html-*` Skill、完整目录、全部模板或大体积 vendor 源码。
3. 所有数据在本地处理。生成页不得依赖在线平台、Docker、npm 服务或运行时外网。
4. 用户没有提供输入数据时，说明该页面需要的文件类型并请用户提供本地路径；不要编造模型、耗时、显存或调度结果。
5. 只有 KV 交互计算器允许在没有具体数据和指定模型时直接运行 `--interactive`。
6. 生成完成后只需报告输出 HTML 路径、关键计算结果和打开方式，不要把 HTML 正文读回上下文。

## 只问数字时不生成 HTML

用户只问 Profiling 的模型、层数、模块耗时、热算子、通信、chunk 或多卡差异时，不要进入 HTML 生成流程。直接使用 `pae-html-workload/scripts/analyze.mjs` 返回结构化 JSON，再按 JSON 回答。

用户只问 KV、显存、并发或参数覆盖结果时，同样不要生成 HTML。直接使用 `pae-html-calculator/scripts/analyze.mjs` 返回结构化 JSON。

## 与直接分析脚本的分工

- 用户要图形界面、交互式调参或可交付报告时，生成 HTML。
- 用户只要聚合结果、Top N 或 JSON 时，直接使用对应 Skill 的 `analyze.mjs`（`pae-html-calculator`、`pae-html-workload`），不要为了纯文本需求额外生成 HTML。
- 原有线上页面源码仅作为计算逻辑和视觉样式的校验基准，不作为团队使用入口。
