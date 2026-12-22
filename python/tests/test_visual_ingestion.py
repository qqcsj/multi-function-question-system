from dataclasses import replace
import io
import json
import time

import httpx
import pymupdf
from fastapi.testclient import TestClient
from PIL import Image
from pptx import Presentation
from pptx.util import Inches

from app.config import settings
from app.main import create_app


def wait_job(api, job_id):
    deadline = time.monotonic() + 6
    while time.monotonic() < deadline:
        job = api.get(f"/api/v1/jobs/{job_id}").json()
        if job["status"] in {"succeeded", "failed"}:
            return job
        time.sleep(0.01)
    raise AssertionError("导入任务未结束")


def upload(api, filename, content, **params):
    return api.post("/api/v1/knowledge/files", params={"filename": filename, **params}, content=content)


def image_bytes():
    out = io.BytesIO()
    Image.new("RGB", (400, 200), "white").save(out, "PNG")
    return out.getvalue()


def scanned_pdf():
    document = pymupdf.open()
    page = document.new_page()
    page.insert_image(pymupdf.Rect(10, 10, 400, 210), stream=image_bytes())
    data = document.tobytes()
    document.close()
    return data


def text_pdf():
    document = pymupdf.open()
    document.new_page().insert_text((40, 60), "Database transactions are atomic")
    data = document.tobytes()
    document.close()
    return data


def visual_reply():
    return json.dumps({"ocr_text": "", "page_summary": "", "elements": [{
        "kind": "chart", "title": "准确率比较", "content": "算法甲准确率高于算法乙",
        "details": {"x_axis": "样本量"}, "uncertain_fields": ["具体百分比不清晰"],
    }]}, ensure_ascii=False)


def test_image_vision_import_search_and_qa(tmp_path):
    config = replace(settings, environment="test", service_api_key="test-service-key",
                     database_file=tmp_path / "vision.sqlite3", rate_limit_per_minute=10000,
                     llm_api_key="text-key", llm_base_url="https://text.invalid/v1", llm_model="text",
                     vision_api_key="vision-key", vision_base_url="https://vision.invalid/v1", vision_model="vision")
    app = create_app(config)
    calls = []

    def upstream(request):
        payload = json.loads(request.content)
        calls.append((str(request.url), request.headers["authorization"], payload))
        if "vision.invalid" in str(request.url):
            assert payload["messages"][1]["content"][1]["image_url"]["url"].startswith("data:image/jpeg;base64,")
            reply = visual_reply()
        else:
            reply = json.dumps({"answer": "算法甲较高。", "source_ids": ["S1"], "refused": False}, ensure_ascii=False)
        return httpx.Response(200, json={"choices": [{"message": {"content": reply}, "finish_reason": "stop"}]})

    with TestClient(app, headers={"X-Service-Key": "test-service-key", "X-Scope-ID": "course-a"}) as api:
        async def install():
            await app.state.llm_client._client.aclose()
            app.state.llm_client._client = httpx.AsyncClient(transport=httpx.MockTransport(upstream))
        api.portal.call(install)
        created = wait_job(api, upload(api, "chart.png", image_bytes()).json()["id"])
        assert created["status"] == "succeeded"
        rows = api.post("/api/v1/knowledge/search", json={"query": "准确率比较"}).json()["sources"]
        assert rows[0]["content_type"] == "chart" and rows[0]["visual_element_id"]
        assert rows[0]["page"] == 1 and "不清晰" in rows[0]["excerpt"]
        assert api.post("/api/v1/knowledge/search", json={"query": "样本量"}).json()["sources"][0]["content_type"] == "chart"
        answer = api.post("/api/v1/qa/answer", json={"question": "准确率比较"}).json()
        assert answer["sources"][0]["visual_element_id"] == rows[0]["visual_element_id"]
        assert any("vision.invalid" in url and auth == "Bearer vision-key" for url, auth, _ in calls)
        assert any("text.invalid" in url and auth == "Bearer text-key" for url, auth, _ in calls)
        doc_id = created["result"]["id"]
        details = api.get(f"/api/v1/knowledge/documents/{doc_id}/visual-elements").json()["elements"]
        assert details[0]["details"]["data"]["x_axis"] == "样本量"
        assert api.get(f"/api/v1/knowledge/documents/{doc_id}/visual-elements",
                       headers={"X-Scope-ID": "course-b"}).status_code == 404
        api.delete(f"/api/v1/knowledge/documents/{doc_id}")
        assert api.post("/api/v1/knowledge/search", json={"query": "准确率比较"}).json()["sources"] == []


