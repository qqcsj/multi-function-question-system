from __future__ import annotations

from pydantic import BaseModel, Field, field_validator


class HealthResponse(BaseModel):
    status: str
    service: str
    version: str
    model: str | None
    llm_configured: bool
    timestamp: float


class SensitiveCheckRequest(BaseModel):
    text: str = Field(..., min_length=1, max_length=5000, description="待检测文本")


class SensitiveCheckResponse(BaseModel):
    is_sensitive: bool
    matched: list[str]
    replaced: str


class SummarizeRequest(BaseModel):
    question: str = Field(..., min_length=1, max_length=500)
    answers: list[str] = Field(..., min_length=1, max_length=100)

    @field_validator("question")
    @classmethod
    def validate_question(cls, value: str) -> str:
        value = value.strip()
        if not value:
            raise ValueError("question 不能为空")
        return value

    @field_validator("answers")
    @classmethod
    def validate_answers(cls, values: list[str]) -> list[str]:
        cleaned = [value.strip() for value in values if value.strip()]
        if not cleaned:
            raise ValueError("answers 不能全部为空")
        return cleaned


class Viewpoint(BaseModel):
    content: str = Field(..., min_length=1, max_length=20)
    count: int = Field(..., ge=1)


class SummarizeResponse(BaseModel):
    viewpoints: list[Viewpoint]
    degraded: bool = False
    degraded_reason: str | None = None


class MergeQuestionsRequest(BaseModel):
    questions: list[str] = Field(..., min_length=2, max_length=100)

    @field_validator("questions")
    @classmethod
    def validate_questions(cls, values: list[str]) -> list[str]:
        cleaned = [value.strip() for value in values if value.strip()]
        if len(cleaned) < 2:
            raise ValueError("至少需要两个非空问题")
        return cleaned


class MergedQuestion(BaseModel):
    merged: str = Field(..., min_length=1, max_length=100)
    original_count: int = Field(..., ge=1)
    originals: list[str] = Field(..., min_length=1)


class MergeQuestionsResponse(BaseModel):
    groups: list[MergedQuestion]
    degraded: bool = False
    degraded_reason: str | None = None


class WordCloudRequest(BaseModel):
    texts: list[str] = Field(..., min_length=1, max_length=500)
    top_n: int = Field(default=30, ge=1, le=100)

    @field_validator("texts")
    @classmethod
    def validate_texts(cls, values: list[str]) -> list[str]:
        cleaned = [value.strip() for value in values if value.strip()]
        if not cleaned:
            raise ValueError("texts 不能全部为空")
        return cleaned


class WordCloudItem(BaseModel):
    word: str
    weight: float = Field(..., ge=0)
    count: int = Field(..., ge=1)


class WordCloudResponse(BaseModel):
    words: list[WordCloudItem]

