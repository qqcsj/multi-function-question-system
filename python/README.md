# 多功能问答互动系统 · AI 服务 v1

这是一个与原 `ai/` 目录完全独立的新实现，不会依赖或修改旧版代码。

## 已实现功能

- `GET /api/v1/health`：服务健康检查
- `POST /api/v1/sensitive/check`：基于 Trie/DFA 最长匹配的敏感词检测
- `POST /api/v1/viewpoints/summarize`：观点归纳，支持人数由 Python 根据回答编号计算
- `POST /api/v1/questions/merge`：相似问题分组与合并
- `POST /api/v1/wordcloud/extract`：jieba 分词、停用词过滤、TF-IDF 权重和词频统计
- LLM 超时、网络故障、非法 JSON、错误编号等情况的确定性降级
- 不调用真实 LLM 的自动测试

## 1. 使用 Conda 环境并安装依赖

```powershell
cd D:\SE\multi-function-question-system\ai_service_v1
conda activate ai-env
python -m pip install -r requirements.txt
```

如果当前终端不能正常执行 `conda activate`，可以不激活环境，直接运行：

```powershell
conda run -n ai-env python -m pip install -r requirements.txt
```

## 2. 配置

复制示例配置：

```powershell
Copy-Item .env.example .env
```

然后自行填写 `.env` 中的以下三项：

```dotenv
LLM_API_KEY=
LLM_BASE_URL=
LLM_MODEL=
```

项目不会把 API Key 写入源代码。`.env` 已被 `.gitignore` 忽略。

如果暂时不填写，健康检查、敏感词和词云仍然可用；观点归纳及问题合并会返回可用的降级结果，并标记 `degraded=true`。

## 3. 启动

##### 不输出日志
```powershell
conda run -n ai-env python -m uvicorn app.main:app --host 0.0.0.0 --port 8000 --reload
```

##### 输出日志
```powershell
conda run --no-capture-output -n ai-env python -m uvicorn app.main:app --host 0.0.0.0 --port 8000 --access-log --log-level info
```

打开 Swagger：

```text
http://localhost:8000/docs
```

健康检查：

```text
http://localhost:8000/api/v1/health
```

## 4. 运行测试

```powershell
conda run -n ai-env python -m pytest -v
```

测试通过 monkeypatch 模拟 LLM 响应，不消耗 API 额度。

## 5. Java 后端联调约定

Java 后端应调用 Python 服务，前端不应直接调用 Python：

```text
前端 -> Java 后端 -> Python AI 服务
```

本地地址：

```text
http://localhost:8000
```

Docker Compose 中应使用 Python 服务名，例如：

```text
http://ai-service:8000
```

建议 Java 端连接超时设为 3 秒，响应超时设为 35 秒，最多重试一次。`degraded=true` 是正常的降级响应，不应直接视为 HTTP 调用失败。

## 6. 数据文件

- `data/sensitive_words.txt`：敏感词，每行一个
- `data/stopwords.txt`：词云停用词，每行一个
- `data/user_dict.txt`：jieba 自定义词典，格式与 jieba 用户词典一致

修改这些文件后需要重启服务。

