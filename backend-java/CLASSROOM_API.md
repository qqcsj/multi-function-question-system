# 后端 B 课堂接口交接（本阶段）

本文件描述当前 `backend-b` 分支的 REST 接口，供前端与后端 A 联调。课程班、房间、问题、回答模型是为了先跑通真实加分链路提供的最小实现；合并到主分支前应与后端 A 的正式模型统一。

## 登录和请求约定

- 当前使用 Spring Security 表单登录与 Cookie 会话。演示账号：教师 `admin / test123`；学生 `student1 / test123`、`student2 / test123`。正式用户体系尚未接入。
- 登录表单是 `POST /login`，字段为 `username`、`password`、`_csrf`。登录页 `GET /login` 的表单中可取得登录用 CSRF token。成功后携带会话 Cookie 访问 API。
- 登录后调用 `GET /api/csrf`，响应如 `{"headerName":"X-CSRF-TOKEN","token":"..."}`。所有 `POST`、`PATCH`、`PUT`、`DELETE` 请求把 `token` 放进 `headerName` 指定的请求头，并携带同一会话 Cookie。
- JSON 请求使用 `Content-Type: application/json`。浏览器请求应携带 Cookie（例如 `fetch` 的 `credentials: "same-origin"`）。本工程未开放跨源 CORS；独立前端开发服务器需把 `/api` 和 `/login` 代理到同一后端源。
- 除登录外，接口均要求登录。`GET /api/me` 返回 `{"userId":"admin","role":"TEACHER"}` 或 `{"userId":"student1","role":"STUDENT"}`。未登录会进入登录流程；无权操作返回 403。

## 数据关系

`CourseClass` 是一学期的一门课程班；一个课程班有多个 `ClassroomRoom`。房间的 `mode` 分为 `ANSWER`（回答房间）和 `QUESTION`（提问房间）；旧房间默认视为 `ANSWER`。学生加入房间后才有该房间的读取和提交权限。回答房间可依次发布多个教师题目，同一时刻最多有一个开放作答的问题，每名学生对每题最多提交一条回答；加分记录通过 `answerId` 关联真实回答和学生。提问房间由学生提交问题，可以提交多条，不走回答加分流程。

服务端生成课程、房间、问题、回答 ID；前端应使用响应中的 ID，不自行编造。房号 `code` 是给学生加入用的六位字符串，不等于房间 ID。

## 教师接口

| 方法与路径 | 请求 JSON | 响应 / 说明 |
| --- | --- | --- |
| `GET /api/courses` | 无 | 当前教师创建的课程班数组；页面刷新后可恢复选择 |
| `POST /api/courses` | `{"name":"软件工程","term":"2026-fall"}` | 201；课程班对象，含 `id`、`name`、`term`、`teacherId` |
| `GET /api/courses/{courseId}/rooms` | 无 | 该课程的房间数组；会核对课程教师 |
| `POST /api/courses/{courseId}/rooms` | `{"mode":"ANSWER"}` 或 `{"mode":"QUESTION"}`；省略时为 `ANSWER` | 201；房间对象，含 `id`、`courseId`、六位 `code`、`mode`、`open` |
| `PATCH /api/rooms/{roomId}/close` | `{}` 或空请求体 | 关闭房间与当前开放问题；关闭后不能新提交回答 |
| `POST /api/rooms/{roomId}/questions` | `{"content":"什么是可验证需求？","anonymousToStudents":true,"visibleToStudents":false}` | 201；问题对象，含 `id`、`roomId`、`content`、两个展示开关、`open`、`createdAt` |
| `PATCH /api/questions/{questionId}/answering` | `{"open":false}` | 结束作答；目前不支持重新开放 |
| `PATCH /api/questions/{questionId}/visibility` | `{"visibleToStudents":true}` | 调整学生是否能看到他人回答 |
| `POST /api/answers/{answerId}/score` | `{"points":2}` | 201；加分记录。分值必须为 1～10 整数，重复加分返回 409 |
| `PUT /api/answers/{answerId}/score` | `{"points":5}` | 设置该回答的当前分数。首次设置创建记录；之后以绝对分值替换，3 改 5 后该题为 5 分；重复设置 5 分不重复累计 |
| `GET /api/courses/{courseId}/scores/students/{studentId}` | 无 | 教师查看已加入该课程学生的按题评分明细和总分 |
| `GET /api/courses/{courseId}/scores/records` | 无 | 该课程班的加分明细数组，含学生、分值、回答和加分时间 |
| `GET /api/courses/{courseId}/scores` | 无 | 学期累计数组，例如 `[{"studentId":"student1","totalPoints":5}]`；已加入但未得分的学生也显示 0 |
| `GET /api/courses/{courseId}/scores/export` | 无 | 下载 UTF-8 CSV：`studentId,studentName,totalPoints`；`studentName` 暂用登录名 |

