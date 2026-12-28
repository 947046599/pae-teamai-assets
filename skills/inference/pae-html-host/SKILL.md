---
name: pae-html-host
description: 当用户询问 Host CPU 调度 trace 的线程时长、被抢占、资源等待、中断、切换、迁移、CPU 分核，或分析 Linux ftrace、perf script、Chrome tracing JSON、xlsx/csv 时使用（技能名为历史名，当前仅提供纯分析能力，不生成 HTML）。数值必须由内置原分析器直接计算；不生成页面也能回答，禁止 AI 手写公式。
---

# PAE Host CPU 调度分析

本 Skill 提供纯分析入口：运行 `scripts/analyze.mjs`，直接得到结构化 JSON 并回答；不生成 HTML、不启动页面。

## 首步硬规则

正常分析任务的第一条工具调用必须直接执行下面的命令。命令执行前不得列目录、搜索工作区、读取参考文档、脚本、`vendor`、历史会话或旧页面；只有脚本报错后才定位必要文件。

## 直接分析

用户问线程耗时、被抢占、资源等待、中断、切换、迁移、哪个线程/CPU 最忙、某个 PID 或线程名详情时，直接运行：

```text
node scripts/analyze.mjs --input <trace> --action <动作> [选项]
```

常用动作：

| 动作 | 用途 |
| --- | --- |
| `summary` | 总体摘要 + Top N 线程，默认动作 |
| `threads` | Top N 线程聚合，可按指标排序或按线程名过滤 |
| `thread` | 指定线程名 / PID 的详细指标与 PID 明细（含 `byCpu`、`preemptBy`、`irqBy`） |
| `pids` | Top N PID 明细，可按线程名、PID 或 CPU 过滤；传 `--cpu` 时返回该核的 `cpuMetrics` |
| `cpus` | 按 CPU 核聚合运行/等待/抢占/中断/迁移等原始指标 |

常用选项：

- `--input <path>`：必需，支持 Linux ftrace、`perf script`、Chrome / Perfetto tracing JSON、`.gz`、`.zip`、`.xlsx` / `.xlsm` / `.csv`，以及无扩展名文件（如 `cpu_trace_all`）
- `--action <name>`：默认 `summary`
- `--top <n>`：返回条数，`1..200`，默认 `10`
- `--pid-top <n>`：`thread` 动作返回的 PID 明细条数，默认 `10`
- `--sort <field>`：排序字段，默认 `runningUs`；线程可用 `runningUs`、`sleepingUs`、`runnableUs`、`preemptUs`、`preemptCount`、`preemptPct`、`resourceUs`、`resourceCount`、`resourcePct`、`irqUs`、`irqCount`、`irqPct`、`switches`、`migrations`、`pidCount`；`cpus` 只支持原始时长/次数/切换/迁移字段
- `--q <text>` / `--name <text>`：按线程或 PID 名子串过滤，不区分大小写
- `--pid <n[,n...]>`：按 PID/TID 精确过滤
- `--cpu <n>`：`pids` / `cpus` 动作查看指定 CPU 核
- `--list-actions`：输出动作列表 JSON

示例：

```text
node scripts/analyze.mjs --input <trace> --action summary --top 10
node scripts/analyze.mjs --input <trace> --action threads --sort preemptUs --top 5
node scripts/analyze.mjs --input <trace> --action thread --name python --pid-top 5
node scripts/analyze.mjs --input <trace> --action pids --cpu 1 --sort runningUs --top 10
node scripts/analyze.mjs --input <trace> --action cpus --sort irqUs --top 10
node scripts/analyze.mjs --input <trace> --action threads --q kworker
```

输出是 JSON：`{ ok, action, input: { file, bytes, format }, result }`。`result` 中的指标来自原分析器，回答只引用 JSON 里的数值、`warnings` 和 `summary`，不要自行估算、重算百分比或补造缺失字段。分析失败时只转述脚本返回的 `error`，不猜结果。

`summary.topThreads` 已经包含 Top N 线程的 `runningUs`、`preemptUs`、`resourceUs`、`irqUs`、`switches`、`migrations` 等核心指标；只有需要 PID 号、`byCpu`、`preemptBy` 或 `irqBy` 时才额外调用 `thread --name ...` / `--pid ...`。

`summary.threadCount` 是按 `comm` 聚合的线程组数；`summary.taskCount` 是任务/PID 记录数；线程对象的 `pidCount` 是该 comm 下的 PID 数量。

## 上下文预算（强制）

- 正常分析只读取本 `SKILL.md` 并直接运行 `analyze.mjs`；不要读取原始 trace、完整线程数组、`vendor/` 源码、历史会话、`.teamai` 或旧报告。
- 先缩小范围再取数：Top N、`--q`、`--pid`、`--cpu`、`--sort`；不要把全量线程列表或整份 JSON 日志贴进回答。
- `thread` 动作会返回 `byCpu`、`preemptBy`、`irqBy`，已足够回答抢占来源、中断来源和分核问题，不需要再读原始 trace。
- 输出已经限制条数；`cpus` 动作只汇总原始时长和次数，不输出百分比。

## 输入与口径

完整指标口径见 `references/capabilities.md`。要点：

- 运行时长来自同一 CPU 上 `sched_switch` 区间；IRQ/softirq 时间与运行时间互斥。
- 被抢占来自 `prev_state=R` 到再次上 CPU；资源等待来自 `prev_state=D` 到 wakeup；wakeup 后到上 CPU 记为可执行。
- 被中断时间来自该线程占用 CPU 时的硬中断/软中断/嵌套中断栈累计。
- 迁移来自 `sched_migrate_task` 与跨核上线；idle/swapper 不进入线程 Top N。
- `cpus=[0,1]` 且某核 `runningUs=0` 仅表示曾在该核发生切换/迁移，不代表在该核运行过。
- 只有 CPU 切片而无 `sched_switch` 的 Chrome JSON 会按切片估算运行时长，并按原口径给出告警。

## 错误处理

`analyze.mjs` 失败时输出 `{ "ok": false, "action": "...", "error": "..." }` 并返回非零退出码。常见原因：

- 输入不存在、是目录或没有读取权限
- 无法识别为 ftrace / perf script / Chrome trace / 表格
- 表格缺少 `comm`、`pid` 等必要列
- ZIP / xlsx 损坏，或扩展名为 `.xls` / `.xlsb`
- `--top`、`--pid-top` 不是正整数或超范围，`--sort` 不适用于当前动作

不要退回到猜测时长或手写分析结果。

## 隐私与维护

- 原始 trace 事件、未聚合线程数组不进入回答，也不上传；回答只引用分析器输出。
- `vendor/host-analyzer.js` 是原 `frontend/host-analysis/js/analyzer.js` 的逐字节副本；`analyze.mjs` 只调用它，禁止另写近似公式。
- 不生成 HTML 可视化页面；可视化能力已与 Host 分析能力拆分。
