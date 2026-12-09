import asyncio
import io
import time
import zipfile

import pytest

from app.services.knowledge import KnowledgeError, KnowledgeStore, parse_file


def wait_job(api, job_id):
    deadline = time.monotonic() + 5
    while time.monotonic() < deadline:
        response = api.get(f"/api/v1/jobs/{job_id}")
        assert response.status_code == 200
        job = response.json()
        if job["status"] in {"succeeded", "failed"}:
            return job
        time.sleep(0.01)
    pytest.fail("后台任务未按时结束")


def test_scope_isolation_update_delete_and_audit(api):
    response = api.post("/api/v1/knowledge/documents", json={"title": "课程讲义", "text": "数据库事务具备原子性和一致性。"})
    assert response.status_code == 201
    doc = response.json()
    doc_id = doc["id"]
    search = api.post("/api/v1/knowledge/search", json={"query": "数据库事务"}).json()["sources"]
    assert search and search[0]["document_id"] == doc_id
    other = {"X-Scope-ID": "course-b"}
    assert api.get(f"/api/v1/knowledge/documents/{doc_id}", headers=other).status_code == 404
    assert api.delete(f"/api/v1/knowledge/documents/{doc_id}", headers=other).status_code == 404
    assert api.put(f"/api/v1/knowledge/documents/{doc_id}", headers=other,
                   json={"title": "x", "text": "覆盖"}).status_code == 404
    assert api.post("/api/v1/knowledge/search", headers=other, json={"query": "数据库事务"}).json()["sources"] == []
    assert api.put(f"/api/v1/knowledge/documents/{doc_id}", json={"title": "新版讲义", "text": "光合作用依赖叶绿素。"}).status_code == 200
    assert api.post("/api/v1/knowledge/search", json={"query": "数据库事务"}).json()["sources"] == []
    assert api.delete(f"/api/v1/knowledge/documents/{doc_id}").status_code == 200
    assert api.post("/api/v1/knowledge/search", json={"query": "叶绿素"}).json()["sources"] == []
    assert {event["action"] for event in api.get("/api/v1/knowledge/audit").json()["events"]} >= {"import", "update", "delete", "search"}


def test_import_txt_background_status_and_job_isolation(api):
    response = api.post("/api/v1/knowledge/files?filename=lecture.txt", content="讲座讨论人工智能的应用。".encode(),
                        headers={"Content-Type": "application/octet-stream"})
    assert response.status_code == 202
    job_id = response.json()["id"]
    job = wait_job(api, job_id)
    assert job["status"] == "succeeded"
    assert job["result"]["pages"] == 1
    assert api.get(f"/api/v1/jobs/{job_id}", headers={"X-Scope-ID": "other"}).status_code == 404
    assert api.post("/api/v1/knowledge/files?filename=evil.exe", content=b"x").status_code == 422


def test_invalid_document_job_reports_failure(api):
    response = api.post("/api/v1/knowledge/files?filename=bad.pdf", content=b"not a pdf")
    job = wait_job(api, response.json()["id"])
    assert job["status"] == "failed"
    assert job["result"] is None
    assert job["error"] == "document_parse_or_quota_error"


def test_text_redacted_in_storage(api, configured_app):
    doc = api.post("/api/v1/knowledge/documents", json={"title": "联系方式", "text": "手机号13812345678 邮箱abc@example.com"}).json()
    data = api.post("/api/v1/knowledge/search", json={"query": "手机号"}).json()
    assert "13812345678" not in str(data)
    assert "abc@example.com" not in str(data)
    assert doc["id"]


def test_parse_pptx_preserves_pages_and_tables():
    from pptx import Presentation
    from pptx.util import Inches
    presentation = Presentation()
    slide = presentation.slides.add_slide(presentation.slide_layouts[6])
    box = slide.shapes.add_textbox(Inches(1), Inches(1), Inches(4), Inches(1))
    box.text = "人工智能讲座"
    table = slide.shapes.add_table(1, 2, Inches(1), Inches(3), Inches(5), Inches(1)).table
    table.cell(0, 0).text = "主题"
    table.cell(0, 1).text = "知识检索"
    presentation.slides.add_slide(presentation.slide_layouts[6])
    buffer = io.BytesIO()
    presentation.save(buffer)
    pages, warnings = parse_file("slides.pptx", buffer.getvalue())
    assert pages[0][0] == 1 and "人工智能讲座" in pages[0][1] and "知识检索" in pages[0][1]
    assert pages[1] == (2, "")
    assert any("第 2 页" in warning for warning in warnings)


def minimal_pdf():
    objects = [b"<< /Type /Catalog /Pages 2 0 R >>",
               b"<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
               b"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 300] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>",
               b"<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>"]
    stream = b"BT /F1 12 Tf 20 200 Td (Knowledge lecture) Tj ET"
    objects.append(b"<< /Length " + str(len(stream)).encode() + b" >>\nstream\n" + stream + b"\nendstream")
    content, offsets = b"%PDF-1.4\n", [0]
    for index, obj in enumerate(objects, 1):
        offsets.append(len(content))
        content += f"{index} 0 obj\n".encode() + obj + b"\nendobj\n"
    xref = len(content)
    content += b"xref\n0 6\n0000000000 65535 f \n"
    content += b"".join(f"{offset:010} 00000 n \n".encode() for offset in offsets[1:])
    return content + f"trailer << /Size 6 /Root 1 0 R >>\nstartxref\n{xref}\n%%EOF\n".encode()


def test_parse_pdf():
    pages, warnings = parse_file("lecture.pdf", minimal_pdf())
    assert "Knowledge lecture" in pages[0][1]
    assert warnings


def test_reject_scanned_pdf_and_zip_bomb(monkeypatch):
    from pypdf import PdfWriter
    writer = PdfWriter()
    writer.add_blank_page(width=200, height=200)
    buffer = io.BytesIO()
    writer.write(buffer)
    with pytest.raises(KnowledgeError, match="未提取"):
        parse_file("scanned.pdf", buffer.getvalue())
    with pytest.raises(KnowledgeError):
        parse_file("file.txt", b"\xff\xfe")
    archive = io.BytesIO()
    with zipfile.ZipFile(archive, "w") as packed:
        packed.writestr("large.xml", b"small")
    original = zipfile.ZipFile.infolist
    def excessive(self):
        entries = original(self)
        entries[0].file_size = 50 * 1024 * 1024
        return entries
    monkeypatch.setattr(zipfile.ZipFile, "infolist", excessive)
    with pytest.raises(KnowledgeError, match="解压规模"):
        parse_file("big.pptx", archive.getvalue())
