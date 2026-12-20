from __future__ import annotations

import os
import math
from dataclasses import dataclass
from pathlib import Path

from dotenv import load_dotenv


PROJECT_DIR = Path(__file__).resolve().parent.parent
load_dotenv(PROJECT_DIR / ".env")


def _resolve_project_path(value: str) -> Path:
    path = Path(value)
    if path.is_absolute():
        return path
    return PROJECT_DIR / path


def _parse_origins(value: str) -> list[str]:
    origins = [item.strip() for item in value.split(",") if item.strip()]
    return origins or ["*"]


@dataclass(frozen=True, slots=True)
class Settings:
    llm_api_key: str
    llm_base_url: str
    llm_model: str
    llm_timeout_seconds: float
    llm_max_retries: int
    cors_origins: list[str]
    sensitive_word_file: Path
    stopword_file: Path
    user_dict_file: Path
    environment: str = "development"
    service_api_key: str = ""
    database_file: Path = PROJECT_DIR / "data" / "ai_service.sqlite3"
    max_request_bytes: int = 8 * 1024 * 1024
    rate_limit_per_minute: int = 120
    llm_max_concurrency: int = 4
    llm_queue_timeout_seconds: float = 3.0
    llm_total_timeout_seconds: float = 32.0
    llm_max_tokens: int = 4096
    llm_max_input_chars: int = 60000
    llm_json_mode: bool = False
    llm_disable_thinking: bool = False
    llm_cache_ttl_seconds: float = 120.0
    llm_cache_size: int = 128
    llm_failure_threshold: int = 5
    llm_circuit_seconds: float = 20.0
    job_max_pending: int = 32
    job_workers: int = 2
    job_retention_seconds: int = 86400
    vision_api_key: str = ""
    vision_base_url: str = ""
    vision_model: str = ""
    vision_max_pages: int = 40

    @property
    def llm_configured(self) -> bool:
        return bool(self.llm_api_key and self.llm_base_url and self.llm_model)

    @property
    def vision_configured(self) -> bool:
        return bool(self.vision_api_key and self.vision_base_url and self.vision_model)


def load_settings() -> Settings:
    def positive(name: str, default: str, cast: type = int):
        value = cast(os.getenv(name, default))
        if value <= 0 or not math.isfinite(value):
            raise ValueError(f"{name} 必须大于零")
        return value

    result = Settings(
        llm_api_key=os.getenv("LLM_API_KEY", "").strip(),
        llm_base_url=os.getenv("LLM_BASE_URL", "").strip().rstrip("/"),
        llm_model=os.getenv("LLM_MODEL", "").strip(),
        llm_timeout_seconds=positive("LLM_TIMEOUT_SECONDS", "15", float),
        llm_max_retries=max(0, int(os.getenv("LLM_MAX_RETRIES", "1"))),
        cors_origins=_parse_origins(os.getenv("CORS_ORIGINS", "*")),
        sensitive_word_file=_resolve_project_path(
            os.getenv("SENSITIVE_WORD_FILE", "data/sensitive_rules.json")
        ),
        stopword_file=_resolve_project_path(
            os.getenv("STOPWORD_FILE", "data/stopwords.txt")
        ),
        user_dict_file=_resolve_project_path(
            os.getenv("USER_DICT_FILE", "data/user_dict.txt")
        ),
        environment=os.getenv("APP_ENV", "development").strip(),
        service_api_key=os.getenv("SERVICE_API_KEY", "").strip(),
        database_file=_resolve_project_path(os.getenv("AI_DATABASE_FILE", "data/ai_service.sqlite3")),
        max_request_bytes=positive("MAX_REQUEST_BYTES", "8388608"),
        rate_limit_per_minute=positive("RATE_LIMIT_PER_MINUTE", "120"),
        llm_max_concurrency=positive("LLM_MAX_CONCURRENCY", "4"),
        llm_queue_timeout_seconds=positive("LLM_QUEUE_TIMEOUT_SECONDS", "3", float),
        llm_total_timeout_seconds=positive("LLM_TOTAL_TIMEOUT_SECONDS", "32", float),
        llm_max_tokens=positive("LLM_MAX_TOKENS", "4096"),
        llm_max_input_chars=positive("LLM_MAX_INPUT_CHARS", "60000"),
        llm_json_mode=os.getenv("LLM_JSON_MODE", "false").lower() == "true",
        llm_disable_thinking=os.getenv("LLM_DISABLE_THINKING", "false").lower() == "true",
        llm_cache_ttl_seconds=positive("LLM_CACHE_TTL_SECONDS", "120", float),
        llm_cache_size=positive("LLM_CACHE_SIZE", "128"),
        llm_failure_threshold=positive("LLM_FAILURE_THRESHOLD", "5"),
        llm_circuit_seconds=positive("LLM_CIRCUIT_SECONDS", "20", float),
        job_max_pending=positive("JOB_MAX_PENDING", "32"),
        job_workers=positive("JOB_WORKERS", "2"),
        job_retention_seconds=positive("JOB_RETENTION_SECONDS", "86400"),
        vision_api_key=os.getenv("VISION_API_KEY", "").strip(),
        vision_base_url=os.getenv("VISION_BASE_URL", "").strip().rstrip("/"),
        vision_model=os.getenv("VISION_MODEL", "").strip(),
        vision_max_pages=positive("VISION_MAX_PAGES", "40"),
    )
    if result.environment not in {"development", "test", "production"}:
        raise ValueError("APP_ENV 必须为 development/test/production")
    if result.environment == "production" and len(result.service_api_key) < 32:
        raise ValueError("生产环境 SERVICE_API_KEY 至少需要 32 个字符")
    if result.llm_base_url and not result.llm_base_url.startswith(("https://", "http://")):
        raise ValueError("LLM_BASE_URL 必须为 HTTP(S) 地址")
    if result.vision_base_url and not result.vision_base_url.startswith(("https://", "http://")):
        raise ValueError("VISION_BASE_URL 必须为 HTTP(S) 地址")
    if result.llm_max_retries > 3:
        raise ValueError("LLM_MAX_RETRIES 不能大于 3")
    return result


settings = load_settings()

