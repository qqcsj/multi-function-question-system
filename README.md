# 多功能问答互动系统

2026 秋季软件工程课程项目，支持课堂问答、讲座提问与小组讨论。

【11.17更新】
在 Windows 上准备依赖并复现课堂与 AI 测试，请见 [本地测试环境](./TESTING.md)。

修改了build.grandle，不需要手动复制前端文件

`TESTING.md`: 环境准备

`start_frontend.ps1`: 运行入口，执行 Python 自动测试、构建 Java，再启动联调

`classroomm-e2e.cjs`: 用 Chrome 自动操作教师和学生页面，并检查接口和 CSV

`classroom-test-data.json`: 测试账号、房间名、题目、回答、预期分数和敏感词样例


### 测试：
```
Set-Location '<您的目录>\multi-function-question-system-main'
powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\run-classroom-test.ps1
```

### 运行：
```
.\gradlew.bat bootRun --args="--server.address=127.0.0.1 --server.port=8080"
```

## 集成状态

本仓库汇总 `feat/frontend-a`、`back-end` 和 `AI` 三个分支。代码合并不代表接口联调完成：当前前端是模拟数据原型，Java 后端提供演示登录及 Hello World，Python AI 服务独立提供测试接口。

```text
frontend-a/      原生 HTML/CSS/JavaScript 交互原型
backend-java/    Spring Boot 后端
ai_service/     Python FastAPI AI 服务
```

## 1. 前端原型

在仓库根目录执行（需要 Python 3，无第三方依赖）：

```powershell
python .\frontend-a\server.py
```

打开 http://127.0.0.1:8765/ 。演示入口为 http://127.0.0.1:8765/test/hello 。端口占用时可追加 `--port 8766`。

建议演示：教师隐藏回答 → 切换学生视角提交 → 切回教师公开回答并加分 → 查看加分表 → 讲座提问与点赞。

数据仅保存在当前页面会话中，刷新重置，不同浏览器和设备不互通。角色切换不代表真实登录或权限控制。小组讨论与管理后台不在前端 A 当前交付范围内。

完整原型说明见 [前端说明](frontend-a/README.md)（其中启动命令以仓库根目录为起点）。

## 2. Java 后端

构建配置要求 JDK 25。先确认 `java -version` 和 `JAVA_HOME` 指向合适的 JDK，再从仓库根目录执行：

```powershell
cd backend-java
.\gradlew.bat bootRun
```

首次运行需要网络下载 Gradle 和 Maven 依赖。

- 登录页：http://localhost:8080/login
- 演示账号：`admin`，密码：`test123`（仅本地演示）
- 登录后：http://localhost:8080/test/hello

当前 Java 代码未实现房间、问答、评分的业务接口，也未调用 Python AI 服务。

## 3. Python AI 服务

另开终端，从仓库根目录执行。建议使用独立虚拟环境：

```powershell
python -m venv .venv-ai
.\.venv-ai\Scripts\python.exe -m pip install -r .\ai_service\requirements.txt
cd ai_service
..\.venv-ai\Scripts\python.exe -m uvicorn demo:app --host 127.0.0.1 --port 8000
```

- 接口调试：http://127.0.0.1:8000/docs
- 健康检查：`GET /test/hello`
- 敏感词检查：`POST /test/sensitive-check`
- 观点归纳：`POST /test/summarize-demo`

接口请求及返回格式见 [AI 接口约定](ai_service/README.md)。观点归纳需要有效的模型配置及网络；健康检查成功不代表真实模型调用成功。问题合并尚未提供 HTTP 端点。

原 AI 分支配置包含硬编码凭据，应由持有人撤销旧凭据，并在后续改为环境变量或不入库的本地配置；不要继续提交真实密钥。

## 验证边界

前端资源加载、学生提交、教师查看、加分及隐藏答案已做本地冒烟验证。Java 和 AI 尚未完成启动验证：检查时默认 Java 为 8，Python 环境缺 FastAPI，依赖下载发生网络连接重置。

## 后续开发

合并后仍可正常修改代码。建议从最新 `main` 新建功能分支，完成后再通过 PR 合入 `main`。

目标调用链为：前端 → Java 后端 → Python AI 服务。AI 接口约定中的前端直连示例可用于单独调试；正式集成需要统一 Java API、鉴权及错误处理。

明天若演示阶段性成果，可分别展示各模块；如果要求从页面实际调用 AI，需要另行补齐接口联调，不能以模拟数据代替真实联调结果。
