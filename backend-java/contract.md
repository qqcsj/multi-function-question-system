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

## 身份校验

- 除注册和登录接口外，其余 HTTP 请求需携带请求头 `Authorization: Bearer <token>`（注册或登录返回的 webtoken）。
- 服务端校验 webtoken 后识别当前用户身份。

## WebSocket

- WebSocket 仅用于服务端向前端的实时广播（推送）。
- 客户端发起的请求、发言等一律走 HTTP，并在请求头携带 `Authorization: Bearer <token>`。
- 前端建立 WebSocket 时，token 通过 query 参数携带：`ws://<host>/ws?token=<token>`。
- 登录成功后前端应立即建立 WebSocket 连接；同一账号同时只允许一条连接，服务端会关闭该账号的旧连接，仅保留新连接。
