# 能力、输入与指标口径

## 入口

```text
node scripts/analyze.mjs --input <trace> --action <summary|threads|thread|pids|cpus> [选项]
node scripts/generate.mjs --input <trace> --out <html> [--top N]
node scripts/generate.mjs --help
```

`scripts/analyze.mjs` 是纯分析入口：只依赖 Node.js 标准库，直接读取本地路径，通过内置 `vendor/host-analyzer.js` 解析，返回结构化 JSON（`summary`、`threads`、`thread`、`pids` 或 `cpus`），不生成 HTML。所有数字都来自原分析器，不重写公式。

`scripts/analyze.mjs` 返回的 `summary` 包含总体摘要和 Top N 线程；`threads` 按指定指标返回 Top N 线程；`thread` 返回匹配线程的聚合指标和 PID 明细（含 `byCpu`、`preemptBy`、`irqBy`）；`pids` 返回 Top N PID，可选 `--cpu` 看单核；`cpus` 按 CPU 核汇总 `byCpu` 中的原始时长/次数/切换/迁移字段。所有动作都限制 `--top`（1..200）。

`scripts/generate.mjs` 只依赖 Node.js 标准库。它直接读取 `--input` 指向的本地路径，通过内置 `vendor/host-analyzer.js` 解析，再把原 CSS、格式化、图表、离线交互脚本和本次分析结果内联到单个 HTML。

`--top N` 默认 `10`。它设置页面首次打开时的线程列表显示数量，并传给原分析器的 `topN` 参数；`N` 必须是 1 到 1,000,000 的正整数。分析结果中仍保留全部线程，用户可以在页面左上角把“列表”切回“全部线程”，因此不会因 `N` 较小而丢失离线查看能力。对于原表格解析器固定返回 10 个 Top 图表项的 `.xlsx` / `.csv`，生成器保持原分析器结果不变，只改变页面初始列表数量。

## 输入格式

支持以下本地输入：

| 输入 | 识别方式 | 说明 |
|------|----------|------|
| Linux ftrace 文本 | 行格式 `TASK-PID [CPU] flags TIMESTAMP: EVENT: args` | 可无扩展名，如 `cpu_trace_all` |
| `perf script` 文本 | 行格式 `comm pid [cpu] timestamp: event: args` | 与 ftrace 同一事件口径 |
| Chrome / Perfetto tracing JSON | JSON 对象或数组，读取 `traceEvents`、`events`、`ftraceEvents`、`systemTraceEvents` | 支持 `sched_switch` 等调度事件；无调度事件时支持 `cpu`/`sched`/`thread` 类别的 X/B 切片估算 |
| 预解析 JSON | `ok: true` 且含 `threads` 数组 | 原页面可直接渲染的结果结构 |
| gzip | `.gz` 或 gzip 魔数 | 解压后按文本/JSON 识别 |
| zip | `.zip` 或 zip 魔数 | 取首个 `.txt/.log/.json/.ftrace/.trace` 文件；没有匹配时取首个非目录文件 |
| Excel | `.xlsx` / `.xlsm`，或 zip 内含 `[Content_Types].xml` / `xl/` | 读取工作表与 `sharedStrings.xml`；必须是 Host 分析导出表或包含 `comm`、`pid` 列 |
| CSV | `.csv` | UTF-8/UTF-16 文本，支持引号转义与 Host 表头别名 |

原分析器最多处理 20,000,000 个有效事件；超过时会截断并在结果 `summary.warnings` 中写入告警。`.xls` / `.xlsb` 不在支持范围内，需要用户另存为 `.xlsx` 或 `.csv`。

## 解析事件

原分析器按事件名末尾归一（去掉命名空间前缀）识别：

