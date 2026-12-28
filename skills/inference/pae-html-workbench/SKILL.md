---
name: pae-html-workbench
description: 当用户想要离线工作台、在本地按数据组组织 Profiling/服务化日志/请求分布图/实测结果/Host trace，或从工作台打开 AI 负载分析、显存计算、调度仿真、模型结构、Host 分析时使用。所有可视化统一从本工作台进入；生成单文件 workbench.html，数据只在浏览器本页内存，不上传。
---

# PAE 离线工作台

把原平台的工作台做成单文件离线 HTML：数据组 + 多源挂载 + 五个分析入口。所有文件都在浏览器本地读取，数据只保存在当前页面内存里，刷新后需要重新选择文件。

所有可视化能力（AI 负载分析、显存计算、调度仿真、模型结构、Host 分析）统一由本工作台承载，不再提供独立的页面生成技能。

## 生成

```text
node scripts/generate.mjs [--out workbench.html]
```

生成后直接用 Chrome / Edge 打开输出的 HTML。这个 Skill 不需要外部输入，也不依赖原平台、Docker、后端服务或运行时外网。

## 数据组与数据源

- Profiling 目录：选择包含 `ASCEND_PROFILER_OUTPUT` 的目录，或多卡 rank 目录的上一层目录
- 服务化日志：vLLM / vLLM-Ascend 启动日志
- 请求分布图：aisbench Plotly HTML
- 实测结果：aisbench 打屏 / 汇总文本
- Host CPU 文件：ftrace、perf script、Chrome tracing JSON、xlsx 或 csv

同一数据组每种数据源挂一份；点击数据组卡片切换当前组，添加和删除只作用于该组。

## 功能卡片

- AI 负载分析：使用当前组 Profiling 目录，生成原平台同款负载分析界面
- 显存计算：打开 KV 计算器；当前组挂载了 Profiling 时尝试用识别出的模型和并行参数预填
- 调度仿真：使用当前组请求分布图作为请求负载，服务化日志补充参数，实测结果作为观测锚点
- 模型结构分析：内置 9 个模型定义与 8 份结构数据，不依赖数据组
- Host 分析：把当前组 Host CPU 文件交给内置 Host 分析器解析和展示

## 本版不包含

- 访问量统计、意见反馈和右侧在线 AI 助手
- 社区日报在线抓取
- 刷新后的数据组持久化 / 跨会话目录句柄保存
- 离线页面之外的后端、Docker 或网络请求
