# 注册和登录的约定

## 数据结构体约定
AuthRequest结构体包含

    String username
    String password
    String role

AuthResult结构体包含

    String username
    Instant registeredAt
    String token

其中,role的值可以为"student","teacher"或"admin",不区分大小写,token为本次签发的webtoken,应由前端负责保存用于后续请求
## 注册
注册请求发送至/api/auth/register,结构体为AuthRequest

成功：返回HttpStatus.CREATED（201 Created），响应体为AuthResult结构体

失败：返回HttpStatus.BAD_REQUEST（400 Bad Request）和原因（username/password/role不合要求）
    或HttpStatus.CONFLICT（409 Conflict）和原因（username被占用）
## 登录
登录请求发送至/api/auth/login,结构体为AuthRequest

成功：返回HttpStatus.OK（200 OK），响应体为AuthResult结构体

失败：返回HttpStatus.UNAUTHORIZED（401 Unauthorized）和原因（invalid username, password or role）
## 身份校验
除注册和登录接口外，其余请求需携带请求头 `Authorization: Bearer <token>`（注册或登录返回的 webtoken）；服务端校验 webtoken 后识别当前用户身份。

注册/登录返回成功都应视为登陆成功