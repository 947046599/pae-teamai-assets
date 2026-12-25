# PAE 可视化页面指南

## 工作台 `#home`

1. 新建数据组。
2. 在数据组内挂载 Profiling 目录。
3. 需要调度仿真时挂载服务化日志、aisbench 请求分布图和实测结果。
4. 需要 Host 分析时添加单个 CPU trace 文件。
5. 同一时间只有一个数据组生效，切组后页面只使用当前组的数据。

## AI 负载分析 `#workload-analysis`

- 先在工作台挂载 Profiling 目录。
- 查看热算子、模块拆分、chunk 对比、多卡差异和通信情况。
- 如果用户还没有数据，先引导其完成工作台挂载，再进入本页。

## 显存计算 `#kv-calculator`

- 不挂载数据也能使用，模型 config 离线内置。
- 当前数据组有 Profiling 或服务化日志时，可自动预填模型和并行参数。
- 页面结果用于估算每 rank 显存预算、KV 池和并发。

## 调度仿真 `#vllm-scheduler`

- 依赖工作台挂载的服务化日志、aisbench 分布图和实测锚点。
- 可以调整 `max_num_batched_tokens`、`max_num_seqs` 等参数查看 TTFT、TPOT。
- 仿真在浏览器本地运行，不上传原始日志。

## Host 分析 `#host-analysis`

- 在工作台准确选择一个 ftrace、perf script、Chrome tracing JSON 或 xlsx 文件。
- 查看线程 Top N、被抢占、资源等待、中断、切换和 CPU 迁移。
- 时长数字只来自实际解析结果。

## 模型结构分析 `#vllm-model-visualize`

- 选择模型、版本、当前段和节点，查看算子路径和输入输出关系。
- 该页用于结构理解，不展示算子耗时或显存数值。

## 页面右侧助手

- 常驻右侧，按当前页面和当前数据组回答。
- 只有后端配置了 `OPENAI_BASE_URL`、`OPENAI_API_KEY`、`OPENAI_MODEL` 时才能对话。
- 它和编码 Agent 是两套入口：前者读页面运行时数据，后者读 TeamAI 下发的 Skill、Rule 和 Agent。

## 本机启动

- `pae-visual start`：检查 Docker、构建或复用镜像并启动容器。
- `pae-visual status`：查看容器状态和健康检查。
- `pae-visual open`：打开本机页面。
- `pae-visual logs --tail 200`：查看容器日志。
- `pae-visual stop`：停止容器。
