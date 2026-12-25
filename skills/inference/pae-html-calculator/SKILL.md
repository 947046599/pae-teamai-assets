---
name: pae-html-calculator
description: 当用户要求生成 KV Cache 等可离线运行的单文件 HTML 计算器、交互式参数页面或计算报告时使用。计算必须调用内置 PAE 引擎，禁止让 AI 手写公式。
---

# PAE HTML 计算器生成

根据用户问题生成单文件 HTML。当前已接入 **KV Cache 计算**；其它能力未接入时不要假装支持。

## 强制规则

- AI 只负责选择能力、收集输入、配置页面标题/控件/展示卡片。
- 禁止在生成脚本或 HTML 中重写显存、KV 池、权重量化、block 或并发公式。
- 所有计算必须调用本 Skill 的 `vendor/kv-engine.bundle.js`。
- 页面样式必须使用 `vendor/kv-style.css`（来自原 `frontend/kv-calculator/assets/style.css`），不要另写一套主题。
- 页面必须保留原图表：显存构成环形图、KV Cache block 分配图、P 节点阶段占用柱状图、输入长度与最大并发趋势折线图，以及 P/D 页签。
- 不依赖 npm、Docker、后端服务或外网；生成的 HTML 必须能离线打开。
- 引擎返回错误时原样说明缺少或不合法的输入，不能猜测结果。

## 生成步骤

1. 先列出内置 KV 预设：
   ```text
   node scripts/generate.mjs --list-presets
   ```
2. 将用户参数与预设匹配。缺少数值参数时先询问；如果用户给的是自定义模型 config，则使用 `config` 字段。
3. 写一个临时 `spec.json`。字段包括：
   - `title`、`subtitle`
   - `preset` 或 `config`
   - `overrides`：覆盖设备、卡数、TP/DP/EP、输入输出长度、并发、KV 精度、实测每卡权重等
   - `controls`：页面显示的输入项
   - `cards`：页面顶部指标卡
4. 执行生成器：
   ```text
   node scripts/generate.mjs --spec spec.json --out kv-cache-<name>.html
   ```
5. 生成器成功后会输出文件路径、引擎版本、hash、可用 KV 和并发。向用户汇报这些关键结果。
6. 如果用户要改参数重新生成，修改 spec 后重新执行生成器，不要手工编辑公式。

## 常用控件与卡片

控件、卡片和 spec 示例见 `references/capabilities.md`，完整示例见 `examples/kv-qwen3.5-27b.spec.json`。

## 参数不足时先问

至少确认：模型或 config、量化、设备、NPU 数量、输入长度、输出长度、并行配置。用户没有提供实测每卡权重时可以留空，由内置 catalog 推导，但结果会标记 `weight_source`，不能把它说成实测值。

## 不做什么

- 不生成新的计算公式。
- 不把用户数据发送到网络。
- 不启动原可视化平台或 Docker。
- 不声称支持尚未接入的调度仿真、Profiling 或 Host 计算能力。
