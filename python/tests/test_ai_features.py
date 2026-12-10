import json

import pytest

from app.llm_client import LLMError
from app.models import ActivityRequest
from app.services.llm_tasks import parse_activity
from test_knowledge import wait_job


def mock_reply(monkeypatch, configured_app, payload, capture=None):
    async def chat(*args, **kwargs):
        if capture is not None:
            capture.append((args, kwargs))
        return payload if isinstance(payload, str) else json.dumps(payload, ensure_ascii=False)
    monkeypatch.setattr(configured_app.state.llm_client, "chat", chat)


def test_no_evidence_refuses_without_llm_call(api, configured_app, monkeypatch):
    async def forbidden(*args, **kwargs):
        pytest.fail("无资料时不应调用模型")
    monkeypatch.setattr(configured_app.state.llm_client, "chat", forbidden)
    response = api.post("/api/v1/qa/answer", json={"question": "实验报告何时提交？"})
    assert response.status_code == 200
    assert response.json()["refused"] is True
    assert response.json()["sources"] == []


@pytest.mark.parametrize("mode", ["classroom", "lecture", "discussion"])
def test_qa_citations_and_modes(api, configured_app, monkeypatch, mode):
    capture = []
    mock_reply(monkeypatch, configured_app, {"answer": "报告应包含实验步骤。", "source_ids": ["S1"], "refused": False}, capture)
    response = api.post("/api/v1/qa/answer", json={"question": "报告内容？", "mode": mode,
                        "references": [{"title": "实验要求", "text": "报告应包含实验步骤。", "page": 3}]})
    assert response.status_code == 200
    assert response.json()["grounded"] is True
    assert response.json()["sources"][0]["page"] == 3
    assert json.loads(capture[0][0][1])["mode"] == mode


@pytest.mark.parametrize("ids", [["S99"], ["S1", "S1"], [], [True]])
def test_bad_citations_are_rejected(api, configured_app, monkeypatch, ids):
    mock_reply(monkeypatch, configured_app, {"answer": "这是答案。", "source_ids": ids, "refused": False})
    response = api.post("/api/v1/qa/answer", json={"question": "问题", "references": [{"title": "资料", "text": "参考文本"}]})
    assert response.status_code == 502
    assert response.json()["error"]["code"] == "llm_schema_validation_failed"


def test_qa_knowledge_and_invalidation(api, configured_app, monkeypatch):
    captured = []
    mock_reply(monkeypatch, configured_app, {"answer": "事务需要原子性。", "source_ids": ["S1"], "refused": False}, captured)
    doc_id = api.post("/api/v1/knowledge/documents", json={"title": "讲义", "text": "数据库事务需要原子性。"}).json()["id"]
    response = api.post("/api/v1/qa/answer", json={"question": "数据库事务需要什么？"})
    assert response.json()["sources"][0]["document_id"] == doc_id
    api.delete(f"/api/v1/knowledge/documents/{doc_id}")
    response = api.post("/api/v1/qa/answer", json={"question": "数据库事务需要什么？"})
    assert response.json()["refused"]
    assert len(captured) == 1


def test_reference_redaction_and_no_history(api, configured_app, monkeypatch):
    captured = []
    mock_reply(monkeypatch, configured_app, {"answer": "请咨询主讲人。", "source_ids": [], "refused": False}, captured)
    response = api.post("/api/v1/qa/answer", json={"question": "联系13812345678", "require_sources": False})
    assert response.status_code == 200
    assert "13812345678" not in captured[0][0][1]
    assert api.post("/api/v1/qa/answer", json={"question": "问题", "history": []}).status_code == 422


ACTIVITY = {"title": "人工智能讲座", "mode": "lecture", "interactions": [
    {"id": "r1", "text": "如何保护隐私？", "kind": "question", "participant_id": "u1", "phase": "提问"},
    {"id": "r2", "text": "应先进行数据脱敏。", "kind": "answer", "participant_id": "u1", "phase": "回应"},
    {"id": "r3", "text": "我支持限制个人数据采集。", "kind": "comment", "phase": "回应"}]}
ANALYSIS = {"analysis": {"summary": "活动围绕隐私保护展开。",
                         "viewpoints": [{"content": "支持脱敏与限制采集", "evidence_ids": ["r2", "r3"]}],
                         "suggestions": [{"content": "进一步解释隐私保护措施", "evidence_ids": ["r1"]}]},
            "phases": [{"phase": "提问", "summary": "提出隐私问题", "evidence_ids": ["r1"]},
                       {"phase": "回应", "summary": "讨论脱敏和限制采集", "evidence_ids": ["r2", "r3"]}]}


