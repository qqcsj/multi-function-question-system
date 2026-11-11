# 后端 B 与 Python AI 服务接口

本地分支将 `ai_service_v2` 的四项 JSON 能力接到 Java 后端。前端只调用 Java 的 `/api/ai/v1/...`，Java 调用 Python 的 `/api/v1/...`。原有通用接口继续透传 JSON；新增课堂上下文接口由 Java 从数据库读取回答房间的当前题目与回答，或提问房间的学生提问，再调用 Python。

## 启动与配置

分别启动 Python AI 服务和 Java 后端。Java 默认访问 `http://localhost:8000`；若 Python 服务位于其他地址，启动 Java 前设置环境变量 `AI_SERVICE_BASE_URL`，例如 `http://ai-service:8000`。Java 端只配置服务地址；`LLM_API_KEY`、`LLM_BASE_URL`、`LLM_MODEL` 由 Python 服务自己读取，不放进 Java 或前端。

Java 使用 3 秒连接超时和 35 秒单请求超时，不自动重试。连接 Python 失败返回 503 `{"error":"ai_service_unavailable"}`，超时返回 504 `{"error":"ai_service_timeout"}`；Python 自身返回 5xx 时，Java 返回 502 `{"error":"ai_service_error"}`，避免把内部错误内容暴露给前端。Python 返回的 422 等客户端错误及响应 JSON 保持原样；Python 返回 `degraded: true` 属于有效结果，Java 不把它改成错误。

当前 `backend-b` 分支仍使用临时表单登录、会话 Cookie 和 CSRF token。以下接口均要求登录；观点归纳和问题合并仅教师可调。将来合并后端 A 的 JWT 时，前端须改用 Bearer token，Java 到 Python 的请求格式不变。

## 路径与 JSON

| Java 路径 | Python 路径 | 请求 JSON | 响应主要字段 |
| --- | --- | --- | --- |
| `GET /api/ai/v1/health` | `GET /api/v1/health` | 无 | `status`, `service`, `version`, `llm_configured` |
| `POST /api/ai/v1/sensitive/check` | `POST /api/v1/sensitive/check` | `{"text":"待检查内容"}` | `is_sensitive`, `matched`, `replaced` |
| `POST /api/ai/v1/viewpoints/summarize` | `POST /api/v1/viewpoints/summarize` | `{"question":"你的观点？","answers":["回答一","回答二"]}` | `viewpoints:[{content,count}]`, `degraded`, `degraded_reason` |
| `POST /api/ai/v1/questions/merge` | `POST /api/v1/questions/merge` | `{"questions":["问题一","问题二"]}` | `groups:[{merged,original_count,originals}]`, `degraded`, `degraded_reason` |
| `POST /api/ai/v1/wordcloud/extract` | `POST /api/v1/wordcloud/extract` | `{"texts":["文本一","文本二"],"top_n":30}` | `words:[{word,weight,count}]` |
| `POST /api/ai/v1/questions/{questionId}/keywords` | 词云接口 | 无需提交文本 | 当前题目的全部回答关键词 |
| `POST /api/ai/v1/questions/{questionId}/viewpoints` | 观点归纳接口 | 无需提交文本；仅教师 | 当前题目的全部回答观点 |
| `POST /api/ai/v1/rooms/{roomId}/questions/merge` | 问题合并接口 | 无需提交文本；仅教师、仅提问房间 | 本房间全部学生提问的分组 |

字段限制、422 响应和降级规则以 AI 服务分支的 `app/models.py`、`app/main.py` 为准。Java 路径固定，调用方不能指定任意 Python URL。

## 回答提交与权限

学生调用 `POST /api/questions/{questionId}/answers` 或 `POST /api/rooms/{roomId}/audience-questions` 时，Java 先验证房间类型、成员身份、提交状态与长度，再调用 Python 敏感词接口。检测命中返回 422 `{"error":"sensitive_content","matched":[...]}`，不写入内容；检测成功且未命中才保存。AI 服务不可用或响应异常时，允许保存，响应头 `X-AI-Moderation: unavailable`；正常检测为 `checked`。绿色前端同源代理会转发该响应头。

课堂上下文接口由服务端查询数据，客户端不能指定回答或提问数组。学生只能为已加入、回答已公开的当前题目提取关键词；观点归纳仅限回答房间教师；问题合并仅限提问房间教师，且只能操作自己课程下的房间。合并不会修改原始提问。当前演示账号为本地临时身份，正式联调仍需与后端 A 的身份体系整合。未配置 LLM 时，观点与问题合并会返回 `degraded: true` 的规则结果。
