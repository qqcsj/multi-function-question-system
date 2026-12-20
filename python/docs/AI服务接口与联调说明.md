# AI 服务 v2：接口与联调说明

## 1. 使用范围与前置约定

本版覆盖课堂、讲座和讨论。所有接口保留 `/api/v1` 前缀，服务版本升为 `2.0.0`。未增加自动出题、辅助评分、个人复习计划或多轮对话记忆。

Java 负责用户登录、角色与课程/活动权限、原始业务记录、前端业务入口。AI 服务只处理 Java 授权提供的数据，不连接 Java 的业务数据库，不根据用户提交的任意 URL 下载资料。

| 请求头 | 约定 |
| --- | --- |
| `X-Service-Key` | 对应服务端 `SERVICE_API_KEY`，仅由 Java 后端保存；开发环境空密钥可跳过，生产环境强制配置。 |
| `X-Scope-ID` | 由 Java 校验权限后确定，例如 `course:42`、`lecture:18`、`discussion:9`。知识库、答疑、活动分析和任务查询必填。允许 1～100 个英文字母、数字、下划线、点、冒号和短横线。 |
| `Content-Type` | 普通请求为 `application/json`；文件导入为 `application/octet-stream`。 |

`X-Scope-ID` 是隔离范围，不是登录凭证。Java 不能直接信任前端传来的范围编号；如果同一课程和讲座需要共享资料，应由 Java 明确映射到授权的同一资料范围。

响应附 `X-Request-ID`，用于排查问题。生产环境关闭 `/docs` 与 `/openapi.json`；开发环境文档可访问，在 Swagger 的 Authorize 中填服务密钥，接口参数中填 `X-Scope-ID`。

## 2. 接口总览

| 方法 | 路径 | 作用 |
| --- | --- | --- |
| GET | `/api/v1/health` | 本地存活及模型配置状态，不主动请求上游。 |
| GET | `/api/v1/metrics` | 当前进程模型请求、缓存、token 用量、耗时累计、错误及后台队列状态。 |
| POST | `/api/v1/sensitive/check` | 本地敏感检测，可选模型语境审核。 |
| POST | `/api/v1/viewpoints/summarize` | 观点归纳与原始回答编号追溯。 |
| POST | `/api/v1/questions/merge` | 问题合并、分类、优先级和主持人处理建议。 |
| POST | `/api/v1/wordcloud/extract` | 关键词、权重、频率，可选模型主题解读。 |
| POST | `/api/v1/qa/answer` | 独立问题答疑，支持直接参考资料及知识库。 |
| POST | `/api/v1/qa/stream` | SSE 流式答疑。 |
| POST | `/api/v1/knowledge/documents` | 导入参考文本，返回 201。 |
| GET | `/api/v1/knowledge/documents` | 当前范围的资料列表。 |
| GET / PUT / DELETE | `/api/v1/knowledge/documents/{id}` | 查询元信息、替换文本、删除资料。 |
| POST | `/api/v1/knowledge/files` | 导入或替换文件，返回 202 和后台任务。 |
| POST | `/api/v1/knowledge/search` | 检索当前范围资料，返回页码与摘录。 |
| GET | `/api/v1/knowledge/documents/{id}/visual-elements` | 查询当前范围资料的图表等视觉结构化元素。 |
| GET | `/api/v1/knowledge/audit` | 当前范围最近 100 条审计动作。 |
| POST | `/api/v1/activities/analyze` | 同步活动总结与讨论洞察。 |
| POST | `/api/v1/activities/jobs` | 提交后台活动分析，返回 202。 |
| GET | `/api/v1/jobs/{id}` | 查询当前范围的任务状态与结果。 |

`mode` 可取 `classroom`、`lecture`、`discussion`。答疑和活动分析不支持 `history` 或会话记忆字段。

## 3. 原有接口的扩展

- 观点归纳保留 `content`、`count`，增加 `answer_indexes`、`representative_answer` 和 `kind`。代表回答由程序从真实输入选取；`kind` 为 `viewpoint` 或 `unrelated`。
- 问题合并保留 `merged`、`original_count`、`originals`，增加 `question_indexes`、`category`、`priority`、`suggested_action`。类别为 `concept/practical/discussion/off_topic/other`，优先级为 `low/normal/high`。
- 敏感检测支持 `use_llm`。不传时采用自动路由：本地规则先计算风险，只有 `suspicious` 内容自动调用模型；传 `false` 可强制仅本地检测，传 `true` 可强制调用模型。返回 `risk_score`、`risk_level`（`safe/suspicious/high`）、`need_llm`、`signals`、`action`、`categories`、`reason`、`degraded`。`action` 实际取值 `allow`（放行）、`mask`（命中词已遮罩）或 `block`（阻断）：本地高危直接 `block`，命中词遮罩 `mask`，`suspicious` 交由模型做 `allow`/`block` 二值决断。模型不会撤销本地已命中词的遮罩；不能把 `replaced` 单独当作安全结论。
- 词云增加可选 `interpret`（默认 false）和 `mode`，返回 `interpretation` 与 `degraded`。基础词频仍由本地算法计算。
- 批量文本每条最多 5000 字符，总计最多 40000 字符；空白条目直接返回 422，避免删除空白后导致编号错位。回答最多 100 条，合并问题 2～100 条，词云文本最多 500 条。

