# 多功能问答互动系统 · AI 服务 v2

面向课堂、讲座和讨论活动的 Python AI 服务。通过 Java 后端接入业务系统。问答使用文本大模型；文档视觉内容入库可另外配置多模态模型。

## 已实现功能

- `GET /api/v1/health`：服务健康检查
- `POST /api/v1/sensitive/check`：基于 Trie/DFA 最长匹配的敏感词检测
- `POST /api/v1/viewpoints/summarize`：观点归纳，回答数量由 Python 根据回答编号计算
- `POST /api/v1/questions/merge`：相似问题分组与合并
- `POST /api/v1/wordcloud/extract`：jieba 分词、停用词过滤、TF-IDF 权重和词频统计
- LLM 超时、网络故障、非法 JSON、错误编号等情况的确定性降级
- 不调用真实 LLM 的自动测试
- 观点和问题来源追溯、问题类别与优先级、可选语义审核和主题解读
- `POST /api/v1/qa/answer`：独立问题答疑，支持参考文本、知识库检索和来源校验
- `POST /api/v1/qa/stream`：SSE 流式答疑，最终结果完成引用校验后确认
- `/api/v1/knowledge/*`：资料导入、更新、删除、检索和范围内审计；支持扫描 PDF、图片和 PPTX 视觉内容识别
- `POST /api/v1/activities/analyze`：活动总结、主要观点、争议、待回应问题及阶段洞察
- `POST /api/v1/activities/jobs`、`GET /api/v1/jobs/{id}`：后台分析与任务状态
- 服务鉴权、范围隔离、请求限制、隐私脱敏、连接池、并发控制、缓存与故障熔断

本次范围不包含自动出题、辅助评分、多轮对话记忆或个人复习画像。

接口字段、请求示例、错误处理与部署边界见 [AI 服务接口与联调说明](docs/AI服务接口与联调说明.md)。逐项变更记录见 [CHANGELOG](docs/CHANGELOG.md)。

课程交付文档： [需求规格说明书](docs/软件需求规格说明书.md) · [概要设计说明书](docs/概要设计说明书.md) · [测试说明与验收标准](docs/测试说明与验收标准.md)。

## 1. 使用 Conda 环境并安装依赖

```powershell
cd D:\group-program\multi-function-question-system
conda activate ai-env
python -m pip install --no-user -r requirements.txt
```

如果当前终端不能正常执行 `conda activate`，可以不激活环境，直接运行：

```powershell
conda run -n ai-env python -m pip install --no-user -r requirements.txt
```

## 2. 配置

首次使用时复制示例配置；已有 `.env` 时请按示例补充新配置，保留原有密钥：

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

扫描页、图表及图片入库时，还需配置支持 Chat Completions `image_url` 输入的视觉模型：

```dotenv
VISION_API_KEY=
VISION_BASE_URL=
VISION_MODEL=
VISION_MAX_PAGES=40
```

视觉识别默认只发送含图片/矢量图形的 PDF 页面和带图片/图形的 PPTX 幻灯片。PPTX 的视觉页需要部署机安装 `soffice`（LibreOffice）；纯文本 PPTX 不需要。文件识别过程中页面图片会发送到配置的视觉模型服务，请确认服务商的数据处理约定。没有配置视觉模型时，纯文本文件仍可导入，需要视觉处理的任务返回 `vision_not_configured`，不会悄悄漏掉视觉内容。

如果暂时不填写，健康检查、本地敏感词、词云、资料管理和检索仍然可用；观点归纳及问题合并返回本地降级结果，标记 `degraded=true`。需要模型的答疑、活动分析会明确报错；严格资料答疑无匹配资料时直接拒答。

开发环境可以不配置 `SERVICE_API_KEY`；生产环境设置 `APP_ENV=production`，必须提供至少 32 字符的服务密钥。Java 通过 `X-Service-Key` 调用。知识库、答疑、活动分析和任务查询还必须携带经 Java 权限校验的 `X-Scope-ID`，例如 `course:42` 或 `lecture:18`。该头代表可信业务范围，不等同于终端用户登录凭证。

## 3. 启动

### 本地开发

```powershell
conda run -n ai-env python -m uvicorn app.main:app --host 127.0.0.1 --port 8000 --reload --no-access-log
```

### 单进程运行

```powershell
conda run --no-capture-output -n ai-env python -m uvicorn app.main:app --host 127.0.0.1 --port 8000 --workers 1 --no-access-log --log-level info
```

开发环境打开 Swagger（生产环境关闭文档端点）：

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

测试通过 monkeypatch 和 HTTP 模拟响应验证模型成功、超时、限流、重试、引用校验及流式处理，不消耗 API 额度。文件解析测试使用内存中构造的 PDF/PPTX，数据库使用测试临时目录。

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

容器间访问需要在容器内监听 `0.0.0.0`，并配置服务密钥与内部网络；上面的默认启动命令只监听本机。

建议 Java 端连接超时设为 3 秒，响应超时设为 45 秒；资料上传和后台任务提交不应盲目重试，以免产生重复任务。`degraded=true` 表示本地算法结果，不应直接视为 HTTP 调用失败。流式失败后应丢弃暂定内容。

默认 SQLite 数据文件位于 `data/ai_service.sqlite3`，启动自动创建，已加入 Git 忽略规则。资料文本、索引、审计和任务结果保存在本地 AI 数据库中，不连接 Java 业务数据库。当前后台队列采用单进程，同一数据库启动第二个实例时会拒绝启动；正常重启后，未完成任务标记失败，已完成任务结果在保留期内仍可查询。

## 6. 数据文件

- `data/sensitive_rules.json`：分级敏感规则，包含类别、等级和处理动作；运行时仍使用本地 Trie 快速匹配
- `data/stopwords.txt`：词云停用词，每行一个
- `data/user_dict.txt`：jieba 自定义词典，格式与 jieba 用户词典一致

修改这些文件后需要重启服务。

资料支持 UTF-8 TXT、PDF、PPTX 和 PNG/JPEG/WebP。`recognition_mode=auto` 按页选择视觉处理，`text_only` 只提取原生文字，`vision` 对全部页面进行视觉识别（不适用于 TXT）。图片和扫描资料需要配置视觉模型；PPTX 视觉页还需要 LibreOffice。只保存识别文字和结构化视觉元素，不持久化原图；不支持音视频理解，复杂图表与公式的准确性仍需核对。

