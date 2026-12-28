---
name: pae-profiling-triage
description: 当分析昇腾 Profiling 的热算子、快慢卡、通信瓶颈、chunk 差异或 Host 下发问题时使用，也用于评审此类分析结论。没有实际聚合数据时只能提供排查方法，不能编造数字。
---

# Profiling 排查方法

本 Skill 提供判断顺序和证据口径。需要真实数字时，直接调用同资产包的 `pae-html-workload/scripts/analyze.mjs` 获取聚合 JSON；不要读取原始 CSV 或自己估算数字。

## 上下文预算

- 只读取本 `SKILL.md`、用户当前提供的数据路径与 `analyze.mjs` 输出的聚合 JSON；不要搜索工作区、历史会话、`.teamai`、`.codex` 或旧报告来找数据。
- 缺少实际数据时只给排查步骤和所需证据，不扫描资产目录补上下文。

## 分析顺序

1. 确认范围：调用 `analyze.mjs --action overview` / `snapshot`，确认模型、层数、阶段、参数（`pp`/`tp`/`dp`/`ep`）、卡数、默认卡、`form` 和当前 `scope`。
2. 先看卡与阶段是否可比：调用 `--action cards` 或 `compare-cards`，检查每张卡的 `pp`、`tp`、`ep`。不同 `pp`（不同 stage）不能直接比较整段 `totalUs`；只有同 stage/同配置的卡才适合做快慢卡对比。
3. 比较同 chunk 下的卡：用 `--action compare-card-chunks`（或比较 `compare-cards` 输出的 `commUs`、`commCount`、算子差异），区分计算、通信、等待与 Host 下发间隙。
4. 再看 chunk 分布：用 `--action chunks`、`modules --chunk <n>`、`hot`，观察差异是否集中在少数 chunk 或少数算子。
5. 定位算子：先用 `--action hot --top N --scope file`；需要具体算子用 `search`、`instances`、`align`。
6. 涉及通信时用 `--action comm`；当前 `pae-html-workload/analyze.mjs` 不提供 Host API 查询动作，若需要判断 Host 接口下发且没有外部数据，应明确说明缺少证据，不要猜测。

## 证据规则与常见误判

- 每个数字必须带来源范围：卡、chunk、层、phase 或 scope。
- `totalUs` 最大不等于慢卡，更不等于通信瓶颈；先确认同 stage 可比性、调用次数和通信核。
- 同一模型下调用次数差异（例如某卡算子调用次数是另一卡的 3 倍）应归为负载偏斜，不能直接说成“该卡更慢”。
- `commUs=0` / 没有通信算子、没有对比数据时，不能宣称存在通信瓶颈；通信瓶颈需要通信耗时、跨卡同步或对齐证据。
- 不根据模型名猜测耗时、带宽、MFU 或设备空闲率。
- 区分“已观测事实”和“待验证假设”，假设必须写出需要哪项数据或哪个 `analyze.mjs` 动作来验证。

## 输出要求

- 先给结论，再给证据表；每条证据标注卡、chunk、层/phase 和单位。
- 无法确认时写出缺少的数据和下一步查询，不用文字掩盖缺失。
- 只引用 `analyze.mjs` 返回的字段；需要时给出下一步可执行的命令/动作名称（如 `compare-card-chunks`、`modules --chunk 2`、`comm`）。
