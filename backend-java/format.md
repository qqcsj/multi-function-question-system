# 注册和登录的约定
## 注册
注册请求发送至/api/auth/register,结构体为RegisterRequest（包含username和password两个string）

成功：返回HttpStatus.CREATED（201 Created），响应体为LoginResult结构体
    LoginResult包含：
    username（字符串）：注册成功的用户名
    registeredAt（时间戳）：账号创建时刻
    token（字符串）：本次签发的 webtoken
    此时应视为已登录

失败：返回HttpStatus.BAD_REQUEST（400 Bad Request）和原因（username/password不合要求）
    或HttpStatus.CONFLICT（409 Conflict）和原因（username被占用）
## 登录
登录请求发送至/api/auth/login,结构体为LoginRequest（包含username和password）

成功：返回HttpStatus.OK（200 OK），响应体为LoginResult结构体
    LoginResult包含：
    username（字符串）：登录成功的用户名
    registeredAt（时间戳）：账号创建时刻
    token（字符串）：本次签发的 webtoken

失败：返回HttpStatus.UNAUTHORIZED（401 Unauthorized）和原因（invalid username or password）
## 身份校验
除注册和登录接口外，其余请求需携带请求头 `Authorization: Bearer <token>`（注册或登录返回的 webtoken）；服务端校验 webtoken 后识别当前用户身份。
