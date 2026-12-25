# 目录、对拍与上下文边界

## 资产职责

- `catalog/index.json` 是 TeamAI Agent 唯一默认读取的模型清单，只包含模型 ID、显示名、版本、源文件相对路径、结构来源方式和统计信息。
- `catalog/models/<id>.json` 是单模型数据包，包含当前模型的完整定义、布局函数源码、节点边、层信息和原 `structure/<id>.json` 内容。
- `vendor/x6.js`、`vendor/visualize.js`、`vendor/visualize.css` 与原 `frontend/vllm-model-visualize/` 对应文件逐字节一致。
- `templates/model-structure.html` 只提供离线外壳，不写模型名称、节点、边或布局。
- `scripts/generate.mjs` 以 `--model` 作为默认选中项，但会把索引内全部 9 个模型定义嵌入 bootstrap，页面“模型 / 版本”选择器与原站一致；除默认选中项外其余模型的 `structure/*.json` 不进入 HTML。

## 对拍口径

每个模型按以下口径与原模型源比对：

1. bootstrap 的 `model` 与当前模型、`models` 与 `models/*.js` 产出的全部 9 个模型对象一致；其中函数以 `__paeFunctionSource` 保存源码，浏览器恢复后布局函数源码和每个分段的布局结果必须逐项一致。
2. 所有模块的节点、边、嵌套融合内部节点边、层数组、分段和首尾书挡与源图定义一致。
3. bootstrap 的 `structure` 与 `structure/<id>.json` 一致。`qwen3_8_flash_next` 在原页已有模型定义与交互图，但当前没有落盘结构文件，原 `export-structure.js` 也不识别它的 `hc/ple` 模块，因此显式记录 `structureMode=unavailable`、`structure=null`；它的模型定义、节点边、层段和各分段布局仍与源页严格对拍，不伪造结构路径。
4. 统计值区分顶层与融合内部：`topNodes/topEdges`、`innerNodes/innerEdges`，合计为 `nodes/edges`；`criticalNodes` 是 `op + fusion` 总数。

当前统计：

| 模型 | 层 | 分段 | 模块 | 总节点 | 总边 | 关键节点 |
|------|----|------|------|--------|------|----------|
| `glm5` | 78 | 2 | 9 | 196 | 191 | 87 |
| `deepseek_v4_flash` | 43 | 4 | 12 | 210 | 204 | 87 |
| `deepseek_v4_pro` | 61 | 4 | 12 | 210 | 204 | 87 |
| `deepseek_v41_flash` | 40 | 6 | 15 | 271 | 266 | 113 |
| `qwen3_5` | 60 | 2 | 7 | 128 | 130 | 44 |
| `qwen3_8` | 92 | 2 | 7 | 122 | 125 | 43 |
| `qwen3_x_27B` | 64 | 2 | 7 | 106 | 106 | 35 |
| `qwen3_x_35b` | 40 | 2 | 7 | 128 | 130 | 44 |
| `qwen3_8_flash_next` | 48 | 3 | 8 | 211 | 218 | 75 |

## 目录维护

主项目维护者在 `frontend/vllm-model-visualize/` 的模型或结构导出变化后执行：

```text
node tools/pae-html-model-structure/build-catalog.mjs
node tools/pae-html-model-structure/build-catalog.mjs --check
```

构建脚本会校验落盘结构 JSON 的模型 ID，也会拒绝重复模型 ID。TeamAI 运行时不需要访问主项目 `frontend/`，只使用下发目录内已经打包的 JSON 与 vendor 文件。

## 上下文边界

- 常规请求只调用 `--list-models` 和 `--model`，不读取 `catalog/models/*.json`。
- 索引保持在轻量范围，禁止加入节点、边或结构步数组。
- 生成 HTML 必须保留与原站一致的 9 个模型选择项，默认选中 `--model` 指定项；完整 `structure/*.json` 只保留当前模型的兼容字段，不把全部结构 JSON 塞进 HTML。
- 缺文件、坏 JSON、ID 不匹配都应明确失败，不能退回手写示意图。

## 验证命令

```text
node --test test/pae-html-model-structure/*.test.mjs
node teamai-assets/skills/inference/pae-html-model-structure/scripts/validate-catalog.mjs
```
