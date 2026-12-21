from __future__ import annotations

import asyncio
import json
import logging
import re
import time
from contextlib import aclosing, asynccontextmanager

from fastapi import Depends, FastAPI, Header, HTTPException, Query, Request, Security
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse, StreamingResponse
from fastapi.security import APIKeyHeader

from app.config import Settings, settings
from app.json_parser import extract_first_json
from app.llm_client import LLMClient, LLMError
from app.models import (
    ActivityRequest, ActivityResponse, DocumentRequest, HealthResponse,
    KnowledgeSearchRequest, MergeQuestionsRequest, MergeQuestionsResponse,
    ModerationAnalysis, QARequest, QAResponse, SensitiveCheckRequest,
    SensitiveCheckResponse, Source, SummarizeRequest, SummarizeResponse,
    WordCloudRequest, WordCloudResponse,
)
from app.services.jobs import JobManager, JobQueueFull
from app.services.knowledge import KnowledgeError, KnowledgeStore
from app.services.llm_tasks import (
    ACTIVITY_SYSTEM_PROMPT, MERGE_SYSTEM_PROMPT, MODERATION_SYSTEM_PROMPT,
    QA_STREAM_SYSTEM_PROMPT, QA_SYSTEM_PROMPT, SUMMARIZE_SYSTEM_PROMPT, TASK_GUARD,
    activity_prompt,
    fallback_question_groups, fallback_viewpoints, parse_activity,
    parse_question_groups, parse_qa, parse_viewpoints, qa_prompt, safe_json,
)
from app.services.security import SecurityMiddleware, redact_text
from app.services.sensitive import SensitiveWordFilter, load_lines, load_rules
from app.services.wordcloud import WordCloudExtractor
from app.services.visual_ingestion import IMAGE_EXTENSIONS, ingest_file

VERSION = "2.0.0"
logging.basicConfig(level=logging.INFO, format="%(asctime)s [%(levelname)s] %(name)s - %(message)s")
logger = logging.getLogger("ai_service")
llm_client = LLMClient(settings)
sensitive_rules = load_rules(settings.sensitive_word_file)
sensitive_filter = SensitiveWordFilter((rule["pattern"] for rule in sensitive_rules), sensitive_rules)
wordcloud_extractor = WordCloudExtractor(load_lines(settings.stopword_file), settings.user_dict_file)


