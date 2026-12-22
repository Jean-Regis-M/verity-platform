"""Diagnostics: readability, repetition and formulaic-writing findings.

Findings are advisory. Formal or technical prose is not flagged merely for being
formal; each finding names a concrete, checkable pattern.
"""

from __future__ import annotations

import math
import re
import statistics
from collections import Counter

from ..text import STOPWORDS, paragraphs, sentences, syllables, words
from . import lexicon
from .protect import find_protected, overlaps
from .rules import wordiness


def readability(text: str) -> dict:
    sents = sentences(text)
    toks = words(text)
    n_words, n_sents = len(toks), max(1, len(sents))
    if not n_words:
        return {"words": 0, "sentences": 0, "characters": len(text), "paragraphs": 0}
    syl = sum(syllables(w) for w in toks)
    complex_words = sum(1 for w in toks if syllables(w) >= 3)
    lengths = [len(words(s.text)) for s in sents]
    mean = statistics.fmean(lengths) if lengths else 0.0
    return {
        "words": n_words,
        "sentences": len(sents),
        "paragraphs": len(paragraphs(text)),
        "characters": len(text),
        "reading_time_minutes": round(n_words / 230, 1),
        "mean_sentence_length": round(mean, 1),
        "sentence_length_stdev": round(statistics.pstdev(lengths), 1) if lengths else 0.0,
        "flesch_reading_ease": round(206.835 - 1.015 * (n_words / n_sents) - 84.6 * (syl / n_words), 1),
        "flesch_kincaid_grade": round(0.39 * (n_words / n_sents) + 11.8 * (syl / n_words) - 15.59, 1),
        "gunning_fog": round(0.4 * (n_words / n_sents + 100 * complex_words / n_words), 1),
        "lexical_diversity": round(len({w.lower() for w in toks}) / math.sqrt(2 * n_words), 2),
    }


def _finding(text: str, start: int, end: int, kind: str, problem: str, suggestion: str, severity: str = "info") -> dict:
    return {
        "start": start, "end": end, "passage": text[start:end], "kind": kind,
        "problem": problem, "suggestion": suggestion, "severity": severity,
    }


def _content(sentence: str) -> set[str]:
    return {w.lower() for w in words(sentence) if w.lower() not in STOPWORDS and len(w) > 2}


