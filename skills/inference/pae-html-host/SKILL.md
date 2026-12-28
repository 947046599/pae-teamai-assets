---
name: pae-html-host
description: 当用户询问 Host CPU 调度 trace 的线程时长、被抢占、资源等待、中断、切换、迁移、CPU 分核，或要求把 Linux ftrace、perf script、Chrome tracing JSON、xlsx/csv 生成为离线 HTML 时使用。数值必须由内置原分析器直接计算；不生成页面也能回答，禁止 AI 手写公式。
---

# PAE Host 分析与离线 HTML

本 Skill 同时提供两种入口：

- 纯分析问题：运行 `scripts/analyze.mjs`，直接得到结构化 JSON 并回答。
- 可视化需求：运行 `scripts/generate.mjs`，生成可离线打开的单文件 HTML。

## 首步硬规则

正常分析或生成任务的第一条工具调用必须直接执行对应“最短路径”中的命令。命令执行前不得列目录、搜索工作区、读取参考文档、脚本、模板、`vendor`、历史会话或旧 HTML；只有脚本报错后才定位必要文件。用户只要数字、结论、排名或对比时走 `analyze.mjs`，不要生成 HTML。

## 直接分析（优先）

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

## 上下文预算（强制）

- 正常分析只读取本 `SKILL.md` 并直接运行 `analyze.mjs`；不要读取原始 trace、完整线程数组、`vendor/` 源码、生成的 HTML、历史会话、`.teamai` 或旧报告。
- 先缩小范围再取数：Top N、`--q`、`--pid`、`--cpu`、`--sort`；不要把全量线程列表或整份 JSON 日志贴进回答。
- 需要页面时再运行 `generate.mjs`；不要把生成的 HTML 正文读回上下文。
- 输出已经限制条数；`cpus` 动作只汇总原始时长和次数，不输出百分比。

## 离线 HTML 最短路径

只有用户明确要页面、图表、交互界面或可交付报告时才使用本流程。页面仍使用同一套原引擎和原页面代码。

1. 确认用户给出的本地输入文件路径与期望输出路径。不要用读文件工具查看原始 trace。
2. 直接执行：
   ```text
   node scripts/generate.mjs --input <trace> --out <html> [--top N]
   ```
   - `--out` 默认 `host-analysis.html`，必须是 `.html` 文件，且不能覆盖输入文件。
   - `--top N` 默认 `10`，是打开页面时线程列表的初始显示数量；`N` 必须是 1 到 1,000,000 的正整数。
3. 脚本只向标准输出打印一行紧凑摘要，例如格式、线程数、任务数、事件数、Top N 和输出文件字节数。把这行摘要与输出 HTML 路径告知用户即可，不要展开原始数据。
4. 用户要求修改 Top N 或重新生成时，重新执行脚本；不要手工编辑已生成 HTML。

页面能力：线程 Top N、搜索与筛选、PID 明细、抢占/资源等待/中断/迁移指标、CPU 分核切换、Canvas 图表、本地规则重扫；页面沿用网站在线嵌入态，隐藏文件导入控件。

## 输入与口径

原分析器的完整指标口径见 `references/capabilities.md`。要点：

- 运行时长来自同一 CPU 上 `sched_switch` 区间；IRQ/softirq 时间与运行时间互斥。
- 被抢占来自 `prev_state=R` 到再次上 CPU；资源等待来自 `prev_state=D` 到 wakeup；wakeup 后到上 CPU 记为可执行。
- 被中断时间来自该线程占用 CPU 时的硬中断/软中断/嵌套中断栈累计。
- 迁移来自 `sched_migrate_task` 与跨核上线；idle/swapper 不进入线程 Top N。
- 只有 CPU 切片而无 `sched_switch` 的 Chrome JSON 会按切片估算运行时长，并按原口径给出告警。

## 错误处理

`analyze.mjs` 失败时输出 `{ "ok": false, "action": "...", "error": "..." }` 并返回非零退出码；`generate.mjs` 失败时向 stderr 输出简短中文错误并返回非零退出码。常见原因：

- 输入不存在、是目录或没有读取权限
- 无法识别为 ftrace / perf script / Chrome trace / 表格
- 表格缺少 `comm`、`pid` 等必要列
- ZIP / xlsx 损坏，或扩展名为 `.xls` / `.xlsb`
- `--top`、`--pid-top` 不是正整数或超范围，`--sort` 不适用于当前动作

不要退回到猜测时长或手写分析结果。

## 隐私与维护

- 原始 trace 事件、未聚合线程数组不进入回答，也不上传；回答只引用分析器输出。
- 指标口径、输入格式与页面行为见 `references/capabilities.md`，对拍与维护说明见 `references/parity.md`，隐私边界见 `references/privacy-and-context.md`。
- `vendor/host-analyzer.js` 是原 `frontend/host-analysis/js/analyzer.js` 的逐字节副本；`analyze.mjs` 与 `generate.mjs` 都只调用它，禁止另写近似公式。
- 在源码仓库更新原 Host 页面后可运行 `node tools/pae-html-host/build-host-skill.mjs` 同步资产，再运行 `node test/pae-html-host/run-tests.mjs` 验证。