- `sched_switch` / `sched_switch_prev`：读取 `prev_comm`、`prev_pid`、`prev_state`、`next_comm`、`next_pid`；
- `sched_wakeup` / `sched_waking` / `sched_wakeup_new`：读取目标 `comm`、`pid`；
- `sched_migrate_task`：读取 `comm`、`pid`、`orig_cpu`、`dest_cpu`；
- `irq_handler_entry` / `softirq_entry` / `nmi_handler_entry`：读取 `name` / `action` / `irq`；
- `irq_handler_exit` / `softirq_exit` / `nmi_handler_exit`：关闭所在 CPU 的中断栈；
- 其它识别到的事件仍会推进当前 CPU 时间。

`prev_state` 支持 `R`、`D`、`S` 及数字状态位：`0` 视为 `R`，`2` 位视为 `D`，`1` 位视为 `S`。idle/swapper（`pid=0`、`swapper*`、`<idle>`、`idle`）不进入线程汇总。

## 输出指标

每个线程对象包含：

- `rank`、`comm`、`pidCount`、`pids`；
- `runningUs`：占用 CPU 的运行时长；
- `sleepingUs`：`S` 等普通睡眠态等待时长；
- `runnableUs`：wakeup 后或抢占后到再次上 CPU 的可执行等待时长；
- `preemptUs` / `preemptCount` / `preemptPct`：`prev_state=R` 被切走到重新调度前的时长、次数与占运行时长百分比；
- `resourceUs` / `resourceCount` / `resourcePct`：`prev_state=D` 到 wakeup 的资源等待时长、次数与占比；
- `irqUs` / `irqCount` / `irqPct`：线程在 CPU 上遇到的硬中断/软中断/嵌套中断时长、次数与占比；
- `switches`：作为 `prev` 被 `sched_switch` 切出的次数；
- `migrations`：`sched_migrate_task` 次数加跨 CPU 上线次数。

每个 PID 行还包含：

- `pid`、`tid`、`comm`、`cpus`；
- 与线程相同的一套指标；
- `byCpu`：按出现过的 CPU 分别聚合同一套指标，供页面 CPU 下拉切换；
- `preemptBy`：按等待时长降序的最多 8 个抢占来源（`comm`、`pid`、`us`、`count`）；
- `irqBy`：按耗时降序的最多 8 个中断来源（`name`、`us`、`count`）。

结果 `summary` 包含 `durationUs`、`startTs`、`endTs`、`cpuCount`、`cpus`、`eventCount`、`parsedEvents`、`threadCount`、`taskCount`、`warnings`；`charts` 包含原分析器生成的 `overview`（运行/睡眠/可执行）和 `interrupt`（抢占/资源等待/中断）Top N 数据。HTML 中保留完整结果，页面交互直接使用 `threads[].pids[]`。

## 页面交互

- 左侧默认只显示 vllm-ascend 相关线程；没有匹配线程时回退显示全部。
- 搜索线程名，或通过“筛选”取消“仅 vllm-ascend”、隐藏常见内核线程、输入自定义排除项。
- 点击线程查看按 PID 排列的指标表，点击表头排序。
- 用 CPU 下拉切换全部核统合或某个 CPU 桶。
- 用“显示字段”隐藏或恢复指标列；至少保留一个字段。
- 图表按 16 个 PID 分页，显示被抢占次数/时间、资源等待次数/时间、CPU 迁移次数、被中断时间。
- 生成页沿用网站在线嵌入态，隐藏“选择文件/清除”控件；更换 trace 时重新运行生成器，不在离线报告内二次导入。

## 错误

生成器会以非零退出码退出，并输出一行 `pae-html-host: ...`：

- 缺少 `--input`、未知参数、`--top` 非正整数、输出不是 `.html` 或试图覆盖输入文件；
- 输入不存在、是目录或没有读取权限；
- 文本无法识别为 ftrace / perf script，或事件不足导致没有线程；
- JSON 无法解析、zip/xlsx 损坏、缺少 `comm`/`pid` 列；
- 输入扩展名是 `.xls` / `.xlsb`；
- 当前目录缺少 `templates/` 或 `vendor/` 离线资产。

错误信息不包含输入文件的绝对路径和堆栈；原始 trace 内容不会出现在错误中。
