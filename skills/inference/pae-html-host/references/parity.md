# 与原始 Host 分析的对拍

## 复用关系

源码仓库中的 `tools/pae-html-host/build-host-skill.mjs` 负责生成 TeamAI 目录下的 `vendor/`：

- `vendor/host-analyzer.js` 与 `frontend/host-analysis/js/analyzer.js` 逐字节一致；
- `vendor/host-format.js` 与 `frontend/host-analysis/js/format.js` 逐字节一致；
- `vendor/host-charts.js` 与 `frontend/host-analysis/js/charts.js` 逐字节一致；
- `vendor/host-style.css` 与 `frontend/host-analysis/assets/style.css` 逐字节一致；
- `vendor/host-md.js` 从 `frontend/agent/md.js` 构建，仅移除 Markdown 外部链接输出，避免离线页面产生外链；
- `vendor/host-app.js` 从 `frontend/host-analysis/js/app.js` 构建，只把 `requestConclude` 中的联网请求替换为本地 `scanBottlenecks()`，其它页面交互保持原样。

`scripts/generate.mjs` 在 Node 中直接调用这份与原浏览器相同的分析器；生成 HTML 的 `pae-host-bootstrap` JSON 就是该分析器的原始返回对象。`--top` 不重写指标，也不裁剪结果数组；页面启动后再设置线程列表初始显示数量。

## 自动对拍

运行：

```text
node test/pae-html-host/run-tests.mjs
```

测试会：

1. 重建 `vendor/` 并检查四个原样资产与主项目一致，且离线 app 不含 `fetch` / XHR / WebSocket。
2. 对 `test/host-analysis/fixtures/sample.ftrace` 生成 HTML，将内嵌结果与浏览器原分析器及 Python `trace_analyzer.py` 完整深比较。
3. 对 `test/host-analysis/fixtures/cpu_trace_all.host-analysis.xlsx` 生成 HTML，将内嵌结果与浏览器原分析器及 Python `table_io.load_table` 完整深比较。
4. 检查 gzip、zip、CSV、perf script、Chrome tracing JSON 等格式的生成结果与原分析器一致。
5. 检查无外链、无网络 API、无绝对路径泄露、错误参数与损坏输入。
6. 如本机有 Chrome/Edge，则用无头浏览器打开生成 HTML，验证线程切换、列表切换、CPU 分核、排序、字段显隐和零 HTTP(S) 请求。

Windows PowerShell 下单独跑原 Host 测试时使用：

```powershell
$env:PYTHONPATH='.'
python test/host-analysis/test_analyzer.py
python test/host-analysis/test_table_io.py
```

## 已知边界

- 原浏览器分析器在 `.xlsx`/`.csv` 路径下固定生成 10 个 Top 图表项；这与 Python `table_io` 一致，`--top` 只控制离线页面的初始线程显示数。
- 原分析器不解析 started/ended tracepoint 的全量语义；只识别其已实现的调度、迁移、wakeup 与中断事件。
- 只有 CPU 切片、没有调度切换的 Chrome JSON 仅估算运行时长，其它等待/打断指标不完整，页面会保留原分析器告警。
- 离线结论是原页面已有的规则扫描文本，不调用大模型，因此只覆盖 10 ms 门槛与 5%/10% 阈值提示。
