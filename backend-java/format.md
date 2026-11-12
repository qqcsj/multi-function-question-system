# 数据结构表示约定

本文档定义前后端交互中使用的数据结构（字段名、类型、取值）。接口行为约定见 contract.md。

## AuthRequest（注册/登录请求体）

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| username | String | 登录账号名 |
| password | String | 密码 |
| role | String | 角色，可选 `student` / `teacher` / `admin`，不区分大小写 |

## AuthResult（注册/登录成功响应体）

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| username | String | 登录账号名 |
| registeredAt | Instant | 注册时间（ISO-8601 时间串） |
| token | String | 本次签发的 webtoken |

## RoomCreationRequest（创建房间请求体）

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| name | String | 房间名，非空、长度 1-64 |
| modeCode | Integer | 房间模式码，必填，取值见下方 modeCode 表 |
| anonymous | Boolean | 是否匿名展示，缺省 false |
| discussion | Boolean | 讨论区是否开放，缺省 true |
| visible | Boolean | 回答是否公开，缺省 true |

## RoomJoinRequest（加入房间请求体）

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| code | String | 6 位房号，非空 |

## Room（房间响应体）

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| id | Long | 房间内部自增主键 |
| code | String | 6 位数字房号，房间结束后清空（可为 null） |
| modeCode | int | 房间模式码 |
| stateCode | int | 房间状态码 |
| username | String | 创建者登录名 |
| name | String | 房间名 |
| anonymous | boolean | 是否匿名展示 |
| discussion | boolean | 讨论区是否开放 |
| visible | boolean | 回答是否公开 |
| createdAt | Instant | 创建时间（ISO-8601） |
| endAt | Instant | 结束时间，可空 |

## LeaveResult（退出房间成功响应体）

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| message | String | 退出结果提示 |

## UpdateResult（房间设置更新成功响应体）

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| message | String | 更新结果提示 |

## UserProfile（用户属性响应体）

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| username | String | 登录账号名 |
| displayName | String | 显示名，缺省等于 username |
| studentId | String | 学号，可空 |

## UserProfileRequest（更新用户属性请求体）

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| displayName | String | 显示名，null 沿用旧值、空串非法（400） |
| studentId | String | 学号，null 沿用旧值、空串置 null |

## RoomSettings（房间设置响应体）

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| anonymous | boolean | 是否匿名展示 |
| discussion | boolean | 讨论区是否开放 |
| visible | boolean | 回答是否公开 |

## RoomSettingsRequest（更新房间设置请求体）

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| anonymous | Boolean | null 沿用旧值 |
| discussion | Boolean | null 沿用旧值 |
| visible | Boolean | null 沿用旧值 |

## MessageSendRequest（发送消息请求体）

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| typeCode | Integer | 消息类型码，必填，取值见 typeCode 表 |
| content | String | 内容，非空、长度 ≤500 |
| replyToId | Long | 回复目标消息 id（回答指向问题），可空 |

## Message（消息响应体）

> 用于 `POST /api/rooms/{roomId}/messages` 的单个响应（含真实 `username`，仅返回给消息发送者本人）。

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| id | Long | 消息自增主键 |
| roomId | Long | 所属房间 id |
| username | String | 作者真实登录名 |
| typeCode | int | 消息类型码 |
| content | String | 内容 |
| replyToId | Long | 回复目标消息 id，可空 |
| createdAt | Instant | 创建时间（ISO-8601） |

## MessageView（问题/回答/讨论列表元素响应体）

> 用于 `GET /api/rooms/{roomId}/questions`、`GET /api/rooms/{roomId}/questions/{questionId}/answers` 与 `GET /api/rooms/{roomId}/discussions` 的列表元素；按房间匿名状态与请求者身份决定是否暴露真实身份。

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| id | Long | 消息自增主键 |
| roomId | Long | 所属房间 id |
| typeCode | int | 消息类型码 |
| content | String | 内容 |
| replyToId | Long | 回复目标消息 id，可空 |
| createdAt | Instant | 创建时间（ISO-8601） |
| displayName | String | 展示名：匿名房间普通成员为 `匿名`，匿名房间教师/创建者为 `匿名(真实显示名)`，非匿名房间为真实显示名 |
| username | String | 作者真实登录名；仅房间创建者/教师/管理员可见，普通成员为 null |

## ErrorBody（错误响应体）

`AuthExceptionHandler`、`RoomExceptionHandler`、`UserExceptionHandler` 在业务异常（`ResponseStatusException`）下统一返回此结构。

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| status | int | HTTP 状态码数值（如 400、403、404、409） |
| error | String | 状态码对应的短语（如 `Bad Request`、`Forbidden`、`Not Found`、`Conflict`） |
| reason | String | 具体错误原因（服务端抛出，如 `room not found`） |

示例：`{"status": 409, "error": "Conflict", "reason": "not in room"}`

## modeCode 取值

| code | 含义 |
| --- | --- |
| 0 | CLASSROOM（课堂） |
| 1 | LECTURE（讲座） |
| 2 | GROUP（小组） |

## stateCode 取值

| code | 含义 |
| --- | --- |
| 0 | NOT_STARTED（未开始） |
| 1 | IN_PROGRESS（进行中） |
| 2 | ENDED（已结束） |

## typeCode 取值

| code | 含义 |
| --- | --- |
| 0 | DISCUSSION（讨论） |
| 1 | ANSWER（回答） |
| 2 | QUESTION（问题） |