def test_activity_statistics_and_evidence(api, configured_app, monkeypatch):
    capture = []
    mock_reply(monkeypatch, configured_app, ANALYSIS, capture)
    response = api.post("/api/v1/activities/analyze", json=ACTIVITY)
    assert response.status_code == 200
    result = response.json()
    assert result["statistics"] == {"record_count": 3, "question_count": 1, "answer_count": 1,
                                    "comment_count": 1, "identified_participant_count": 1,
                                    "participant_count_complete": False, "phase_counts": {"提问": 1, "回应": 2}}
    assert "participant_id" not in capture[0][0][1]
    assert result["analysis"]["viewpoints"][0]["evidence_ids"] == ["r2", "r3"]


def test_activity_rejects_forged_or_cross_phase_evidence(api, configured_app, monkeypatch):
    bad = json.loads(json.dumps(ANALYSIS))
    bad["phases"][0]["evidence_ids"] = ["r2"]
    mock_reply(monkeypatch, configured_app, bad)
    assert api.post("/api/v1/activities/analyze", json=ACTIVITY).status_code == 502
    bad["phases"][0]["evidence_ids"] = ["r1"]
    bad["analysis"]["viewpoints"][0]["evidence_ids"] = ["r999"]
    assert api.post("/api/v1/activities/analyze", json=ACTIVITY).status_code == 502


def test_activity_job(api, configured_app, monkeypatch):
    mock_reply(monkeypatch, configured_app, ANALYSIS)
    response = api.post("/api/v1/activities/jobs", json=ACTIVITY)
    assert response.status_code == 202
    job = wait_job(api, response.json()["id"])
    assert job["status"] == "succeeded"
    assert job["result"]["statistics"]["record_count"] == 3


def test_stream_events_and_citation_finalization(api, configured_app, monkeypatch):
    async def stream(*args, **kwargs):
        yield "资料要求"
        yield "保护隐私。[S1]"
    monkeypatch.setattr(configured_app.state.llm_client, "stream", stream)
    response = api.post("/api/v1/qa/stream", json={"question": "资料要求？", "references": [{"title": "要求", "text": "保护隐私"}]})
    assert response.status_code == 200
    assert "event: delta" in response.text
    assert "event: done" in response.text
    assert '"grounded": true' in response.text


def test_stream_invalid_citation_discards_partial(api, configured_app, monkeypatch):
    async def stream(*args, **kwargs):
        yield "错误的引用[S99]"
    monkeypatch.setattr(configured_app.state.llm_client, "stream", stream)
    response = api.post("/api/v1/qa/stream", json={"question": "问题？", "references": [{"title": "资料", "text": "参考"}]})
    assert "event: error" in response.text
    assert '"discard_partial": true' in response.text
    assert "event: done" not in response.text


def test_semantic_moderation_cannot_undo_local_mask(api, configured_app, monkeypatch):
    from app.services.sensitive import SensitiveWordFilter
    configured_app.state.sensitive_filter = SensitiveWordFilter({"违规内容"})
    mock_reply(monkeypatch, configured_app, {"action": "allow", "categories": [], "reason": "允许讨论"})
    result = api.post("/api/v1/sensitive/check", json={"text": "违规内容", "use_llm": True}).json()
    assert result["action"] == "mask"
    assert result["replaced"] == "****"


def test_wordcloud_interpretation(api, configured_app, monkeypatch):
    mock_reply(monkeypatch, configured_app, {"interpretation": "主要围绕人工智能应用展开。"})
    result = api.post("/api/v1/wordcloud/extract", json={"texts": ["人工智能应用需要人工智能安全"], "interpret": True}).json()
    assert result["words"]
    assert result["interpretation"]


def test_llm_failures_not_disguised_as_generated_content(api, configured_app, monkeypatch):
    async def fail(*args, **kwargs):
        raise LLMError("llm_timeout")
    monkeypatch.setattr(configured_app.state.llm_client, "chat", fail)
    assert api.post("/api/v1/activities/analyze", json=ACTIVITY).status_code == 504
    assert api.post("/api/v1/qa/answer", json={"question": "测试", "require_sources": False}).status_code == 504
    response = api.post("/api/v1/viewpoints/summarize", json={"question": "问题", "answers": ["a", "a", "b"]})
    assert response.json()["degraded"] is True
    assert sum(item["count"] for item in response.json()["viewpoints"]) == 3


def test_hot_question_frequency_comes_from_records(api, configured_app, monkeypatch):
    output = json.loads(json.dumps(ANALYSIS))
    output["analysis"]["hot_questions"] = [{"content": "如何保护隐私？", "evidence_ids": ["r1"], "question_count": 999}]
    mock_reply(monkeypatch, configured_app, output)
    result = api.post("/api/v1/activities/analyze", json=ACTIVITY)
    assert result.status_code == 200
    assert result.json()["analysis"]["hot_questions"][0]["question_count"] == 1
    output["analysis"]["hot_questions"][0]["evidence_ids"] = ["r2"]
    assert api.post("/api/v1/activities/analyze", json=ACTIVITY).status_code == 502
