from __future__ import annotations

from fastapi.testclient import TestClient

from app import main
from app.services.sensitive import SensitiveWordFilter


client = TestClient(main.app)


def test_health() -> None:
    response = client.get("/api/v1/health")
    assert response.status_code == 200
    data = response.json()
    assert data["status"] == "ok"
    assert data["version"] == "2.0.0"
    assert isinstance(data["llm_configured"], bool)


def test_dfa_uses_longest_match() -> None:
    word_filter = SensitiveWordFilter({"违规", "违规内容"})
    matched, replaced = word_filter.filter("这是一段违规内容")
    assert matched == ["违规内容"]
    assert replaced == "这是一段****"


def test_sensitive_endpoint(monkeypatch) -> None:
    monkeypatch.setattr(
        main,
        "sensitive_filter",
        SensitiveWordFilter({"敏感词", "禁止内容"}),
    )
    response = client.post(
        "/api/v1/sensitive/check",
        json={"text": "这句话含有敏感词"},
    )
    assert response.status_code == 200
    assert response.json() == {
        "is_sensitive": True,
        "matched": ["敏感词"],
        "replaced": "这句话含有***",
        "action": "mask",
        "categories": ["legacy"],
        "reason": None,
        "degraded": False,
        "risk_score": 10,
        "risk_level": "safe",
        "need_llm": False,
        "signals": [],
    }


def test_summarize_computes_counts_from_indexes(monkeypatch) -> None:
    async def fake_chat(self, *args, **kwargs) -> str:
        return """
        {
          "viewpoints": [
            {"content": "LSTM使用门控机制", "answer_indexes": [1, 2]},
            {"content": "Transformer支持并行", "answer_indexes": [3]}
          ]
        }
        """

    monkeypatch.setattr(type(main.llm_client), "chat", fake_chat)
    response = client.post(
        "/api/v1/viewpoints/summarize",
        json={
            "question": "它们有什么区别？",
            "answers": [
                "LSTM有门控结构",
                "门控能缓解梯度消失",
                "Transformer可以并行计算",
            ],
        },
    )
    assert response.status_code == 200
    assert response.json() == {
        "viewpoints": [
            {"content": "LSTM使用门控机制", "count": 2, "answer_indexes": [1, 2],
             "representative_answer": "LSTM有门控结构", "kind": "viewpoint"},
            {"content": "Transformer支持并行", "count": 1, "answer_indexes": [3],
             "representative_answer": "Transformer可以并行计算", "kind": "viewpoint"},
        ],
        "degraded": False,
        "degraded_reason": None,
    }


def test_invalid_llm_indexes_trigger_fallback(monkeypatch) -> None:
    async def fake_chat(self, *args, **kwargs) -> str:
        return '{"viewpoints":[{"content":"错误结果","answer_indexes":[99]}]}'

    monkeypatch.setattr(type(main.llm_client), "chat", fake_chat)
    response = client.post(
        "/api/v1/viewpoints/summarize",
        json={"question": "测试", "answers": ["回答一", "回答二"]},
    )
    assert response.status_code == 200
    assert response.json()["degraded"] is True
    assert sum(item["count"] for item in response.json()["viewpoints"]) == 2


def test_merge_questions(monkeypatch) -> None:
    async def fake_chat(self, *args, **kwargs) -> str:
        return """
        {
          "groups": [
            {"merged": "LSTM如何缓解梯度消失？", "question_indexes": [1, 2]},
            {"merged": "Transformer有什么优势？", "question_indexes": [3]}
          ]
        }
        """

    monkeypatch.setattr(type(main.llm_client), "chat", fake_chat)
    questions = [
        "LSTM为什么能缓解梯度消失？",
        "LSTM如何解决长序列梯度问题？",
        "Transformer的优势是什么？",
    ]
    response = client.post(
        "/api/v1/questions/merge",
        json={"questions": questions},
    )
    assert response.status_code == 200
    data = response.json()
    assert data["degraded"] is False
    assert data["groups"][0]["original_count"] == 2
    assert data["groups"][0]["originals"] == questions[:2]


def test_wordcloud() -> None:
    response = client.post(
        "/api/v1/wordcloud/extract",
        json={
            "texts": [
                "人工智能可以辅助课堂教学",
                "人工智能可以归纳学生观点",
                "课堂教学需要学生积极参与",
            ],
            "top_n": 10,
        },
    )
    assert response.status_code == 200
    words = response.json()["words"]
    assert 0 < len(words) <= 10
    assert all(item["weight"] >= 0 and item["count"] >= 1 for item in words)


def test_empty_answers_are_rejected() -> None:
    response = client.post(
        "/api/v1/viewpoints/summarize",
        json={"question": "测试", "answers": []},
    )
    assert response.status_code == 422

