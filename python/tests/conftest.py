from dataclasses import replace

import pytest
from fastapi.testclient import TestClient

from app.config import settings
from app.main import create_app


@pytest.fixture
def configured_app(tmp_path):
    config = replace(settings, environment="test", service_api_key="test-service-key",
                     database_file=tmp_path / "service.sqlite3", rate_limit_per_minute=10000,
                     llm_api_key="fake-key", llm_base_url="https://invalid.example/v1", llm_model="fake-model")
    return create_app(config)


@pytest.fixture
def api(configured_app):
    with TestClient(configured_app, headers={"X-Service-Key": "test-service-key", "X-Scope-ID": "course-a"}) as client:
        yield client
