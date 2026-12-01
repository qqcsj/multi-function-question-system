import asyncio
from dataclasses import replace

import httpx
import pytest
from fastapi.testclient import TestClient

from app.config import load_settings, settings
from app.main import create_app
from app.services.security import redact_text
from app.services.sensitive import SensitiveWordFilter


def test_authentication_and_public_health(configured_app):
    with TestClient(configured_app) as client:
        assert client.get("/api/v1/health").status_code == 200
        assert client.get("/api/v1/metrics").status_code == 401
        assert client.get("/api/v1/metrics", headers={"X-Service-Key": "wrong"}).status_code == 401
        assert client.get("/docs").status_code == 200


def test_scope_required_and_not_echoing_input(api):
    assert api.post("/api/v1/qa/answer", json={"question": "测试"}, headers={"X-Scope-ID": ""}).status_code == 400
    assert api.get("/api/v1/knowledge/documents", headers={"X-Scope-ID": "../another"}).status_code == 400
    private = "13812345678" * 1000
    response = api.post("/api/v1/qa/answer", json={"question": private})
    assert response.status_code == 422
    assert private not in response.text
    assert response.headers["x-request-id"]


def test_size_limit_and_rate_limit(tmp_path):
    app = create_app(replace(settings, database_file=tmp_path / "limits.sqlite3", service_api_key="",
                             max_request_bytes=32, rate_limit_per_minute=2))
    with TestClient(app) as client:
        assert client.post("/api/v1/sensitive/check", content=b"x" * 33).status_code == 413
        assert client.get("/api/v1/metrics").status_code == 200
        response = client.get("/api/v1/metrics")
        assert response.status_code == 429
        assert response.headers["retry-after"] == "60"


def test_chunked_request_limit_without_content_length(tmp_path):
    app = create_app(replace(settings, database_file=tmp_path / "chunked.sqlite3", service_api_key="", max_request_bytes=32))

    async def run():
        async def pieces():
            for _ in range(4):
                yield b"x" * 10
        async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://test") as client:
            return await client.post("/api/v1/sensitive/check", content=pieces())
    assert asyncio.run(run()).status_code == 413


def test_production_requires_key(monkeypatch):
    monkeypatch.setenv("APP_ENV", "production")
    monkeypatch.setenv("SERVICE_API_KEY", "short")
    with pytest.raises(ValueError, match="32"):
        load_settings()


@pytest.mark.parametrize("text,expected", [("敏 感-词", "*****"), ("敏\u200b感词", "****"), ("ＳＥＣＲＥＴ", "******"), ("Straße", "******")])
def test_obfuscation_and_unicode(text, expected):
    matched, replaced = SensitiveWordFilter({"敏感词", "secret", "strasse"}).filter(text)
    assert matched == [text]
    assert replaced == expected


def test_redaction():
    result = redact_text("联系13812345678 邮箱abc@example.com 身份110101199001011234号")
    assert "13812345678" not in result
    assert "abc@example.com" not in result
    assert "110101199001011234" not in result


def test_blanks_do_not_silently_shift_indexes(api):
    assert api.post("/api/v1/viewpoints/summarize", json={"question": "测试", "answers": ["回答", " "]}).status_code == 422
    assert api.post("/api/v1/questions/merge", json={"questions": ["a", "b", " "]}).status_code == 422
    assert api.post("/api/v1/wordcloud/extract", json={"texts": ["x" * 5001]}).status_code == 422


def test_removed_features_not_registered(api):
    paths = api.get("/openapi.json").json()["paths"]
    assert not any(word in path for path in paths for word in ("grading", "generate-question", "session", "revision-plan"))
