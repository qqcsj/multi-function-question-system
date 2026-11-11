# 前后端行为约定

本文档定义前端与后端的交互行为（接口路径、状态码、时序）。数据结构字段定义见 format.md。

## 注册

- 发送 `POST /api/auth/register`，请求体为 `AuthRequest`。
- 成功：`201 Created`，响应体为 `AuthResult`。
- 失败：`400 Bad Request`（username/password/role 不合要求）或 `409 Conflict`（username 被占用）。

## 登录

- 发送 `POST /api/auth/login`，请求体为 `AuthRequest`。
- 成功：`200 OK`，响应体为 `AuthResult`；登录成功后，前端应立即建立 WebSocket 连接。
- 失败：`401 Unauthorized`（invalid username, password or role）。
- 注册/登录返回成功都应视为登录成功。

## 用户属性

- `GET /api/users/me` → 返回当前用户 `UserProfile`。
- `PUT /api/users/me`，请求体 `UserProfileRequest`：`displayName`/`studentId` 为 null 时沿用旧值；`displayName` 空串非法、`studentId` 空串置 null；成功返回 `UserProfile`。
- 失败：`400 Bad Request`（字段超 64 字符）或 `404 Not Found`（用户不存在）。

## 创建房间

- 注：课堂模式只有教师可以创建，其余模式对权限不做要求
- 发送 `POST /api/rooms/create`，请求体为 `RoomCreationRequest`。
- 权限：`CLASSROOM` 模式仅 `TEACHER` 可创建；`LECTURE`、`GROUP` 模式任意已登录角色可创建。
- `anonymous` / `discussion` / `visible` 可选，缺省分别为 `false` / `true` / `true`；`courseId` 可选（课程班 id，仅 CLASSROOM 模式有意义）。
- 成功：`201 Created`，响应体为 `Room`；创建者自动加入该房间。
- 失败：`400 Bad Request`（name 或 modeCode 不合法）或 `403 Forbidden`（无创建权限）。

## 加入房间

- 发送 `POST /api/rooms/join`，请求体为 `RoomJoinRequest`。
- 成功：`200 OK`，响应体为 `Room`；用户加入该房间并开始接收该房间的实时广播。
- 失败：`400 Bad Request`（code 为空）或 `404 Not Found`（code 查不到或房间已结束）。

## 退出房间

- 发送 `POST /api/rooms/leave`，无请求体，仅凭请求头 token 识别用户。
- 成功：`200 OK`，响应体为 `LeaveResult`；服务端即时把该用户的会话移出房间广播集合。
- 失败：`409 Conflict`（用户当前不在房间，reason 为 `not in room`）。

## 房间设置

- `GET /api/rooms/{roomId}/settings` → 返回 `RoomSettings`；要求当前用户是该房间成员（当前或曾加入）。
- `PUT /api/rooms/{roomId}/settings`，请求体 `RoomSettingsRequest`：仅房间创建者可改；字段为 null 时沿用旧值；成功返回 `UpdateResult`，并通过 WebSocket 向房间内全体用户（含房主）广播 `{"type":"room_settings","data":<RoomSettings>}`。
- 失败：`403 Forbidden`（非成员或非创建者）或 `404 Not Found`（房间不存在）。

## 房间状态

- `PUT /api/rooms/{roomId}/state`，请求体 `StateUpdateRequest`：仅房间创建者可改；状态只能向前（`NOT_STARTED → IN_PROGRESS → ENDED`），不能回退；成功返回 `UpdateResult`，并通过 WebSocket 向房间内全体用户广播 `{"type":"room_state","data":{"stateCode":<int>,"code":<String|null>}}`。
- `POST /api/rooms/{roomId}/reopen`：仅房间创建者、且当前为 `ENDED` 时可调用；将状态重置为 `NOT_STARTED` 并由后端重新生成 6 位房号；成功返回 `RoomCode`（新生成的房号）并广播。
- 状态置为 `ENDED` 时清空 `code`；重开后前端应主动调用 `GET /api/rooms/{roomId}/code` 获取新生成的房号。
- 失败：`400 Bad Request`（stateCode 缺省或非法）、`403 Forbidden`（非创建者）、`404 Not Found`（房间不存在）、`409 Conflict`（状态非向前，或重开时房间未结束）。

## 房间房号

- `GET /api/rooms/{roomId}/code` → 返回 `RoomCode`；房间成员（当前或曾加入）可读，用于重开房间后获取新生成的 6 位房号。
- 失败：`403 Forbidden`（非成员）或 `404 Not Found`（房间不存在）。

## 发消息

- `POST /api/rooms/{roomId}/messages`，请求体 `MessageSendRequest`：仅房间成员可发；成功返回 `201 Created` + `Message`，并通过 WebSocket 向房间内全体用户广播 `{"type":"message","data":{"id","typeCode","content","replyToId","displayName"}}`。
- 广播按房间设置匿名：匿名房间 `displayName` 为 `匿名`，非匿名房间为作者真实 `displayName`；存储始终记录真实 `username`（供教师/创建者后台查询）。
- `type=ANSWER` 且带 `replyToId` 时校验「每题一答」：同一用户对同一问题重复回答返回 `409 Conflict`。
- 失败：`400 Bad Request`（typeCode 缺省/非法或 content 非法）、`403 Forbidden`（非成员）、`404 Not Found`（房间不存在）、`409 Conflict`（重复回答）。

