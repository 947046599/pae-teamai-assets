# 输入格式

`scripts/analyze.mjs` 支持四类本地输入：

- 原生 CSV：`kernel_details.csv`
- JSON：单 rank 对象或多 rank `ranks` 数组
- Profiling ZIP：自动读取中央目录并只解析命中的 `kernel_detail*.csv`
- Profiling 目录：递归查找 `ASCEND_PROFILER_OUTPUT`

## 原生 CSV

直接传入 `kernel_details.csv`。沿用原页面的 CSV 表头别名、数值清理和缺失值规则，支持带 BOM、引号字段和多版本列名。单 CSV 按 `whole` 模式处理。

```text
node scripts/analyze.mjs --input kernel_details.csv --action snapshot
```

## JSON

### 单 rank

```json
{
  "title": "Qwen3.5 负载分析",
  "name": "Prefill 样例",
  "dir": "dp0_pp0_tp0_dcp0_ep0_rank0_demo_ascend_pt",
  "csv": "Name,Start Time(us),Duration(us)\n..."
}
```

也支持 `text` / `content` 字段，以及 `columns + rows` 行数据形式；顶层数组也支持对象数组或带表头的二维数组。

如果同时提供 `api_statistic.csv` 文本，可在单 rank 对象或 `ranks` 的每个 rank 上增加 `api_text`（兼容 `apiText` / `api_csv` / `apiCsv`）。该字段只用于 `get-host-apis`、`search-host-apis` 和 `compare-host-apis`；省略时其他查询仍可正常执行。

### 多 rank：`ranks` 数组

```json
{
  "title": "多卡分析",
  "name": "PP2 样例",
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

每个 rank 可含 `dp/pp/tp/dcp/ep/rn`；缺失时按目录名 `dpX_ppX_tpX_dcpX_epX_rankX_` 解析，再缺失补 0。`form` 未指定时，一个 rank 为 `whole`，多个 rank 为 `run`。

## Profiling ZIP

- `ASCEND_PROFILER_OUTPUT` 可直接位于根目录或任意 rank 目录下一层
- 每个 rank 读取 `kernel_detail*.csv`；优先级沿用 `scanner.pickKernelName`：精确 `kernel_details.csv` → 其他 `.csv` → 其他后缀 → 字典序
- 同一 `ASCEND_PROFILER_OUTPUT` 目录下若存在 `api_statistic.csv`，会随该 rank 一并读入；缺失只影响 Host API 查询
- 一个 rank 为 `whole`；多个 rank 为 `run`
- 只支持单卷 ZIP（stored / deflate），不支持加密、ZIP64 和越界路径
- ZIP 按中央目录按需读取，选中条目流式解压并校验 CRC，不整包载入内存
- 默认选中条目总解压上限 1024 MB，可通过环境变量 `PAE_MAX_ZIP_UNCOMPRESSED_MB` 调整

```text
node scripts/analyze.mjs --input prof.zip --action overview
node scripts/analyze.mjs --input prof.zip --rank pp0 --action snapshot
node scripts/analyze.mjs --input prof.zip --action get-host-apis --card pp0 --top 20
```

`--rank` 可匹配完整 key、目录 basename、rank 号 `rn` 或 1 起始序号 `#2`。

## Profiling 目录

`--input` 可以直接传包含 `ASCEND_PROFILER_OUTPUT` 的本地目录。脚本递归查找输出目录，找到后不再向下扫描；不跟随符号链接。

单 rank 目录：

```text
profiling/
└─ ASCEND_PROFILER_OUTPUT/
   ├─ kernel_details.csv
   └─ api_statistic.csv        # 可选
```

多 rank 目录：

```text
profiling/
├─ dp0_pp0_tp0_dcp0_ep0_rank0_xxx/
│  └─ ASCEND_PROFILER_OUTPUT/
│     ├─ kernel_details.csv
│     └─ api_statistic.csv
└─ dp0_pp0_tp1_dcp0_ep0_rank1_xxx/
   └─ ASCEND_PROFILER_OUTPUT/
      ├─ kernel_details.csv
      └─ api_statistic.csv
```

- 每个输出目录用 `scanner.pickKernelName` 选择 `kernel_detail*.csv`
- 同一输出目录下的 `api_statistic.csv` 会自动读取并用于 Host API 查询
- 一个输出目录按 `whole` 处理；多个输出目录按 `run` 处理
- rank 坐标从输出目录的父目录名解析；`--rank` 支持 key、目录名、`rn` 或 `#序号`
- 目录中没有 `ASCEND_PROFILER_OUTPUT` 时直接报错

```text
node scripts/analyze.mjs --input ./profiling --action overview
node scripts/analyze.mjs --input ./profiling --rank '#2' --action get-host-apis
```

## 常见错误

| 场景 | 行为 |
| --- | --- |
| 无 `--input` | 退出码 1，输出明确错误 |
| ZIP 无 `ASCEND_PROFILER_OUTPUT` | 报错并说明无法识别 Profiling 数据 |
| 有输出目录但无 `kernel_detail*.csv` | `该目录缺少 kernel_detail*.csv，无法解析` |
| 目录无 `ASCEND_PROFILER_OUTPUT` | 报错并说明未找到该目录 |
| JSON 非法 | `输入 JSON 无法解析: <文件名>` |
| CSV 为空或组装失败 | 返回 `ok=false`，不输出半成品结果 |
| `--model` 不存在 | 输出可选模型列表 |
| ZIP64、加密 ZIP、越界路径 | 明确拒绝 |
