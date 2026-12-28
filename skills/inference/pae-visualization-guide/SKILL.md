---
name: pae-visualization-guide
description: 当用户想查看 PAE 的图表、交互式界面、工作台或把分析结果可视化时使用。所有可视化统一通过 pae-html-workbench 进入；不再提供独立的页面生成技能。
---

# PAE 离线可视化导航

PAE 的可视化入口统一为单文件离线工作台 `pae-html-workbench`。用户说“打开界面”“打开工作台”“我想看图”“把结果可视化”或“生成页面”时，读取 `pae-html-workbench/SKILL.md`，运行其生成器并按其中的方式打开工作台。

## 功能与数据源对应

| 用户想看的界面 | 工作台入口 | 需要挂载的数据源 |
| --- | --- | --- |
| 显存计算 / KV Cache / 并发 / 参数调优 | “显存计算”卡片 | 可选 Profiling 目录用于预填模型与并行参数 |
| AI 负载分析 / 热算子 / 模块耗时 / 多卡差异 | “AI负载分析”卡片 | Profiling 目录 |
| vLLM 调度仿真 / TTFT / TPOT / 吞吐 what-if | “调度仿真”卡片 | 请求分布图（可选服务化日志、实测结果） |
| 模型结构 / 算子路径 | “模型结构分析”卡片 | 无，内置全部模型定义 |
| Host 线程 / 抢占 / 迁移 / CPU 分核 | “Host分析”卡片 | Host CPU 文件 |

## 执行规则

1. 统一使用 `pae-html-workbench`，不要再调用已移除的 `pae-html-scheduler` / `pae-html-model-structure` 独立生成入口。
2. 工作台中的数据只保存在当前页面内存，刷新后需要重新选择文件；不启动在线平台、Docker、npm 服务或运行时外网。
3. 用户没有提供数据源时，说明工作台对应卡片需要的文件类型并请用户选择本地路径；不要编造模型、耗时、显存、调度或结构结果。
4. 工作台打开后只报告文件路径、已挂载的数据源、关键结果和打开方式；不要把内嵌 HTML 正文读回上下文。

## 只问数字时不打开工作台

- Profiling 数字或排查结论：使用 `pae-html-workload/scripts/analyze.mjs`，需要方法时配合 `pae-profiling-triage`。
- KV / 显存 / 并发：使用 `pae-html-calculator/scripts/analyze.mjs`。
- Host trace 指标：使用 `pae-html-host/scripts/analyze.mjs`。
- 只有明确需要图表、交互界面或工作台时才打开 `pae-html-workbench`。
