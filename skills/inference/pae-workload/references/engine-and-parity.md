# 引擎复用与口径

`scripts/analyze.mjs` 不生成也不读取 HTML，只加载随技能打包的原平台计算模块：

- 计算引擎：`vendor/workload-engine.bundle.js`（包含 CSV 解析、scan、结构识别、seg、stats、dataset 等原逻辑）
- 模型定义：`vendor/models-runtime.js` 与 `vendor/models/*.json`
- 页面计算辅助：`vendor/workload-ui.js` 中的 `buildProfileFor`（调用原 `buildProfile`）
- 查询层：`vendor/profiling-query.js`（原 `frontend/query/profiling.js` 的查询逻辑）
- Host API 查询层：`vendor/host-api.js`（原 `frontend/query/host_api.js` 的查询逻辑）

## 直接分析链

1. `PA.parse.parseFull` 恢复完整算子行，`PA.parse.parseText` 组装结构记录。
2. `PA.ui.buildProfileFor` 调用页面原始 `buildProfile`，得到模块画像与 chunk。
3. `PA.profiling.withState(state)` 直接调用原查询 API。
4. `PA.hostApi.withState(state)` 直接调用 Host API 汇总、搜索和跨卡比较。
5. CLI 只把聚合后的 JSON 输出给 Agent，原始 CSV 不进入对话上下文。

`snapshot` 返回概览、相位、模块和热算子；`modules`、`hot`、`comm`、`chunks`、`compare-cards`、`get-host-apis`、`search-host-apis`、`compare-host-apis` 等动作与网页版查询函数一一对应。

## 数值口径

- `input.ranks` 是输入中 rank 总数，`input.selectedRank` 是当前代表 rank。
- `form=run` 时默认统计按代表卡或代表 stage 汇总，范围写在结果的 `card`、`cardKey`、`scope` 字段。
- `get_phase_timings` 只在 `timingItemsFromSegs` 没有返回条目时才回退到 profile/chunk 或 `passPhases`；避免重复追加条目导致平均相位耗时偏移。
- 热算子同耗时保持原查询返回顺序，回答时应注明并列。

## 维护与测试

- 若从原平台同步 `workload-ui.js`、`profiling-query.js` 或引擎源码，保持 `buildProfileFor` 导出与上述 phase 过滤修复。
- 若从原平台同步 `host_api.js`，保持缺失 `api_statistic.csv` 时的 CLI 错误口径，并保留 `api_statistic.csv` 整段汇总的限制说明。
- 建议用同一份 mock 数据同时验证 `analyze.mjs` 与原平台 `PA.query.get('profiling')` 的关键字段（模型、层数、模块耗时、热算子、相位摘要）。
- 测试不安装 npm 包；Node 标准库即可运行 `analyze.mjs` 和 `node --test tests/host-api.test.mjs tests/directory-input.test.mjs`。
