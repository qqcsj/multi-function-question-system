# 前端契约适配所需的后端接口（缺口清单）

本文档记录 `frontend-a/index.html` 按 `backend-java/contract.md` 与 `format.md` 适配时，
后端尚未提供、但前端需要的接口与约束。前端已按**现状**实现并做了降级处理，
正式联调前建议后端补齐下列项。

## 1. 消息 / 房间状态回读（阻塞）

当前只有「写接口 + WebSocket 推送」，没有任何读接口。前端登录后、刷新后或迟加入的学生
拿不到已有问题、回答与讨论；WebSocket 是纯推送、不重放。

- `GET /api/rooms/{roomId}/messages` → 返回 `List<Message>`，供加入/刷新时回填（建议支持 `since` 或分页）。
- `GET /api/rooms` → 当前用户加入过/拥有的房间列表，供「恢复最近房间」。
- `GET /api/rooms/{roomId}` → 完整 `Room` 快照（含 settings、stateCode）。

## 2. 消息广播缺少作者用户名（阻塞评分）

`message` 事件目前只含 `id / typeCode / content / replyToId / displayName`，不含 `username`。
而 `ScoreRequest.studentId` 要求「学生登录名」，教师无法把广播中的回答映射到学生。

- 建议：对房间创建者（教师）在广播中额外携带 `username`，或提供
  `GET /api/rooms/{roomId}/messages/{messageId}` 详情接口。

## 3. 角色信息缺失

`AuthResult` 与 `UserProfile` 都不返回 `role`，`role` 只编码在 JWT 的 `role` claim 中。
前端已临时通过本地解码 JWT 获取角色。

- 建议：在 `GET /api/users/me` 增加 `role` 字段，避免前端依赖 JWT 内部结构。

## 4. 权限与可见性未在服务端强制

- 发 `QUESTION`（typeCode=2）消息未限制为教师；前端仅在 UI 隐藏入口。
- `visible=false` 时回答仍会广播给全体成员（内容未隐藏），前端只能在本地过滤。
- 建议：服务端在广播/查询时按 `visible` 过滤回答，并限制 `QUESTION` 仅教师可发。

## 5. 评分与课程模型

- `POST /api/scores` 的 `courseId / roomId / questionId / answerId / studentId` 必须非空且
  匹配 `[A-Za-z0-9_-]{1,64}`；但契约没有课程创建/列表接口，前端无从获得 `courseId`，
  评分目前无法端到端跑通（前端做了「填写课程班 ID」的降级入口）。
- `roomId / questionId / answerId` 在 `Room`/`Message` 中是 Long，在 `ScoreRequest` 中是 String
  （前端已统一转字符串）。
- 建议：补齐课程接口，或允许 `courseId` 缺省并放宽评分 ID 约束。

## 6. 点赞路径不一致

- `contract.md` 写 `PUT/DELETE /api/questions/{id}/vote`，实际代码是
  `PUT/DELETE /api/questions/{id}/votes`（前端按实际代码的复数路径实现）。

## 7. 登录 / 注册的 role 字段

- `AuthRequest` 含 `role`（student/teacher/admin，不区分大小写），登录也校验角色。
  前端登录/注册表单已带角色选择。

## 8. 点赞计数不广播

- 点赞接口只把 `VoteCount` 返回给发起者，没有 WebSocket 事件同步给房间内其他成员。
  前端在讲座模式按 3 秒间隔拉取 `GET /api/questions/{id}/votes/count` 做降级。
- 建议：点赞/取消点赞后向房间广播 `question_votes` 事件。

## 9. 学生查询本人成绩（阻塞学生成绩页，issue #21 / #19）

`SecurityConfig` 把 `/api/scores`、`/api/courses/*/scores/**` 全部限制为 TEACHER，
学生没有任何查询自己成绩的接口，学生成绩页无法联调。

- 建议：`GET /api/courses/{courseId}/scores/mine`（学生角色可用），只返回当前登录学生本人的数据：

  ```json
  {
    "studentId": "student1",
    "totalPoints": 7,
    "records": [
      { "courseId": "course-1", "roomId": "3", "questionId": "12", "answerId": "34", "points": 5 }
    ]
  }
  ```

- 前端已按此契约实现学生成绩页（总分 + 按题明细 + 待评分条数）；接口返回 403/404 时
  页面降级为「后端暂未提供学生查分接口」的提示，不影响其他功能。
- 另：总分榜只包含有得分记录的学生，「从未作答的零分学生」需要课程花名册接口才能列出，
  当前前端用「本房间已作答但未加分的学生」近似展示 0 分。

