# backend-b：业务接口与前端接入

Java 服务使用 Spring Boot、JWT、H2 和 WebSocket，向 `frontend-a/` 互动前端提供业务接口，并通过 HTTP 调用 `python/` AI 服务。构建时自动将前端资源收集到静态目录，页面和接口由同一个 Java 服务提供。

## 启动

需要 JDK 25；首次构建需要联网下载 Gradle 和依赖。在仓库根目录执行：

```sh
cd backend-java
./gradlew bootRun --args="--server.address=127.0.0.1 --server.port=8081"
```

Windows 使用 `gradlew.bat`。打开 `http://127.0.0.1:8081/`，自行注册教师和学生账号；本地演示账号和房间不随源码交付。H2 默认写入 `backend-java/data/`，重启后保留。

Python 服务的安装与启动见仓库根目录 [README](../README.md)。默认 AI 地址为 `http://localhost:8000`，可用 `AI_SERVICE_BASE_URL` 覆盖。前端仅请求 Java，由 Java 调用 Python；无需为浏览器单独配置跨域代理。

接口使用 Bearer JWT。消息、房间、评分与投票等业务均通过真实数据库处理；评分要求教师身份及相关课堂所有权。AI 助教使用持久化任务，不依赖前端页面一直打开。旧阶段文档里的临时演示登录和接口路径不适用于当前实现，以下接口及代码为准。

## 功能交付与页面入口

本分支基于 `feat/blackboard-ui@d31a3e2`，覆盖 T052–T061。前端接入与后端实现共同交付：投票入口位于小组房间，评分和成绩导出位于“成绩册”，到期设置和消息导出位于“到期与历史导出”，AI 任务通过现有助教入口使用。

成绩导出分为本节课和整学期两种范围，均包含汇总与评分明细工作表。课程班 ID 在创建课堂时关联，成绩册读取服务端关联值；单独修改浏览器缓存不会改变课堂归属。

| 任务 | 实现与规则 |
| --- | --- |
| T052 小组多选投票 | 房主创建和管理选项，每个账号一张选票，支持替换选择与取消，限制选择数量，房间和投票截止后拒绝写入。产生选票后冻结选项 |
| T053 实时排行 | 投票提交后广播 `poll_changed`，客户端重取排行，另保留 3 秒轮询恢复；讲座点赞广播 `question_votes`。相同票数按选项顺序或问题 ID 排序，当前规模由数据库计票 |
| T054 评分记录管理 | 按课程查询记录，教师房主改分和删除记录，校验回答、题目、房间、学生及课程对应关系。累计分从有效记录求和 |
| T055 批量加分 | 最多 200 条选择，1–10 分，按房间稳定顺序加锁，去重和已评分跳过，逐项返回 SUCCESS / SKIPPED / FAILED，同一请求在一个事务内提交 |
| T056 Excel | Apache POI 生成真实 `.xlsx`：本节课按题目展开并合计，整学期按课堂展开并累计；两者均附评分明细，保留累计 CSV 接口 |
| T057 历史 CSV | 房主按房间和 UTC 时间范围导出，分批流式读取，UTF-8 BOM、双引号转义、保留逗号换行，防止文本被表格软件作为公式执行 |
| T058 AI 调度 | 持久化 PENDING / RUNNING / SUCCEEDED / FAILED，保存输入快照与结果，查询状态，WebSocket 向任务所有者发送 `ai_task` |
| T059 AI 容错 | 默认 45 秒请求超时，记录失败历史，失败任务最多尝试三次，手动重试；重启时 RUNNING 标记为失败，允许受控重试 |
| T060 房间到期 | 默认创建或重新开启后 24 小时到期，房主可设定或取消期限。每 10 秒关闭过期房间，清空房号并广播结束状态，写入接口也校验到期 |
| T061 旧数据归档 | 默认每小时标记已结束房间中超过 180 天的消息和成绩为归档。保留原记录及 archivedAt，查询、累计分和导出继续包含归档数据 |

### 业务接口

所有接口使用已有 Bearer JWT。房间读取投票要求成员身份，管理投票、设置到期与导出历史要求房主，成绩接口要求教师且拥有相关房间，AI 任务查询与重试要求任务创建者兼房主。

| 方法 | 路径 | 请求或用途 |
| --- | --- | --- |
| GET / POST | `/api/rooms/{roomId}/polls` | 列表或创建 `{question, options, maxChoices, closesAt}`，选项为 2–20 项 |
| PUT | `/api/rooms/{roomId}/polls/{id}` | 首次投票前修改选项、选择上限和截止时间 |
| PUT / DELETE | `/api/rooms/{roomId}/polls/{id}/ballot` | `{choices:[0,2]}` 替换选择，或取消全部选择 |
| POST | `/api/rooms/{roomId}/polls/{id}/close` | 截止投票 |
| GET | `/api/rooms/{roomId}/questions/ranking` | 讲座问题票数排序 |
| POST | `/api/scores/batch` | `{courseId,answerIds:[1,2],points:3}`，返回逐项结果 |
| PUT | `/api/answers/{id}/score` | `{courseId,points:5}` 设置当前分数 |
| DELETE | `/api/scores/{id}` | 删除单条加分记录 |
| GET | `/api/courses/{courseId}/scores/export.xlsx` | 整学期 Excel，同一课程班 ID 下的课堂按创建时间展开 |
| GET | `/api/courses/{courseId}/scores/rooms/{roomId}/export.xlsx` | 本节课 Excel，逐题得分及本节课合计 |
| GET | `/api/rooms/{roomId}/history` | `from`、`to`、`page`、`size`，结束时间不包含在内，每页最多 200 条 |
| GET | `/api/rooms/{roomId}/history/export` | `from`、`to` 为 ISO-8601 时间，省略则导出截至请求时的历史 |
| PUT | `/api/rooms/{roomId}/deadline` | `{endAt:"2026-12-01T10:00:00Z"}`，null 取消到期 |
| POST / GET | `/api/rooms/{roomId}/ai-tasks` | 创建 `{action:"keywords",questionId:1}` 或列出最近 30 项；action 还支持 viewpoints、merge |
| GET | `/api/ai-tasks/{id}` | 任务状态、尝试次数、失败历史与结果 |
| POST | `/api/ai-tasks/{id}/retry` | 失败后重新排队，保留输入快照 |