## 学生接口

| 方法与路径 | 请求 JSON | 响应 / 说明 |
| --- | --- | --- |
| `POST /api/rooms/join` | `{"code":"123456"}` | 房间对象；同一学生重复加入不重复创建成员记录 |
| `POST /api/questions/{questionId}/answers` | `{"content":"应有明确验收条件"}` | 201；回答对象，含 `id`、`questionId`、`studentId`、`content`、`createdAt`。`studentId` 取自登录身份，不能由请求指定；重复回答返回 409 |
| `POST /api/rooms/{roomId}/audience-questions` | `{"content":"怎样让更多同学参与？"}` | 201；只限提问房间，每名学生可提多个问题；敏感词检测命中返回 422，未保存 |
| `GET /api/courses/{courseId}/scores/me` | 无 | 当前登录学生查看本人的按题评分明细与总分；不能在请求中指定其他学生 ID |

## 教师与学生共用的读取接口

| 方法与路径 | 响应 / 说明 |
| --- | --- |
| `GET /api/rooms/{roomId}` | 房间对象；教师须拥有课程，学生须已加入房间 |
| `GET /api/rooms/{roomId}/questions/current` | 最新问题对象；没有问题时返回 404 |
| `GET /api/questions/{questionId}/answers` | 回答数组，每项含 `id`、`content`、`authorName`、`own`、`createdAt`。教师看到全部及真实作者；学生总能看到自己的回答，其他人的回答须等教师公开；开启匿名时，其他学生看到“匿名同学 01”等名称 |
| `GET /api/rooms/{roomId}/audience-questions` | 提问房间学生问题列表；学生看到自己为“我”、其他人为“同学” |

## 最短联调顺序

1. 教师登录并取得 CSRF token，创建课程班，再创建房间；保存返回的 `courseId`、`roomId` 和六位 `code`。
2. 学生以独立会话登录并取得自己的 CSRF token，用 `code` 加入房间。
3. 教师发布问题，保存返回的 `questionId`；学生读取当前问题并提交回答，保存返回的 `answerId`。
4. 教师读取回答列表，使用 `POST /api/answers/{answerId}/score` 加分；再查本课程班的记录、累计分数与 CSV。
5. 教师刷新页面时，可从 `GET /api/courses` 和 `GET /api/courses/{courseId}/rooms` 恢复选择；学生当前暂需保留 `roomId` 才能刷新后继续读取房间。

## 当前边界

- 匿名开关在发布问题时确定，之后不修改。匿名只影响其他学生看到的作者名称，教师仍能查看真实作者以评分。
- 原 `POST /api/scores` 是旧演示页的手填 ID 入口，只允许 `admin` 操作演示课程 `course-1`。新课堂必须使用按真实 `answerId` 加分的接口。
- 按题明细响应形如 `{"studentId":"student1","totalPoints":5,"details":[{"roomId":"...","questionId":"...","questionContent":"第一题","answerId":"...","points":5}]}`。`details` 目前只列已评分的回答；总分是明细当前分数之和。改分直接更新原记录，不保留历史版本，也暂不支持 0 分撤销。
- 问题点赞接口还是独立演示模块，`voterId` 由请求提供，尚未关联正式用户和真实问题权限。
- 本分支提供 REST 查询，不包含课堂实时通知（SSE）。若页面需要自动同步，应另行接入实时事件接口；在此之前可以在操作后重新查询或手动刷新。
- 正式用户、课程班成员关系和统一房间模型仍需与后端 A 对齐。当前没有“学生是否选修该课程”的校验，知道有效房号的演示学生可以加入。
