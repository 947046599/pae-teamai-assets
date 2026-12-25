---
description: PAE Skill、工具和页面扩展一致性约束。修改 catalog、助手工具、查询总线或静态页面时使用。
paths:
  - skills/**
  - frontend/agent/**
  - frontend/query/**
  - frontend/shell/**
  - frontend/*.py
---

# PAE 扩展契约

- `skills/catalog.json` 的工具名必须与 `frontend/agent/src/main.js` 的 `makeTools()` 一致。
- Skill 激活只按当前会话历史判断，不能在启动时自动激活业务 Skill。
- 页面型工具必须同时检查 Skill 已激活和当前页面匹配。
- 新增静态目录时必须同时加入 `create_app()` 挂载和 `StaticCache` 列表。
- 三列壳的导航、hash、`view-*`、`data-page` 与 `PAGES` 必须一致。
- 修改 `frontend/agent/src` 后必须重新执行 `npm run build`，测试通过前不得发布资产。
- 文档与测试应以当前代码为准；发现旧文档漂移时同步修正，不把过期内容继续作为规则下发。
