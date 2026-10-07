# 后端 B：阶段性工作

基于现有 Spring Boot 工程，已完成课堂加分、学期累计成绩、CSV 导出和问题点赞。分数按课程班 (`courseId`) 累计，同一学生在多个房间获得的分数会合并；房间信息保留在加分明细中。

## 运行与演示

需要 JDK 25。从仓库根目录执行：

```powershell
cd backend-java
.\gradlew.bat test
.\gradlew.bat bootRun
```

打开 `http://localhost:8080/`，用演示账号 `admin / test123` 登录即可操作。`GET /test/hello` 仍可用于课程 Demo。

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

## 当前状态

- 加分和点赞数据保存在本地 H2 数据库，重启服务后仍在；测试使用独立的内存数据库。
- 同一回答只能加分一次，重复提交返回 HTTP 409；同一用户对同一问题只能保留一个赞。
- 已运行 Gradle 测试，并验证加分、累计查询、CSV 导出和点赞接口。
- 目前是独立演示模块，尚未接入正式前端和真实用户、课程数据；AI 任务调度尚未实现。
