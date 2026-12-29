# Host 分析输入、动作与指标口径

## 入口

```text
node scripts/analyze.mjs --input <trace> --action <summary|threads|thread|pids|cpus> [选项]
node scripts/analyze.mjs --list-actions
node scripts/analyze.mjs --help
```

只依赖 Node.js 标准库，直接读取本地路径并调用 `vendor/host-analyzer.js`，返回结构化 JSON；不生成 HTML、不上传原始 trace。

## 输入格式

| 输入 | 识别方式 |
| --- | --- |
| Linux ftrace | `TASK-PID [CPU] flags TIMESTAMP: EVENT: args`，可无扩展名（如 `cpu_trace_all`） |
| `perf script` | `comm pid [cpu] timestamp: event: args` |
| Chrome / Perfetto tracing JSON | `traceEvents` / `events` / `ftraceEvents` / `systemTraceEvents`；无调度事件时按 CPU 切片估算 |
| 预解析 JSON | `ok: true` 且含 `threads` 数组 |
| gzip / zip | `.gz` 或魔数；zip 取首个匹配文本/JSON 文件 |
| xlsx / xlsm | Host 分析导出表或包含 `comm`、`pid` 列的工作表 |
| csv | UTF-8/UTF-16，支持引号与 Host 表头别名 |

`xls` / `xlsb` 不支持，需要另存为 `xlsx` 或 `csv`。单次最多处理 20,000,000 个有效事件，截断时在 `summary.warnings` 告警。

## 动作与输出限制

- `summary`：返回 `summary` 与 `topThreads`
- `threads`：按 `--sort` 排序的 Top N 线程聚合，可按 `--q` 过滤
- `thread`：匹配线程的指标与 PID 明细（`byCpu`、`preemptBy`、`irqBy`），`--pid-top` 限制 PID 数
- `pids`：Top N PID 明细；`--cpu` 返回该核的 `cpuMetrics`；可按 `--pid`、`--q` 过滤
- `cpus`：按 `byCpu` 汇总每个 CPU 的原始时长/次数/切换/迁移；不汇总百分比

`--top` / `--pid-top` 范围为 `1..200`，防止把完整线程数组输出到上下文。

## 指标口径

线程聚合字段：

- `rank`、`comm`、`pidCount`
- `runningUs`：占用 CPU 的运行时长
- `sleepingUs`：普通睡眠等待时长
- `runnableUs`：wakeup 后或抢占后到再次上 CPU 的可执行等待时长
- `preemptUs` / `preemptCount` / `preemptPct`：`prev_state=R` 被切走至再次调度
- `resourceUs` / `resourceCount` / `resourcePct`：`prev_state=D` 至 wakeup
- `irqUs` / `irqCount` / `irqPct`：占用 CPU 时被硬中断/软中断/嵌套中断累计
- `switches`：作为 `prev` 被 `sched_switch` 切出的次数
- `migrations`：`sched_migrate_task` 加跨 CPU 上线次数

PID 明细还包含：

- `pid`、`tid`、`comm`、`cpus`
- `byCpu`：按 CPU 分桶的同名指标（含百分比）
- `preemptBy`：按等待时长降序最多 8 个抢占来源（`comm`、`pid`、`us`、`count`）
- `irqBy`：按耗时降序最多 8 个中断来源（`name`、`us`、`count`）

`summary` 包含 `durationUs`、`startTs`、`endTs`、`cpuCount`、`cpus`、`eventCount`、`parsedEvents`、`threadCount`、`taskCount`、`warnings`。

## 错误行为

脚本以 `{ "ok": false, "action": "...", "error": "..." }` 输出错误并返回非零退出码：

- 输入不存在、目录或不可读
- 无法识别格式 / 无有效事件
- 表格缺少 `comm`、`pid`
- ZIP/xlsx 损坏或 `.xls` / `.xlsb`
- 参数非法或排序字段不适用于当前动作
