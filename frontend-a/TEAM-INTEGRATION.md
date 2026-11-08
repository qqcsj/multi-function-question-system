# 前端对接范围：仅使用团队已有接口

后端基准：`origin/codex/backend-b-classroom`，提交 `62aac4c`，Cookie 会话与 CSRF。JWT `back-end` 分支尚未与这套课堂模型统一。

本次只交付前端页面、同源代理、前端测试与说明。已撤回此前添加的后端历史接口及测试，前端不再请求该接口。`integration/team-backend/` 只是用于运行验证的原始后端副本，已整体加入 .gitignore，不随前端提交。其 src 内容与团队基准一致（忽略换行符差异）。原有本地课堂项目的历史改动不属于本次团队前端提交。

## 启动

验证副本启动：

```powershell
.\start-backend.ps1 -BackendDirectory "$PWD\integration\team-backend\backend-java" -Port 8086 -Offline
```

前端启动：

```powershell
.\start-frontend.ps1 -Port 8771 -BackendPort 8086
```

打开 http://127.0.0.1:8771/team.html 。教师 admin / test123；学生 student1 / test123，使用不同浏览器或隐私窗口。正式联调时把前端 BackendPort 指向团队同学运行的上述版本，无需复制或修改后端。

## 已对接

- #17：课程/房间创建，学生加入；教师发布问题、读取最新问题、学生提交回答、教师查看回答；公开/隐藏回答，发布时匿名。
- #20：按真实 answerId 单条加分，范围 1～10、只允许一次；显示已加分状态和课程累计成绩。不提供改分或撤销。
- #23 已有能力：结束课堂，禁用提交；教师从服务器课程/房间列表恢复，学生在当前浏览器按账号恢复最近房间；恢复后显示最新一道题及其回答。
- #23 缺失能力：后端没有历史题目列表接口，因此不提供完整历史切题，不宣称该部分完成。此项需等待后端提供接口再验收。

其他用户更新使用“刷新课堂”。不增加后端接口，不模拟讨论、计时、二维码、实时推送或改分。

## 验证

`node tests/team-acceptance.cjs`（可通过 CLASSROOM_URL 指定地址）；真实教师/学生独立会话。结果写入 tests/team-acceptance-result.json，记录未修改的后端基准及能力限制。此前基于新增历史接口的验收结论已由本次结果替换，不适用于完整历史题目验收。

前端提交文件：team.html、team.js、server.py、index.html 中入口修改，以及本说明和相应 tests。不要把旧本地 backend-java 的改动或 integration 副本混入前端 PR。
