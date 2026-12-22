# AI v4 多模态接入

## 整合范围

以 `main` 为基础，接入 `feat/frontend-a-classroom-lecture` 的课堂/讲座页面、已有 Java AI 接口和 `ai_service_v4` 的视觉资料入库。保留 backend-b 的评分、Excel、投票、历史导出入口，不调整新版前端的主要布局。

页面路径：进入课堂 → 右下角 AI 助教 → AI 工具 → 房间资料 → 导入文件或图片。

1. 房主上传 PNG/JPEG/WebP，或含扫描页、图表的 PDF/PPTX。
2. 浏览器将原始文件交给 Java；Java校验身份、房主权限和房间范围，再调用 Python。
3. Python调用视觉模型，保存识别文字及图表、表格、公式等结构化元素。页面可“查看识别内容”。
4. 识别内容进入该房间的检索与资料答疑，回答附资料来源与页码。成员可读取，非成员不能读取；上传、替换与删除限房主。

## 接口

沿用 `/api/rooms/{roomId}/ai/v3` 前缀，避免已有调用失效；版本号不表示仍使用旧 Python 服务。

- `POST .../knowledge/files?filename=...&recognition_mode=auto`：`application/octet-stream` 原始文件，返回202及任务ID，轮询 `.../jobs/{id}`。
- `recognition_mode`：`auto` 自动选择视觉页，`text_only` 只提取原生文字，`vision` 逐页视觉处理。图片不接受 `text_only`，TXT不接受 `vision`。
- `GET .../knowledge/documents/{id}/visual-elements`：房间成员查看识别结果。
- `GET .../health`：分别报告文本模型 `llm_configured` 与视觉模型 `vision_configured`。

文件最多8 MiB；页面数与识别页数也有限制。损坏图片、无法解析的模型结果会使任务失败，不应留下半份资料。任务失败时页面显示原因，用户可修正后重传。

## 本机配置

复制 `python/.env.example` 为 `python/.env`，只在本机填写：

```dotenv
LLM_API_KEY=文本答疑服务的密钥
LLM_BASE_URL=兼容Chat-Completions的服务地址
LLM_MODEL=文本模型名称
VISION_API_KEY=视觉服务的密钥
VISION_BASE_URL=支持image_url输入的Chat-Completions地址
VISION_MODEL=支持图片输入的模型名称
```

文本答疑与视觉识别可使用同一个具备对应能力的服务，但两套变量均需填写。普通纯文本API不能完成识图。Java的 `AI_SERVICE_API_KEY` 必须与 Python `SERVICE_API_KEY` 一致；这些密钥均不发送给浏览器。

安装 `python/requirements.txt` 会安装 Pillow 与 PyMuPDF。PPTX的视觉识别还需要 LibreOffice提供 `soffice` 命令；缺少时任务明确报错，不能当作已经识别成功。页面图像会发送到配置的视觉API；本地不持久保存原图，仅保存识别结果。

## 验证边界

Java 测试覆盖原始字节、中文文件名、识别模式转发、成员权限和可信房间范围。构建、Python 测试与浏览器联调命令见 [项目说明](../README.md#构建与回归)。

真实Java/Python服务与浏览器的协议测试使用**本地模拟文本/视觉模型**。启动脚本：

```sh
python tests/run-ai-v3-integration.py --multimodal --java /path/to/java --node /path/to/node --chrome /path/to/chrome --playwright-module /path/to/playwright
```

脚本使用临时数据库与180xx端口，结束后关闭服务，不调用付费模型。它验证调用、存储、错误处理、权限及页面操作；**不能证明真实模型准确率、图表数值正确性或第三方服务兼容性**。

涉及真实模型的核对结果见下文。文字与视觉模型配置方法见 [项目说明](../README.md#1-配置并启动-python)。

本轮浏览器运行通过以下检查：

- 新前端下原有资料新增/替换/删除、TXT上传、成员检索及跨房间隔离。
- 带来源的SSE答疑、非法来源拒绝、停止生成后丢弃临时片段、刷新后恢复同一总结任务。
- 真实PNG字节经Java/Python传到模拟视觉API；测试服务验证JPEG载荷可解析、使用视觉模型专用配置。
- 视觉结果展示、学生读取、检索与答疑来源；学生上传返回403，其他房间不能读取。
- 模型返回非法JSON时任务失败；损坏图片不调用模型；两者均不新增残缺资料。
- 新成绩册批量加分、修改、删除，本节课/整学期实际XLSX下载，以及历史入口、手机宽度和无JavaScript异常。

整合时发现新版前端没有加载 backend-b 的组件文件，也缺少对应业务入口；已在保留新版成绩册结构的基础上补回。浏览器回归验证了补回后的实际评分与下载行为。PPTX外部渲染及真实模型识别质量不在上述模拟测试通过结论之内。


## 魔搭真实模型验收

本地使用魔搭 API-Inference 的 `Qwen/Qwen3.8-27B`，文本与视觉共用同一模型和令牌。用已知答案的测试资料核对了以下流程：

| 流程 | 实测结果 |
| --- | --- |
| 观点归纳、提问汇总 | 三条课堂回答归纳出两个观点，附代表回答。两条同义讲座提问合并成一组，保留原问题。 |
| 活动总结、关键词、词云 | 活动总结以一题、三答、一条评论为依据，互动统计与原记录一致。课堂和讲座均生成主题解读。 |
| 语义审核 | 使用一条正常课程问题验证真实模型语义审核返回放行。Java 自动化测试覆盖规则处理和遮罩边界。 |
| PNG、扫描 PDF | 图表正确识别 77 和 48，流式答疑返回相差 29。纯扫描 PDF 自动入库，普通答疑正确引用第 1 页的签到码 6847。 |
| 带原生图表的 PPTX | 教师通过浏览器上传后，系统正确识别第 1 页的 64%、87%、71%。学生流式答疑返回相差 23 个百分点并引用课件。 |

真实样例验证调用及数据链路。不同版式和图表的识别结果需按原文件核对。
