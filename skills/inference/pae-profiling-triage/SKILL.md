---
name: pae-profiling-triage
description: 当分析昇腾 Profiling 的热算子、快慢卡、通信瓶颈或 chunk 差异，或评审此类分析结论时使用。没有实际聚合数据时只能提供排查方法，不能编造数字。
---

# Profiling 排查方法

本 Skill 提供判断顺序和分析口径。需要真实数字时，直接调用同资产包的 `pae-html-workload/scripts/analyze.mjs` 获取聚合 JSON；不要先生成 HTML，也不要把原始 CSV 读进上下文。

## 上下文预算

- 只读取本 `SKILL.md` 与用户当前提供的聚合结果或单个必要参考文件；不要搜索工作区、历史会话、`.teamai`、`.codex` 或旧 HTML 来寻找数据。
- 缺少实际数据时直接给出排查步骤和所需证据，不扫描整个资产目录补上下文。

## 分析顺序

1. 先确认范围：数据组、模型、层数、chunk、卡数、默认卡和 phase。
2. 先认快慢卡，再判断瓶颈类型。不要只看总耗时均值。
3. 比较同 chunk 下各卡的 `totalUs`、`commUs` 和算子差异，区分计算、通信、等待与 Host 下发间隙。
4. 再看慢卡的 chunk 分布，关注 `slowN`、`dragUs` 和 `dragDur`，判断问题是否集中在少数 chunk。
5. 需要定位算子时再查 `get_hot_ops`、`search_ops`、`get_op_instances` 或 `align_op`。
6. 涉及通信时用 `get_comm`，涉及 Host 接口时用 `get_host_apis` 及比较工具。

## 证据规则

- 每个数字必须带来源范围：卡、chunk、层或 phase。
- 不根据模型名猜测耗时、带宽、MFU 或设备空闲率。
- 没有实际数据时只给排查步骤，不给虚构结论。
- 区分“已观测事实”和“待验证假设”，假设必须说明需要哪项数据验证。

## 常见误区

- 把 `totalUs` 最大直接等同于瓶颈，未检查通信和 Host 间隙。
- 只比较平均值，忽略慢卡和少数 chunk 的长尾。
- 跨数据组借数，或把不同模型版本的数据混在一起比较。
- 只给热算子 Top N，不说明对应的 chunk、卡和层范围。

用户只问热算子、模块、通信、chunk 或多卡差异时，直接运行 `analyze.mjs` 的 `snapshot`、`modules`、`hot`、`comm`、`chunks` 或 `compare-cards` 动作并依据 JSON 回答。只有用户明确要求图表页面时，才使用 `pae-visualization-guide` 选择 `pae-html-workload` 生成离线 HTML。