## 点赞

- `PUT /api/questions/{questionId}/vote`：点赞（投票者取当前登录用户）；同一用户对同一问题至多一票，重复点赞幂等；返回 `VoteCount`。
- `DELETE /api/questions/{questionId}/vote`：取消点赞；返回 `VoteCount`。
- `GET /api/questions/{questionId}/votes/count`：查询点赞数，返回 `VoteCount`。
- 失败：并发重复投票返回 `409 Conflict`（`{"error":"vote was submitted concurrently"}`）。

## 加分

- `POST /api/scores`，请求体 `ScoreRequest`：给一条回答记 1-10 分；同一 `(courseId, roomId, questionId, answerId)` 只能记一次；成功 `201 Created` + `ScoreRecord`。
- `GET /api/courses/{courseId}/scores/records`：返回该课程班逐条记分记录（`List<ScoreRecord>`）。
- `GET /api/courses/{courseId}/scores`：按学生汇总累计分（`List<StudentTotal>`）。
- `GET /api/courses/{courseId}/scores/export`：下载该课程班 UTF-8 CSV 成绩表。
- 失败：重复记分返回 `409 Conflict`（`{"error":"answer has already been scored"}`）。

## 房间成员与当前房间

- `room_members` 是追加式的历史记录，用户退出房间也不删除条目（用于历史查询与后续分数存储）。
- 「用户当前所在房间」以 WebSocket 会话为准：一个会话同时只订阅一个房间，加入新房间会把该会话移到新房间。
- 重复加入同一房间是幂等的：不会重复写入成员记录，仅重新订阅广播。

## 身份校验

- 除注册和登录接口外，其余 HTTP 请求需携带请求头 `Authorization: Bearer <token>`（注册或登录返回的 webtoken）。
- 服务端校验 webtoken 后识别当前用户身份。

## 错误响应

- `Auth`、`Room`、`User`、`Message` 四个 controller 的业务异常（`ResponseStatusException`）统一返回 `ErrorBody`（结构见 format.md）。
- 例：`409 Conflict` 时响应体为 `{"status": 409, "error": "Conflict", "reason": "..."}`。
- 各接口「失败」小节列出的状态码均按此格式返回，`reason` 为服务端给出的具体原因。
- 注意：Spring Security 的鉴权失败（未登录 401、无权限 403）由框架处理，走的是框架默认错误体，不是 `ErrorBody`。
- 注意：`ScoreController`、`QuestionVoteController` 的业务错误（如重复记分/重复点赞的 409）返回简化体 `{"error": "..."}`，不是 `ErrorBody`。

## WebSocket

- WebSocket 仅用于服务端向前端的实时广播（推送）。
- 客户端发起的请求、发言等一律走 HTTP，并在请求头携带 `Authorization: Bearer <token>`。
- 前端建立 WebSocket 时，token 通过 query 参数携带：`ws://<host>/ws?token=<token>`。
- 登录成功后前端应立即建立 WebSocket 连接；同一账号同时只允许一条连接，服务端会关闭该账号的旧连接，仅保留新连接。

## 特殊约定

以下是不随接口直接返回、或行为上需要前端特别留意的约定：

- **登录/注册不返回显示名与学号**：`AuthResult` 只含 `username` / `registeredAt` / `token`（`role` 编码在 `token` 的 JWT 中）。前端如需显示名或学号，应在登录后主动调用 `GET /api/users/me` 获取。
- **房间设置更新走广播**：`PUT /api/rooms/{roomId}/settings` 成功返回 `UpdateResult`（不含新值），新设置通过 WebSocket 推给房间内全体用户（含房主），事件为 `{"type":"room_settings","data":<RoomSettings>}`。
- **发消息走广播**：`POST /api/rooms/{roomId}/messages` 返回 `Message`（含真实 `username`），但前端应以 WebSocket 收到的 `message` 事件为准渲染；事件里的 `displayName` 已按房间匿名设置处理（匿名=「匿名」，非匿名=真实显示名）。
- **PUT 局部更新**：用户属性与房间设置的 `PUT`，字段为 `null` 时沿用旧值、不覆盖；`displayName` 空串为非法（400），`studentId` 空串清空为 null。
- **房间结束后房号失效**：房间进入 `ENDED` 后 `code` 被清空（置 null），此后按 `code` 加入会被视为「房间不存在」（404）；从 `ENDED` 重新开启时由后端重新生成房号，`code` 的清除与重生成均由后端内部完成、前端不可直接修改。
- **同一账号仅一条 WebSocket 连接**：登录后建立 WebSocket 时，服务端会关闭该账号的旧连接，仅保留新连接。
- **错误响应统一 `ErrorBody`**：业务异常统一返回 `{status, error, reason}`（见「错误响应」节）；但 Spring Security 的未登录 401 / 无权限 403 走框架默认错误体，不是 `ErrorBody`。
