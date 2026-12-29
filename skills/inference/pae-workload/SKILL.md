---
name: pae-workload
description: 分析昇腾 Profiling 的模块、算子、通信、chunk、多卡差异和 Host API；涉及负载或瓶颈排查时使用。
---

# PAE 负载分析

本 Skill 提供纯分析入口：运行 `scripts/analyze.mjs`，直接得到结构化聚合结果并回答；不生成 HTML、不启动页面。

## 首步硬规则

正常分析任务的第一条工具调用必须直接执行下面的命令。命令执行前不得列目录、搜索工作区、读取参考文档、脚本、`vendor`、历史会话或旧报告；只有脚本报错后才定位必要文件。

## 直接分析

```text
node scripts/analyze.mjs --input <data.json|data.zip|data.csv|dir> --action <动作> [选项]
```

`snapshot` 一次返回 `overview`、`phases`、`modules`、`hot_ops`。按问题选择动作：

- 总览：`overview`、`phases`、`cards`
- 明细：`modules`（`--chunk <n>`）、`hot`（`--top <n>`）、`search`（`--q <文本>`）、`comm`
- 对比：`chunks --a <n> --b <n>`、`compare-cards`、`compare-card-chunks`（`--phase prefill|decode`、`--cards <列表>`）
- 实例：`instances --q <文本> --t0 <us> --t1 <us>`、`align --q <文本> --index <n>`
- Host API：`get-host-apis --level acl|node|communication`、`search-host-apis --q <文本>`、`compare-host-apis --cards <列表> --q <文本>`

常用选项：`--rank <selector>`、`--model <id|slug>`、`--card <name|key>`、`--top <n>`、`--scope current|file`、`--args '<json>'`。完整参数运行 `--help` 或 `--list-actions`。

示例：

```text
node scripts/analyze.mjs --input <data> --action snapshot --top 10 --scope file
node scripts/analyze.mjs --input <data> --action instances --q MatMul --t0 100000 --t1 200000
node scripts/analyze.mjs --input <data> --action align --q MatMulV3 --index 2
```

## 输出与范围

输出为 JSON：`{ ok, action, input: { file, kind, bytes, form, ranks, selectedRank, model, layers, confidence }, result }`。

- 回答只引用 JSON 实际返回的字段，不自行重算百分比或补造缺失字段；`ok=false` 时按 `error` 回答。
- `input.ranks` 是输入 rank 总数；`input.selectedRank` 只是当前代表 rank，不要混用。
- 输出带 `scope`、`card`、`cardKey`、`chunkCount` 时，数字只属于该范围；`scope=current|file` 只作用于代表卡或指定卡。
- `cards[]` 的 `pp/tp/ep/dp` 是目录名里的 rank 下标，如 `pp=0/1` 表示 stage 序号，不是并行规模。
- 跨卡结论使用 `compare-cards` 或 `compare-card-chunks`，并确认各卡同 stage/同配置；不同 `pp` 不直接比较整段 `totalUs`。
- 热算子并列按原返回顺序说明；Top N 可能截断并列项，需要时放大 `--top` 复核。

## 排查与结论

- 首次 `analyze.mjs` 返回数据后，若需判断慢卡、快慢卡或瓶颈归因，再按需读取 `references/triage.md`，按其中顺序取证。
- 先给结论，再给证据；每个数字标明 card、chunk、phase/层、scope 和单位。无法确认时写明缺少的数据和下一步动作。
- `totalUs` 最大不等于慢卡；`commUs=0` 或没有对比数据不能判定通信瓶颈；`api_statistic.csv` 是整段汇总，不能代替逐次算子或 ftrace。
- `aclrtSynchronizeStream` 等含 `Synchronize` 的接口可能包含设备等待，不直接当作下发耗时。

## 约束

- 正常只读本 `SKILL.md` 和 `analyze.mjs` JSON 输出；按需读取 `references/triage.md`、`input-format.md`、`engine-and-parity.md`，不要读取原始 CSV、完整 ZIP、`vendor/`、历史会话或旧报告。
- 没有输入数据时直接索要本地 Profiling 路径；没有实测结果不编造数字，只给排查方法。
- 只使用 Node.js 标准库，离线运行；不执行 `npm install`、Docker、后端或网络请求。计算失败时按 JSON `error` 回答。
- 本 Skill 不生成 HTML；需要图表或交互界面时使用 `pae-html-workbench`。
