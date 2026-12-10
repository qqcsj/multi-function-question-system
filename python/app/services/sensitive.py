from __future__ import annotations

from pathlib import Path
from dataclasses import dataclass
from typing import Any, Iterable
import json
import re
import unicodedata


def load_lines(path: Path) -> set[str]:
    if not path.exists():
        return set()

    # Structured rule files keep category/severity metadata while preserving
    # the existing set-based Trie loading path for fast matching.
    if path.suffix.lower() == ".json":
        with path.open("r", encoding="utf-8") as file:
            payload = json.load(file)
        if not isinstance(payload, list):
            raise ValueError("敏感词规则文件必须是数组")
        return {
            str(item["pattern"]).strip()
            for item in payload
            if isinstance(item, dict) and item.get("enabled", True) and str(item.get("pattern", "")).strip()
        }

    words: set[str] = set()
    with path.open("r", encoding="utf-8") as file:
        for line in file:
            value = line.strip()
            if value and not value.startswith("#"):
                words.add(value)
    return words


def load_rules(path: Path) -> list[dict[str, Any]]:
    """Load structured rules while keeping the legacy text file compatible."""
    if path.suffix.lower() != ".json":
        return [{"pattern": word, "category": "legacy", "severity": "S1", "action": "review"}
                for word in load_lines(path)]
    if not path.exists():
        return []
    with path.open("r", encoding="utf-8") as file:
        payload = json.load(file)
    return [item for item in payload if isinstance(item, dict) and item.get("enabled", True)
            and str(item.get("pattern", "")).strip()]


@dataclass(frozen=True, slots=True)
class SensitiveAnalysis:
    matched: list[str]
    replaced: str
    score: int
    risk_level: str
    categories: list[str]
    signals: list[str]
    need_llm: bool


class SensitiveWordFilter:
    """基于 Trie/DFA 的敏感词最长匹配过滤器。"""

    END = "__end__"

    @staticmethod
    def normalize(text: str) -> tuple[str, list[int]]:
        normalized, positions = [], []
        for index, original in enumerate(text):
            for character in unicodedata.normalize("NFKC", original).casefold():
                if character.isspace() or unicodedata.category(character) == "Cf" or character in "-_*.·,，。":
                    continue
                normalized.append(character)
                positions.append(index)
        return "".join(normalized), positions

    def __init__(self, words: Iterable[str] = (), rules: Iterable[dict[str, Any]] | None = None) -> None:
        self.root: dict[str, Any] = {}
        self.rules: dict[str, dict[str, Any]] = {}
        if rules is not None:
            for rule in rules:
                pattern = str(rule.get("pattern", "")).strip()
                if pattern:
                    normalized, _ = self.normalize(pattern)
                    self.rules[normalized] = dict(rule)
        for word in words:
            self.add(word)

    def add(self, word: str) -> None:
        normalized, _ = self.normalize(word.strip())
        if not normalized:
            return

        node = self.root
        for character in normalized:
            node = node.setdefault(character, {})
        node[self.END] = True

    def filter(self, text: str) -> tuple[list[str], str]:
        if not text or not self.root:
            return [], text

        normalized, positions = self.normalize(text)
        matched: list[str] = []
        spans: list[tuple[int, int]] = []
        index = 0

        while index < len(normalized):
            node = self.root
            cursor = index
            longest_end: int | None = None

            while cursor < len(normalized):
                character = normalized[cursor]
                if character not in node:
                    break
                node = node[character]
                cursor += 1
                if self.END in node:
                    longest_end = cursor

            if longest_end is None:
                index += 1
                continue

            start, end = positions[index], positions[longest_end - 1] + 1
            original = text[start:end]
            if original not in matched:
                matched.append(original)
            spans.append((start, end))
            index = longest_end

        output = list(text)
        for start, end in spans:
            output[start:end] = "*" * (end - start)
        return matched, "".join(output)

    def analyze(self, text: str) -> SensitiveAnalysis:
        matched, replaced = self.filter(text)
        normalized, _ = self.normalize(text)
        score = 0
        categories: list[str] = []
        signals: list[str] = []
        obfuscated = False

        for original in matched:
            rule = self.rules.get(self.normalize(original)[0], {})
            severity = rule.get("severity", "S1")
            score += {"S0": 0, "S1": 10, "S2": 25, "S3": 60}.get(severity, 10)
            category = str(rule.get("category", "legacy"))
            if category not in categories:
                categories.append(category)
            if original != self.normalize(original)[0]:
                obfuscated = True

        if obfuscated:
            score += 15
            signals.append("命中词存在分隔符、空格或 Unicode 规避写法")
            if "evasion" not in categories:
                categories.append("evasion")

        contact_patterns = (
            (r"(?i)(?:https?://|www\.)[^\s<>\"']+", "发现链接"),
            (r"(?<!\d)1[3-9](?:[\s-]?\d){9}(?!\d)", "发现手机号"),
            (r"(?i)[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}", "发现邮箱"),
            (r"(?:加我微信|微信联系|加我QQ|扫码进群|私聊领取|私聊购买)", "发现联系方式或引流表达"),
        )
        for pattern, signal in contact_patterns:
            if re.search(pattern, text):
                score += 10 if signal in {"发现链接", "发现邮箱", "发现手机号"} else 15
                signals.append(signal)
                if "contact" not in categories:
                    categories.append("contact")

        if normalized != text.casefold() and not obfuscated and matched:
            score += 5
            signals.append("文本包含归一化或特殊字符变化")

        risk_level = "safe" if score < 20 else "suspicious" if score < 60 else "high"
        return SensitiveAnalysis(
            matched=matched, replaced=replaced, score=score, risk_level=risk_level,
            categories=categories, signals=signals, need_llm=risk_level == "suspicious",
        )

