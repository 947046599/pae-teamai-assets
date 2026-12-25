# PAE TeamAI 资产包

本仓库把 PAE 平台中适合团队复用的知识、约束和工作流沉淀为 TeamAI 资产。可视化界面、浏览器运行时和 Docker 部署保留在主项目 [pae-agent-context-memory](https://github.com/947046599/pae-agent-context-memory) 中。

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
- `pae-html-calculator` 根据问题生成单文件离线计算 HTML，当前接入主项目的 KV Cache 引擎，并内置原网站 12 个家族、85 个可见模型的默认参数模板。
- 模板索引位于 `skills/inference/pae-html-calculator/catalog/index.json`，单个模型默认配置位于 `catalog/templates/<id>.json`。Agent 先按轻量索引筛选，再只加载命中的单个模板；完整模板目录不会一次性进入上下文或生成 HTML。

## 与运行时 Skill 的区别

- 主项目的 `skills/` 是浏览器右侧分析助手使用的运行时 Skill，依赖 `PA.query`。
- 本仓库的 `skills/` 是 TeamAI 下发给 CLI Agent 的静态 Skill，不直接调用浏览器对象。
- 需要真正执行计算时，使用主项目的 `tools/pae-local/` 提供的本地 MCP/CLI，把计算结果交给模型。

## 使用方式

本仓库本身就是 TeamAI 团队资产仓库。成员执行 `teamai init https://github.com/947046599/pae-teamai-assets` 接入后，按 `manifest/roles.yaml` 和 `manifest/projects.yaml` 下发资源。`skills/pae/pae-local-tools/references/mcp-template.yaml` 含 `__PAE_REPO__` 和 `__PAE_ROOTS__` 占位符，使用前替换为实际仓库路径和允许访问的数据目录。
