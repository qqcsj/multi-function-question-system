# 多功能问答互动系统

面向课堂问答、讲座提问和小组讨论。该版本整合了黑板风课堂与讲座前端（`feat/frontend-a-classroom-lecture@8c8c94e`）、Java 业务后端和 AI v4 多模态服务。Java 同时提供页面和业务接口，Python 单独提供 AI 服务。

## 功能

- **课堂与讲座**：教师发布题目，学生用房号加入并参与问答。课堂支持关键词和观点归纳，讲座支持提问汇总和词云。
- **房间资料与答疑**：房主可导入 TXT、PDF、PPTX、PNG、JPEG 和 WebP。图片、扫描页和图表可识别并入库。成员可检索资料、查看识别结果，或发起附来源和页码的普通或流式答疑。
- **活动总结和提交检测**：房主可按时间范围总结问题、回答和评论。系统自动检测提交内容，并按规则放行、遮罩或拦截。
- **评分、投票与导出**：支持逐条或批量加分、改分、删除评分，导出本节课和整学期 Excel，导出历史消息，以及小组多选投票和实时排行。整学期成绩按课程班 ID 汇总。

## 环境

- JDK 25、Python 3.11 或更高版本。源码构建使用仓库中的 Gradle Wrapper。
- 导入含图表或图片的 PPTX 需要 LibreOffice，确保启动 Python 的终端能找到 `soffice`。首次安装 Python 依赖或构建源码需要联网。
- 本地演示使用回环地址 `127.0.0.1`，首次启动后在页面注册教师和学生账号。房间和业务数据由本机创建。

## 1. 配置并启动 Python

macOS / Linux。从仓库或解压后的根目录开始。

```sh
cd python
python3 -m venv .venv
.venv/bin/python -m pip install -r requirements.txt
cp .env.example .env
```

Windows PowerShell 可用 `py -m venv .venv`、`.\.venv\Scripts\python.exe -m pip install -r requirements.txt` 和 `Copy-Item .env.example .env`。

使用本版本已验证的魔搭模型时，在 `python/.env` 中修改以下配置。将两处模型密钥替换为你自己的魔搭访问令牌。内部服务密钥自行生成，至少 32 字符，可用 `python -c "import secrets; print(secrets.token_urlsafe(32))"` 生成。

```dotenv
LLM_API_KEY=填写魔搭访问令牌
LLM_BASE_URL=https://api-inference.modelscope.cn/v1
LLM_MODEL=Qwen/Qwen3.8-27B
VISION_API_KEY=填写同一个魔搭访问令牌
VISION_BASE_URL=https://api-inference.modelscope.cn/v1
VISION_MODEL=Qwen/Qwen3.8-27B
SERVICE_API_KEY=填写自生成的内部服务密钥
```

也可配置兼容 Chat Completions 的其他模型。视觉模型须支持 `image_url`。文本和视觉模型配置、用量与文件限制见 [AI v4 接入说明](backend-java/AI_V4_INTEGRATION.md)。模型密钥仅在本地 `.env` 中配置。

在 `python/` 下启动服务：

```sh
.venv/bin/python -m uvicorn app.main:app --host 127.0.0.1 --port 8000 --workers 1 --no-access-log
```

Windows 使用 `.\.venv\Scripts\python.exe` 运行同一命令。可访问 [Python 健康检查](http://127.0.0.1:8000/api/v1/health)，确认 `llm_configured` 与 `vision_configured` 为 `true`。

## 2. 启动 Java 和前端

打开第二个终端，设置 Java 内部服务密钥，与 Python 的 `SERVICE_API_KEY` 一致。

```sh
export AI_SERVICE_API_KEY='填写与 Python 相同的内部服务密钥'
```

Windows PowerShell 使用 `$env:AI_SERVICE_API_KEY = '填写与 Python 相同的内部服务密钥'`。如果 Python 使用其他地址，可设置 `AI_SERVICE_BASE_URL`。

**使用分发包**。从解压后的根目录启动，前端已包含在 JAR 中。

```sh
java -jar question-system.jar --server.address=127.0.0.1 --server.port=8081
```

**从源码运行**。从仓库根目录执行，不需要另启前端服务器。

```sh
cd backend-java
./gradlew bootRun --args="--server.address=127.0.0.1 --server.port=8081"
```

Windows 将 `./gradlew` 改为 `.\gradlew.bat`。打开 [系统首页](http://127.0.0.1:8081/)；可以用普通窗口登录教师，用无痕窗口登录学生。这里的启动方式用于本机。部署到共享环境时须独立配置 `APP_JWT_SECRET`、内部服务密钥和持久化目录。

## 3. 体验 AI 助教

1. 教师创建课堂并发布题目，学生加入后提交回答。教师打开右下角 **AI 助教**，运行 **课堂关键词** 和 **观点归纳**。
2. 讲座中提交相似问题，再用 **提问汇总** 查看合并结果。
3. 房主从 **AI 工具 → 房间资料 → 导入文件或图片** 上传带图表的 PPTX，选择 **自动识别（推荐）**。
4. 识别完成后查看图表元素，再从 **资料答疑** 提问。默认按房间资料作答，可以查看引用文件和页码。
5. 房主从 **AI 工具 → 活动总结** 选择时间范围，核对互动数量和总结引用的记录。

## 构建与回归

```sh
cd backend-java
./gradlew spotlessCheck test bootJar
```

Spring Boot JAR 在 `backend-java/build/libs/`。分发包包含可启动的 JAR、Python 源码及服务配置样例。

从仓库根目录执行以下测试。浏览器联调脚本需 Chrome 和 Playwright，并通过参数传入它们的位置。

```sh
(cd python && .venv/bin/python -m pytest -q)
node --test tests/ai-v3-stream.test.cjs
python tests/run-ai-v3-integration.py --multimodal --java /path/to/java --node /path/to/node --chrome /path/to/chrome --playwright-module /path/to/playwright
```

浏览器回归覆盖资料导入和房间隔离、流式答疑、活动任务恢复、评分修改和删除、两个 Excel 导出和手机布局。联调脚本使用本地模拟模型。魔搭真实验收另验证了观点归纳、提问汇总、活动总结、词云解读、语义审核、图片和扫描 PDF/PPTX 入库，以及带来源的答疑。结果和验证范围见 [AI v4 接入说明](backend-java/AI_V4_INTEGRATION.md)。
