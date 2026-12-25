---
name: pae-html-community-guide
description: 当用户要求把 PAE 社区日报或使用说明和案例导出为可离线打开的单文件 HTML 时使用。社区日报必须取得真实快照；使用说明直接使用内置原始页面和图片。
---

# PAE 社区日报与使用说明离线化

把原平台的两个只读页面生成为单文件离线 HTML。生成过程只使用本 Skill 内置的原始页面脚本、样式和图片；不引入 npm 包、不启动 Docker 或后端，生成的 HTML 运行时也不访问外网。

## 什么时候用哪个入口

- **社区日报**：用户要离线看板、归档或分享社区日报时用 `scripts/generate-daily.mjs`。必须提供真实快照 JSON 或快照地址；脚本不伪造、不补空数据。
  ```text
  node scripts/generate-daily.mjs --snapshot <snapshot.json> --out community-daily.html
  node scripts/generate-daily.mjs --snapshot-url <url> --out community-daily.html
  ```
  `--snapshot-url` 只在生成时读取一次。请求失败、响应不是 2xx、JSON 无效、快照未生成或包含危险链接时都会明确报错退出。
- **使用说明和案例**：用户要离线阅读页面截图、流程和案例时用 `scripts/generate-guide.mjs`。
  ```text
  node scripts/generate-guide.mjs --out guide.html
  ```
  不需要快照或网络。脚本把 `guide.css` 和全部页面图片内联进一个 HTML。

两个入口都支持 `--out`；未指定时分别输出 `community-daily.html`、`guide.html`。

## 上下文按需加载

- 上下文预算：正常生成只读取本 `SKILL.md`，并直接运行本 Skill 规定的生成命令；不要搜索工作区、历史会话、`.teamai`、`.codex`、旧 HTML 或其它模块目录。
- 生成前只读取本 `SKILL.md`，不要把快照 JSON 整份粘贴进对话，也不要读取 `vendor/` 中的脚本、样式或 HTML。
- `vendor/guide/img/` 保存原页面图片，**禁止把 30 多张原图逐张读进 Agent 上下文**；图片只由生成脚本按文件读取并转成 data URI。
- 生成脚本自己读取大文件并完成内联。Agent 只负责确认入口、传入文件路径或快照 URL，以及向用户汇报输出路径和脚本摘要。
- 只有需要排查脚本报错时，才用窄范围搜索查看 `vendor/` 或生成结果；不要把完整 HTML、完整快照或图片 base64 输出到上下文。

## 复用与安全约束

- 社区日报必须原样复用 `vendor/community-daily/` 中的 `styles.css`、`features.js`、`principles.js`、`app.js`，不得重写模型分类、Issue 分类、特性匹配或社区统计逻辑。
- 快照嵌入前会转义 `</script>`、`&`、U+2028/U+2029 等字符，并只允许链接字段使用 `http:` / `https:`。任何 `javascript:`、`data:` 等链接都会使生成失败。
- 离线日报用内置快照适配层替代原 `/api/v1/community-daily/snapshot` 请求；页面里的“重新读取”只会重新渲染已嵌入快照，不会联网。
- 指南图片全部转成 `data:image/...;base64,...`，CSS 与脚本全部内联。生成后脚本会检查外链脚本、外链样式和未内联图片。

## 维护

本 Skill 的 `vendor/` 是 `frontend/community-daily/` 与 `frontend/guide/` 的原样副本。更新主站页面后，在源码仓库运行：

```text
node tools/pae-html-community-guide/sync-assets.mjs
node tools/pae-html-community-guide/sync-assets.mjs --check
```
