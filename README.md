# PAE TeamAI 能力资产包

本仓库把 [PAE 平台](https://gitcode.com/Eco-Sphere/pae-agent-platform) 面向程序员的分析能力沉淀为 TeamAI 资产，供 Codex、Claude 等 CLI Agent 直接复用。计算与解析全部来自随资产打包的原平台源码快照，不要求部署在线平台、Docker 或后端服务。

资产只覆盖平台的使用能力：Profiling 负载分析与排查、KV Cache / 显存计算、调度仿真、Host trace 分析、模型结构可视化及离线 HTML 生成。平台自身开发相关的内容（助手上下文记忆、平台扩展、评审 Agent、扩展工作流）不属于本资产包。`pae-calculator`、`pae-workload`、`pae-host` 已剥离 HTML 生成，只保留 Agent 可直接调用的分析能力；所有可视化入口统一由 `pae-html-workbench` 承载。

## 目录

```text
.
├─ teamai.yaml
├─ manifest/
│  ├─ roles.yaml                      # 角色及其命名空间
│  └─ projects.yaml                   # 项目及其命名空间
└─ skills/
   └─ inference/                      # 推理同学角色：平台能力技能
      ├─ pae-calculator/              # KV Cache / 显存计算（纯数值）
      ├─ pae-workload/                # Profiling 负载分析与排查（纯分析）
      ├─ pae-host/                    # Host 线程调度分析（纯分析）
      └─ pae-html-workbench/          # 离线工作台：数据组 + 全部可视化入口
```

## 能力清单

- `pae-calculator`：KV Cache / 显存计算。`scripts/analyze.mjs` 直接返回模型、显存预算链、KV 池与并发 JSON，内置 85 个模型模板与 186 个权重变体；不生成 HTML。
- `pae-workload`：解析昇腾 Profiling（目录 / CSV / JSON / ZIP），`scripts/analyze.mjs` 返回模型、层数、模块耗时、热算子、通信、chunk、多卡差异以及 Host API 汇总/搜索/跨卡对比结果，并内置快慢卡、通信瓶颈、chunk 差异的排查顺序和证据规则；不生成 HTML。
- `pae-host`：解析 ftrace、perf script、Chrome tracing JSON、xlsx / csv 等 Host CPU trace；`scripts/analyze.mjs` 直接返回摘要、Top 线程、线程/PID 明细与 CPU 分核聚合 JSON；不生成 HTML。
- `pae-html-workbench`：单文件离线工作台，也是全部可视化能力和可视化导航的统一入口。页面内新建数据组，挂载 Profiling 目录、服务化日志、请求分布图、实测结果和 Host CPU 文件，再从工作台打开 AI 负载分析、显存计算、调度仿真、模型结构或 Host 分析；数据只保存在当前页内存，刷新后需要重新选择。调度仿真与模型结构页面已内嵌在工作台中，不再提供独立 HTML 生成技能。

所有离线页面均不依赖 npm 包、Docker、后端服务或运行时外网。Agent 先按意图只选一个 Skill，再读取该 Skill 的轻量索引或单条数据；禁止一次加载全部模板、模型结构或完整 vendor 源码。纯数字或结论问题优先使用对应 Skill 的 `analyze.mjs`，只有确实需要交互页面时才生成 HTML。

## 清单与下发

- `manifest/roles.yaml` 定义角色 `inference`，它接收 `skills/inference/` 下的全部平台能力 Skill。
- `manifest/projects.yaml` 保留项目 `pae` 供 `teamai projects set pae` 激活，不再附带平台研发资产。
- 成员通过 `teamai roles set inference` 或在接入时选择 `inference` 角色获得全部能力 Skill；成员实际收到角色命名空间与当前激活项目命名空间的并集。

## 使用方式

本仓库本身就是 TeamAI 团队资产仓库。成员按以下命令接入并下发能力 Skill：

```bash
teamai init https://github.com/947046599/pae-teamai-assets --role inference --project pae
teamai pull
```

`teamai init` 完成仓库克隆和成员注册，技能会在下一次会话启动或执行 `teamai pull` 后下发。首次接入也可以省略 `--role` 和 `--project`，按交互提示选择 `inference` 与 `pae`；需要切换项目上下文时执行 `teamai projects set pae`。各 Skill 的脚本只使用 Node.js 标准库，输入本地文件路径后即可离线运行。
