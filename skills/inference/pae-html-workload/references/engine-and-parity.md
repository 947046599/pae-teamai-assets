# 引擎复用与对拍口径

## 打包来源

`tools/pae-html-workload/build-assets.mjs` 从以下原文件生成 Skill 资产：

- 计算引擎：`util.js`、`csv.js`、`scanner.js`、`structure-path.js`、`layer-repeat.js`、`seg.js`、`stats.js`、`dataset.js`、`parse.worker.js`
- 页面渲染：`ui.js`
- 查询 API：`frontend/query/profiling.js` 原样复制为 `vendor/profiling-query.js`
- 样式：`frontend/workload-analysis/index.html` 内联 `<style>`
- 模型数据：从 `models.js` 抽取为逐模型 JSON，展开逻辑由 `vendor/models-runtime.js` 按原算法恢复
- DOM：从原 `index.html` 的 `<body>` 抽取并内联到模板

`vendor/engine-meta.json` 记录每个源文件的 SHA-256、引擎版本 `ENGINE_VER` 和构建产物哈希。测试会校验源文件与资产哈希一致。自动模式先按预检链族裁剪 HTML 内嵌模型，只有链族未知时才携带全部 11 个轻量定义。

## 离线启动链

1. 页面读取压缩载荷，恢复 rank CSV。
2. 对每份 CSV 调用原 `PA.parse.parseFull` 与 `PA.parse.parseText`。
3. 调用原 `PA.dataset.assemble` 生成模型结构记录。
4. 用原 `PA.ui.init` 与 `PA.ui.mount` 挂载完整解析结果。

离线启动器不实现任何简化公式，只负责解压、组装调用参数和挂载 UI。原 `main.js`、IndexedDB、文件系统授权、分析助手和网络请求不进入生成页。

## 直接分析链

`scripts/analyze.mjs` 不生成 HTML，也不读取 HTML。它加载同一套 `workload-engine.bundle.js`、`workload-ui.js` 和 `profiling-query.js`：

1. `PA.parse.parseFull` 恢复完整算子行，`PA.parse.parseText` 组装结构记录。
2. `PA.ui.buildProfileFor` 调用页面原始 `buildProfile`，得到模块画像与 chunk。
3. `PA.profiling.withState(state)` 直接调用原网页查询 API。
4. CLI 只把聚合后的 JSON 输出给 Agent，原始 CSV 不进入对话上下文。

`snapshot` 返回概览、相位、模块和热算子；`modules`、`hot`、`comm`、`chunks`、`compare-cards` 等动作与网页版查询函数一一对应。

## 数值对拍

`test/pae-html-workload/parity.test.mjs` 在同一个无头 Edge/Chrome 会话中执行同一份 mock：

1. 原页面直接加载 `frontend/workload-analysis/index.html`，调用原页面 `PA.parse / PA.dataset / PA.ui / PA.stats`。
2. 生成 HTML 打开后先验证自动挂载与零外链请求，再以相同 mock 重新挂载。
3. 两边都固定 `1440x1000` 视口、`deviceScaleFactor=1` 和相同 `pae-embed` 布局。
4. 对以下对象做严格深度相等比较：
   - 模型命中、层数、置信度、passes、layerRefs、markers
   - 窗口、chunk 和边界标记
   - `PA.stats.aggregate` 的分组、总数、缺失耗时、加权 ratio/time 利用率
   - Canvas `fillRect` 每次调用的坐标、宽高、颜色和透明度
   - 摘要、模块条、树、条带标题、表头、表格行、合计行
   - 表格筛选后的结果、升序/降序排序、Canvas 点击打开的详情抽屉

同一次测试还验证压缩与 `--no-compress` 两种载荷路径。

`test/pae-html-workload/analyzer.test.mjs` 直接运行 `analyze.mjs`，验证模型、层数、模块耗时与占比、热算子、筛选和多 rank 查询，并确认输出不含原始 CSV 列。

## 运行测试

```text
node test/pae-html-workload/generator.test.mjs
node test/pae-html-workload/analyzer.test.mjs
node test/pae-html-workload/parity.test.mjs
```

也可使用 Node 内置测试运行器：

```text
node --test test/pae-html-workload/*.test.mjs
```

测试不安装 npm 包；浏览器测试直接使用本机 Edge/Chrome 的 CDP 与 Node 内置 WebSocket。

## 已知未覆盖

- 未把真实大型生产 Profiling 目录加入自动测试，避免仓库体积和运行时间膨胀；真实 ZIP 可用 `--list-ranks` 和手工生成做验收。
- 浏览器对拍使用 Windows Edge 执行；Linux Chromium 可通过 `CHROME` 环境变量指定。
- 生成页只读，不测试离线 HTML 内再次导入目录、删除数据集或分析助手对话。
- ZIP64、加密 ZIP、跨卷 ZIP 明确不支持。