历史消息与成绩的归档采用逻辑标记，适合当前 H2 单实例部署。自动规则由 `app.rooms.lifetime-hours`、`app.archive.retention-days` 和对应检查间隔配置；期限设为 0 可关闭默认规则。所有任务可通过 `app.jobs.enabled=false` 关闭，便于测试。归档保留数据体积，需要物理冷热分库时再迁移存储。

### 本地验证

在 JDK 25 下执行 `./gradlew test`。当前共 49 项测试通过。新增 `BackendBTasksIntegrationTests` 覆盖多选限制、取消和截止、并发重复选票、批量去重、改分删除、课程越权、真实 Excel 解析、历史 CSV 转义、归档后查询、房间过期、AI 成功/失败、超时、重启恢复、结果定向推送与重试上限、讲座排行。

手动试用时，教师先创建课堂并发题，学生作答后打开成绩册，可批量加分、改分、删除记录和下载 Excel；小组房主创建并开始讨论，再创建多选投票，由另一账号选择和取消。房间底部可设置到期时间及导出历史。AI 助教使用新的持久化任务，刷新后再次打开相同功能可查询未完成任务。未启动 Python 时会记录失败并显示重试入口。

### 成绩 Excel 的统计范围

课程班 ID 用于标识某一学期的一门课程（例如 `software-2026-fall-01`），不同学期应使用不同 ID；系统尚未单独维护学期实体。每个课堂房间计为一次课，重新开启同一房间不会新增一次课。成绩册页面显示当前房间各题及本节课合计；“导出整学期 Excel”覆盖该课程班 ID 下的所有课堂，包括已结束和归档记录。没有课程班 ID 的独立房间使用本节课导出。

两个 Excel 都包含学号、姓名、账号；本节课表按题目顺序展开，学期表按课堂创建时间排序并显示课堂名和创建时间。另附“评分明细”工作表，包含课堂、题号、题目、回答、得分及评分时间（北京时间）。学号作为文本保留前导零，回答内容作为文本写入，不执行公式。名册包含参与房间的学生、提交回答者和已有评分者；未作答与未评分分别标注，合计只统计已记录加分，不自动折算百分制成绩或认定出勤。

### 2026-12-01 回归检查

新增边界用例验证跨房间并发 AI 提交及重试均受每用户三个待处理任务的限制、投票问题编辑持久化、调度器关闭前的房间到期写入限制。`HistoryHttpExportTests` 使用真实 HTTP、JWT 和 201 条跨页消息验证 CSV 完整传输，同时检查非房主与未登录请求被拒绝，避免 MockMvc 模拟身份掩盖异步认证问题。

前端以服务端房间的课程班 ID 为准，不再允许仅修改浏览器缓存的“保存课程班 ID”；关联课程班需在创建课堂时设置。到期表单回填已有时间。投票轮询同步另一窗口保存的选择，同时保留本窗口尚未提交的草稿。

浏览器边界回归脚本：`tests/backend-b-browser-regression.cjs`，可用 `CLASSROOM_URL` 指定本地地址、`PLAYWRIGHT_MODULE` 指定 Playwright 模块、`CHROME_PATH` 指定 Chrome 可执行文件。脚本新建独立测试账号及房间，覆盖课程缓存、手机布局、到期表单、真实历史 CSV 下载、跨窗口投票同步与自动到期禁用。另已用真实 Python 服务验证中断后失败记录、刷新恢复同一任务、恢复服务后重试成功及失败历史保留。

### main 冲突整合（2026-12-09）

整合 `main@0a00ef1` 的消息处理重构与成绩总览。消息服务保留课堂中仅教师可发题、开始后才允许作答的检查，同时保留 backend-b 的房间到期保护及 `isMine` 回答恢复标记。

前端沿用 main 的页面导航和组件，在原成绩页面中接入批量加分、修改及删除评分、两种 Excel 导出，并保留小组投票、历史导出和持久化 AI 任务。新增样式仅作用于业务控件，不覆盖站点的布局样式。原 main 学生自查页面暂未提供的接口仍按原页面提示处理，不在此次冲突解决中扩展。

`mergedMessageRulesKeepTeacherAuthorizationActiveAnswersAndExpiry` 验证双方消息规则同时成立；`tests/backend-b-integration-flow.cjs` 验证主分支导航下的多题批量评分、改分删除、单课及学期 Excel、实际 AI 关键词、回答恢复和多选投票全流程。

### AI v3 接入（2026-12-09）

本分支整合 `ai_service_v3`，服务密钥通过 Java 配置发送，资料与模型缓存按可信房间范围隔离。新增接口及前端入口详见 [AI_INTEGRATION.md](AI_INTEGRATION.md)。普通成员可查询资料和答疑，房主可管理资料、导入文件、生成总结和查询后台任务。

新增 `AiV3IntegrationTests` 覆盖浏览器伪造范围头、服务密钥、资料权限、文件字节与文件名编码、可信活动快照、v3 输入上限、上游鉴权失败及真实 HTTP SSE 首事件及时转发。前端解析用例验证中文分块、事件结束与失败处理；完整浏览器联调使用真实 Java/Python 与本地模拟模型。
