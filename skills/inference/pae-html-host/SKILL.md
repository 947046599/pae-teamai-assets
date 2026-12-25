---
name: pae-html-host
description: 当用户要求把 Linux ftrace、perf script、Chrome tracing JSON、xlsx/csv 等 Host CPU trace 生成为可离线打开的单文件 HTML 分析报告时使用。生成器内置原 Host 分析算法，直接读取本地路径，不把大数据载入 Agent 上下文。
---

# PAE Host 分析离线 HTML

将一个本地 Host CPU 调度 trace 生成为单文件、可离线交互的 HTML。页面沿用原 `host-analysis` 的样式、线程筛选、PID 表格、CPU 分核视图和 Canvas 柱状图，不依赖 npm、Docker、后端服务或运行时外网。

## 强制规则

- 只能通过 `scripts/generate.mjs` 生成 HTML，禁止在 Agent 回复、模板或脚本中另写近似分析公式。
- 分析算法只能来自 `vendor/host-analyzer.js`；它是原 `frontend/host-analysis/js/analyzer.js` 的逐字节副本。
- 原页面样式只能来自 `vendor/host-style.css`，图表、格式化、Markdown 渲染和交互逻辑分别来自 `vendor/host-charts.js`、`vendor/host-format.js`、`vendor/host-md.js`、`vendor/host-app.js`。
- 不要把原始 trace、解析后的完整线程数组、`vendor/` 源码或生成的整份 HTML 读进 Agent 上下文。
- 不要伪造未提供的 trace 指标；生成失败时只报告脚本返回的简短错误并请用户检查输入。
- 生成的 HTML 不包含任何 `fetch`、XHR、WebSocket 或外链资源；结论区只做本地规则扫描，不调用外部模型。

## 上下文预算

- 正常生成只读取本 `SKILL.md`，并直接运行本 Skill 规定的生成命令；不要搜索工作区、历史会话、`.teamai`、`.codex`、旧 HTML 或其它模块目录。

## 生成步骤

1. 确认用户给出的本地输入文件路径与期望输出路径。不要用读文件工具查看原始 trace。
2. 直接执行：
   ```text
   node scripts/generate.mjs --input <trace> --out <html> [--top N]
   ```
   - `--input` 支持 Linux ftrace、`perf script`、Chrome / Perfetto tracing JSON、`.gz`、`.zip`、已解析的 `.xlsx` / `.xlsm` / `.csv`，以及无扩展名文件（如 `cpu_trace_all`）。
   - `--out` 默认 `host-analysis.html`，必须是 `.html` 文件，且不能覆盖输入文件。
   - `--top N` 默认 `10`，是打开页面时线程列表的初始显示数量；切换“全部线程”仍可查看内嵌的全部线程。
3. 脚本只向标准输出打印一行紧凑摘要，例如格式、线程数、任务数、事件数、Top N 和文件字节数。把这行摘要与输出 HTML 路径告知用户即可，不要展开原始数据。
4. 用户要求修改 Top N 或重新生成时，重新执行脚本；不要手工编辑已生成 HTML。

## 页面能力

- 左侧线程 Top N：默认优先展示 vllm-ascend 相关线程，支持搜索、仅 vllm-ascend 开关、隐藏常见内核线程、自定义排除和列表条数切换。
- 线程明细：按 pid 展示运行、睡眠、可执行、被抢占、资源等待、被中断的时长/次数/占比，以及切换和迁移次数。
- 分核与排序：CPU 下拉只显示当前线程出现过的核，可切换全部核统合或单核桶；表头可点击排序。
- 图表：按当前线程 PID 分页绘制被抢占次数/时间、资源等待次数/时间、CPU 迁移次数、被中断时间。
- 本地重扫：结论区按原页面的 10 ms 与 5%/10% 规则扫描关键线程，不访问网络。
- 页面沿用网站在线嵌入态：隐藏“选择文件/清除”导入控件，只展示本次内嵌 trace；需要分析另一份 trace 时重新运行生成器。

## 输入与口径

原分析器的完整指标口径见 `references/capabilities.md`。要点：

- 运行时长来自同一 CPU 上 `sched_switch` 区间；IRQ/softirq 时间与运行时间互斥。
- 被抢占来自 `prev_state=R` 到再次上 CPU；资源等待来自 `prev_state=D` 到 wakeup；wakeup 后到上 CPU 记为可执行。
- 被中断时间来自该线程占用 CPU 时的硬中断/软中断/嵌套中断栈累计。
- 迁移来自 `sched_migrate_task` 与跨核上线；idle/swapper 不进入线程 Top N。
- 只有 CPU 切片而无 `sched_switch` 的 Chrome JSON 会按切片估算运行时长，并按原口径给出告警。

## 错误处理

脚本返回非零退出码时，向用户转述简短错误：

- 输入不存在或不是文件；
- 无法识别为 ftrace / perf script / Chrome trace / 表格；
- 表格缺少 `comm`、`pid` 等必要列；
- 文件不是合法 zip/xlsx，或扩展名为 `.xls` / `.xlsb`；
- `--top` 不是正整数，或 `--out` 不是 `.html`。

不要退回到猜测时长或手写分析结果。需要排查时查看 `references/capabilities.md` 和 `references/privacy-and-context.md`。

## 隐私与上下文

生成器直接读取本地路径，Agent 只需看到一行摘要；原始 trace 事件不会进入对话，也不会进入 HTML。HTML 内嵌的是原分析器输出的聚合线程/PID/CPU 指标与线程名，仍应按内部性能数据保管。

完整边界和上下文加载机制见 `references/privacy-and-context.md`；对拍与维护说明见 `references/parity.md`。

## 维护

TeamAI 下发环境只需要本目录已经打包的 `scripts/`、`templates/`、`vendor/` 和 `references/`。在源码仓库更新原 Host 页面后可运行：

```text
node tools/pae-html-host/build-host-skill.mjs
node test/pae-html-host/run-tests.mjs
```

不要直接从主项目 `frontend/` 引用相对路径生成 HTML。
