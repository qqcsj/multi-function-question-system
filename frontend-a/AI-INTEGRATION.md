# 前端 A 与 AI 服务联调约定（待 Java 后端确认）

AI 同学的 `ai_service_v2` 分支已经提供四个 Python 接口：敏感词 `/api/v1/sensitive/check`、归纳 `/api/v1/viewpoints/summarize`、问题合并 `/api/v1/questions/merge`、词云 `/api/v1/wordcloud/extract`。前端浏览器只请求同源 Java，Java 再调用 Python；前端不保存 AI 服务地址或 API Key。

## 课堂模式：优先对接

1. **回答内容审核**：Java 在 `POST /api/questions/{questionId}/answers` 接收回答前调用 Python 敏感词接口，请求 `{ "text": "回答内容" }`，结果包含 `is_sensitive`、`matched`、`replaced`。若拒绝，Java 返回 4xx 与 `{ "message": "可供学生修改的提示" }`。前端已能显示 `message`，且提交失败时保留原输入。不能只靠前端预检；讨论消息若将来有接口也应由 Java 校验。
2. **教师主动归纳**：建议 Java 提供 `POST /api/questions/{questionId}/ai/viewpoints`，仅当前题所属房间教师可调用；Java 从数据库取题目和回答，再请求 Python `/api/v1/viewpoints/summarize`，请求 `{ "question": "题目", "answers": ["回答1", "回答2"] }`。Java 返回 `{ "viewpoints": [{ "content": "观点", "count": 2 }], "degraded": false }`，可附 `degraded_reason`。前端已准备按钮、结果和降级提示。当前 Java 分支没有该接口，点击时会明确提示尚未接通；不得宣称 AI 归纳已可用。

## 讲座模式：待正式讲座接口

问题合并需要 Java 收集讲座问题并调用 Python `/api/v1/questions/merge`，请求 `{ "questions": ["问题1", "问题2"] }`；返回 `groups[]`，每组含 `merged`、`original_count`、`originals`，还有 `degraded`。词云使用 `/api/v1/wordcloud/extract`，请求 `{ "texts": ["问题1"], "top_n": 30 }`，返回 `words[]`，每项含 `word`、`weight`、`count`。前端 A 负责讲座展示，但讲座正式房间、问题列表和 Java AI 转发接口尚未提供，当前原型是模拟数据。

## 联调检查

- Java 应在服务端完成身份与房间权限检查，不接受浏览器自称教师。
- AI 返回 `degraded: true` 时显示降级标签，不把它当成调用失败或高可信结论。
- 后端对 AI 超时、失败及敏感词命中应返回清晰的 HTTP 状态与 `message`；前端不得显示“审核已启用”，直到 Java 真正拦截提交。
- 现有前端只对接原始团队后端已有的课堂接口及上述待接的归纳入口，不直连 Python，也不修改后端源码。
