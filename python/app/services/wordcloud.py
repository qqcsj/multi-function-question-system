from __future__ import annotations

from collections import Counter
from pathlib import Path

import jieba
import jieba.analyse

from app.models import WordCloudItem


DEFAULT_STOPWORDS = {
    "的", "了", "和", "是", "在", "也", "就", "都", "而", "及", "与", "着", "或",
    "一个", "没有", "我们", "你们", "他们", "这个", "那个", "这些", "那些", "怎么",
    "如何", "为什么", "可以", "什么", "进行", "问题", "觉得", "认为",
}


class WordCloudExtractor:
    def __init__(
        self,
        stopwords: set[str] | None = None,
        user_dict_file: Path | None = None,
    ) -> None:
        self.stopwords = {word.casefold() for word in DEFAULT_STOPWORDS | (stopwords or set())}
        if user_dict_file and user_dict_file.exists():
            jieba.load_userdict(str(user_dict_file))

    def extract(self, texts: list[str], top_n: int) -> list[WordCloudItem]:
        combined = "\n".join(texts)
        tokens = [token.strip() for token in jieba.lcut(combined) if token.strip()]

        valid_tokens = [
            token
            for token in tokens
            if token.casefold() not in self.stopwords
            and (len(token) > 1 or token.isascii())
            and not token.isspace()
            and any(character.isalnum() for character in token)
        ]
        if not valid_tokens:
            return []

        frequencies = Counter(token.casefold() for token in valid_tokens)
        tags = jieba.analyse.extract_tags(
            " ".join(valid_tokens),
            topK=top_n * 3,
            withWeight=True,
        )

        result: list[WordCloudItem] = []
        for word, weight in tags:
            normalized = word.casefold()
            count = frequencies.get(normalized, 0)
            if normalized in self.stopwords or count < 1:
                continue
            result.append(
                WordCloudItem(
                    word=word,
                    weight=round(float(weight), 6),
                    count=count,
                )
            )
            if len(result) >= top_n:
                break
        return result

