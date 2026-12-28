# PAE TeamAI 能力资产包

本仓库把 [PAE 平台](https://gitcode.com/Eco-Sphere/pae-agent-platform) 面向程序员的分析能力沉淀为 TeamAI 资产，供 Codex、Claude 等 CLI Agent 直接复用。计算与解析全部来自随资产打包的原平台源码快照，不要求部署在线平台、Docker 或后端服务。

资产只覆盖平台的使用能力：Profiling 负载分析、KV Cache / 显存计算、调度仿真、Host trace 分析、模型结构可视化及离线 HTML 生成。平台自身开发相关的内容（助手上下文记忆、平台扩展、评审 Agent、扩展工作流）不属于本资产包。`pae-html-calculator`、`pae-html-workload`、`pae-html-host` 已剥离 HTML 生成，只保留 Agent 可直接调用的分析能力；可视化入口由独立可视化技能与 `pae-html-workbench` 承载（`pae-html-` 前缀为兼容保留的历史名）。

## 目录

```text
.
├─ teamai.yaml
├─ manifest/
│  ├─ roles.yaml                      # 角色及其命名空间
│  └─ projects.yaml                   # 项目及其命名空间
└─ skills/
   └─ inference/                      # 推理同学角色：平台能力技能
      ├─ pae-html-calculator/         # KV Cache / 显存计算
      ├─ pae-html-workload/           # Profiling 负载分析
      ├─ pae-html-scheduler/          # vLLM 调度仿真
      ├─ pae-html-host/               # Host 线程调度分析
      ├─ pae-html-model-structure/    # 模型算子路径图
      ├─ pae-html-workbench/          # 离线工作台：数据组 + 多分析入口
      ├─ pae-profiling-triage/        # Profiling 排查口径
      └─ pae-visualization-guide/     # 离线可视化导航
```

## 能力清单

- `pae-html-calculator`：KV Cache / 显存计算。`scripts/analyze.mjs` 直接返回模型、显存预算链、KV 池与并发 JSON，内置 85 个模型模板与 186 个权重变体；不生成 HTML。
- `pae-html-workload`：解析昇腾 Profiling（CSV / JSON / ZIP），`scripts/analyze.mjs` 返回模型、层数、模块耗时、热算子、通信、chunk 与多卡差异聚合结果；不生成 HTML。
- `pae-html-scheduler`：vLLM / vllm-ascend 请求调度仿真，支持 JSON 与 aisbench HTML 输入，按参数覆盖输出 TTFT / TPOT / 吞吐 what-if 页面。
- `pae-html-host`：解析 ftrace、perf script、Chrome tracing JSON、xlsx / csv 等 Host CPU trace；`scripts/analyze.mjs` 直接返回摘要、Top 线程、线程/PID 明细与 CPU 分核聚合 JSON；不生成 HTML。
- `pae-html-model-structure`：按模型 ID 生成算子路径图离线 HTML，内置 9 个模型定义与 8 份结构数据，页面内可切换模型与版本。
- `pae-html-workbench`：单文件离线工作台。页面内新建数据组，挂载 Profiling 目录、服务化日志、请求分布图、实测结果和 Host CPU 文件，再从工作台打开 AI 负载分析、显存计算、调度仿真、模型结构或 Host 分析；数据只保存在当前页内存，刷新后需要重新选择。
- `pae-profiling-triage`：Profiling 排查顺序与证据口径（先认快慢卡，再区分计算、通信与 Host 下发），不提供虚构数字。
- `pae-visualization-guide`：按用户想看的图表或接口选择可视化技能（调度仿真、模型结构或离线工作台）；计算器/负载分析/Host 的离线页面当前由 `pae-html-workbench` 提供入口。

所有离线页面均不依赖 npm 包、Docker、后端服务或运行时外网。Agent 先按意图只选一个 Skill，再读取该 Skill 的轻量索引或单条数据；禁止一次加载全部模板、模型结构或完整 vendor 源码。纯数字或结论问题优先使用对应 Skill 的 `analyze.mjs`，只有确实需要交互页面时才生成 HTML。

## 清单与下发

- `manifest/roles.yaml` 定义角色 `inference`，它接收 `skills/inference/` 下的全部平台能力 Skill。
- `manifest/projects.yaml` 保留项目 `pae` 供 `teamai projects set pae` 激活，不再附带平台研发资产。
- 成员通过 `teamai roles set inference` 或在接入时选择 `inference` 角色获得全部能力 Skill；成员实际收到角色命名空间与当前激活项目命名空间的并集。

## 使用方式

本仓库本身就是 TeamAI 团队资产仓库。成员执行 `teamai init https://github.com/947046599/pae-teamai-assets` 接入后，按 `manifest/roles.yaml` 下发能力 Skill；需要标记项目上下文时执行 `teamai projects set pae`。各 Skill 的脚本只使用 Node.js 标准库，输入本地文件路径后即可离线运行。
