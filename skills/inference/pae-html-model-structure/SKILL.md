---
name: pae-html-model-structure
description: 当用户要求模型结构分析图、算子路径、vllm-model-visualize 离线页面或可交互单文件模型结构 HTML 时使用；按模型 ID 从轻量索引生成，复用原页 X6 渲染与布局。
---

# PAE 离线模型结构 HTML

把原平台 `vllm-model-visualize` 的模型算子路径图生成可离线打开的单文件 HTML。页面复用原页模型定义、布局函数、`visualize.js`、样式和固定版本 X6，不依赖 npm 包、Docker、后端服务或运行时外网。

## 强制规则

- 先查轻量索引，再按精确模型 ID 只加载一个模型；不要一次性读取 `catalog/models/` 下的全部文件，也不要把完整 `structure/*.json` 塞进 Agent 上下文。
- 只能通过脚本生成：`scripts/generate.mjs`。禁止手写模型图、复制节点边、改布局函数或另写渲染器。
- 生成的 HTML 默认选中指定模型，但内嵌原站全部 9 个模型定义、布局、节点边和层信息，以复刻原页“模型 / 版本”选择器；未选模型的 `structure/*.json` 不嵌入。
- 原页样式只从 `vendor/visualize.css` 内联；X6 和 `visualize.js` 只从 `vendor/` 内联；禁止外链脚本、样式、字体或图片。
- 输入未知模型时脚本会明确报错；模型数据或结构数据缺失时必须原样报告错误，不能猜测、补空图或改用其他模型。
- 不启动原页面、浏览器平台、Docker 或远端服务，不安装 npm 依赖。

## 触发方式

以下请求应触发本 Skill：

- “画一个 GLM5.2 / DeepSeek-V4 / Qwen3.5 的模型结构图”
- “生成 vllm-model-visualize 的离线 HTML”
- “导出某个模型的算子路径图，可点击查看 shape、文件和函数”
- “把模型结构分析页做成单文件，断网也能打开”

用户提到模型别名但无法确定目录 ID 时先查索引再确认；不要把用户自由文本直接当文件名。

## 上下文加载规则

- 上下文预算：正常生成只读取本 `SKILL.md`，并直接运行本 Skill 规定的索引或生成命令；不要搜索工作区、历史会话、`.teamai`、`.codex`、旧 HTML 或其它模块目录。
1. 只运行轻量索引命令，读取模型 ID、名称和计数：
   ```text
   node scripts/generate.mjs --list-models
   ```
   `catalog/index.json` 只有元数据和统计，不包含节点数组或结构 JSON。
2. 从索引结果选择唯一模型 ID，例如 `glm5`、`deepseek_v41_flash`、`qwen3_x_35b`。
3. 直接生成，不打开 `catalog/models/<id>.json`：
   ```text
   node scripts/generate.mjs --model <模型ID> --out <输出文件.html>
   ```
4. 生成器在本地读取全部目录定义并把 9 个模型写入 HTML 的 `pae-bootstrap.models`，默认选中用户指定模型，页面内可切换其它模型与版本；Agent 本身仍只读取索引和命中模型结果，不接触完整目录内容。
5. 只有排查资产损坏时才读取单个模型文件；常规生成和问答不要读取 `catalog/models/*`、`vendor/x6.js` 或 `structure/*.json` 全文。

需要维护目录时运行 `node ../../../tools/pae-html-model-structure/build-catalog.mjs` 仅适用于主项目仓库维护者；TeamAI 下发环境直接使用已打包的 `catalog/` 与 `vendor/`。

## 模型目录

| 模型 | 目录 ID |
|------|---------|
| GLM5.2 / GLM5.3 | `glm5` |
| DeepSeek-V4-Flash | `deepseek_v4_flash` |
| DeepSeek-V4-Pro | `deepseek_v4_pro` |
| DeepSeek-V4.1-Flash | `deepseek_v41_flash` |
| Qwen3.5-397B-A17B | `qwen3_5` |
| Qwen3.8-2.4T-A95B | `qwen3_8` |
| Qwen3.5/3.6/3.8-27B | `qwen3_x_27B` |
| Qwen3.5/3.6-35B-A3B | `qwen3_x_35b` |
| Qwen3.8-Flash-Next | `qwen3_8_flash_next` |

实际可用项始终以 `--list-models` 输出为准。
`qwen3_8_flash_next` 在原页有完整模型定义与图，但当前没有落盘 `structure/*.json`，索引会明确标记 `structureMode=unavailable`；其页面、节点边、层段与布局仍正常生成，bootstrap 的 `structure` 为 `null`，不要自行补造结构路径。
生成页的“模型”下拉必须与原站一致，覆盖全部 9 个模型；`--model` 只决定默认选中项，不再把其他模型从页面中裁掉。

## 产物与校验

- `templates/model-structure.html`：保留原页控件、主题切换与布局入口，内联占位符由生成器填充。
- `vendor/x6.js`、`vendor/visualize.js`、`vendor/visualize.css`：原页静态资产的原样副本。
- `catalog/index.json`：轻量索引，含模型版本、来源与节点/边/关键节点计数。
- `catalog/models/<id>.json`：单模型定义与结构数据，布局函数以源码标记保存并在浏览器启动时恢复。
- `scripts/validate-catalog.mjs`：逐个校验索引模型都能离线生成。

生成结果的关键节点、边、层段、模块节点边和结构 JSON 与现有模型源对拍一致，详见 `references/catalog-and-parity.md`。

## 常见错误

- `未知模型: <id>`：先用 `--list-models` 查精确 ID，不要自行改名。
- `模型 <id> 缺少模型数据`：下发的单项目录文件缺失，停止生成并报告。
- `模型 <id> 缺少模型结构数据`：单项文件不完整，停止生成并报告。
- 生成器不调用原平台页面或网络；若输出包含外链，应视为资产损坏并运行校验脚本。
