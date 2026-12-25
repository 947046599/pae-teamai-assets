# 隐私边界与上下文加载机制

## 数据流

1. 用户给出本地 trace 路径。
2. `scripts/generate.mjs` 在 Node 进程内打开该路径，使用 `vendor/host-analyzer.js` 解析。文本 trace 通过文件流逐行读取；压缩包、xlsx 和 JSON 由原浏览器分析器逻辑在内存中解压/解析。
3. 生成器只把原分析器返回的聚合结果写入 HTML 的 `pae-host-bootstrap` JSON，并内联已有静态资源。
4. 浏览器打开 HTML 后，所有筛选、排序、CPU 分核、图表和规则扫描都在本地执行。

原始事件行不写入 HTML；生成的 HTML 不含原始 trace 文件路径，只保留 `file` 字段中的文件名（例如 `sample.ftrace`）。结果中仍含线程名、pid、CPU 编号、时长、次数、百分比和抢占/中断来源等派生性能信息，应按内部数据管理，不能随意发到外部服务。

## 网络边界

- 生成过程只访问用户指定的本地输入文件和本 Skill 目录内的模板/vendor，不访问外网。
- 生成 HTML 不包含 `<script src>`、`<link rel="stylesheet">`、`@import`、图片/字体外链、`fetch`、XHR、WebSocket、EventSource 或 `sendBeacon`。
- 页面里的“重新分析”执行本地 `scanBottlenecks()` 规则扫描，不会调用后端或大模型接口。
- 生成页沿用网站在线嵌入态，不提供重新选择文件入口；需要分析另一份 trace 时重新在本地运行生成器。
- 不依赖 npm install、Docker、后端 API 或运行时外网。

## Agent 上下文

Agent 只需读取 `SKILL.md`，必要时按需读取 `references/`。不要把以下内容读入上下文：

- 原始 ftrace / perf / JSON / xlsx / csv 文件；
- 用户的大型 trace 或解析后的完整线程数组；
- `vendor/` 下的完整 JS/CSS；
- 生成的完整 HTML。

生成脚本标准输出只有一行紧凑摘要：

```text
generated=<输出路径> format=<格式> threads=<线程数> tasks=<任务数> events=<事件数> top=<N> bytes=<字节数>
```

这条摘要足以确认生成成功并回复用户关键结果。若脚本失败，只需查看简短 stderr；只有排查资产版本或对拍时才读取 `vendor/`、`templates/` 或测试文件中的最小片段。

## 数据边界清单

- 输入路径不写入 HTML，也不写入错误消息。
- `summary.warnings` 只包含原分析器的固定告警文本，不包含文件路径。
- 表格导入结果只保留线程/PID/CPU 聚合与中断/抢占来源摘要，不保留原始表格行。
- 生成器不会把 JSON 分析结果打印到终端。
- 生成 HTML 本身可离线复制和打开，但包含派生性能指标，应按输入数据的同等敏感级别分发。