Java DTO 应兼容新增字段。`count` 是回答条目数，`original_count` 是问题条目数，不能直接标为去重参与人数。

## 4. 智能答疑

请求示例：

```json
{
  "question": "本次讨论重点是什么？",
  "topic": "人工智能与隐私",
  "mode": "discussion",
  "style": "concise",
  "references": [
    {"title": "活动说明", "text": "讨论聚焦个人数据保护与数据最小化。", "page": 1}
  ],
  "use_knowledge": true,
  "require_sources": true
}
```

`style` 为 `concise/explain/guide`。`references` 最多 8 份，单份最多 20000 字符，合计最多 24000 字符。`document_ids` 可选，用于缩小知识库检索范围；空数组表示不检索任何文档，省略时检索当前范围全部资料。

默认 `require_sources=true`。没有找到资料时返回 `refused=true`，不调用模型；检索到资料后，模型仍应根据是否足够支持回答决定拒答。设置 false 才允许无来源的通用知识解释。

响应包含 `answer`、`sources`、`grounded`、`refused`。引用来源由服务分配 `S1` 等编号，模型只能引用真实提供的编号。`sources` 包含资料标题、可用的文档编号、页码和摘录。

`grounded=true` 表示返回了通过编号校验的资料引用，不等同于答案经过事实证明；引用是否在语义上支持答案仍需核对。

### 流式约定

`POST /api/v1/qa/stream` 接收相同请求，响应为 `text/event-stream`。Java 需要以流式方式转发，不应缓冲到整个响应结束。

- `meta`：请求编号与暂定状态。
- `delta`：模型片段，`provisional=true`，只用于临时展示。
- `done`：引用校验通过后的完整答疑响应，前端以该内容确认并替换临时文本。
- `error`：失败原因和 `discard_partial=true`，前端必须丢弃未确认片段。

流式 HTTP 头已经返回后，模型失败通过 `error` 事件报告，HTTP 200 不代表完整回答成功。无资料直接拒答时只返回 `done`。流式输出开始后不自动重试，不缓存部分答案。

## 5. 资料管理与文件导入

文本导入或替换使用：

```json
{"title":"讲座背景资料","text":"本次讲座主要讨论人工智能的应用与隐私问题。"}
```

文件导入使用原始文件字节作为请求体：

```text
POST /api/v1/knowledge/files?filename=lecture.pptx&title=讲座资料
Content-Type: application/octet-stream
X-Service-Key: 后端配置的服务密钥
X-Scope-ID: lecture:18
```

查询参数须由 HTTP 客户端正确编码。更新已有文件时再提供 `document_id`；任务成功后整体替换内容和索引。文件解析失败时保留旧版资料。`recognition_mode` 可选：`auto`（默认，检测有图片/图形的页面）、`text_only`（只提取原生文字）、`vision`（全部页面交给视觉模型；TXT 不适用）。

支持 UTF-8 TXT、PDF、PPTX、PNG、JPG/JPEG 和 WebP。原生文字与表格继续本地提取；扫描 PDF、图片、PPTX 图表或视觉形状由单独配置的多模态模型按页识别。PPTX 的视觉页需在服务机安装 LibreOffice，缺失时任务返回 `vision_renderer_unavailable`。模型未配置而文件需要视觉处理时任务返回 `vision_not_configured`。页面识别结果必须通过结构校验后才写入索引；模型失败或结果非法时任务失败，替换文档的旧版本保持不变。图片识别只保留识别文字与结构化结果，不永久保存原始图片或页面预览。

默认文件请求上限 8 MiB、200 页、提取/识别文本 200000 字符；视觉处理页数上限由 `VISION_MAX_PAGES` 控制（默认 40）。PPTX 另有限制解压大小和内部文件数量。每个范围最多 100 份资料、200 万字符。文件只在处理时保留于内存或短暂的转换临时目录，数据库保存脱敏文字、视觉元素结构、检索索引和元信息。视觉页面图片会发送至配置的模型服务。

`GET /api/v1/knowledge/documents/{id}/visual-elements` 返回当前范围该资料的视觉元素、页码、类型与结构化字段。`/knowledge/search` 和 `/qa/answer` 的来源可包含 `content_type`（如 `chart`）与 `visual_element_id`，仍使用原有 `S1` 等引用编号；引用编号校验不等于语义事实核验。对无法辨认的图表数值应保留不确定说明，不作为确切数据引用。

检索请求示例：

```json
{"query":"隐私保护","top_k":5}
```

