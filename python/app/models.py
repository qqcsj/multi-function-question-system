from __future__ import annotations

from typing import Annotated, Literal

from pydantic import BaseModel, ConfigDict, Field, StringConstraints, field_validator, model_validator

Mode = Literal["classroom", "lecture", "discussion"]
Text = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=5000)]


def check_batch(values: list[str], limit: int = 40000) -> list[str]:
    if any(not value.strip() or len(value) > 5000 for value in values):
        raise ValueError("每条内容必须为 1 至 5000 个字符，不能混入空白条目")
    if sum(map(len, values)) > limit:
        raise ValueError(f"批量文本总长度不能超过 {limit} 个字符")
    return [value.strip() for value in values]


class HealthResponse(BaseModel):
    vision_configured: bool = False
    status: str
    service: str
    version: str
    model: str | None
    llm_configured: bool
    timestamp: float


class SensitiveCheckRequest(BaseModel):
    text: Text = Field(description="待检测文本")
    # None means automatic routing based on local risk analysis.
    use_llm: bool | None = None


class SensitiveCheckResponse(BaseModel):
    is_sensitive: bool
    matched: list[str]
    replaced: str
    action: Literal["allow", "mask", "review", "block"] = "allow"
    categories: list[str] = Field(default_factory=list)
    reason: str | None = None
    degraded: bool = False
    risk_score: int = 0
    risk_level: Literal["safe", "suspicious", "high"] = "safe"
    need_llm: bool = False
    signals: list[str] = Field(default_factory=list)


class SummarizeRequest(BaseModel):
    question: str = Field(..., min_length=1, max_length=500)
    answers: list[str] = Field(..., min_length=1, max_length=100)
    mode: Mode = "classroom"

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
        return check_batch(values)


class Viewpoint(BaseModel):
    content: str = Field(..., min_length=1, max_length=20)
    count: int = Field(..., ge=1)
    answer_indexes: list[int] = Field(default_factory=list)
    representative_answer: str | None = None
    kind: Literal["viewpoint", "unrelated"] = "viewpoint"


class SummarizeResponse(BaseModel):
    viewpoints: list[Viewpoint]
    degraded: bool = False
    degraded_reason: str | None = None


class MergeQuestionsRequest(BaseModel):
    questions: list[str] = Field(..., min_length=2, max_length=100)
    mode: Mode = "lecture"

    @field_validator("questions")
    @classmethod
    def validate_questions(cls, values: list[str]) -> list[str]:
        return check_batch(values)


class MergedQuestion(BaseModel):
    merged: str = Field(..., min_length=1, max_length=100)
    original_count: int = Field(..., ge=1)
    originals: list[str] = Field(..., min_length=1)
    question_indexes: list[int] = Field(default_factory=list)
    category: Literal["concept", "practical", "discussion", "off_topic", "other"] = "other"
    priority: Literal["low", "normal", "high"] = "normal"
    suggested_action: str | None = Field(default=None, max_length=300)


class MergeQuestionsResponse(BaseModel):
    groups: list[MergedQuestion]
    degraded: bool = False
    degraded_reason: str | None = None


class WordCloudRequest(BaseModel):
    texts: list[str] = Field(..., min_length=1, max_length=500)
    top_n: int = Field(default=30, ge=1, le=100)
    interpret: bool = False
    mode: Mode = "discussion"

    @field_validator("texts")
    @classmethod
    def validate_texts(cls, values: list[str]) -> list[str]:
        return check_batch(values)


class WordCloudItem(BaseModel):
    word: str
    weight: float = Field(..., ge=0)
    count: int = Field(..., ge=1)


class WordCloudResponse(BaseModel):
    words: list[WordCloudItem]
    interpretation: str | None = None
    degraded: bool = False


class InputModel(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)


class Reference(InputModel):
    title: str = Field(min_length=1, max_length=200)
    text: str = Field(min_length=1, max_length=20000)
    page: int | None = Field(default=None, ge=1)


class QARequest(InputModel):
    question: str = Field(min_length=1, max_length=2000)
    topic: str = Field(default="", max_length=1000)
    mode: Mode = "classroom"
    style: Literal["concise", "explain", "guide"] = "explain"
    references: list[Reference] = Field(default_factory=list, max_length=8)
    use_knowledge: bool = True
    require_sources: bool = True
    document_ids: list[str] | None = Field(default=None, max_length=20)

    @model_validator(mode="after")
    def budget(self):
        if sum(len(r.text) for r in self.references) > 24000:
            raise ValueError("参考文本总长度不能超过 24000 个字符")
        return self


class Source(BaseModel):
    source_id: str
    document_id: str | None = None
    title: str
    page: int | None = None
    excerpt: str
    content_type: str | None = None
    visual_element_id: str | None = None


class QAResponse(BaseModel):
    answer: str
    sources: list[Source] = Field(default_factory=list)
    grounded: bool = False
    refused: bool = False


class DocumentRequest(InputModel):
    title: str = Field(min_length=1, max_length=200)
    text: str = Field(min_length=1, max_length=200000)


class KnowledgeSearchRequest(InputModel):
    query: str = Field(min_length=1, max_length=2000)
    top_k: int = Field(default=5, ge=1, le=8)
    document_ids: list[str] | None = Field(default=None, max_length=20)


class Interaction(InputModel):
    id: str = Field(min_length=1, max_length=100)
    text: Text
    kind: Literal["question", "answer", "comment"] = "comment"
    participant_id: str | None = Field(default=None, min_length=1, max_length=100)
    phase: str = Field(default="整体", min_length=1, max_length=50)


class ActivityRequest(InputModel):
    title: str = Field(min_length=1, max_length=200)
    topic: str = Field(default="", max_length=1000)
    mode: Mode = "discussion"
    interactions: list[Interaction] = Field(min_length=1, max_length=300)

    @model_validator(mode="after")
    def valid_records(self):
        if len({item.id for item in self.interactions}) != len(self.interactions):
            raise ValueError("互动记录 id 不能重复")
        check_batch([item.text for item in self.interactions])
        if len({item.phase for item in self.interactions}) > 12:
            raise ValueError("活动阶段不能超过 12 个")
        return self


class Insight(BaseModel):
    content: str = Field(min_length=1, max_length=600)
    evidence_ids: list[str] = Field(min_length=1, max_length=300)


class HotQuestion(Insight):
    question_count: int = Field(default=1, ge=1)


class ActivityAnalysis(BaseModel):
    summary: str = Field(min_length=1, max_length=3000)
    viewpoints: list[Insight] = Field(default_factory=list, max_length=15)
    hot_questions: list[HotQuestion] = Field(default_factory=list, max_length=15)
    disagreements: list[Insight] = Field(default_factory=list, max_length=15)
    open_questions: list[Insight] = Field(default_factory=list, max_length=15)
    possible_misconceptions: list[Insight] = Field(default_factory=list, max_length=15)
    suggestions: list[Insight] = Field(default_factory=list, max_length=15)


class PhaseAnalysis(BaseModel):
    phase: str
    summary: str = Field(min_length=1, max_length=600)
    evidence_ids: list[str] = Field(min_length=1, max_length=300)


class ActivityResponse(BaseModel):
    statistics: dict
    analysis: ActivityAnalysis
    phases: list[PhaseAnalysis] = Field(default_factory=list)
    coverage: str = "仅依据本次提供的互动记录；AI 分析需主持人核对。"


class ModerationAnalysis(BaseModel):
    action: Literal["allow", "block"]
    categories: list[Literal["abuse", "privacy", "advertising", "unsafe", "other"]] = Field(max_length=5)
    reason: str = Field(min_length=1, max_length=300)

