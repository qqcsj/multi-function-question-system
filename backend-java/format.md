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
