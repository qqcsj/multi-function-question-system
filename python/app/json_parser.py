from __future__ import annotations

import json
from typing import Any


def extract_first_json(raw: str) -> Any:
    """从纯 JSON、Markdown 代码块或夹杂说明文字的输出中提取首个 JSON。"""
    text = raw.strip()
    if len(text) > 100000:
        raise ValueError("模型 JSON 输出过长")

    if text.startswith("```"):
        lines = text.splitlines()[1:]
        if lines and lines[-1].strip() == "```":
            lines = lines[:-1]
        text = "\n".join(lines).strip()

    def pairs(items):
        result = {}
        for key, value in items:
            if key in result:
                raise ValueError("模型 JSON 包含重复字段")
            result[key] = value
        return result

    def invalid_constant(value):
        raise ValueError("模型 JSON 包含非标准常量")

    decoder = json.JSONDecoder(object_pairs_hook=pairs, parse_constant=invalid_constant)
    attempts = 0
    for index, character in enumerate(text):
        if character not in "[{":
            continue
        attempts += 1
        if attempts > 32:
            break
        try:
            value, _ = decoder.raw_decode(text[index:])
            return value
        except json.JSONDecodeError:
            continue
        except RecursionError:
            raise ValueError("模型 JSON 嵌套过深") from None

    raise ValueError("模型输出中没有合法 JSON")

