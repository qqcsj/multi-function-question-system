# 多功能问答互动系统

面向课堂问答、讲座提问和小组讨论的互动系统。本分支在已合入 backend-b 的主分支上整合 AI v3，保留投票、评分、成绩导出和现有页面，并将资料、答疑与活动总结接入 AI 助教。

浏览器通过 Java 服务访问页面和业务接口；Java 负责身份校验、数据保存与任务调度，并调用 Python 提供的 AI 能力。

## 功能范围

- 小组多选投票、取消选择、截止时间和实时排行。
- 评分记录查询、改分、删除及批量加分。
- 本节课逐题成绩、整学期逐课成绩 Excel，均附评分明细；保留累计 CSV。
- 按房间与时间范围导出历史消息。
- 持久化 AI 任务、状态查询、失败历史、重试及重启恢复。
- 房间资料导入与检索、带来源的普通/流式答疑、基于实际记录的活动总结。
- 房间自动到期与旧数据逻辑归档，归档后仍可查询和导出。
- 已提交回答恢复、投票同步、异步下载认证等回归修复。

## 项目结构

```text
frontend-a/      已接入真实接口的互动前端
backend-java/    Spring Boot、JWT、H2、WebSocket、Excel 导出
python/          FastAPI AI 服务
```

## 本地启动

需要 JDK 25、Python 3.11 或以上。首次构建及安装依赖需要网络。以下命令在仓库根目录执行。

先在一个终端启动 Python（macOS / Linux）：

```sh
python3 -m venv ../question-system-ai-env
../question-system-ai-env/bin/python -m pip install -r python/requirements.txt
cd python
../../question-system-ai-env/bin/python -m uvicorn app.main:app --host 127.0.0.1 --port 8000
```

Windows 可用 `py -m venv ..\question-system-ai-env` 创建环境，安装依赖后在 `python/` 中用 `..\..\question-system-ai-env\Scripts\python.exe -m uvicorn app.main:app --host 127.0.0.1 --port 8000` 启动。

再开一个终端启动 Java：

```sh
cd backend-java
./gradlew bootRun --args="--server.address=127.0.0.1 --server.port=8081"
```

Windows 将 `./gradlew` 替换为 `.\gradlew.bat`。打开 `http://127.0.0.1:8081/` 注册账号，选择教师或学生身份。可用普通窗口和无痕窗口分别登录两个角色。

Java 构建时自动包含 `frontend-a/`，不需要单独启动前端服务器或手动复制页面。默认本地数据库位于 `backend-java/data/`，不会随源码交付；演示账号和房间需在各自电脑创建。

Python 的模型配置参见 [Python 说明](python/README.md) 和 `python/.env.example`。未配置真实模型时，关键词可正常提取，观点归纳和提问合并使用降级逻辑；已验证任务流程不等于验证了真实模型效果。

## AI v3 配置

在原有启动命令之外，Java 的 `AI_SERVICE_API_KEY` 应与 Python 的 `SERVICE_API_KEY` 设置为相同服务密钥。模型配置只保留在 Python 的 `.env` 中，浏览器不接触任何服务或模型密钥。完整变量、权限与限制见 [AI v3 接入说明](backend-java/AI_INTEGRATION.md)。

## 从页面体验

1. 教师创建课堂并发布题目，学生通过六位房号加入并作答。
2. 教师打开“课堂成绩”，可逐条或批量加分，也可修改、删除评分记录。
3. 选择“导出本节课 Excel”查看逐题得分，或选择“导出整学期 Excel”查看同一课程班下各次课堂的累计情况；两个文件都附有评分明细。
4. 在小组房间中创建投票，成员可多选、修改或取消选择，页面同步显示排行。
5. 房主可在“到期与历史导出”中设置自动结束时间，并按时间范围下载历史消息。

创建同一学期的多次课堂时，应填写相同的课程班 ID；不同学期使用不同 ID。未关联课程班的独立房间使用本节课导出。未作答和未评分分别显示，成绩合计只统计已记录加分。

## 验证与说明

```sh
cd backend-java
./gradlew spotlessCheck test bootJar
```

本次完成 49 项 Java 自动化测试，包含真实 HTTP 下载、权限、并发、导出内容、归档及 AI 容错。浏览器回归验证了师生作答、评分、两种 Excel 导出、历史下载、投票、手机布局、房间到期与真实 Python 服务中断后的重试恢复。可重复执行的边界脚本为 `tests/backend-b-browser-regression.cjs`，需安装 Playwright 和 Chrome，可通过 `PLAYWRIGHT_MODULE`、`CHROME_PATH`、`CLASSROOM_URL` 指定本机环境。

接口、任务分工映射及参数见 [后端 B 交付说明](backend-java/README.md)。整学期按同一课程班 ID 汇总，不同学期应使用不同 ID；每个课堂房间计为一次课。

本分支以 `main@2270d36` 为基础，已本地整合 `ai_service_v3@2a69559`。前端沿用 main 的导航和布局，新能力位于 AI 助教的“AI 工具”内。房主可以管理房间资料和生成活动总结，成员可以检索及答疑。

Java 配置 `AI_SERVICE_API_KEY`，Python 配置相同的 `SERVICE_API_KEY`；这两个服务密钥与 Python 的模型密钥用途不同。模型未配置时资料导入和检索可用，生成答疑和总结会明确提示不可用，严格答疑没有资料时拒答。详见 [AI v3 接入说明](backend-java/AI_INTEGRATION.md)。

AI v3 原有 73 项 Python 测试与 5 项前端流式解析测试用于验证算法、协议及故障处理。完整浏览器联调入口为 `tests/run-ai-v3-integration.py`，使用真实 Java/Python 和本地模拟模型，不调用外部模型或产生 API 费用。

历史测试说明 [TESTING.md](TESTING.md) 中引用的旧 Windows 脚本属于早期流程，本分支请使用上述启动与验证命令。
