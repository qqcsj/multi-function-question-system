from __future__ import annotations

from pathlib import Path
from typing import Any, Iterable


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

    def __init__(self, words: Iterable[str] = ()) -> None:
        self.root: dict[str, Any] = {}
        for word in words:
            self.add(word)

    def add(self, word: str) -> None:
        normalized = word.strip().casefold()
        if not normalized:
            return

        node = self.root
        for character in normalized:
            node = node.setdefault(character, {})
        node[self.END] = True

    def filter(self, text: str) -> tuple[list[str], str]:
        if not text or not self.root:
            return [], text

        matched: list[str] = []
        output: list[str] = []
        index = 0

        while index < len(text):
            node = self.root
            cursor = index
            longest_end: int | None = None

            while cursor < len(text):
                character = text[cursor].casefold()
                if character not in node:
                    break
                node = node[character]
                cursor += 1
                if self.END in node:
                    longest_end = cursor

            if longest_end is None:
                output.append(text[index])
                index += 1
                continue

            original = text[index:longest_end]
            if original not in matched:
                matched.append(original)
            output.append("*" * len(original))
            index = longest_end

        return matched, "".join(output)

