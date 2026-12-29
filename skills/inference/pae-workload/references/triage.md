# Profiling 排查清单

## 输入确认

- 当前数据组与挂载来源是否明确。
- 模型、并行拓扑、层数、chunk 数和卡数是否明确。
- 需要比较的数据是否来自同一模型、同一输入长度和同一统计口径。

## 快慢卡

- 先确认各卡 `pp`/阶段是否一致：不同 `pp`（不同 stage）不能直接比较整段 `totalUs`。
- 同 stage 下再比较各卡总时长与通信时长。
- 再看慢卡在哪些 chunk 上被拉开差距。
- 如果差异集中在少数 chunk，优先检查这些 chunk 的算子实例和通信事件。
- 算子调用次数明显不同属于负载偏斜，不要直接等同于“慢卡”。

## 瓶颈归因

- 计算侧：热算子、相同算子跨卡实例耗时差异。
- 通信侧：通信总时长、通信与计算重叠、慢卡是否同时变慢。
- Host 侧：Host API 下发间隔、等待间隙和 chunk 内空闲。
- `commUs=0` 或没有通信算子、没有横向对比数据时，不能判定通信瓶颈。

## Host API

- 先用 `compare-card-chunks` 确认慢卡以及是否属于 `hostGap`。
- 对慢卡和快卡分别执行 `get-host-apis`，看 Host API 总耗时和 Top N 接口。
- 发现可疑接口后，用 `search-host-apis --q <子串> --level acl|node|communication` 下钻。
- 用 `compare-host-apis --q <接口名> --cards <卡列表>` 比较同一接口在各卡的累计耗时、次数和平均值。
- `api_statistic.csv` 是整段汇总，没有逐次时间，不能按 `align_op` 的序号对应某一次 launch。
- 不同卡的 Host API 总耗时接近，不能单独用来否定按段 `hostGap`；还需结合 `align_op` / `instances` 的开始时间判断是否下发更晚。
- `aclrtSynchronizeStream` 或名称含 `Synchronize` 的接口包含等待设备的语义，不直接当作下发耗时。
- 需要解释线程为什么被推迟时，再使用 `pae-host` 的 ftrace 分析；Host API 汇总本身不提供抢占、D 状态或迁移。

## 输出要求

- 先给结论，再给证据表。
- 每条证据写明卡、chunk、层和单位。
- 无法确认时写出缺少的数据和下一步查询，不要补数字。
