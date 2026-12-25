# 输入格式

## 原生 CSV

直接传入 `kernel_details.csv`。生成器沿用原页面的 CSV 表头别名、数值清理和缺失值规则，支持带 BOM、引号字段和多版本列名。

```text
node scripts/generate.mjs --input kernel_details.csv --out report.html
```

单 CSV 按 `whole` 模式处理；`Name`、`Start Time(us)`、`Duration(us)` 及可选利用率列由原解析器识别。

## JSON

### 单 rank：直接包含 CSV

```json
{
  "title": "Qwen3.5 负载分析",
  "name": "Prefill 样例",
  "dir": "dp0_pp0_tp0_dcp0_ep0_rank0_demo_ascend_pt",
  "csv": "Name,Start Time(us),Duration(us)\n..."
}
```

也支持 `text`、`content` 字段，以及以下行数据形式：

```json
{
  "title": "行对象输入",
  "columns": ["Name", "Start Time(us)", "Duration(us)", "Input Shapes"],
  "rows": [
    ["RooflineFillOp", 100, 20, "1,16"]
  ]
}
```

- `columns + rows`：`rows` 可为二维数组或对象数组。
- 顶层数组：对象数组会自动推导列；二维数组要求首行是表头或同时提供 `columns`。
- `name` 只影响数据集显示名；单 rank 的 key/dir 优先取 `dir`、`rankKey`，否则取输入文件名。

### 多 rank：`ranks` 数组

```json
{
  "title": "多卡报告",
  "name": "PP4 样例",
  "form": "run",
  "ranks": [
    {
      "key": "pp0",
      "dir": "dp0_pp0_tp0_dcp0_ep0_rank0_demo_ascend_pt",
      "pp": 0,
      "rn": 0,
      "csv": "Name,Start Time(us),Duration(us)\n..."
    }
  ]
}
```

每个 rank 可含 `dp/pp/tp/dcp/ep/rn`；缺失时按目录名中的 `dpX_ppX_tpX_dcpX_epX_rankX_` 解析，再缺失则补 0。

`form` 未指定时：一个 rank 为 `whole`，多个 rank 为 `run`。`ranks[].error` 用于保留 run 中某个失败 rank 的告警，不嵌入空 CSV。

## Profiling ZIP

ZIP 中可以包含完整 Profiling 目录，但生成器只读取中央目录中的文件清单，并且只解压命中的 `kernel_detail*.csv`：

- 支持 `ASCEND_PROFILER_OUTPUT` 直接位于根目录或任意 rank 目录下一层。
- CSV 文件名含 `kernel_detail` 即命中；优先级沿用原 `scanner.pickKernelName`：
  1. 精确 `kernel_details.csv`
  2. 其他 `.csv`
  3. 其他后缀
  4. 同级按字典序
- 一个 rank 为 `whole`；多个 rank 为 `run`。
- 只支持单卷 ZIP，压缩方式支持 stored 与 deflate；不支持加密和 ZIP64。

先列出 rank：

```text
node scripts/generate.mjs --input prof.zip --list-ranks
```

只生成某个 rank：

```text
node scripts/generate.mjs --input prof.zip --rank pp0 --out pp0.html
```

`--rank` 可匹配完整 key、目录 basename、rank 号 `rn` 或 1 起始序号 `#2`。指定 `--rank` 后输出按 `whole` 模式分析该份数据。

## 常见错误

| 场景 | 行为 |
| --- | --- |
| 无 `--input` | 直接报错，不创建空 HTML |
| ZIP 无 `ASCEND_PROFILER_OUTPUT` | 报错并说明无法识别 Profiling 数据 |
| 有输出目录但无 `kernel_detail*.csv` | `该目录缺少 kernel_detail*.csv，无法解析` |
| JSON 非法 | `输入 JSON 无法解析: <文件名>` |
| CSV 为空/组装失败 | 预检阶段失败，不写目标文件 |
| `--model` 不存在 | 输出可选模型列表 |
| ZIP64、加密 ZIP、越界路径 | 明确拒绝，不进行解压 |
