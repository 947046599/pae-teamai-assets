---
name: pae-visualization-guide
description: 当用户想打开、查看或使用 PAE AI 负载分析平台的可视化界面，或按问题生成对应的离线 HTML 分析页时使用。
---

# PAE 可视化界面导航

这套资产既服务编码 Agent，也负责把用户带到正确的可视化页面。用户明确说“打开界面”“我想看页面”“在哪里看热算子/显存/调度/Host”时，优先走本 Skill，不要只给分析结论。

## 解析访问地址

1. 优先读取环境变量 `PAE_VISUAL_URL`。
2. 如果它没有设置，向用户询问已部署的平台地址，禁止猜 IP 或端口。
3. 页面地址是：`<PAE_VISUAL_URL>/#<页面路由>`。
4. 当前 Agent 有浏览器工具且用户要求打开时，可以直接打开；没有浏览器工具时输出可点击的 Markdown 链接和操作步骤。
5. 不要声称自己看到了页面或读取了屏幕内容，除非浏览器工具确实返回了页面状态。

## 页面路由

| 用户意图 | 页面路由 | 需要用户做什么 |
|---|---|---|
| 数据集、挂载、整体入口 | `#home` | 先新建数据组，再挂载数据 |
| 热算子、模块、chunk、多卡差异 | `#workload-analysis` | 在工作台挂载 Profiling 目录 |
| KV Cache、显存预算、并发 | `#kv-calculator` | 直接进入，或先挂载 Profiling / 服务化日志做预填 |
| 调度 what-if、TTFT、TPOT | `#vllm-scheduler` | 在工作台挂载调度三源 |
| Host 线程、抢占、迁移 | `#host-analysis` | 选择单个 ftrace / perf / tracing JSON / xlsx 文件 |
| 模型算子路径图 | `#vllm-model-visualize` | 选择模型、版本和分段 |
| 社区日报、最近 PR | `#community-daily` | 直接进入 |
| 使用说明和案例 | `#guide` | 直接进入 |

更细的页面操作见 `references/page-guide.md`。

## 把用户带到正确页面

- 用户只看热算子或慢卡：给出 `<URL>/#workload-analysis`，提醒先到 `#home` 新建数据组并挂载 Profiling 目录。
- 用户问显存：先给 `<URL>/#kv-calculator`。如果当前组已挂载 Profiling 或服务化日志，说明页面会自动预填模型和参数。
- 用户问调度：先给 `<URL>/#vllm-scheduler`，提醒调度仿真依赖工作台挂载的服务化日志、aisbench 分布图和实测结果。
- 用户问 Host：给 `<URL>/#host-analysis`，强调选择单个 trace 文件，不是目录。
- 用户问模型结构：给 `<URL>/#vllm-model-visualize`，提醒按模型、版本、当前段和节点查看算子路径。
- 用户不知道从哪开始：给 `<URL>/#guide`，或先打开 `#home` 建数据组。

## 与编码 Agent 的分工

- 需要人看图表、检查页面、手动挂载数据时，使用可视化界面。
- 需要按问题生成单文件、离线、可交互的 HTML 分析页时，按模块只加载一个生成 Skill：
  - 显存 / KV Cache：`pae-html-calculator`
  - AI 负载 / Profiling：`pae-html-workload`
  - Host 线程调度：`pae-html-host`
  - 模型算子路径：`pae-html-model-structure`
  - vLLM 调度仿真：`pae-html-scheduler`
  - 社区日报 / 使用指南：`pae-html-community-guide`
- 先按用户意图选择一个模块，再读取该 Skill 的轻量索引或单个模型/数据条目；禁止一次性加载所有模块模板、结构 JSON 或大体积 vendor 源码。
- 上下文预算：只加载当前命中的一个 `pae-html-*` Skill；不要搜索旧会话、`.teamai` 历史或其它模块目录来找示例。脚本 stdout 的摘要就是生成结果。
- 用户只说“要计算 KV、我自己填写参数”且未给模型时，直接用 `pae-html-calculator` 的 `--interactive` 一步生成，不要先追问模型或翻模板目录。
- 页面右侧助手用于页面内问答，依赖平台后端配置；编码 Agent 不等于页面右侧助手。
- 需要编码 Agent 参与平台扩展、代码评审、上下文记忆检查时，继续使用对应的平台 Skill。
- 需要本地脚本计算且不需要图形界面时，使用 `pae-local-tools` 和主项目的 `tools/pae-local/`。
- 用户没有提供数据时，先指导其打开界面并挂载数据；不要为了回答而编造数字。
