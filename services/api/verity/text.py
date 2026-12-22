"""Offset-preserving text primitives shared by every engine.

Every engine reports findings as character offsets into the *original* string, so
nothing here may rewrite the text: segmentation and tokenisation only slice it.
"""

from __future__ import annotations

import re
import unicodedata
from dataclasses import dataclass


@dataclass(frozen=True)
class Span:
    start: int
    end: int
    text: str


@dataclass(frozen=True)
class Token:
    norm: str
    start: int
    end: int


_ABBREVIATIONS = frozenset(
    "e.g i.e etc vs cf al fig figs eq eqs ref refs no vol pp dr mr mrs ms prof sr jr st "
    "inc ltd co approx dept univ est jan feb mar apr jun jul aug sep sept oct nov dec".split()
)

_SENTENCE_END = re.compile(r"(?<![.!?…])[.!?…]+[\"'”’)\]]*(?=\s|$)|\n[ \t]*\n|\n(?=[^\S\n]*(?:[-*•]|\d+[.)]|#)\s)")
_WORD = re.compile(r"[^\W_]+(?:['’\-][^\W_]+)*")


def sentences(text: str) -> list[Span]:
    """Split into sentences, keeping offsets. Abbreviations and decimals do not split."""
    result: list[Span] = []
    start = 0
    for match in _SENTENCE_END.finditer(text):
        end = match.end()
        if match.group().startswith("."):
            before = text[max(0, match.start() - 12) : match.start()]
            last = re.split(r"[\s(\[\"“]", before)[-1].lower()
            after = text[end : end + 2].lstrip()
            # "e.g. this", "J. Smith", "Fig. 3"
            if last in _ABBREVIATIONS or (len(last) == 1 and last.isalpha()):
                continue
            if after and after[0].islower():
                continue
        _push(result, text, start, end)
        start = end
    _push(result, text, start, len(text))
    return result


def _push(out: list[Span], text: str, start: int, end: int) -> None:
    chunk = text[start:end]
    stripped = chunk.strip()
    if not stripped:
        return
    lead = len(chunk) - len(chunk.lstrip())
    out.append(Span(start + lead, start + lead + len(stripped), stripped))


def paragraphs(text: str) -> list[Span]:
    result: list[Span] = []
    start = 0
    for match in re.finditer(r"\n[ \t]*\n+", text):
        _push(result, text, start, match.start())
        start = match.end()
    _push(result, text, start, len(text))
    return result


def words(text: str) -> list[str]:
    return [m.group() for m in _WORD.finditer(text)]


def normalise_word(word: str) -> str:
    return unicodedata.normalize("NFKC", word).lower().replace("’", "'")


def tokens(text: str) -> list[Token]:
    """Lower-cased, punctuation-free tokens that remember where they came from."""
    return [Token(normalise_word(m.group()), m.start(), m.end()) for m in _WORD.finditer(text)]


STOPWORDS = frozenset(
    """a about above after again against all am an and any are as at be because been before
    being below between both but by can could did do does doing down during each few for from
    further had has have having he her here hers herself him himself his how i if in into is it
    its itself just me more most my myself no nor not now of off on once only or other our ours
    ourselves out over own same she should so some such than that the their theirs them
    themselves then there these they this those through to too under until up very was we were
    what when where which while who whom why will with would you your yours yourself
    yourselves also may might must shall upon within without""".split()
)


def syllables(word: str) -> int:
    """Approximate English syllable count (used only for readability indices)."""
    w = word.lower()
    if len(w) <= 3:
        return 1
    w = re.sub(r"(?:es|ed|e)$", "", w) or w
    return max(1, len(re.findall(r"[aeiouy]+", w)))
