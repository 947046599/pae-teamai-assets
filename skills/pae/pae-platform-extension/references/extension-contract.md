# PAE 扩展契约

PAE 的能力扩展必须同时满足运行时契约和团队资产契约。

## 运行时 Skill 与 TeamAI Skill

`skills/` 是浏览器助手使用的运行时目录，工具依赖 `PA.query`。`teamai-assets/skills/` 是团队 CLI Agent 使用的静态知识，不直接调用浏览器对象。两者可以同源，但不能混用目录或假定同一套工具一定存在。

## 新增白名单工具

1. 在 `frontend/query/` 增加查询 API，返回有界、可 JSON 序列化的聚合结果。
2. 在 `frontend/agent/src/main.js` 注册同名工具，并用 `isEnabled` 控制激活状态。
3. 在 `skills/catalog.json` 的对应 Skill 中声明同名工具。
4. 更新运行时 SKILL.md、测试和必要的 references。
5. 重建 `frontend/agent/dist/agent.bundle.js`。

## 页面型工具

显存、调度和 Host 等工具除检查 Skill 激活外，还要检查 `window.paePage()`。历史记录里保留的其他页面激活状态不能让当前页面出现不该有的工具。页面能力通过 `PA.query.register` 暴露，壳和 iframe 之间只传必要的预填与主题消息。

## 本地执行工具

`tools/pae-local/` 提供标准 MCP stdio 接口和 CLI，复用仓库现有计算引擎。新增本地工具时必须定义输入 schema、限制文件根目录、限制返回体积，并说明哪些结果来自用户输入或内置近似数据，避免模型将推导值当成实测值。
