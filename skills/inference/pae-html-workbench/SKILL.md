---
name: pae-html-workbench
description: 当用户想查看 PAE 图表、交互式界面、工作台、把分析结果可视化，或需要按数据组组织 Profiling/服务化日志/请求分布图/实测结果/Host trace 时使用。所有可视化统一从本技能进入；生成单文件 workbench.html，数据只在浏览器本页内存，不上传。
---

# PAE 离线可视化工作台

把原平台的工作台做成单文件离线 HTML：数据组 + 多源挂载 + 五个分析入口。所有文件都在浏览器本地读取，数据只保存在当前页面内存里，刷新后需要重新选择文件。

所有可视化能力（AI 负载分析、显存计算、调度仿真、模型结构、Host 分析）统一由本技能承载，不再提供独立的可视化导航或页面生成技能。用户说“打开界面”“打开工作台”“我想看图”“把结果可视化”或“生成页面”时，使用本技能。

## 生成

```text
node scripts/generate.mjs [--out workbench.html]
```

生成后直接用 Chrome / Edge 打开输出的 HTML。这个 Skill 不需要外部输入，也不依赖原平台、Docker、后端服务或运行时外网。

## 可视化导航

| 用户想看的界面 | 工作台入口 | 需要挂载的数据源 | 能力说明 |
| --- | --- | --- | --- |
| 显存计算 / KV Cache / 并发 / 参数调优 | “显存计算”卡片 | 可选 Profiling 目录 | 打开 KV 计算器；有 Profiling 时尝试用识别出的模型和并行参数预填 |
| AI 负载分析 / 热算子 / 模块耗时 / 多卡差异 | “AI负载分析”卡片 | Profiling 目录 | 使用当前组 Profiling 目录生成原平台同款负载分析界面 |
| vLLM 调度仿真 / TTFT / TPOT / 吞吐 what-if | “调度仿真”卡片 | 请求分布图；可选服务化日志、实测结果 | 以请求分布图作为请求负载，日志补充参数，实测结果作为观测锚点 |
| 模型结构 / 算子路径 | “模型结构分析”卡片 | 无 | 内置 9 个模型定义与 8 份结构数据，不依赖数据组 |
| Host 线程 / 抢占 / 迁移 / CPU 分核 | “Host分析”卡片 | Host CPU 文件 | 把当前组 Host CPU 文件交给内置 Host 分析器解析和展示 |

用户没有提供数据源时，说明工作台对应卡片需要的文件类型并请用户选择本地路径；不要编造模型、耗时、显存、调度或结构结果。

## 数据组与数据源

- Profiling 目录：选择包含 `ASCEND_PROFILER_OUTPUT` 的目录，或多卡 rank 目录的上一层目录
- 服务化日志：vLLM / vLLM-Ascend 启动日志
- 请求分布图：aisbench Plotly HTML
- 实测结果：aisbench 打屏 / 汇总文本
- Host CPU 文件：ftrace、perf script、Chrome tracing JSON、xlsx 或 csv

同一数据组每种数据源挂一份；点击数据组卡片切换当前组，添加和删除只作用于该组。

## 执行规则

1. 统一使用本技能，不要再调用已移除的 `pae-html-scheduler` / `pae-html-model-structure` 独立生成入口。
2. 工作台中的数据只保存在当前页面内存，刷新后需要重新选择文件；不启动在线平台、Docker、npm 服务或运行时外网。
3. 工作台打开后只报告文件路径、已挂载的数据源、关键结果和打开方式；不要把内嵌 HTML 正文读回上下文。
4. 只有明确需要图表、交互界面或工作台时才生成页面；只问数字时按下节直接调用分析技能。

## 只问数字时不打开工作台

- Profiling 数字或排查结论：使用 `pae-html-workload/scripts/analyze.mjs`，需要方法时配合 `pae-profiling-triage`。
- KV / 显存 / 并发：使用 `pae-html-calculator/scripts/analyze.mjs`。
- Host trace 指标：使用 `pae-html-host/scripts/analyze.mjs`。

## 本版不包含

- 访问量统计、意见反馈和右侧在线 AI 助手
- 社区日报在线抓取
- 刷新后的数据组持久化 / 跨会话目录句柄保存
- 离线页面之外的后端、Docker 或网络请求
