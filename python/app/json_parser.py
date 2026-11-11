from __future__ import annotations

import json
from typing import Any


def extract_first_json(raw: str) -> Any:
    """从纯 JSON、Markdown 代码块或夹杂说明文字的输出中提取首个 JSON。"""
    text = raw.strip()

    if text.startswith("```"):
        lines = text.splitlines()[1:]
        if lines and lines[-1].strip() == "```":
            lines = lines[:-1]
        text = "\n".join(lines).strip()

    decoder = json.JSONDecoder()
    for index, character in enumerate(text):
        if character not in "[{":
            continue
        try:
            value, _ = decoder.raw_decode(text[index:])
            return value
        except json.JSONDecodeError:
            continue

    raise ValueError("模型输出中没有合法 JSON")

