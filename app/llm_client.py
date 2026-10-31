from __future__ import annotations

import asyncio
import logging
from dataclasses import dataclass

import httpx

from app.config import Settings


logger = logging.getLogger(__name__)


class LLMError(RuntimeError):
    """LLM 未配置、请求失败或响应结构异常。"""


@dataclass(slots=True)
class LLMClient:
    settings: Settings

    async def chat(
        self,
        system_prompt: str,
        user_prompt: str,
        temperature: float = 0.2,
    ) -> str:
        if not self.settings.llm_configured:
            raise LLMError("LLM 尚未配置")

        url = f"{self.settings.llm_base_url}/chat/completions"
        headers = {
            "Authorization": f"Bearer {self.settings.llm_api_key}",
            "Content-Type": "application/json",
        }
        payload = {
            "model": self.settings.llm_model,
            "messages": [
                {"role": "system", "content": system_prompt},
                {"role": "user", "content": user_prompt},
            ],
            "temperature": temperature,
            "max_tokens": 2048,
        }

        last_error: Exception | None = None
        attempts = self.settings.llm_max_retries + 1

        for attempt in range(1, attempts + 1):
            try:
                async with httpx.AsyncClient(
                    timeout=self.settings.llm_timeout_seconds
                ) as client:
                    response = await client.post(url, headers=headers, json=payload)

                if response.status_code == 200:
                    data = response.json()
                    content = data["choices"][0]["message"]["content"]
                    if not isinstance(content, str) or not content.strip():
                        raise LLMError("LLM 返回空内容")
                    return content.strip()

                # 鉴权和参数错误重试没有意义；限流与服务端错误可以重试。
                if response.status_code not in {408, 409, 429} and response.status_code < 500:
                    raise LLMError(f"LLM 返回 HTTP {response.status_code}")

                last_error = LLMError(f"LLM 返回 HTTP {response.status_code}")

            except (httpx.RequestError, ValueError, KeyError, IndexError, TypeError) as exc:
                last_error = exc

            if attempt < attempts:
                await asyncio.sleep(min(0.5 * attempt, 1.5))

        logger.warning("LLM 调用失败：%s", last_error)
        raise LLMError("LLM 请求失败或响应格式错误") from last_error