def create_app(config: Settings | None = None) -> FastAPI:
    cfg = config or settings
    llm = llm_client if cfg is settings else LLMClient(cfg)
    store = KnowledgeStore(cfg.database_file)
    jobs = JobManager(store, cfg)
    extractor = wordcloud_extractor if cfg is settings else WordCloudExtractor(load_lines(cfg.stopword_file), cfg.user_dict_file)

    async def scope_header(x_scope_id: str | None = Header(default=None, alias="X-Scope-ID",
                                                           description="由 Java 完成权限校验后的课程或活动范围")):
        return x_scope_id

    @asynccontextmanager
    async def lifespan(application):
        await asyncio.to_thread(store.initialize)
        await llm.open()
        try:
            await jobs.start()
            if not cfg.service_api_key:
                logger.warning("development mode: SERVICE_API_KEY 未配置，仅限可信本地环境")
            yield
        finally:
            await jobs.close()
            await llm.close()

    application = FastAPI(
        title="多功能问答互动系统 AI 服务", version=VERSION,
        description="课堂、讲座和讨论：资料答疑、观点分析、活动洞察与知识库",
        lifespan=lifespan, docs_url="/docs" if cfg.environment != "production" else None,
        redoc_url=None, openapi_url="/openapi.json" if cfg.environment != "production" else None,
        dependencies=[Security(APIKeyHeader(name="X-Service-Key", auto_error=False)), Depends(scope_header)],
    )
    application.state.llm_client, application.state.store, application.state.jobs = llm, store, jobs
    rules = load_rules(cfg.sensitive_word_file)
    application.state.sensitive_filter = SensitiveWordFilter((rule["pattern"] for rule in rules), rules)
    application.add_middleware(SecurityMiddleware, settings=cfg)
    application.add_middleware(
        CORSMiddleware, allow_origins=cfg.cors_origins,
        allow_credentials=cfg.cors_origins != ["*"], allow_methods=["GET", "POST", "PUT", "DELETE", "OPTIONS"],
        allow_headers=["Content-Type", "X-Service-Key", "X-Scope-ID"], expose_headers=["X-Request-ID"],
    )

    def scope_of(request: Request) -> str:
        scope_id = getattr(request.state, "scope_id", "")
        if not scope_id:
            raise HTTPException(400, detail="scope_required: 请由 Java 验证权限后传入 X-Scope-ID")
        return scope_id

    def error_code(exc):
        return exc.code if isinstance(exc, LLMError) else "llm_schema_validation_failed"

    def checked(validator, raw):
        try:
            return validator(raw)
        except (ValueError, TypeError, KeyError):
            raise LLMError("llm_schema_validation_failed") from None

    @application.exception_handler(RequestValidationError)
    async def validation_error(request, exc):
        # FastAPI 默认错误包含 input；这里避免回显隐私文本。
        details = [{"loc": e["loc"], "type": e["type"], "msg": e["msg"]} for e in exc.errors()]
        return JSONResponse({"error": {"code": "validation_error", "details": details,
                                       "request_id": request.state.request_id}}, status_code=422)

    @application.exception_handler(LLMError)
    async def model_error(request, exc):
        status = 413 if exc.code == "context_too_large" else 504 if exc.code == "llm_timeout" else 503 if exc.code in {
            "llm_busy", "llm_circuit_open", "llm_rate_limited", "llm_not_configured", "vision_not_configured"} else 502
        return JSONResponse({"error": {"code": exc.code, "request_id": request.state.request_id}}, status_code=status)

    @application.exception_handler(KnowledgeError)
    async def document_error(request, exc):
        return JSONResponse({"error": {"code": "invalid_document", "message": str(exc),
                                       "request_id": request.state.request_id}}, status_code=422)

    @application.exception_handler(JobQueueFull)
    async def queue_error(request, exc):
        return JSONResponse({"error": {"code": "job_queue_full", "request_id": request.state.request_id}},
                            status_code=503, headers={"Retry-After": "5"})

    @application.get("/api/v1/health", response_model=HealthResponse, tags=["系统"])
    async def health():
        return HealthResponse(status="ok", service="multi-function-question-system-ai", version=VERSION,
                              model=cfg.llm_model or None, llm_configured=cfg.llm_configured, vision_configured=cfg.vision_configured, timestamp=time.time())

    @application.get("/api/v1/metrics", tags=["系统"])
    async def metrics():
        return {"llm": dict(llm.metrics), "pending_jobs": jobs.queue.qsize() if jobs.queue else 0,
                "circuit_open": time.monotonic() < llm._open_until,
                "storage": "sqlite", "workers": len(jobs.workers)}

    @application.post("/api/v1/sensitive/check", response_model=SensitiveCheckResponse, tags=["内容审核"])
    async def check_sensitive(body: SensitiveCheckRequest, request: Request):
        word_filter = sensitive_filter if cfg is settings else application.state.sensitive_filter
        analysis = word_filter.analyze(body.text)
        # 本地基础判定：高危阻断；命中词遮罩标记；其余放行。
        local_action = "block" if analysis.risk_level == "high" else ("mask" if analysis.matched else "allow")
        response = SensitiveCheckResponse(
            is_sensitive=bool(analysis.matched) or analysis.risk_level == "high",
            matched=analysis.matched, replaced=analysis.replaced,
            action=local_action,
            categories=analysis.categories, risk_score=analysis.score,
            risk_level=analysis.risk_level, need_llm=analysis.need_llm,
            signals=analysis.signals,
        )
        should_use_llm = analysis.need_llm if body.use_llm is None else body.use_llm
        if should_use_llm:
            def validate(raw):
                return ModerationAnalysis.model_validate(extract_first_json(raw))
            try:
                raw = await llm.chat(MODERATION_SYSTEM_PROMPT, safe_json({"text": body.text}),
                                     scope_id=request.state.scope_id, validator=validate, cache=True)
                moderation = validate(raw)
                # 模型只给出 allow/block 二值决断；本地已命中的词属于硬证据，模型不得放行。
                if moderation.action == "block":
                    response.action = "block"
                elif not analysis.matched:
                    response.action = "allow"
                response.categories, response.reason = moderation.categories, redact_text(moderation.reason)
                response.is_sensitive = bool(analysis.matched) or response.action != "allow"
            except (LLMError, ValueError):
                response.degraded = True
                response.reason = "语义审核不可用，已按本地规则处理"
        return response

    @application.post("/api/v1/viewpoints/summarize", response_model=SummarizeResponse, tags=["观点归纳"])
    async def summarize_viewpoints(body: SummarizeRequest, request: Request):
        validate = lambda raw: parse_viewpoints(raw, len(body.answers))
        try:
            raw = await llm.chat(SUMMARIZE_SYSTEM_PROMPT,
                                 safe_json({"mode": body.mode, "question": body.question,
                                            "answers": [{"index": i, "text": a} for i, a in enumerate(body.answers, 1)]}),
                                 scope_id=request.state.scope_id, validator=validate, cache=True)
            viewpoints = validate(raw)
            for viewpoint in viewpoints:
                viewpoint.representative_answer = body.answers[viewpoint.answer_indexes[0] - 1]
            return SummarizeResponse(viewpoints=viewpoints)
        except (LLMError, ValueError) as exc:
            llm.metrics["degraded"] += 1
            return SummarizeResponse(viewpoints=fallback_viewpoints(body.answers), degraded=True,
                                     degraded_reason=error_code(exc))

    @application.post("/api/v1/questions/merge", response_model=MergeQuestionsResponse, tags=["问题治理"])
    async def merge_questions(body: MergeQuestionsRequest, request: Request):
        validate = lambda raw: parse_question_groups(raw, body.questions)
        try:
            raw = await llm.chat(MERGE_SYSTEM_PROMPT,
                                 safe_json({"mode": body.mode, "questions": [
                                     {"index": i, "text": q} for i, q in enumerate(body.questions, 1)]}),
                                 temperature=0.1, scope_id=request.state.scope_id, validator=validate, cache=True)
            return MergeQuestionsResponse(groups=validate(raw))
        except (LLMError, ValueError) as exc:
            llm.metrics["degraded"] += 1
            return MergeQuestionsResponse(groups=fallback_question_groups(body.questions), degraded=True,
                                          degraded_reason=error_code(exc))

    @application.post("/api/v1/wordcloud/extract", response_model=WordCloudResponse, tags=["主题分析"])
    async def extract_wordcloud(body: WordCloudRequest, request: Request):
        words = await asyncio.to_thread(extractor.extract, body.texts, body.top_n)
        result = WordCloudResponse(words=words)
        if body.interpret:
            def validate(raw):
                data = extract_first_json(raw)
                if not isinstance(data, dict) or not isinstance(data.get("interpretation"), str) or not 1 <= len(data["interpretation"].strip()) <= 1200:
                    raise ValueError("主题解读格式错误")
                return data["interpretation"].strip()
            try:
                raw = await llm.chat(TASK_GUARD + '\n依据文本和关键词简短解释主题，不推测人数或态度比例。只返回JSON：{"interpretation":"主题解读"}',
                                     safe_json({"mode": body.mode, "texts": body.texts,
                                                "keywords": [word.model_dump() for word in words]}),
                                     scope_id=request.state.scope_id, validator=validate, cache=True)
                result.interpretation = redact_text(validate(raw))
            except (LLMError, ValueError):
                result.degraded = True
        return result

    async def prepare_sources(body: QARequest, scope_id: str):
        sources = [Source(source_id=f"S{i}", title=redact_text(ref.title), page=ref.page,
                          excerpt=redact_text(ref.text)) for i, ref in enumerate(body.references, 1)]
        if body.use_knowledge:
            found = await asyncio.to_thread(store.search, scope_id, body.question, 5, body.document_ids)
            for row in found:
                sources.append(Source(source_id=f"S{len(sources) + 1}", **row))
        return sources

    def insufficient():
        return QAResponse(answer="当前参考资料中没有找到足够依据，请补充相关资料或向教师、主讲人确认。", refused=True)

    @application.post("/api/v1/qa/answer", response_model=QAResponse, tags=["智能答疑"])
    async def answer(body: QARequest, request: Request):
        scope_id = scope_of(request)
        sources = await prepare_sources(body, scope_id)
        if body.require_sources and not sources:
            return insufficient()
        validate = lambda raw: parse_qa(raw, body, sources)
        raw = await llm.chat(QA_SYSTEM_PROMPT, qa_prompt(body, sources), scope_id=scope_id,
                             validator=validate, cache=True)
        return checked(validate, raw)

    @application.post("/api/v1/qa/stream", tags=["智能答疑"])
    async def stream_answer(body: QARequest, request: Request):
        scope_id = scope_of(request)
        sources = await prepare_sources(body, scope_id)

        def event(name, data):
            return f"event: {name}\ndata: {json.dumps(data, ensure_ascii=False)}\n\n"

        async def generate():
            if body.require_sources and not sources:
                yield event("done", insufficient().model_dump())
                return
            # 片段是暂定内容，只有 done 才是引用校验后的完整结果。
            yield event("meta", {"request_id": request.state.request_id, "provisional": True})
            full = ""
            prompt = QA_STREAM_SYSTEM_PROMPT
            try:
                async with aclosing(llm.stream(prompt, qa_prompt(body, sources))) as pieces:
                    async for piece in pieces:
                        if await request.is_disconnected():
                            return
                        full += piece
                        yield event("delta", {"text": piece, "provisional": True})
                cited = list(dict.fromkeys(re.findall(r"\[(S\d+)\]", full)))
                raw = json.dumps({"answer": full.removeprefix("[REFUSE]").strip(), "source_ids": cited,
                                  "refused": full.startswith("[REFUSE]")}, ensure_ascii=False)
                result = parse_qa(raw, body, sources)
                yield event("done", result.model_dump())
            except (LLMError, ValueError) as exc:
                yield event("error", {"code": error_code(exc), "request_id": request.state.request_id,
                                      "discard_partial": True})

        return StreamingResponse(generate(), media_type="text/event-stream",
                                 headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"})

    @application.post("/api/v1/knowledge/documents", status_code=201, tags=["知识库"])
    async def add_document(body: DocumentRequest, request: Request):
        return await asyncio.to_thread(store.put, scope_of(request), body.title, [(1, body.text)])

    @application.put("/api/v1/knowledge/documents/{document_id}", tags=["知识库"])
    async def replace_document(document_id: str, body: DocumentRequest, request: Request):
        try:
            return await asyncio.to_thread(store.put, scope_of(request), body.title, [(1, body.text)], [], document_id)
        except KeyError:
            raise HTTPException(404, "document_not_found") from None

    @application.post("/api/v1/knowledge/files", status_code=202, tags=["知识库"],
                      openapi_extra={"requestBody": {"required": True, "content": {
                          "application/octet-stream": {"schema": {"type": "string", "format": "binary"}}}}})
    async def upload_file(request: Request, filename: str = Query(min_length=1, max_length=200),
                          title: str | None = Query(default=None, min_length=1, max_length=200),
                          document_id: str | None = Query(default=None, max_length=100),
                          recognition_mode: str = Query(default="auto", pattern="^(auto|text_only|vision)$")):
        scope_id = scope_of(request)
        if not filename.lower().endswith((".txt", ".pdf", ".pptx", *IMAGE_EXTENSIONS)):
            raise KnowledgeError("仅支持 .txt、.pdf、.pptx 和常见图片")
        if document_id and not await asyncio.to_thread(store.get, scope_id, document_id):
            raise HTTPException(404, "document_not_found")
        content = await request.body()
        if not content:
            raise KnowledgeError("文件不能为空")

        async def import_file():
            return await ingest_file(filename, content, recognition_mode, scope_id,
                                     title or filename, document_id, store, llm)
        return jobs.submit(scope_id, "document_import", import_file)

    @application.get("/api/v1/knowledge/documents", tags=["知识库"])
    async def list_documents(request: Request):
        return {"documents": await asyncio.to_thread(store.list, scope_of(request))}

    @application.get("/api/v1/knowledge/documents/{document_id}", tags=["知识库"])
    async def get_document(document_id: str, request: Request):
        document = await asyncio.to_thread(store.get, scope_of(request), document_id)
        if not document:
            raise HTTPException(404, "document_not_found")
        return document

    @application.get("/api/v1/knowledge/documents/{document_id}/visual-elements", tags=["知识库"])
    async def visual_elements(document_id: str, request: Request):
        scope_id = scope_of(request)
        if not await asyncio.to_thread(store.get, scope_id, document_id):
            raise HTTPException(404, "document_not_found")
        return {"elements": await asyncio.to_thread(store.visuals, scope_id, document_id)}

    @application.delete("/api/v1/knowledge/documents/{document_id}", tags=["知识库"])
    async def delete_document(document_id: str, request: Request):
        if not await asyncio.to_thread(store.delete, scope_of(request), document_id):
            raise HTTPException(404, "document_not_found")
        return {"deleted": True}

    @application.post("/api/v1/knowledge/search", tags=["知识库"])
    async def search_knowledge(body: KnowledgeSearchRequest, request: Request):
        rows = await asyncio.to_thread(store.search, scope_of(request), body.query, body.top_k, body.document_ids)
        return {"sources": [Source(source_id=f"S{i}", **row).model_dump() for i, row in enumerate(rows, 1)]}

    @application.get("/api/v1/knowledge/audit", tags=["知识库"])
    async def audit(request: Request):
        return {"events": await asyncio.to_thread(store.audit, scope_of(request))}

    async def analyze(body: ActivityRequest, scope_id):
        validate = lambda raw: parse_activity(raw, body)
        raw = await llm.chat(ACTIVITY_SYSTEM_PROMPT, activity_prompt(body), scope_id=scope_id,
                             validator=validate, cache=True)
        # 统计每次根据当前记录重算，缓存中不包含参与者身份。
        return checked(validate, raw)

    @application.post("/api/v1/activities/analyze", response_model=ActivityResponse, tags=["活动洞察"])
    async def analyze_activity(body: ActivityRequest, request: Request):
        return await analyze(body, scope_of(request))

    @application.post("/api/v1/activities/jobs", status_code=202, tags=["活动洞察"])
    async def queue_activity(body: ActivityRequest, request: Request):
        scope_id = scope_of(request)

        async def work():
            return (await analyze(body, scope_id)).model_dump()
        return jobs.submit(scope_id, "activity_analysis", work)

    @application.get("/api/v1/jobs/{job_id}", tags=["后台任务"])
    async def get_job(job_id: str, request: Request):
        job = jobs.get(scope_of(request), job_id)
        if job is None:
            raise HTTPException(404, "job_not_found")
        return job

    return application


app = create_app()

