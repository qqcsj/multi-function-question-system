# 前端 A · 课堂与讲座

当前入口为 `/`（Vue 3、JWT 登录与原生 WebSocket），连接最新 main 的 Java 后端。`/team.html` 跳转到新版首页；原团队页面脚本和样式保留，`/prototype/` 保留原型。历史接口资料见 TEAM-INTEGRATION.md、AI_INTEGRATION.md，当前实际接口以 backend-java/contract.md 和 python/README.md 为准。

## 启动

配置 JDK 25 后，在项目根目录的终端运行 Java：

```powershell
cd backend-java
.\gradlew.bat bootRun --no-daemon
```

另开终端，在项目根目录启动 Python AI 服务：

```powershell
cd python
python -m pip install -r requirements.txt
python -m uvicorn app.main:app --host 127.0.0.1 --port 8000
```

打开 http://127.0.0.1:8080/ 。Java 打包时自动收集 frontend-a 静态文件；改完前端重新启动 Java。首次使用自行注册，登录时选择注册的角色。Python 健康检查为 http://127.0.0.1:8000/api/v1/health 。词云和敏感词不需要大模型密钥，归纳与合并未配置模型时使用有标注的规则结果。不要提交 python/.env。

## 手机扫码测试

在电脑上运行 ipconfig，查看 WLAN 的 IPv4 地址。以下以 192.168.31.64 为例，将其替换为你电脑当前的地址。在 backend-java 目录启动独立测试实例：

```powershell
.\gradlew.bat bootRun --args='--server.address=192.168.31.64 --server.port=18094 --spring.datasource.url=jdbc:h2:mem:wenjian-phone-test'
```

电脑和手机连同一个 Wi-Fi。电脑用 http://192.168.31.64:18094/ 注册测试教师、创建课堂，再点房号生成二维码。手机扫码后注册测试学生并加入。这个实例的账号与课堂存在内存里，服务重启后会清空。

## 本次前端功能

- 课堂创建/加入、邀请二维码、匿名/公开/讨论开关、逐题提问与作答、回答墙、单条加分与 CSV 导出。
- 登录到期/401 返回登录页，刷新恢复当前课堂，最近课堂与结束后的历史查看；退出登录二次确认、个人资料姓名/学号编辑。
- 弹幕纯文字，支持颜色、字号、透明度、速度、滚动/顶部/底部与暂停。
- 讲座主讲大屏：植物彩绘、热门问题、点赞总数、最热/最新排序、全屏、匿名保护；词云统一放在 AI 助手入口。
- 观众提问、敏感内容失败提示、我的提问、点赞/取消、排序、结束后只读；提交失败保留输入。
- 同类问题归纳统一通过 AI 助手“提问汇总”入口使用，大屏只展示问题列表和植物彩绘。

## 课堂成绩页（issue #21，前端 B）

课堂模式房间侧边导航的「课堂成绩」页由前端 B 交付：

- 教师：总分榜（已作答但未加分的学生按 0 分列出）、按题明细、未评分回答列表（可直接评分）、CSV 导出。数据来自 `GET /api/courses/{courseId}/scores/records` 与 `GET /api/courses/{courseId}/scores`，进房时自动加载，页内可刷新。
- 学生：「我的成绩」（总分 + 按题明细 + 待评分条数），按约定接口 `GET /api/courses/{courseId}/scores/mine` 实现。该接口后端尚未提供（见 [缺口清单](backend-api-requirements.md)第 9 条，issue #19），返回 403/404 时页面降级为提示，不影响其他功能。
- 成绩按课程班 ID 归档，教师与学生需使用同一个课程班 ID（默认同房间，可在页内修改保存）。

## 已知边界

- 当前后端仅支持每条回答一次加 1–10 分，不支持减分、修改评分或原子批量加分。
- 最近课堂、自己的提问标记、点赞选中状态部分保存在当前浏览器；跨设备恢复需要新增后端查询接口。没有“已回答/已采纳”状态接口。
- 敏感词服务不可用时，当前后端会放行；前端不保证每次提交都已完成检测。
- WebSocket 使用当前后端的 JSON 协议，封装含重连/连接检查，未使用 STOMP。
- 模拟接口检查已覆盖提问、422、点赞取消、结束广播、历史恢复、主讲全屏/匿名等；真实多人联调结果应以实际环境验证为准。

原 main 的后端、Python、测试及其他前端模块未随本次迁移修改。环境和团队原测试说明保留在根目录 TESTING.md。

## 与 main 整合验证（2026-11-19）

基于 main `690f0d5` 新建分支并迁移前端，未修改 backend-java、python、tests。Java `test bootJar --offline` 通过（21 项测试）。独立内存数据库与真实浏览器验证通过：教师/学生双会话、WebSocket 实时回答、创建/加入/开始课堂、提问作答、刷新恢复、自动作者评分、CSV、Java 转发 Python 关键词、结束广播、历史恢复。验证未使用或修改原项目数据库。

讲座大屏已移除独立“整理同类问题”按钮与归纳预览，只保留 AI 助手“提问汇总”入口。

## 验收截图五项复核（2026-11-19，只改前端）

1. 回答可见性：前端按 visible 隐藏他人回答，但当前 MessageService.answers 不按 visible 过滤。后端需同时处理 REST 与 WebSocket 的可见性投影，教师保留全部，学生在关闭公开时仅接收本人回答；不能把前端隐藏当作接口保护。
2. 生命周期：前端在 sendMessage 发送前阻止未开始/已结束的作答，但后端 MessageService.send 仍缺少课堂状态校验。后端需验证房间状态、回答引用的问题属于本房间，且拒绝未开始/已结束时的作答；并定义结束时讨论/提问行为。
3. 学生恢复：当前分支保存本人回答 ID；新增按题保存已提交标记、处理明确的 already answered 409，避免继续重复作答。后端应给 MessageView 增加不泄露真实姓名的 isMine 标识（REST/WS 一致），使清空浏览器或换设备后也能恢复；前端已兼容 isMine=true。不应通过显示名猜测身份。
4. 教师评分：当前分支从 scores/records 按 roomId 恢复 answerId->points，再呈现卡片，非仅恢复总分；保持重复评分由后端校验。针对性检查已验证房间过滤与卡片分数恢复。
5. 词云：当前分支已使用 {texts,top_n}，Python WordCloudRequest 接收 texts；截图中的 answers 参数问题在当前融合分支已修复。

本次针对性检查通过：未开始/结束前端阻止请求、409 恢复并持久化、评分记录房间过滤、词云参数。前两项后端缺陷及跨设备匿名本人识别，按本次“只改前端”要求未修改后端，须由后端同学修复验收。
