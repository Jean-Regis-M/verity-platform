"""Stylometric features.

Text is whitespace- and punctuation-spacing-normalised first. Public corpora
contain scraping artefacts (for example "word ." in forum answers) that would
otherwise be learnt as a spurious "human" signal.
"""

from __future__ import annotations

import math
import re
import statistics
from collections import Counter

from ..text import STOPWORDS, sentences, words
from ..writing import lexicon

FEATURES = [
    "mean_sentence_words", "sentence_length_variation", "mean_word_length", "long_word_rate",
    "lexical_diversity", "hapax_rate", "stopword_rate", "comma_rate", "semicolon_colon_rate",
    "question_exclaim_rate", "parenthesis_rate", "quote_rate", "transition_rate", "formulaic_rate",
    "first_person_rate", "second_person_rate", "contraction_rate", "hedge_rate", "digit_rate",
    "opening_diversity", "repeated_bigram_rate", "uncapitalised_sentence_rate",
]


def normalise(text: str) -> str:
    text = text.replace("’", "'").replace("“", '"').replace("”", '"')
    text = re.sub(r"\s+", " ", text)
    text = re.sub(r" ([.,;:!?%)\]])", r"\1", text)
    text = re.sub(r"([(\[]) ", r"\1", text)
    text = re.sub(r" ('(?:s|t|re|ve|ll|d|m)\b)", r"\1", text)
    text = re.sub(r"``|''", '"', text)
    return text.strip()


def extract(raw: str) -> dict[str, float]:
    text = normalise(raw)
    toks = [w.lower() for w in words(text)]
    n = max(1, len(toks))
    sents = sentences(text)
    lengths = [len(words(s.text)) for s in sents] or [0]
    mean = statistics.fmean(lengths)
    counts = Counter(toks)
    window = 50
    mattr = (
        statistics.fmean(len(set(toks[i : i + window])) / window for i in range(0, len(toks) - window + 1, 5))
        if len(toks) >= window else len(counts) / n
    )
    lowered = text.lower()

    def per_word(value: float) -> float:
        return value / n

    bigrams = Counter(zip(toks, toks[1:], strict=False))
    openings = [words(s.text)[0].lower() for s in sents if words(s.text)]
    formulaic = sum(lowered.count(p) for p in (*lexicon.EMPTY_OPENERS, *lexicon.IMPORTANCE_CLAIMS,
                                               *lexicon.INFLATED))
    return {
        "mean_sentence_words": math.log1p(mean),
        "sentence_length_variation": statistics.pstdev(lengths) / mean if mean else 0.0,
        "mean_word_length": sum(map(len, toks)) / n,
        "long_word_rate": per_word(sum(len(w) >= 9 for w in toks)),
        "lexical_diversity": mattr,
        "hapax_rate": per_word(sum(c == 1 for c in counts.values())),
        "stopword_rate": per_word(sum(w in STOPWORDS for w in toks)),
        "comma_rate": per_word(text.count(",")),
        "semicolon_colon_rate": per_word(text.count(";") + text.count(":")),
        "question_exclaim_rate": per_word(text.count("?") + text.count("!")),
        "parenthesis_rate": per_word(text.count("(")),
        "quote_rate": per_word(text.count('"')),
        "transition_rate": per_word(sum(len(re.findall(rf"\b{t}\b", lowered)) for t in lexicon.TRANSITIONS)),
        "formulaic_rate": per_word(formulaic),
        "first_person_rate": per_word(sum(w in {"i", "me", "my", "mine", "we", "our", "us", "i'm", "i've"} for w in toks)),
        "second_person_rate": per_word(sum(w in {"you", "your", "you're"} for w in toks)),
        "contraction_rate": per_word(len(re.findall(r"\b\w+'(?:t|re|ve|ll|d|m)\b", lowered))),
        "hedge_rate": per_word(sum(w in {"may", "might", "could", "possibly", "likely", "perhaps", "probably", "seems"} for w in toks)),
        "digit_rate": per_word(len(re.findall(r"\d+", text))),
        "opening_diversity": len(set(openings)) / len(openings) if openings else 1.0,
        "repeated_bigram_rate": per_word(sum(c - 1 for c in bigrams.values() if c > 1)),
        "uncapitalised_sentence_rate": sum(s.text[:1].islower() for s in sents) / max(1, len(sents)),
    }


def vector(text: str) -> list[float]:
    values = extract(text)
    return [values[name] for name in FEATURES]
