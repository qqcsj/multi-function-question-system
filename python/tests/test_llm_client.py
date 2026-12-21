import asyncio
import json
from dataclasses import replace

import httpx
import pytest

from app.config import settings
from app.llm_client import LLMClient, LLMError


def config(**changes):
    return replace(settings, llm_api_key="fake", llm_base_url="https://upstream.invalid/v1",
                   llm_model="test", llm_timeout_seconds=0.1, llm_total_timeout_seconds=2,
                   **changes)


async def mocked_client(handler, **changes):
    client = LLMClient(config(**changes))
    await client.open()
    await client._client.aclose()
    client._client = httpx.AsyncClient(transport=httpx.MockTransport(handler))
    return client


def success(content='{"answer":"ok"}', **extra):
    return httpx.Response(200, json={"choices": [{"message": {"content": content}, "finish_reason": "stop"}],
                                     "usage": {"prompt_tokens": 10, "completion_tokens": 3}, **extra})


def test_pool_reuse_cache_scope_and_expiry():
    async def run():
        calls = []
        def handler(request):
            calls.append(request)
            return success()
        client = await mocked_client(handler)
        try:
            pooled = client._client
            for scope in ("a", "a", "b"):
                assert await client.chat("system", "user", scope_id=scope, cache=True, validator=json.loads)
            assert len(calls) == 2
            assert client._client is pooled
            assert client.metrics["cache_hits"] == 1
            assert client.metrics["prompt_tokens"] == 20
            for key, (_, value) in list(client._cache.items()):
                client._cache[key] = (0, value)
            await client.chat("system", "user", scope_id="a", cache=True, validator=json.loads)
            assert len(calls) == 3
        finally:
            await client.close()
    asyncio.run(run())


@pytest.mark.parametrize("status,code", [(401, "llm_auth_failed"), (402, "llm_insufficient_balance"), (400, "llm_request_rejected"),
                                       (302, "llm_request_rejected")])
def test_no_retry_for_auth_parameters_or_redirects(status, code):
    async def run():
        calls = []
        def handler(request):
            calls.append(request)
            return httpx.Response(status, json={"secret": "must not leak"})
        client = await mocked_client(handler, llm_max_retries=2)
        try:
            with pytest.raises(LLMError) as exc:
                await client.chat("s", "u")
            assert exc.value.code == code
            assert "secret" not in str(exc.value)
            assert len(calls) == 1
        finally:
            await client.close()
    asyncio.run(run())


@pytest.mark.parametrize("status", [429, 500])
def test_transient_errors_retry_then_recover(status):
    async def run():
        calls = []
        def handler(request):
            calls.append(request)
            return httpx.Response(status, headers={"retry-after": "0"}) if len(calls) == 1 else success()
        client = await mocked_client(handler, llm_max_retries=1)
        try:
            assert await client.chat("s", "u")
            assert len(calls) == 2
        finally:
            await client.close()
    asyncio.run(run())


def test_invalid_schema_never_cached():
    async def run():
        calls = []
        def handler(request):
            calls.append(request)
            return success("not JSON")
        client = await mocked_client(handler)
        try:
            for _ in range(2):
                with pytest.raises(LLMError, match="llm_schema_validation_failed"):
                    await client.chat("s", "u", cache=True, validator=json.loads)
            assert len(calls) == 2 and not client._cache
        finally:
            await client.close()
    asyncio.run(run())


def test_total_deadline_covers_retries_and_backoff():
    async def run():
        client = await mocked_client(lambda request: httpx.Response(500), llm_max_retries=3)
        client.settings = replace(client.settings, llm_total_timeout_seconds=0.02)
        try:
            with pytest.raises(LLMError, match="llm_timeout"):
                await client.chat("s", "u")
            assert client._semaphore._value == client.settings.llm_max_concurrency
        finally:
            await client.close()
    asyncio.run(run())


