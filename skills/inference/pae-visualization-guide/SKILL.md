---
name: pae-visualization-guide
description: 当用户想打开、查看或使用 PAE AI 负载分析平台的可视化界面，或询问热算子、显存、调度、Host、模型结构页面入口时使用。
---

# PAE 可视化界面导航

这套资产既服务编码 Agent，也负责把用户带到正确的可视化页面。用户明确说“打开界面”“我想看页面”“在哪里看热算子/显存/调度/Host”时，优先走本 Skill，不要只给分析结论。

## 解析访问地址

1. 优先读取环境变量 `PAE_VISUAL_URL`。
2. 如果它没有设置，向用户询问已部署的平台地址，禁止猜 IP 或端口。
3. 页面地址是：`<PAE_VISUAL_URL>/#<页面路由>`。
4. 当前 Agent 有浏览器工具且用户要求打开时，可以直接打开；没有浏览器工具时输出可点击的 Markdown 链接和操作步骤。
5. 不要声称自己看到了页面或读取了屏幕内容，除非浏览器工具确实返回了页面状态。

## 本机一键启动

用户说“在本机启动可视化界面”“本地打开 PAE”时，优先使用 TeamAI 下发的 `pae-visual-cli`：

1. 先检查 `pae-visual --version`。命令不存在时，提示成员先运行 `teamai packages install` 安装团队包。
2. 运行 `pae-visual doctor`。如果 Node、Docker 或 Git 检查失败，直接报告缺什么，不要继续假装启动成功。
3. 运行 `pae-visual start`。成功以命令输出的地址为准，默认是 `http://127.0.0.1:3000/`。
4. 需要时运行 `pae-visual open` 打开浏览器，或运行 `pae-visual status`、`pae-visual logs --tail 200`、`pae-visual stop`。
5. 如果当前环境还没有安装 npm 包，但有 PAE 主项目源码，可以回退为：
   `node tools/pae-visual-cli/bin/pae-visual.mjs start`
6. 不要把 `pae-visual start` 放进自动钩子或 `postPull`；只在用户明确要求启动时执行。
7. 页面本地查看图表不要求模型配置；只有右侧分析助手需要主项目配置 `OPENAI_BASE_URL`、`OPENAI_API_KEY`、`OPENAI_MODEL`。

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
- 页面右侧助手用于页面内问答，依赖平台后端配置；编码 Agent 不等于页面右侧助手。
- 需要编码 Agent 参与平台扩展、代码评审、上下文记忆检查时，继续使用对应的平台 Skill。
- 需要本地脚本计算且不需要图形界面时，使用 `pae-local-tools` 和主项目的 `tools/pae-local/`。
- 用户没有提供数据时，先指导其打开界面并挂载数据；不要为了回答而编造数字。