def findings(text: str) -> list[dict]:
    out: list[dict] = []
    sents = sentences(text)
    protected = [p for p in find_protected(text) if p.kind in {"quotation", "code", "reference"}]
    sents = [s for s in sents if not overlaps(s.start, s.end, [p for p in protected if p.start <= s.start and p.end >= s.end])]

    # repeated sentence openings
    for i in range(len(sents) - 2):
        trio = sents[i : i + 3]
        heads = [" ".join(words(s.text)[:1]).lower() for s in trio]
        if heads[0] and len(set(heads)) == 1 and (i == 0 or " ".join(words(sents[i - 1].text)[:1]).lower() != heads[0]):
            out.append(_finding(
                text, trio[0].start, trio[-1].end, "repeated-opening",
                f"Three sentences in a row begin with “{words(trio[0].text)[0]}”.",
                "Vary how one of them starts, or combine two that share a subject.", "warning"))

    # uniform rhythm
    for para in paragraphs(text):
        lengths = [len(words(s.text)) for s in sentences(para.text)]
        if len(lengths) >= 5 and statistics.fmean(lengths) >= 12:
            if statistics.pstdev(lengths) / statistics.fmean(lengths) < 0.18:
                out.append(_finding(
                    text, para.start, para.end, "uniform-rhythm",
                    "Sentences in this paragraph are all nearly the same length.",
                    "Mix in a shorter sentence for the key point, or join two related ones."))

    # very long sentences
    for s in sents:
        n = len(words(s.text))
        if n > 40:
            out.append(_finding(text, s.start, s.end, "long-sentence",
                                f"This sentence has {n} words.",
                                "Separate the main claim from its qualifications.", "warning"))

    # restatement
    contents = [_content(s.text) for s in sents]
    for i, current in enumerate(contents):
        for j in range(max(0, i - 4), i):
            other = contents[j]
            if len(current) >= 6 and len(other) >= 6:
                overlap = len(current & other) / len(current | other)
                if overlap >= 0.6:
                    out.append(_finding(
                        text, sents[i].start, sents[i].end, "restatement",
                        "This sentence repeats most of an earlier one.",
                        f"Keep one. Earlier sentence: “{sents[j].text[:120]}”", "warning"))
                    break

    # the same wordy phrases the rewriter shortens, so that fixing one shows up as progress
    for edit in wordiness(text):
        if not overlaps(edit.start, edit.end, protected):
            phrase = text[edit.start : edit.end]
            out.append(_finding(
                text, edit.start, edit.end, "wordiness",
                f"“{phrase}” is longer than it needs to be.",
                f"Write “{edit.replacement}”." if edit.replacement else "Remove it."))

    lowered = text.lower().replace("’", "'")
    for phrase in lexicon.IMPORTANCE_CLAIMS:
        for m in re.finditer(re.escape(phrase), lowered):
            out.append(_finding(
                text, m.start(), m.end(), "importance-claim",
                f"“{phrase}” asserts significance without showing it.",
                "Say what it does, with a figure or example you can support."))
    if sents:
        first = sents[0].text.lower().replace("’", "'")
        if any(first.startswith(p) for p in lexicon.GENERIC_OPENINGS):
            out.append(_finding(
                text, sents[0].start, sents[0].end, "generic-opening",
                "The opening could introduce almost any document.",
                "Open with your specific subject or finding."))
        last = paragraphs(text)[-1]
        if re.match(r"(?i)\s*(in conclusion|in summary|overall|to sum up|ultimately)\b", last.text):
            body = set().union(*contents[:-2]) if len(contents) > 2 else set()
            tail = _content(last.text)
            if tail and len(tail & body) / len(tail) > 0.6:
                out.append(_finding(
                    text, last.start, last.end, "predictable-conclusion",
                    "The conclusion mostly restates points already made.",
                    "End on a consequence, limitation or next step instead."))

    # punctuation density
    n_words = max(1, len(words(text)))
    for mark, name, per_thousand in (("—", "em dashes", 6), (";", "semicolons", 8), (":", "colons", 12), ("(", "parentheses", 14), ("…", "ellipses", 3)):
        count = text.count(mark)
        if count >= 3 and count * 1000 / n_words > per_thousand:
            first = text.index(mark)
            out.append(_finding(
                text, first, first + 1, "punctuation-density",
                f"{count} {name} in {n_words} words is a heavy habit.",
                "Keep the ones doing real work; use commas or full stops elsewhere.", "warning"))

    # over-used vocabulary
    counts = Counter(w.lower() for w in words(text) if w.lower() not in STOPWORDS and len(w) > 4)
    for word, count in counts.most_common(5):
        if count >= 5 and count / n_words > 0.025:
            m = re.search(rf"\b{re.escape(word)}\b", text, re.I)
            if m:
                out.append(_finding(text, m.start(), m.end(), "overused-word",
                                    f"“{word}” appears {count} times.",
                                    "Keep it if it is a technical term; otherwise vary or restructure."))

    # bullet-heavy prose
    bullets = re.findall(r"(?m)^[^\S\n]*(?:[-*•]|\d+[.)])[^\S\n]+.+$", text)
    if len(bullets) >= 8 and sum(len(words(b)) for b in bullets) / n_words > 0.6:
        out.append(_finding(text, 0, min(len(text), 80), "bullet-heavy",
                            "Most of the text is in bullet points.",
                            "Where points depend on each other, connected prose shows the reasoning."))
    return sorted(out, key=lambda f: f["start"])