def test_queue_bound_and_cancellation_release_slot():
    async def run():
        started, release = asyncio.Event(), asyncio.Event()
        async def handler(request):
            started.set()
            await release.wait()
            return success()
        client = await mocked_client(handler, llm_max_concurrency=1, llm_queue_timeout_seconds=0.02)
        try:
            first = asyncio.create_task(client.chat("s", "u"))
            await started.wait()
            with pytest.raises(LLMError, match="llm_busy"):
                await client.chat("s", "v")
            first.cancel()
            with pytest.raises(asyncio.CancelledError):
                await first
            release.set()
            assert await client.chat("s", "w")
            assert client._semaphore._value == 1
        finally:
            await client.close()
    asyncio.run(run())


def test_circuit_prevents_repeated_upstream_failures():
    async def run():
        calls = []
        def handler(request):
            calls.append(request)
            return httpx.Response(500)
        client = await mocked_client(handler, llm_failure_threshold=2, llm_max_retries=0)
        try:
            for _ in range(2):
                with pytest.raises(LLMError, match="llm_server_error"):
                    await client.chat("s", "u")
            with pytest.raises(LLMError, match="llm_circuit_open"):
                await client.chat("s", "u")
            assert len(calls) == 2
        finally:
            await client.close()
    asyncio.run(run())


def test_stream_parser_and_incomplete_stream():
    async def run():
        data = 'data: {"choices":[{"delta":{"content":"你好"}}]}\n\ndata: [DONE]\n\n'
        client = await mocked_client(lambda request: httpx.Response(200, content=data.encode()))
        try:
            assert [piece async for piece in client.stream("s", "u")] == ["你好"]
            await client._client.aclose()
            client._client = httpx.AsyncClient(transport=httpx.MockTransport(
                lambda request: httpx.Response(200, content=b'data: {"choices":[{"delta":{"content":"partial"}}]}\n\n')))
            with pytest.raises(LLMError, match="llm_stream_interrupted"):
                _ = [piece async for piece in client.stream("s", "u")]
        finally:
            await client.close()
    asyncio.run(run())


def test_capability_flags_are_opt_in():
    client = LLMClient(config())
    payload = client._payload("s", "u", 0.2, True)
    assert "thinking" not in payload and "response_format" not in payload
    client = LLMClient(config(llm_json_mode=True, llm_disable_thinking=True))
    payload = client._payload("s", "u", 0.2, True)
    assert payload["response_format"] == {"type": "json_object"}
    assert payload["thinking"] == {"type": "disabled"}


@pytest.mark.parametrize("data", [[], {"choices": [None]}, {"choices": [{"delta": None}]}])
def test_stream_bad_structure_is_classified(data):
    async def run():
        raw = "data: " + json.dumps(data) + "\n\n"
        client = await mocked_client(lambda request: httpx.Response(200, content=raw.encode()))
        try:
            with pytest.raises(LLMError, match="llm_invalid_response"):
                _ = [piece async for piece in client.stream("s", "u")]
        finally:
            await client.close()
    asyncio.run(run())


def test_long_retry_after_does_not_trigger_early_retry():
    async def run():
        calls = []
        def handler(request):
            calls.append(request)
            return httpx.Response(429, headers={"retry-after": "120"})
        client = await mocked_client(handler, llm_max_retries=2)
        try:
            with pytest.raises(LLMError, match="llm_rate_limited"):
                await client.chat("s", "u")
            assert len(calls) == 1
        finally:
            await client.close()
    asyncio.run(run())


def test_stream_early_close_releases_concurrency_slot():
    async def run():
        data = b'data: {"choices":[{"delta":{"content":"partial"}}]}\n\ndata: [DONE]\n\n'
        client = await mocked_client(lambda request: httpx.Response(200, content=data), llm_max_concurrency=1)
        try:
            pieces = client.stream("s", "u")
            assert await anext(pieces) == "partial"
            assert client._semaphore._value == 0
            await pieces.aclose()
            assert client._semaphore._value == 1
        finally:
            await client.close()
    asyncio.run(run())
