# 后端 B：阶段性工作

基于现有 Spring Boot 工程，已完成问题点赞、课堂加分、学期累计成绩和 CSV 导出。本轮增加了真实保存的课程班、房间、问题和回答：教师对回答加分时只提交回答 ID 和分值，后端从回答确定学生、房间和课程班。同一课程班的分数跨房间累计。

## 运行与演示

需要 JDK 25。从仓库根目录执行：

```powershell
cd backend-java
.\gradlew.bat test
.\gradlew.bat bootRun
```

演示教师为 `admin / test123`，演示学生为 `student1 / test123`、`student2 / test123`。根路径仍打开原来的后端 B 演示页；新的课堂流程通过下表 API 联调。`GET /test/hello` 仍可用于课程 Demo。

## 已实现接口

所有接口需要登录；评分和成绩接口要求 `TEACHER` 角色。

| 方法与路径 | 用途 |
| --- | --- |
| `POST /api/scores` | 给一条回答记 1～10 分；同课程班、房间、问题和回答只能记一次 |
| `GET /api/courses/{courseId}/scores/records` | 查看该课程班跨房间的逐条加分记录 |
| `GET /api/courses/{courseId}/scores` | 按学生汇总本学期累计分数 |
| `GET /api/courses/{courseId}/scores/export` | 下载该课程班本学期的 UTF-8 CSV 成绩表 |
| `PUT /api/rooms/{roomId}/questions/{questionId}/votes/{voterId}` | 点赞，重复请求不重复计数 |
| `DELETE /api/rooms/{roomId}/questions/{questionId}/votes/{voterId}` | 撤销点赞 |
| `GET /api/rooms/{roomId}/questions/{questionId}/votes/count` | 查看票数 |
| `GET /api/csrf` | 返回当前会话写入请求所需的 token 和请求头名 |

### 本轮课堂联调接口

| 方法与路径 | 用途 |
| --- | --- |
| `GET /api/me` | 查询当前登录身份与角色 |
| `GET /api/courses`、`GET /api/courses/{courseId}/rooms` | 教师列出自己的课程班和房间，供页面刷新后恢复选择 |
| `POST /api/courses`、`POST /api/courses/{courseId}/rooms` | 教师创建课程班和房间，房号由后端生成 |
| `POST /api/rooms/join` | 学生输入六位房号加入房间 |
| `POST /api/rooms/{roomId}/questions` | 教师发布问题，可设置对同学匿名及回答公开状态 |
| `GET /api/rooms/{roomId}/questions/current` | 查看房间当前问题 |
| `POST /api/questions/{questionId}/answers` | 学生提交回答，作者取自登录身份 |
| `GET /api/questions/{questionId}/answers` | 根据教师/学生身份及公开设置返回回答 |
| `PATCH /api/questions/{questionId}/answering`、`PATCH /api/questions/{questionId}/visibility` | 教师结束作答或公开回答 |
| `POST /api/answers/{answerId}/score` | 教师为已保存的回答加分，只需 `{ "points": 2 }` |
| `PUT /api/answers/{answerId}/score` | 设置回答当前分数；3 改 5 后总分只增加 2；重复设置同一分数不重复计分 |
| `GET /api/courses/{courseId}/scores/students/{studentId}` | 教师查看该学生按题明细与总分 |
| `GET /api/courses/{courseId}/scores/me` | 学生只查看自己的按题明细与总分 |

`GET /api/courses/{courseId}/scores`、`/records`、`/export` 对真实课程班校验教师归属；未得分的已加入学生以 0 分出现。新页面应使用已保存回答的加分接口。完整请求格式见 [CLASSROOM_API.md](CLASSROOM_API.md)。

## 当前状态

- 加分和点赞数据保存在本地 H2 数据库，重启服务后仍在；测试使用独立的内存数据库。
- 原 `POST` 接口对同一回答只能首次加分，重复提交返回 HTTP 409；新的 `PUT` 接口可设置或替换当前分数，重复设置不重复累计。同一用户对同一问题只能保留一个赞。
- 已运行 Gradle 测试，并验证加分、累计查询、CSV 导出和点赞接口。
- 新课堂链路使用真实保存的课程、房间、问题、回答数据，但登录账号仍是临时演示账号；后端 A 的正式用户体系和前端 A 页面尚未接入。CSV 中的 `studentName` 当前暂用登录名。AI 任务调度尚未实现。
- 原 `POST /api/scores` 手填 ID 接口仅供 `admin` 在 `course-1` 旧演示页使用，正式课堂联调请使用 `POST /api/answers/{answerId}/score`。

## Python AI 服务联调

Java 后端通过 Python AI 服务提供四项能力：学生提交回答或提问时自动检测敏感词；回答房间按当前题目的全部回答生成关键词、归纳观点；提问房间按全部学生提问汇总相似问题。前端只请求 Java。默认 Python 地址为 `http://localhost:8000`，可用 `AI_SERVICE_BASE_URL` 覆盖。路径、JSON 格式、权限和错误处理见 [AI_INTEGRATION.md](AI_INTEGRATION.md)。
