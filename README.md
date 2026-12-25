# PAE TeamAI 资产包

本仓库把 PAE 平台中适合团队复用的知识、约束和工作流沉淀为 TeamAI 资产。可视化界面、浏览器运行时和 Docker 部署保留在主项目 [pae-agent-context-memory](https://github.com/947046599/pae-agent-context-memory) 中。

## 目录

```text
.
├─ roles/
│  └─ inference/                      # 下发给推理同学角色
│     └─ skills/
│        └─ pae-profiling-triage/
│           ├─ SKILL.md
│           └─ references/triage.md
└─ projects/
   └─ pae/                            # 下发给 AI 负载分析平台项目
      ├─ skills/
      │  ├─ pae-platform-extension/
      │  ├─ pae-context-memory/
      │  └─ pae-local-tools/
      ├─ rules/
      │  ├─ pae-data-boundary.md
      │  └─ pae-extension-contract.md
      ├─ agents/
      │  └─ pae-reviewer.yaml
      └─ workflows/
         └─ pae-add-capability/
```

- `roles/<角色>/` 放按角色分配的资源；当前只有 `roles/inference/`。
- `projects/<项目>/` 放按项目分配的资源；当前只有 `projects/pae/`。
- 角色包和项目包内部再按 `skills/`、`rules/`、`agents/`、`workflows/` 分类。
- 架构、上下文记忆、扩展约定和数据边界文档收在对应 Skill 的 `references/` 中。
- 本地 MCP 模板收在 `pae-local-tools/references/mcp-template.yaml`。

## 与运行时 Skill 的区别

- 主项目的 `skills/` 是浏览器右侧分析助手使用的运行时 Skill，依赖 `PA.query`。
- 本仓库的 `skills/` 是 TeamAI 下发给 CLI Agent 的静态 Skill，不直接调用浏览器对象。
- 需要真正执行计算时，使用主项目的 `tools/pae-local/` 提供的本地 MCP/CLI，把计算结果交给模型。

## 使用方式

本仓库是独立维护的最小资产结构，不自动修改现有 TeamAI 团队仓库。发布时把 `roles/<角色>/` 对应到角色命名空间，把 `projects/<项目>/` 对应到项目命名空间。`projects/pae/skills/pae-local-tools/references/mcp-template.yaml` 含 `__PAE_REPO__` 和 `__PAE_ROOTS__` 占位符，使用前替换为实际仓库路径和允许访问的数据目录。
