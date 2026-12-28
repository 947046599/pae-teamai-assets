---
name: pae-visualization-guide
description: 当用户想查看 PAE 的图表、交互式界面或把分析结果可视化时使用。纯分析能力已与界面生成拆分；当前调度仿真和模型结构有独立离线页面生成技能，显存/负载/Host 的离线页面通过 pae-html-workbench 打开。
---

# PAE 离线可视化导航

PAE 不假设存在已部署网页。用户说“打开界面”“我想看图”“把结果可视化”“生成页面”时，不查找 URL、不猜 IP 或端口；选择对应的可视化技能生成或打开离线单文件页面。

## 按需求选择

| 用户想看的可视化 | 使用技能 | 说明 |
| --- | --- | --- |
| 显存占用、KV Cache、并发、参数调优 | `pae-html-workbench` | 在离线工作台挂载/选择数据组后打开“显存计算”卡片 |
| 热算子、模块耗时、chunk、多卡负载 | `pae-html-workbench` | 挂载 Profiling 数据组后打开“AI 负载分析”卡片 |
| Host 线程、抢占、迁移、CPU 分核 | `pae-html-workbench` | 挂载 Host CPU 文件后打开“Host分析”卡片 |
| vLLM 调度 what-if、TTFT、TPOT | `pae-html-scheduler` | 独立页面生成技能：`scripts/generate.mjs` |
| 模型结构、算子路径、输入输出关系 | `pae-html-model-structure` | 独立页面生成技能：`scripts/generate.mjs --model <id>` |

显存 / 负载 / Host 的独立 HTML 导出能力已从对应分析技能剥离，后续可独立拆分；当前页面入口由 `pae-html-workbench` 承载。

## 执行规则

1. 先按上表只选择目标技能，再完整读取该技能 `SKILL.md`。
2. 禁止一次加载多个技能、完整模板目录或大体积 vendor 源码。
3. 所有数据在本地处理，页面不得依赖在线平台、Docker、npm 服务或运行时外网。
4. 用户没有提供数据时，说明所需文件类型并请用户提供本地路径；不要编造模型、耗时、显存或调度结果。
5. 只有 `pae-html-scheduler` / `pae-html-model-structure` 的页面生成入口按各自 `SKILL.md` 执行；工作台入口按 `pae-html-workbench` 执行。
6. 生成/打开页面后只报告输出路径、关键结果和打开方式，不要把 HTML 正文读回上下文。

## 只问数字时不进入可视化

- Profiling 的模型、层数、模块耗时、热算子、通信、chunk 或多卡差异：直接用 `pae-html-workload/scripts/analyze.mjs` 返回 JSON 回答。
- KV、显存、并发或参数覆盖结果：直接用 `pae-html-calculator/scripts/analyze.mjs` 返回 JSON 回答。
- Host trace 线程、抢占、资源等待、中断、迁移：直接用 `pae-html-host/scripts/analyze.mjs` 返回 JSON 回答。
- 只有用户明确要图表、交互页面或可交付报告时才进入可视化工序。
