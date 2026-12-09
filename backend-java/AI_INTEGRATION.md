# AI v3 接入说明

本分支基于 `main@2270d36` 整合 `ai_service_v3@2a69559`。保留已有敏感词、关键词、观点归纳、问题合并及 Java 持久化任务，并接入房间资料、检索、资料答疑、SSE 流式输出和活动总结。页面继续使用 main 的布局；新增入口位于原有 AI 助教中的“AI 工具”。

## 调用链与授权

```text
浏览器（Bearer JWT）→ Java（房间成员/房主校验）→ Python AI v3
```

Java 通过 `X-Service-Key` 发送服务密钥。浏览器不能指定该密钥或 Python 地址。新接口的 `X-Scope-ID` 由 Java 从数据库房间 ID 生成 `room:<id>`，忽略浏览器传来的范围头。资料按房间隔离，不会因为课程班 ID 相同而自动共享。

| 操作 | 权限 |
| --- | --- |
| 查看资料列表与元信息、检索、答疑、流式答疑 | 已加入房间的成员 |
| 新增、替换或删除资料、文件导入、资料审计 | 房主 |
| 活动总结及后台任务查询 | 房主 |
| 旧版观点归纳和问题合并通用接口 | 教师 |
| 基于课堂数据的 Java AI 任务 | 房主及原任务创建者 |

旧通用 JSON 接口保持兼容，按登录用户隔离模型缓存；课堂任务使用房间范围。服务密钥、模型密钥均不下发前端。Python 的资料和任务数据库与 Java 业务数据库独立。

## 配置与启动

Java：

```sh
export AI_SERVICE_BASE_URL=http://127.0.0.1:8000
export AI_SERVICE_API_KEY='自行生成的服务密钥'
cd backend-java
./gradlew bootRun --args="--server.address=127.0.0.1 --server.port=8081"
```

Python 在自己的终端配置相同值（或写入不入库的 `python/.env`）：

```sh
export SERVICE_API_KEY='与 Java 相同的服务密钥'
cd python
python -m uvicorn app.main:app --host 127.0.0.1 --port 8000 --workers 1 --no-access-log
```

模型密钥只在 Python 中配置 `LLM_API_KEY`、`LLM_BASE_URL`、`LLM_MODEL`。Java 的 `AI_SERVICE_TIMEOUT_MS` 默认 45000；Spring 异步响应默认 60000 毫秒。Python 的模型请求有独立的总预算与并发限制，详见 [AI 服务说明](../python/README.md)。

开发环境可以空服务密钥运行；使用密钥时两端必须一致。Python 生产环境要求至少 32 字符。资料、检索与词云不需要模型密钥；观点和问题合并可降级；有资料的答疑和活动总结需要真实模型。严格答疑找不到资料时直接拒答，不编造内容。

## 已有能力的兼容

`/api/ai/v1/health`、`sensitive/check`、`viewpoints/summarize`、`questions/merge`、`wordcloud/extract` 保留。页面的关键词、观点归纳、提问汇总继续使用 `/api/rooms/{roomId}/ai-tasks`，由 Java 读取原始记录并保存输入快照。

v3 的 `mode` 由房间类型生成。观点归纳和问题合并最多 100 条，词云最多 500 条，文本合计最多 40000 字符；Java 在任务入库前检查，超限不截断、不丢弃记录。每个用户最多三个未完成 Java AI 任务，失败重试仍受限制。观点结果可显示来源回答编号和代表回答；问题合并可显示主持建议。

## 房间接口

所有下列路径均以 `/api/rooms/{roomId}/ai/v3` 开头。

| 方法 | 路径 | 用途 |
| --- | --- | --- |
| GET | `/health` | 服务和模型配置状态 |
| GET / POST | `/knowledge/documents` | 当前房间资料列表；新增 `{title,text}` |
| GET / PUT / DELETE | `/knowledge/documents/{id}` | 元信息、整体替换文本、删除资料 |
| POST | `/knowledge/files?filename=...` | 原始二进制文件导入；可带 `title`、`documentId` 替换已有文件 |
| POST | `/knowledge/search` | `{query,top_k}`，top_k 为 1–8 |
| GET | `/knowledge/audit` | 房主查看本范围资料操作记录 |
| POST | `/qa/answer` | 普通资料答疑 |
| POST | `/qa/stream` | SSE 流式资料答疑 |
| POST | `/activities/analyze` | 同步活动分析 |
| POST | `/activities/jobs` | 后台活动分析 |
| GET | `/jobs/{id}` | 当前房间的后台任务状态 |

答疑请求为 `{question,style,require_sources,document_ids}`。style 为 concise/explain/guide，默认 explain；require_sources 默认 true。mode、topic、use_knowledge 和范围由 Java 决定，不接收客户端提供的任意参考内容或互动记录。

活动分析请求只接受可选的 `{from,to}` 时间范围，起始时间包含、结束时间不包含。Java 从该房间数据库读取问题、回答和评论，最多 300 条、40000 字符。参与者标识先按房间哈希，再用于 Python 的去重统计；分析原始记录不会取自浏览器传入的数组。

文本资料最多 200000 字符；文件为 TXT/PDF/PPTX、最多 8 MiB。文件名经过 URL 编码，文件字节不进行 JSON 序列化。解析失败保留旧版资料。文件导入和活动分析使用 Python 的持久化后台任务；页面保存任务编号，刷新后重新打开对应面板可继续查询。失败任务不自动重新导入或生成，避免重复副作用。

## SSE 与错误

Java 逐块转发并显式调用 Servlet 响应刷新，不依赖 Spring 包装输出流的 flush；首事件到达时间有真实 HTTP 测试保护，不等待全部生成完成才返回。前端区分 meta、delta、done、error：delta 仅为临时内容，只有 done 才确认最终结果。引用错误、断流、超时、取消或没有收到 done 时，都清除临时内容。关闭面板或切换房间会取消前端读取；不缓存半份回答。

Python 的 401/403 是服务授权错误，Java 转为 502 `ai_service_auth_failed`，避免错误地注销终端用户。连接失败为 503，超时为 504；上游 5xx 转成不包含内部诊断的 502。业务校验和范围内的 404 等状态保留。`degraded=true` 是可识别的降级结果，不作为 HTTP 失败处理。

## 验证

- Java：`cd backend-java && ./gradlew spotlessCheck test bootJar`。
- Python：在 `python/` 下执行 `python -m pytest -q`。
- 流式解析：`node --test tests/ai-v3-stream.test.cjs`。
- 完整联调：使用已安装依赖的 Python 执行 `tests/run-ai-v3-integration.py`，可通过 `--java`、`--node`、`--chrome`、`--playwright-module` 指定环境。

完整联调会在独立端口启动真实 Java/Python 服务、临时 H2/SQLite 数据库及一个明确标记的本地模拟模型，再运行教师/学生浏览器流程；不调用付费或外部模型。日志、截图和临时数据库位于打印的系统临时目录，结束后关闭该脚本启动的服务。模拟测试不代表目标模型的推理质量、耗时或费用已经验收。
