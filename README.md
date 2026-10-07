# multi-function-question-system
2026秋季软件工程课程项目：多功能问答互动系统，支持课堂问答、讲座提问与小组讨论。

## AI服务

## 1.环境依赖
```bash
pip install -r requirements.txt
```

## 2.接口
> 基于当前 `demo.py`，FastAPI + JSON。

## 服务地址与端口

- **默认地址：`http://localhost:8000`**
- 端口定义在 `demo.py` 的启动入口（`port=8000`），服务绑定 `0.0.0.0`，本机和局域网内其他机器都能访问。
- 本机访问用 `localhost`；前端跑在别的机器时，把地址换成后端机器的局域网 IP，例如 `http://192.168.1.100:8000`。
- 接口调试页面（Swagger）：`http://localhost:8000/docs`。

### 启动后端

```bash
cd ai_service
uvicorn demo:app --host 0.0.0.0 --port 8000 --reload
```

启动成功后访问 `GET http://localhost:8000/test/hello`，返回 `{"status":"ok"}` 即表示服务就绪。

### 前端怎么对接

前端把所有请求的 base URL 统一指向后端地址，**建议抽成一个配置项，不要散落在每个请求里**——换端口 / 换机器时只改这一处：

```js
const API_BASE = "http://localhost:8000";           // 本机联调
// const API_BASE = "http://192.168.1.100:8000";    // 连后端开发机时改成后端 IP
fetch(`${API_BASE}/test/sensitive-check`, { method: "POST", body: JSON.stringify({ text }) })
```

### 改端口 / 换地址怎么办

- 后端：改 `demo.py` 里的 `port=8000`，或改启动命令的 `--port`。
- 前端：同步改上面的 `API_BASE`。
- 前后端端口必须一致，否则请求会连不上（404 / 拒绝连接）。

## 通用约定

- 数据格式：JSON（UTF-8），POST 请求体为 JSON 对象。
- 参数校验失败返回 `422`；API Key 未配置返回 `500`；上游 LLM 调用失败返回 `502`。
- 错误响应体：`{"detail": "错误描述"}`。

## 接口

### 1. 健康检查

`GET /test/hello`

响应：

```json
{ "message": "AI 服务运行正常", "status": "ok", "model": "deepseek-ai/DeepSeek-V3.1-Terminus", "timestamp": 1728201600.123 }
```

### 2. 敏感词检测

`POST /test/sensitive-check` — 本地关键词匹配，命中以 `***` 替换。

请求：

```json
{ "text": "这个为什么可以这样做" }
```

响应：

```json
{ "is_sensitive": true, "matched": "这个,为什么", "replaced": "*** ***可以这样做" }
```

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| `is_sensitive` | bool | 是否命中敏感词 |
| `matched` | string \| null | 命中的词，多个用 `,` 连接，未命中为 `null` |
| `replaced` | string | 替换后文字，未命中等于原文 |

### 3. 观点归纳

`POST /test/summarize-demo` — 问题 + 多条回答 → 归纳为 3~5 条核心观点并统计支持人数。

请求：

```json
{ "question": "RNN 和 LSTM 有什么区别？", "answers": ["LSTM 通过门控机制解决梯度消失", "Transformer 已取代 RNN"] }
```

响应：

```json
{ "viewpoints": [ { "content": "LSTM通过门控机制解决梯度消失", "count": 1 }, { "content": "Transformer完全替代了RNN", "count": 1 } ] }
```

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| `viewpoints[].content` | string | 观点内容（20 字以内） |
| `viewpoints[].count` | int | 支持该观点的回答数 |

> 降级策略：AI 返回无法解析为 JSON 数组时，降级为原文摘要。

## 配置

在 `config.py` 中配置 `API_KEY`、`BASE_URL`、`MODEL`、`KEYWORDS`（敏感词列表）。

## 备注

- 「问题合并」已定义 prompt，尚未暴露 HTTP 端点。
- 接口带 `/test` 前缀，正式化时可能调整。
