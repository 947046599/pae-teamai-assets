---
name: pae-context-memory
description: 当修改 PAE 浏览器分析助手的上下文预算、IndexedDB 会话记忆、只读归档、摘要压缩、跨标签页同步或工具结果瘦身时使用。
---

# PAE 上下文与记忆机制

PAE 助手使用 `@openai/agents`，但记忆治理、上下文预算和持久化主要由浏览器侧模块完成。修改前先看 `frontend/agent/README.md` 与 `frontend/agent/agent.config.js`，不要沿用旧文档中的固定 48K 预算描述。

完整链路和字段说明见本 Skill 的 `references/context-memory.md`。

## 当前关键配置

- 默认模型窗口：`1_000_000` token。
- 安全余量：窗口的 10%；工具循环预留：窗口的 10%；输出预留：16K token。
- 摘要触发线：窗口的 75%；硬输入上限约 784K token。
- 可变字符预算：窗口的 50%，由快照、Skill、历史和抓取暂存四块分配。
- 后端消息硬上限：512 条；前端预留 50 条给工具循环与最终回答。

## 记忆链路

1. `conversation_repository.js` 管理对话仓库，优先使用 IndexedDB `paeAgentStore`。
2. `conversations` 表保存可继续对话的 SDK 条目、摘要和元数据。
3. `archives` 表保存被摘要覆盖或预算裁掉的只读原文，不进入模型上下文。
4. 跨标签页变化通过 BroadcastChannel 和 localStorage ping 通知，收到后重读 IndexedDB。
5. IndexedDB 不可用时降级到 `sessionStorage`，抓取正文落盘时只保留 2000 字预览。

## 摘要与裁剪

- `summary_digest.js` 按轮提取用户问题、回答、工具精确数字和技能信息。
- `summary_pipeline.js` 分批摘要，可重试超时、限流、5xx 和网络错误；失败时降级为本地 `extractive`。
- 只有摘要覆盖后的旧轮次才能安全裁剪；裁剪前先将原文追加到只读归档。
- 存储压力下先补摘要再裁剪，摘要失败不能硬删历史。
- `tool_result_view.js` 在进入上下文前裁剪长列表，但必须保留精确数字和省略计数。

## 修改检查

- 所有阈值必须由窗口比例推导，不要重新引入散落常量。
- 摘要覆盖计数按纯文本轮次计算，裁剪时同步扣减。
- 任何删除 `items` 的路径都必须考虑归档和当前对话视图刷新。
- 保存抓取内容时保留截断标记和原始字符数，不能把截断预览伪装成全文。
- 修改后运行 `test/agent/` 下相关测试，并重建 `frontend/agent/dist/agent.bundle.js`。
