from __future__ import annotations

import logging
import time

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.config import settings
from app.llm_client import LLMClient, LLMError
from app.models import (
    HealthResponse,
    MergeQuestionsRequest,
    MergeQuestionsResponse,
    SensitiveCheckRequest,
    SensitiveCheckResponse,
    SummarizeRequest,
    SummarizeResponse,
    WordCloudRequest,
    WordCloudResponse,
)
from app.services.llm_tasks import (
    MERGE_SYSTEM_PROMPT,
    SUMMARIZE_SYSTEM_PROMPT,
    build_merge_user_prompt,
    build_summarize_user_prompt,
    fallback_question_groups,
    fallback_viewpoints,
    parse_question_groups,
    parse_viewpoints,
)
from app.services.sensitive import SensitiveWordFilter, load_lines
from app.services.wordcloud import WordCloudExtractor


logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s [%(levelname)s] %(name)s - %(message)s",
)
logger = logging.getLogger("ai_service_v1")

llm_client = LLMClient(settings)
sensitive_filter = SensitiveWordFilter(load_lines(settings.sensitive_word_file))
wordcloud_extractor = WordCloudExtractor(
    stopwords=load_lines(settings.stopword_file),
    user_dict_file=settings.user_dict_file,
)

app = FastAPI(
    title="多功能问答互动系统 AI 服务",
    description="观点归纳、问题合并、词云提取和敏感词检测",
    version="1.0.0",
)
app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origins,
    allow_credentials=settings.cors_origins != ["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.get("/api/v1/health", response_model=HealthResponse, tags=["系统"])
async def health() -> HealthResponse:
    return HealthResponse(
        status="ok",
        service="multi-function-question-system-ai",
        version="1.0.0",
        model=settings.llm_model or None,
        llm_configured=settings.llm_configured,
        timestamp=time.time(),
    )


@app.post(
    "/api/v1/sensitive/check",
    response_model=SensitiveCheckResponse,
    tags=["敏感词"],
)
async def check_sensitive(request: SensitiveCheckRequest) -> SensitiveCheckResponse:
    matched, replaced = sensitive_filter.filter(request.text)
    return SensitiveCheckResponse(
        is_sensitive=bool(matched),
        matched=matched,
        replaced=replaced,
    )


@app.post(
    "/api/v1/viewpoints/summarize",
    response_model=SummarizeResponse,
    tags=["观点归纳"],
)
async def summarize_viewpoints(request: SummarizeRequest) -> SummarizeResponse:
    try:
        raw = await llm_client.chat(
            system_prompt=SUMMARIZE_SYSTEM_PROMPT,
            user_prompt=build_summarize_user_prompt(request.question, request.answers),
            temperature=0.2,
        )
        return SummarizeResponse(
            viewpoints=parse_viewpoints(raw, len(request.answers)),
            degraded=False,
        )
    except (LLMError, ValueError) as exc:
        logger.warning("观点归纳使用降级结果：%s", exc)
        return SummarizeResponse(
            viewpoints=fallback_viewpoints(request.answers),
            degraded=True,
            degraded_reason="llm_unavailable_or_invalid_response",
        )


@app.post(
    "/api/v1/questions/merge",
    response_model=MergeQuestionsResponse,
    tags=["问题合并"],
)
async def merge_questions(request: MergeQuestionsRequest) -> MergeQuestionsResponse:
    try:
        raw = await llm_client.chat(
            system_prompt=MERGE_SYSTEM_PROMPT,
            user_prompt=build_merge_user_prompt(request.questions),
            temperature=0.1,
        )
        return MergeQuestionsResponse(
            groups=parse_question_groups(raw, request.questions),
            degraded=False,
        )
    except (LLMError, ValueError) as exc:
        logger.warning("问题合并使用降级结果：%s", exc)
        return MergeQuestionsResponse(
            groups=fallback_question_groups(request.questions),
            degraded=True,
            degraded_reason="llm_unavailable_or_invalid_response",
        )


@app.post(
    "/api/v1/wordcloud/extract",
    response_model=WordCloudResponse,
    tags=["词云"],
)
async def extract_wordcloud(request: WordCloudRequest) -> WordCloudResponse:
    return WordCloudResponse(
        words=wordcloud_extractor.extract(request.texts, request.top_n)
    )

