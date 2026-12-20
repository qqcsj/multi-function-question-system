# 绿色课堂 AI 功能联调

本分支只改 `frontend-a/`。使用绿色页面 `team.html`，不修改 `/` 和 `prototype/` 的原型。后端配套分支为 `backend-b-ai-integration`，Python 服务使用团队已有的 `ai_service_v2`。

## 功能与房间类型

| 房间 | 学生 | 教师 AI 菜单 |
| --- | --- | --- |
| 回答房间 `ANSWER` | 回答当前题目；提交时自动检测敏感词 | 当前题目全部回答的关键词、观点归纳 |
| 提问房间 `QUESTION` | 提交问题；提交时自动检测敏感词 | 本房间全部学生提问的相似问题汇总 |

命中敏感词时，Java 返回 422，页面说明命中词并保留输入内容供修改。检测服务不可用时，Java 允许保存并返回 `X-AI-Moderation: unavailable`，页面提示“未完成检测”。回答房间的关键词只有在教师公开回答后才对学生可见。AI 结果仅用于展示，不会自动改写回答、问题或分数。

## 本地启动

1. 按 `ai_service_v2` 的 README 启动 Python AI 服务。模型凭据只放在该服务被 Git 忽略的 `.env` 中，不放在前端或 Java 仓库。
2. 启动 `backend-b-ai-integration/backend-java`，设置 `AI_SERVICE_BASE_URL` 为 Python 服务地址；默认地址为 `http://localhost:8000`。
3. 从仓库根目录运行 `python frontend-a/server.py --port 8771 --backend http://127.0.0.1:8080`，打开 `http://127.0.0.1:8771/team.html`。

当前后端 B 分支使用演示 Cookie 登录和 CSRF。绿色前端把 `/api`、`/login`、`/logout` 同源代理到 Java；不直接请求 Python。与团队 JWT 登录、正式用户和统一房间模型的合并，仍需双方联调。

## 调用的后端接口

- 回答提交：`POST /api/questions/{questionId}/answers`
- 学生提问：`POST /api/rooms/{roomId}/audience-questions`
- 关键词：`POST /api/ai/v1/questions/{questionId}/keywords`
- 观点归纳：`POST /api/ai/v1/questions/{questionId}/viewpoints`
- 提问汇总：`POST /api/ai/v1/rooms/{roomId}/questions/merge`

前端不提交用于 AI 归纳的回答或问题数组；Java 根据已登录身份、房间类型与当前课堂数据读取。观点和提问汇总响应中的 `degraded: false` 表示使用了模型结果；`true` 表示服务使用了规则降级结果。
