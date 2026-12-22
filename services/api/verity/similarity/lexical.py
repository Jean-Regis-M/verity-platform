"""TF-IDF cosine similarity and BM25 ranking over small candidate sets."""

from __future__ import annotations

import math
from collections import Counter
from collections.abc import Sequence

from ..text import STOPWORDS


def stem(token: str) -> str:
    """Very light suffix stripping, enough to match inflections."""
    for suffix in ("ingly", "edly", "ing", "ed", "ies", "es", "s", "ly"):
        if token.endswith(suffix) and len(token) - len(suffix) >= 3:
            return token[: -len(suffix)] + ("y" if suffix == "ies" else "")
    return token


def terms(tokens: Sequence[str]) -> list[str]:
    return [stem(t) for t in tokens if t not in STOPWORDS and len(t) > 1]


def tfidf_cosine(a: Sequence[str], b: Sequence[str], corpus: Sequence[Sequence[str]] = ()) -> float:
    documents = [set(a), set(b), *map(set, corpus)]
    n = len(documents)
    df = Counter(t for d in documents for t in d)

    def vector(tokens):
        return {t: (1 + math.log(c)) * (math.log((1 + n) / (1 + df[t])) + 1) for t, c in Counter(tokens).items()}

    va, vb = vector(a), vector(b)
    norm = math.sqrt(sum(v * v for v in va.values())) * math.sqrt(sum(v * v for v in vb.values()))
    return sum(va[t] * vb.get(t, 0.0) for t in va) / norm if norm else 0.0


class BM25:
    def __init__(self, documents: Sequence[Sequence[str]], k1: float = 1.5, b: float = 0.75) -> None:
        self.k1, self.b = k1, b
        self.frequencies = [Counter(d) for d in documents]
        self.lengths = [len(d) for d in documents]
        self.average = sum(self.lengths) / max(1, len(documents))
        df = Counter(t for f in self.frequencies for t in f)
        n = len(documents)
        self.idf = {t: math.log(1 + (n - c + 0.5) / (c + 0.5)) for t, c in df.items()}

    def rank(self, query: Sequence[str], limit: int = 10) -> list[tuple[int, float]]:
        scores = []
        unique = set(query)
        for index, frequency in enumerate(self.frequencies):
            length_norm = 1 - self.b + self.b * self.lengths[index] / (self.average or 1)
            score = sum(
                self.idf[t] * frequency[t] * (self.k1 + 1) / (frequency[t] + self.k1 * length_norm)
                for t in unique if t in frequency
            )
            if score > 0:
                scores.append((index, score))
        return sorted(scores, key=lambda s: -s[1])[:limit]