检索采用本地中文分词和全文相关性排序，无需额外向量模型或向量数据库。它不保证召回所有同义表达；回答时由模型结合找到的资料判断依据。`top_k` 为 1～8。更新和删除资料会同步更新索引；答疑每次重新检索，已删除内容不再作为知识库来源。

## 6. 活动总结与讨论洞察

同步分析与后台分析使用相同请求：

```json
{
  "title":"人工智能讲座互动",
  "topic":"应用与隐私",
  "mode":"lecture",
  "interactions":[
    {"id":"r1","text":"如何保护个人隐私？","kind":"question","participant_id":"u1","phase":"提问"},
    {"id":"r2","text":"应限制个人数据采集。","kind":"answer","participant_id":"u2","phase":"回应"}
  ]
}
```

`kind` 为 `question/answer/comment`，每条 `id` 必须唯一。最多 300 条，文本总计最多 40000 字符。`phase` 最多 12 个不同值，也可由 Java 用时间段标注；省略时为“整体”。

响应将实际统计与模型分析分开：

- `statistics`：记录、问题、回答、评论数量；阶段条目数；已提供标识的去重参与人数与标识完整性。没有任何参与者标识时人数为 null，不推算活动总人数。
- `analysis`：总体总结、高频问题、主要观点、分歧、未回应问题、可能的误解与主持建议。每条洞察附真实 `evidence_ids`；`hot_questions` 的 `question_count` 由对应提问记录数量计算，不能引用回答或评论凑数。
- `phases`：各阶段的重点和证据编号；禁止跨阶段引用编号。
- `coverage`：明确分析只覆盖本次输入的互动记录。

参与者标识仅用于本地去重统计，不发送给模型。证据编号会验证存在性、唯一性和阶段归属，模型不能改写程序统计。观点与“可能的误解”仍需要主讲人或主持人审核。

## 7. 后台任务、错误与降级

后台提交返回任务 `id`、`kind`、`status`、时间和结果。状态为 `pending/running/succeeded/failed`。通过 `GET /api/v1/jobs/{id}` 查询，跨范围查询统一返回 404。

默认 2 个后台工作协程、32 个等待名额，任务表最多 1000 条，结果保留 24 小时。队列或任务配额满时返回 503。进程重启后未完成任务标记 `service_restarted`，不会自动续跑；正常关闭尽量等待已提交任务完成。需要重试的文件导入由 Java 确认后重新提交，防止重复资料。

| 情况 | 处理 |
| --- | --- |
| 未授权 | HTTP 401，`unauthorized`。 |
| 缺少或非法范围 | HTTP 400。 |
| 请求或模型输入过大 | HTTP 413。 |
| 业务字段、文件格式或解析错误 | HTTP 422；文件后台解析错误体现在任务失败状态。 |
| 请求过频 | HTTP 429，附 `Retry-After`。 |
| 模型超时 | HTTP 504，`llm_timeout`。 |
| 模型未配置、繁忙、限流或熔断 | HTTP 503。 |
| 模型鉴权失败、响应格式异常、引用不合法、输出截断 | HTTP 502。 |

新功能无法可靠生成内容时明确失败，不虚构答案或报告。观点归纳、问题合并保留可识别的本地降级结果；词云主题解读失败时基础词云仍可用。语义审核失败时按本地规则处理并标记 `degraded=true`。

## 8. 部署与调优

所有安装、运行、测试使用 `ai-env`。配置见根目录 `.env.example`。

- 默认模型网络超时 15 秒、单次任务总预算 32 秒（含排队、重试和退避），队列等待最多 3 秒，并发最多 4。
- 仅对网络错误、超时、429 和部分临时 HTTP 错误重试；鉴权、参数错误和非法输出不盲目重试。
- 模型缓存按范围与完整脱敏请求隔离，默认 120 秒、128 条，只有校验成功的完整结果可缓存。原始文本不会作为缓存键直接保存。
- 连续模型失败达到阈值后短暂熔断；缓存和指标均为当前进程内状态，重启清空。
- JSON 模式和关闭思考参数默认关闭；确认服务商支持后分别启用 `LLM_JSON_MODE`、`LLM_DISABLE_THINKING`，避免通用接口发送不兼容参数。
- 默认限制每个连接来源 120 请求/分钟，不信任 `X-Forwarded-For`；Java 集中调用量较大时应按实际负载调整，业务用户级限流仍由 Java 实施。
- 默认模型完整输入上限为 60000 字符，是模型前置保护，不是精确 token 计数。即使业务字段分别合法，最终输入超预算时仍会明确失败。
- SQLite、资料索引和任务结果在 `data/ai_service.sqlite3`，运行时锁避免同一数据库启动多个实例。当前使用 `--workers 1`；多实例部署需要另行设计共享任务队列和配额。
- 推荐关闭 Uvicorn 访问日志，使用服务自带脱敏元信息日志，避免 URL 中的文件名或标题进入默认访问日志。

实际上游耗时、推理质量与收费需要使用目标服务商配置另行验收。本次自动化验证使用模拟模型，不将流式首屏改善等同于总推理耗时降低。