def test_scanned_pdf_failure_keeps_previous_version(api, configured_app, monkeypatch):
    config = configured_app.state.llm_client.settings
    configured_app.state.llm_client.settings = replace(config, vision_api_key="v", vision_base_url="https://v.invalid/v1", vision_model="v")

    async def broken(*args, **kwargs):
        return '{"ocr_text":"", "page_summary":"", "elements":[{"kind":"chart", "title":5}]}'
    monkeypatch.setattr(configured_app.state.llm_client, "vision", broken)
    original = api.post("/api/v1/knowledge/documents", json={"title": "旧版", "text": "保留原有知识"}).json()
    job = wait_job(api, upload(api, "scan.pdf", scanned_pdf(), document_id=original["id"]).json()["id"])
    assert job["status"] == "failed" and job["error"] == "llm_schema_validation_failed"
    assert api.post("/api/v1/knowledge/search", json={"query": "原有知识"}).json()["sources"]
    assert api.get(f"/api/v1/knowledge/documents/{original['id']}").json()["title"] == "旧版"


def test_scanned_pdf_and_pptx_rendering(api, configured_app, monkeypatch):
    client = configured_app.state.llm_client
    client.settings = replace(client.settings, vision_api_key="v", vision_base_url="https://v.invalid/v1", vision_model="v")
    calls = []

    async def vision(prompt, image, **kwargs):
        calls.append((prompt, image))
        return visual_reply()
    monkeypatch.setattr(client, "vision", vision)
    scanned = wait_job(api, upload(api, "scan.pdf", scanned_pdf()).json()["id"])
    assert scanned["status"] == "succeeded" and len(calls) == 1

    presentation = Presentation()
    slide = presentation.slides.add_slide(presentation.slide_layouts[6])
    slide.shapes.add_picture(io.BytesIO(image_bytes()), Inches(1), Inches(1))
    buffer = io.BytesIO()
    presentation.save(buffer)
    monkeypatch.setattr("app.services.visual_ingestion._render_pptx", lambda _: scanned_pdf())
    pptx = wait_job(api, upload(api, "slides.pptx", buffer.getvalue()).json()["id"])
    assert pptx["status"] == "succeeded" and len(calls) == 2
    assert api.post("/api/v1/knowledge/search", json={"query": "准确率比较"}).json()["sources"]


def test_unconfigured_vision_and_invalid_image(api):
    api.app.state.llm_client.settings = replace(api.app.state.llm_client.settings,
                                                 vision_api_key="", vision_base_url="", vision_model="")
    job = wait_job(api, upload(api, "scan.pdf", scanned_pdf()).json()["id"])
    assert job["status"] == "failed" and job["error"] == "vision_not_configured"
    job = wait_job(api, upload(api, "bad.png", b"not an image").json()["id"])
    assert job["status"] == "failed"
    assert upload(api, "voice.mp3", b"audio").status_code == 422


def test_text_pdf_auto_does_not_require_vision(api):
    api.app.state.llm_client.settings = replace(api.app.state.llm_client.settings,
                                                 vision_api_key="", vision_base_url="", vision_model="")
    job = wait_job(api, upload(api, "lecture.pdf", text_pdf()).json()["id"])
    assert job["status"] == "succeeded"
    results = api.post("/api/v1/knowledge/search", json={"query": "Database transactions"}).json()["sources"]
    assert results and results[0]["content_type"] == "paragraph"
