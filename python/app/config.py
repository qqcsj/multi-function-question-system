from __future__ import annotations

import os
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

    @property
    def llm_configured(self) -> bool:
        return bool(self.llm_api_key and self.llm_base_url and self.llm_model)


def load_settings() -> Settings:
    return Settings(
        llm_api_key=os.getenv("LLM_API_KEY", "").strip(),
        llm_base_url=os.getenv("LLM_BASE_URL", "").strip().rstrip("/"),
        llm_model=os.getenv("LLM_MODEL", "").strip(),
        llm_timeout_seconds=float(os.getenv("LLM_TIMEOUT_SECONDS", "30")),
        llm_max_retries=max(0, int(os.getenv("LLM_MAX_RETRIES", "1"))),
        cors_origins=_parse_origins(os.getenv("CORS_ORIGINS", "*")),
        sensitive_word_file=_resolve_project_path(
            os.getenv("SENSITIVE_WORD_FILE", "data/sensitive_words.txt")
        ),
        stopword_file=_resolve_project_path(
            os.getenv("STOPWORD_FILE", "data/stopwords.txt")
        ),
        user_dict_file=_resolve_project_path(
            os.getenv("USER_DICT_FILE", "data/user_dict.txt")
        ),
    )


settings = load_settings()

