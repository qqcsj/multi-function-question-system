# 后端 B 与 Python AI 服务接口

本地分支将 `ai_service_v2` 的四项 JSON 能力接到 Java 后端。前端只调用 Java 的 `/api/ai/v1/...`，Java 调用 Python 的 `/api/v1/...`；请求 JSON 和响应 JSON 原样透传，不由 Java 重新命名字段。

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

字段限制、422 响应和降级规则以 AI 服务分支的 `app/models.py`、`app/main.py` 为准。Java 路径固定，调用方不能指定任意 Python URL。

## 当前边界

这版完成的是**接口调用链**，尚未在提交回答时自动做敏感词检测，也未自动从课堂数据库取回答触发归纳；前端需要决定调用时机并发送上述 JSON。正式联调时应确认敏感词是“提示”还是“阻止提交”，以及观点归纳、问题合并由哪位教师在何时触发。Python 服务未配置 LLM 时仍可使用健康检查、敏感词和词云；观点归纳与合并可能返回 `degraded: true`。
