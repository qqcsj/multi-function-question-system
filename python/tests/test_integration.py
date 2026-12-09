"""覆盖完整路由、持久资料、真实客户端逻辑与上游协议（不发起外网调用）。"""
import json

import httpx


def test_full_knowledge_qa_cache_and_stream_pipeline(api, configured_app):
    calls = []

    def upstream(request):
        payload = json.loads(request.content)
        calls.append(payload)
        assert request.headers["authorization"] == "Bearer fake-key"
        sources = json.loads(payload["messages"][1]["content"])["sources"]
        assert sources[0]["page"] == 1
        if payload.get("stream"):
            text = 'data: {"choices":[{"delta":{"content":"应保护隐私。[S1]"}}]}\n\ndata: [DONE]\n\n'
            return httpx.Response(200, content=text.encode())
        return httpx.Response(200, json={"choices": [{"message": {"content": json.dumps({
            "answer": "应保护隐私。", "source_ids": ["S1"], "refused": False}, ensure_ascii=False)}, "finish_reason": "stop"}]})

    async def install():
        await configured_app.state.llm_client._client.aclose()
        configured_app.state.llm_client._client = httpx.AsyncClient(transport=httpx.MockTransport(upstream))

    api.portal.call(install)
    document = api.post("/api/v1/knowledge/documents", json={"title": "讲座说明", "text": "人工智能应用应保护隐私。"}).json()
    body = {"question": "人工智能应用如何保护隐私？", "mode": "lecture"}
    for _ in range(2):
        response = api.post("/api/v1/qa/answer", json=body)
        assert response.status_code == 200
        assert response.json()["sources"][0]["document_id"] == document["id"]
    assert len(calls) == 1
    stream = api.post("/api/v1/qa/stream", json=body)
    assert "event: done" in stream.text and "event: error" not in stream.text
    assert len(calls) == 2
    api.delete(f"/api/v1/knowledge/documents/{document['id']}")
    result = api.post("/api/v1/qa/answer", json=body).json()
    assert result["refused"] is True
    assert len(calls) == 2
