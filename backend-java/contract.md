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
- `anonymous` / `discussion` / `visible` 可选，缺省分别为 `false` / `true` / `true`。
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

## 发消息

- `POST /api/rooms/{roomId}/messages`，请求体 `MessageSendRequest`：仅房间成员可发；成功返回 `201 Created` + `Message`，并通过 WebSocket 向房间内全体用户广播 `{"type":"message","data":{"id","typeCode","content","replyToId","displayName"}}`。
- 广播按房间匿名设置（按接收者差异化）：匿名房间普通成员收到 `displayName=匿名`，教师/创建者/管理员收到 `匿名(真实显示名)`；非匿名房间收到真实 `displayName`。存储始终记录真实 `username`。
- 回答广播仅向教师、房间创建者和管理员附带 `username`，用于实时成绩册和评分。
- 发消息前做敏感词检测：命中敏感词返回 `422 Unprocessable Entity`（reason 为 `sensitive content`），不落库、不广播；AI 服务不可用时放行落库。
- `type=ANSWER` 且带 `replyToId` 时校验「每题一答」：同一用户对同一问题重复回答返回 `409 Conflict`。
- `type=QUESTION` 在 `CLASSROOM` 模式下仅 `TEACHER`/`ADMIN` 可发；`LECTURE`、`GROUP` 模式所有房间成员可发。
- `type=ANSWER` 仅在房间状态为 `IN_PROGRESS`（进行中）时允许提交；房间 `NOT_STARTED`（未开始）或 `ENDED`（已结束）时返回 `409 Conflict`。
- 失败：`400 Bad Request`（typeCode 缺省/非法或 content 非法）、`403 Forbidden`（非成员，或 CLASSROOM 模式下非教师/管理员发问题）、`404 Not Found`（房间不存在）、`409 Conflict`（重复回答，或房间未开始/已结束时提交回答）、`422 Unprocessable Entity`（敏感内容）。

## 获取房间问题

- `GET /api/rooms/{roomId}/questions` → 返回该房间全部问题消息（`typeCode=QUESTION` 的 `List<MessageView>`，按创建顺序升序）；仅房间成员可读。
- 身份按房间匿名状态返回：匿名房间普通成员 `displayName` 为 `匿名` 且 `username` 为 null；房间创建者/教师/管理员 `displayName` 为 `匿名(真实显示名)` 且 `username` 为真实登录名；非匿名房间 `displayName` 为真实显示名（`username` 仍仅创建者/教师/管理员可见）。
- 失败：`403 Forbidden`（非成员）或 `404 Not Found`（房间不存在）。

## 获取问题回答

- `GET /api/rooms/{roomId}/questions/{questionId}/answers` → 返回某条问题下全部回答（`typeCode=ANSWER` 且 `replyToId=questionId` 的 `List<MessageView>`，按创建顺序升序）；仅房间成员可读。
- 身份按房间匿名状态返回（同「获取房间问题」）。
- 失败：`403 Forbidden`（非成员）、`404 Not Found`（房间不存在或问题不存在/不是该房间的问题）。

## 获取讨论区消息

- `GET /api/rooms/{roomId}/discussions` → 返回该房间全部讨论消息（`typeCode=DISCUSSION` 的 `List<MessageView>`，按创建顺序升序）；仅房间成员可读。
- 身份按房间匿名状态返回（同「获取房间问题」）。
- 失败：`403 Forbidden`（非成员）或 `404 Not Found`（房间不存在）。

## 房间成员与当前房间

- `room_members` 是追加式的历史记录，用户退出房间也不删除条目（用于历史查询与后续分数存储）。
- 「用户当前所在房间」以 WebSocket 会话为准：一个会话同时只订阅一个房间，加入新房间会把该会话移到新房间。
- 重复加入同一房间是幂等的：不会重复写入成员记录，仅重新订阅广播。

## 身份校验

- 除注册和登录接口外，其余 HTTP 请求需携带请求头 `Authorization: Bearer <token>`（注册或登录返回的 webtoken）。
- 服务端校验 webtoken 后识别当前用户身份。

## 错误响应

- `Auth`、`Room`、`User` 三个 controller 的业务异常（`ResponseStatusException`）统一返回 `ErrorBody`（结构见 format.md）。
- 例：`409 Conflict` 时响应体为 `{"status": 409, "error": "Conflict", "reason": "..."}`。
- 各接口「失败」小节列出的状态码均按此格式返回，`reason` 为服务端给出的具体原因。
- 注意：Spring Security 的鉴权失败（未登录 401、无权限 403）由框架处理，走的是框架默认错误体，不是 `ErrorBody`。

## WebSocket

- WebSocket 仅用于服务端向前端的实时广播（推送）。
- 客户端发起的请求、发言等一律走 HTTP，并在请求头携带 `Authorization: Bearer <token>`。
- 前端建立 WebSocket 时，token 通过 query 参数携带：`ws://<host>/ws?token=<token>`。
- 登录成功后前端应立即建立 WebSocket 连接；同一账号同时只允许一条连接，服务端会关闭该账号的旧连接，仅保留新连接。

## 特殊约定

以下是不随接口直接返回、或行为上需要前端特别留意的约定：

- **登录/注册不返回显示名与学号**：`AuthResult` 只含 `username` / `registeredAt` / `token`（`role` 编码在 `token` 的 JWT 中）。前端如需显示名或学号，应在登录后主动调用 `GET /api/users/me` 获取。
- **房间设置更新走广播**：`PUT /api/rooms/{roomId}/settings` 成功返回 `UpdateResult`（不含新值），新设置通过 WebSocket 推给房间内全体用户（含房主），事件为 `{"type":"room_settings","data":<RoomSettings>}`。
- **PUT 局部更新**：用户属性与房间设置的 `PUT`，字段为 `null` 时沿用旧值、不覆盖；`displayName` 空串为非法（400），`studentId` 空串清空为 null。
- **房间结束后房号失效**：房间进入 `ENDED` 后 `code` 被清空（置 null），此后按 `code` 加入会被视为「房间不存在」（404）。
- **同一账号仅一条 WebSocket 连接**：登录后建立 WebSocket 时，服务端会关闭该账号的旧连接，仅保留新连接。
- **错误响应统一 `ErrorBody`**：业务异常统一返回 `{status, error, reason}`（见「错误响应」节）；但 Spring Security 的未登录 401 / 无权限 403 走框架默认错误体，不是 `ErrorBody`。
