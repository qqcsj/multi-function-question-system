from __future__ import annotations

from pathlib import Path
from typing import Any, Iterable
import unicodedata


def load_lines(path: Path) -> set[str]:
    if not path.exists():
        return set()

    words: set[str] = set()
    with path.open("r", encoding="utf-8") as file:
        for line in file:
            value = line.strip()
            if value and not value.startswith("#"):
                words.add(value)
    return words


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

    def __init__(self, words: Iterable[str] = ()) -> None:
        self.root: dict[str, Any] = {}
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

