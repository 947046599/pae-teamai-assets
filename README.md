# PAE TeamAI 资产包

本仓库把 PAE 平台中适合团队复用的知识、约束、工作流和页面生成能力沉淀为 TeamAI 资产。原在线可视化平台、浏览器运行时和 Docker 部署保留在主项目 [pae-agent-context-memory](https://github.com/947046599/pae-agent-context-memory)；TeamAI 资产内置各页面的原逻辑，可按需生成可离线打开的单文件 HTML。

## 目录

```text
.
├─ teamai.yaml
├─ manifest/
│  ├─ roles.yaml                      # 角色及其命名空间
│  └─ projects.yaml                   # 项目及其命名空间
├─ skills/
│  ├─ inference/                      # 推理同学角色
│  │  ├─ pae-html-calculator/
│  │  ├─ pae-html-community-guide/
│  │  ├─ pae-html-host/
│  │  ├─ pae-html-model-structure/
│  │  ├─ pae-html-scheduler/
│  │  ├─ pae-html-workload/
│  │  ├─ pae-profiling-triage/
│  │  └─ pae-visualization-guide/
│  └─ pae/                            # AI 负载分析平台项目
│     ├─ pae-platform-extension/
│     ├─ pae-context-memory/
│     └─ pae-local-tools/
├─ rules/
│  └─ pae/
│     ├─ pae-data-boundary.md
│     └─ pae-extension-contract.md
├─ agents/
│  └─ pae/
│     └─ pae-reviewer.yaml
└─ workflows/
   └─ pae/
      └─ pae-add-capability/
```

- `manifest/roles.yaml` 定义角色 `inference`，它接收 `skills/inference/`，包括分析排查方法和可视化界面导航。
- `manifest/projects.yaml` 定义项目 `pae`，它接收 `skills/pae/`、`rules/pae/`、`agents/pae/` 和 `workflows/pae/`。
- 成员通过 `teamai roles set inference` 或在团队清单中分配角色；PAE 工作区通过 `teamai projects set pae` 激活项目。
- 成员实际收到角色命名空间与当前激活项目命名空间的并集。
- 架构、上下文记忆、扩展约定和数据边界文档收在对应 Skill 的 `references/` 中。
- 本地 MCP 模板收在 `pae-local-tools/references/mcp-template.yaml`。
- `pae-visualization-guide` 读取 `PAE_VISUAL_URL`，给用户生成带页面 hash 的可视化入口和操作步骤。
- `pae-html-calculator`：KV Cache / 显存计算，内置 12 个家族、85 个可见模型的模板与 checkpoint 权重摘要，支持 TP/EP/DSA CP/spec 动态重切片；未指定模型时用 `--interactive` 一步生成带模型选择器的交互页。
- `pae-html-workload`：AI 负载分析，支持 JSON、CSV、Profiling ZIP、多 rank 索引、模型按链族裁剪与离线 Canvas/表格对拍。
- `pae-html-scheduler`：vLLM 调度仿真，支持 JSON / aisbench HTML 输入、覆盖参数、全量交互指标与离线运行。
- `pae-html-host`：Host 线程调度分析，支持 ftrace、perf script、Chrome JSON、xlsx/csv、gzip/zip 与离线交互。
- `pae-html-model-structure`：模型算子路径图，按单模型 ID 加载定义与布局，离线内联 X6。
- `pae-html-community-guide`：社区日报真实快照与使用说明/案例页，生成单文件离线 HTML。
- 所有离线页面均不依赖 npm 包、Docker、后端服务或运行时外网。Agent 先按意图只选一个 Skill，再读取该 Skill 的轻量索引或单条数据；禁止一次加载全部 85 个 KV 模板、全部模型结构或完整 vendor 源码。

## 与运行时 Skill 的区别

- 主项目的 `skills/` 是浏览器右侧分析助手使用的运行时 Skill，依赖 `PA.query`。
- 本仓库的 `skills/` 是 TeamAI 下发给 CLI Agent 的 Skill；离线生成 Skill 通过 Node 标准库脚本读取本地输入并调用随资产打包的原页面引擎，不依赖原平台或浏览器对象。
- 需要命令行聚合结果时可使用主项目的 `tools/pae-local/`；需要交付可交互页面时，使用对应的 `pae-html-*` Skill。

## 使用方式

本仓库本身就是 TeamAI 团队资产仓库。成员执行 `teamai init https://github.com/947046599/pae-teamai-assets` 接入后，按 `manifest/roles.yaml` 和 `manifest/projects.yaml` 下发资源。`skills/pae/pae-local-tools/references/mcp-template.yaml` 含 `__PAE_REPO__` 和 `__PAE_ROOTS__` 占位符，使用前替换为实际仓库路径和允许访问的数据目录。
