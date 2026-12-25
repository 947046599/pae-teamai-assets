---
name: pae-platform-extension
description: 当需要在 PAE 平台新增 Skill、白名单工具、查询 API 或可视化页面，或修改 agent catalog、工具映射和页面注册时使用。
---

# PAE 平台扩展

把新能力接入 PAE 时，先确认它属于哪一层，再按对应契约修改，禁止只改文案或只改工具定义。

## 先读事实源

- 运行时 Skill 目录：`skills/catalog.json`
- 助手工具注册：`frontend/agent/src/main.js`
- 查询总线：`frontend/query/core.js`
- 平台壳与页面懒加载：`frontend/shell/index.html`、`frontend/shell/shell.js`
- 扩展说明：`docs/extending.md`
- 最新实现说明：`frontend/agent/README.md`

若文档与源码冲突，以当前源码和测试为准，并同步修正文档。

需要深入了解平台结构、数据边界和扩展约定时，读取本 Skill 的 `references/architecture.md`、`references/data-boundary.md` 和 `references/extension-contract.md`。

## 新增领域查询工具

1. 在 `frontend/query/` 实现只返回可序列化聚合结果的 API。
2. 用 `PA.query.register('<source>', api)` 暴露能力，禁止把原始 CSV 或完整日志返回给模型。
3. 在助手 `makeTools()` 注册同名白名单工具，并绑定 `isEnabled`。
4. 在 `skills/catalog.json` 的对应 Skill `tools` 数组中加入同名工具。
5. 更新 `SKILL.md`，说明调用时机、参数和禁止编造的字段。
6. 增加成功路径与缺数据路径测试。
7. 在 `frontend/agent` 执行 `npm run build` 生成新包。

## 新增页面

同步修改 `shell/index.html`、`shell/shell.js`、`frontend/app.py` 的静态挂载和 `StaticCache`。页面 id、hash、导航按钮、`section` 与 `window.paePage()` 必须一致。需要助手读取数据时只通过 `PA.query` 注册，不要在助手代码里直接探查 iframe。

## 强制不变量

- 不自动激活业务 Skill，只注入 catalog 的 Discovery 信息。
- 不新增 `skill_run`、`eval` 或任意脚本执行工具。
- 不把 Profiling CSV、未聚合算子表、完整 trace 或日志原文上传后端。
- 模型可见数字只能来自工具结果；工具失败时返回明确错误。
- 显存、调度、Host 等页面型工具必须校验当前页面，不能跨页面借用。
- 修改 catalog、工具名或 `isEnabled` 时保持三处一致：catalog、`makeTools()`、Skill 文档。

## 验证

至少运行与改动相关的现有测试；涉及查询总线时运行 `node test/query/core.js`，涉及助手工具或上下文时运行对应 `test/agent/*.js`，完成后检查 `git diff --stat` 是否只包含本次需要的文件。
