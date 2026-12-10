"""服务间边界：Java 验证业务权限后传入可信的 X-Scope-ID。"""
from __future__ import annotations

import hashlib
import hmac
import logging
import re
import time
import uuid
from collections import OrderedDict, deque

from starlette.responses import JSONResponse

from app.config import Settings

logger = logging.getLogger(__name__)
SCOPE_PATTERN = re.compile(r"[A-Za-z0-9_.:-]{1,100}\Z")


def redact_text(text: str) -> str:
    text = re.sub(r"(?<!\d)1[3-9]\d{9}(?!\d)", "[手机号已脱敏]", text)
    text = re.sub(r"(?<![A-Za-z0-9_.+-])[A-Za-z0-9_.+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}(?![A-Za-z0-9_])", "[邮箱已脱敏]", text)
    text = re.sub(r"(?<!\d)\d{17}[\dXx](?![A-Za-z0-9])", "[身份证号已脱敏]", text)
    return text


class SecurityMiddleware:
    def __init__(self, app, settings: Settings):
        self.app, self.settings = app, settings
        self.windows: OrderedDict[str, deque] = OrderedDict()
        self.requests = 0
        self.failures = 0
        self.total_ms = 0.0

    async def __call__(self, scope, receive, send):
        if scope["type"] != "http":
            return await self.app(scope, receive, send)
        request_id = uuid.uuid4().hex
        scope.setdefault("state", {})["request_id"] = request_id
        headers = {k.lower(): v for k, v in scope.get("headers", [])}
        path, method = scope["path"], scope["method"]
        started, status = time.monotonic(), 500

        async def tracked_send(message):
            nonlocal status
            if message["type"] == "http.response.start":
                status = message["status"]
                message["headers"] = list(message.get("headers", [])) + [
                    (b"x-request-id", request_id.encode()),
                    (b"x-content-type-options", b"nosniff"),
                ]
            await send(message)

        async def reject(code, reason, retry=False):
            await JSONResponse(
                {"error": {"code": reason, "request_id": request_id}},
                status_code=code, headers={"Retry-After": "60"} if retry else None,
            )(scope, receive, tracked_send)

        try:
            public = (path == "/api/v1/health" or method == "OPTIONS" or
                      self.settings.environment != "production" and path in {"/docs", "/openapi.json"})
            if not public and self.settings.service_api_key:
                supplied = headers.get(b"x-service-key", b"")
                if not hmac.compare_digest(supplied, self.settings.service_api_key.encode()):
                    return await reject(401, "unauthorized")
            scope_id = headers.get(b"x-scope-id", b"").decode("ascii", errors="replace")
            if scope_id and not SCOPE_PATTERN.fullmatch(scope_id):
                return await reject(400, "invalid_scope_id")
            scope["state"]["scope_id"] = scope_id
            if not public:
                # 基于连接来源限流，不信任用户可伪造的 X-Forwarded-For。
                identity = (scope.get("client") or ("local",))[0]
                now = time.monotonic()
                bucket = self.windows.setdefault(identity, deque())
                while bucket and bucket[0] <= now - 60:
                    bucket.popleft()
                self.windows.move_to_end(identity)
                if len(bucket) >= self.settings.rate_limit_per_minute:
                    return await reject(429, "rate_limited", True)
                bucket.append(now)
                while len(self.windows) > 2048:
                    self.windows.popitem(last=False)
            try:
                length = int(headers.get(b"content-length", b"0"))
                if length < 0:
                    raise ValueError
            except ValueError:
                return await reject(400, "invalid_content_length")
            if length > self.settings.max_request_bytes:
                return await reject(413, "request_too_large")
            if method in {"POST", "PUT", "PATCH"}:
                body, size = [], 0
                while True:
                    message = await receive()
                    if message["type"] == "http.disconnect":
                        return
                    chunk = message.get("body", b"")
                    size += len(chunk)
                    if size > self.settings.max_request_bytes:
                        return await reject(413, "request_too_large")
                    body.append(chunk)
                    if not message.get("more_body", False):
                        break
                pending = True

                async def replay():
                    nonlocal pending
                    if pending:
                        pending = False
                        return {"type": "http.request", "body": b"".join(body), "more_body": False}
                    return await receive()

                await self.app(scope, replay, tracked_send)
            else:
                await self.app(scope, receive, tracked_send)
        finally:
            elapsed = (time.monotonic() - started) * 1000
            self.requests += 1
            self.failures += status >= 400
            self.total_ms += elapsed
            # 不记录输入、请求头、查询参数或异常原文。
            logger.info("request_id=%s method=%s status=%s elapsed_ms=%.1f scope=%s",
                        request_id, method, status, elapsed,
                        hashlib.sha256(scope.get("state", {}).get("scope_id", "").encode()).hexdigest()[:12])
