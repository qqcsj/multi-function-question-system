# Windows 本地测试环境

从仓库根目录开始，在 PowerShell 中按顺序执行。本文使用 64 位 Windows 上的测试脚本和工具。

## 1. 准备工具

- 安装 Python 3.11。安装后，在 PowerShell 运行 `py -3.11 --version` 检查版本。[Python Windows 下载页](https://www.python.org/downloads/windows/)
- 安装 Node.js 24.x，安装后重新打开 PowerShell，检查 `node --version` 和 `npm.cmd --version`。[Node.js 下载页](https://nodejs.org/en/download)
- 安装 Google Chrome。默认路径为 `C:Program FilesGoogleChromeApplicationchrome.exe`。Chrome 装在其他位置时，运行测试可通过 `-Chrome` 指定其完整路径。
- 下载 Temurin JDK 25.0.5+8 的 Windows x64 ZIP，文件名为 `OpenJDK25U-jdk_x64_windows_hotspot_25.0.5_8.zip`。下面会把它解压到项目旁边。[Temurin 25.0.5+8 发布页](https://github.com/adoptium/temurin25-binaries/releases/tag/jdk-25.0.5%2B8)

## 2. 创建独立环境

在**仓库根目录**执行以下命令。脚本默认在仓库的同级目录查找 `multi-function-question-system-env`，仓库本身可以用任意文件夹名。

```powershell
$projectRoot = (Get-Location).Path
$testEnv = Join-Path (Split-Path -Parent $projectRoot) 'multi-function-question-system-env'
New-Item -ItemType Directory -Force -Path (Join-Path $testEnv 'jdk') | Out-Null
```

将 JDK ZIP 解压到 `$testEnvjdk`。完成后，路径应以 `jdkjdk-25.0.5+8injava.exe` 结尾。用下面的命令确认路径，再创建 Python 虚拟环境并安装依赖：

```powershell
& (Join-Path $testEnv 'jdk\jdk-25.0.5+8\bin\java.exe') -version
py -3.11 -m venv (Join-Path $testEnv 'python-venv')
$python = Join-Path $testEnv 'python-venv\Scripts\python.exe'
& $python -m pip install -r .\python\requirements.txt
npm.cmd install --prefix (Join-Path $testEnv 'browser-tests') --save-exact playwright@1.65.0
```

Playwright 会使用本机的 Chrome。装好后，在独立环境下应能找到 `browser-tests
ode_modulesplaywrightpackage.json`。

## 3. 首次联网构建 Java

在**同一个 PowerShell 窗口**执行：

```powershell
$env:JAVA_HOME = Join-Path $testEnv 'jdk\jdk-25.0.5+8'
$env:GRADLE_USER_HOME = Join-Path $testEnv 'gradle-cache'
Set-Location (Join-Path $projectRoot 'backend-java')
.\gradlew.bat --no-daemon bootJar --console=plain
Set-Location $projectRoot
```

项目自带的 Gradle Wrapper 会下载指定版本的 Gradle 和后端依赖。看到 `BUILD SUCCESSFUL` 后，测试脚本就可以从这个缓存离线构建。打包配置会从 `frontend-a/` 收集网页资源。

## 4. 运行测试

**单独验证 AI 流式响应**时，在仓库根目录用 Node.js 运行以下命令，无需启动后端服务。

```powershell
node --test tests/ai-v3-stream.test.cjs
```

测试覆盖多行消息解析、累计数据恰好达到 2 MiB 和超出 1 字节时的处理，以及回调抛出异常后能否取消读取并释放锁。所有用例通过时，终端汇总显示 `fail 0`，进程退出码为 `0`。

**完整联调**在仓库根目录执行：

```powershell
powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\run-classroom-test.ps1
```

脚本先跑 Python 测试，再构建 Java 并启动临时服务。它会用 Chrome 执行课堂全流程，运行 JSON 中的分项用例，并检查 CSV 和 AI 接口。默认端口为 Java `18081` 和 Python `18080`，使用临时内存数据库。终端最后一行出现 `PASS: All classroom and Python checks completed.` 表示通过；分项失败会列出测试名称。

需要用其他环境目录、Chrome 路径或端口时，可以按实际情况传入 `-TestEnvironment`、`-Chrome`、`-JavaPort` 和 `-AiPort`。用 `-Data` 可以指定另一份测试 JSON。

**只跑 Python 测试**时，完成第 2 节的 Python 安装步骤后，从仓库根目录执行：

```powershell
Set-Location .\python
& $python -m pytest -v
```

当前联调测试使用本地的 AI 备用逻辑，无需大模型密钥。`python/.env`、独立环境、Gradle 缓存和本地数据库保存在各自电脑上。
