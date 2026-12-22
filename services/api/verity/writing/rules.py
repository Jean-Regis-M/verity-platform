"""Deterministic editing rules.

Each rule proposes `Edit`s against the original text. Nothing is applied here:
the caller (and ultimately the writer) decides which edits to accept.
"""

from __future__ import annotations

import re
from bisect import bisect_left, insort
from collections import Counter
from collections.abc import Iterator
from dataclasses import asdict, dataclass

from ..text import Span, sentences, words
from . import lexicon
from .protect import Protected, find_protected, overlaps

LEVELS = {"light": 1, "moderate": 2, "extensive": 3}


@dataclass
class Edit:
    start: int
    end: int
    original: str
    replacement: str
    category: str
    rule: str
    message: str
    confidence: str = "high"
    level: int = 1
    id: str = ""

    def as_dict(self) -> dict:
        return asdict(self)


def _edit(text: str, start: int, end: int, replacement: str, **kw) -> Edit:
    return Edit(start, end, text[start:end], replacement, **kw)


def _match_case(source: str, replacement: str) -> str:
    if not replacement:
        return replacement
    if source.isupper() and len(source) > 1:
        return replacement.upper()
    if source[0].isupper():
        return replacement[0].upper() + replacement[1:]
    return replacement


def _phrase_re(phrase: str) -> re.Pattern[str]:
    body = r"\s+".join(re.escape(p).replace("'", "['’]") for p in phrase.split())
    return re.compile(rf"(?<![\w-]){body}(?![\w-])", re.I)


def _compile(table: dict[str, str]) -> list[tuple[re.Pattern[str], str, str]]:
    return [(_phrase_re(k), k, v) for k, v in sorted(table.items(), key=lambda i: -len(i[0]))]


_WORDY = _compile(lexicon.WORDY)
_INFLATED = _compile(lexicon.INFLATED)
_INFORMAL = _compile(lexicon.INFORMAL)
_CONTRACTIONS = _compile(lexicon.CONTRACTIONS)
_EXPANDED = _compile({v: k for k, v in lexicon.CONTRACTIONS.items()})

_AN_EXCEPTIONS = ("uni", "use", "usu", "eu", "one", "once")
_VOWEL_SOUND_H = ("hour", "honest", "honor", "honour", "heir")


def _article_for(word: str) -> str:
    w = word.lower()
    if w.startswith(_VOWEL_SOUND_H):
        return "an"
    if w.startswith(_AN_EXCEPTIONS):
        return "a"
    return "an" if w[:1] in "aeiou" else "a"


def _phrase_edits(text, table, *, category, rule, message, level, confidence="high") -> Iterator[Edit]:
    for pattern, _key, repl in table:
        for m in pattern.finditer(text):
            start, end = m.start(), m.end()
            replacement = _match_case(m.group(), repl)
            if not replacement:
                tail = re.match(r"\s*(,\s*)?", text[end:])
                end += tail.end()
                # capitalise the next word when the deleted phrase opened a sentence
                if m.group()[0].isupper() and end < len(text):
                    replacement = text[end].upper()
                    end += 1
            else:
                # one character more than "an " so that the end of a word ("librarian ") never matches
                article = re.search(r"\b([Aa]n?) $", text[max(0, start - 4) : start])
                if article:
                    wanted = _match_case(article.group(1), _article_for(replacement))
                    if wanted.lower() != article.group(1).lower():
                        start -= len(article.group(0))
                        replacement = f"{wanted} {replacement}"
            yield _edit(
                text, start, end, replacement,
                category=category, rule=rule, level=level, confidence=confidence,
                message=message.format(original=m.group(), replacement=repl or "nothing"),
            )


# ------------------------------------------------------------------ mechanics

def mechanics(text: str) -> Iterator[Edit]:
    simple = [
        (r"(?<=[^\s\n])[ \t]{2,}(?=\S)", " ", "double-space", "Remove the extra space."),
        (r"(?<=\w)[ \t]+(?=[,;:!?](?:\s|$))", "", "space-before-punct", "No space before punctuation."),
        (r"(?<=\w)[ \t]+(?=\.(?:\s|$))", "", "space-before-period", "No space before a full stop."),
        (r"(?<=[a-z]),(?=[A-Za-z])", ", ", "space-after-comma", "Add a space after the comma."),
        (r",{2,}", ",", "double-comma", "Remove the duplicated comma."),
        (r"(?<!\.)\.\.(?!\.)", ".", "double-period", "Remove the duplicated full stop."),
        (r"!{2,}", "!", "multiple-exclamation", "One exclamation mark is enough."),
        (r"\?{2,}", "?", "multiple-question", "One question mark is enough."),
        (r"\.{4,}", "…", "long-ellipsis", "An ellipsis has three dots."),
    ]
    for pattern, repl, rule, message in simple:
        for m in re.finditer(pattern, text):
            yield _edit(text, m.start(), m.end(), repl, category="punctuation", rule=rule, message=message)

    for m in re.finditer(r"\b([A-Za-z]+)([ \t]+)(\1)\b", text, re.I):
        if m.group(1).lower() in {"that", "had", "very", "so", "is", "bye", "ha"}:
            continue
        yield _edit(
            text, m.start(), m.end(), m.group(1), category="grammar", rule="repeated-word",
            message=f"“{m.group(1)}” is repeated.",
        )
    for m in re.finditer(r"\b([Aa]n?) ([A-Za-z]{2,})\b", text):
        article, noun = m.group(1), m.group(2)
        if noun.isupper():
            continue  # acronyms follow letter names, not spelling
        wanted = _match_case(article, _article_for(noun))
        if wanted.lower() != article.lower():
            yield _edit(
                text, m.start(1), m.end(1), wanted, category="grammar", rule="article",
                message=f"Use “{wanted.lower()}” before “{noun}”.", confidence="medium",
            )
    for s in sentences(text):
        first = s.text[0]
        if first.islower() and s.start > 0 and re.search(r"[.!?]\s+$", text[: s.start]):
            if not re.match(r"(?:e\.g|i\.e|iOS|eBay|iPhone|macOS|npm|pH|mRNA)", s.text):
                yield _edit(
                    text, s.start, s.start + 1, first.upper(), category="grammar",
                    rule="sentence-capital", message="Start the sentence with a capital letter.",
                )
    for m in re.finditer(r"(?<![\w])i(?=(?:['’](?:m|ve|ll|d))?[\s,;:!?])(?!\.)", text):
        yield _edit(text, m.start(), m.end(), "I", category="grammar", rule="pronoun-i",
                    message="Capitalise the pronoun “I”.")


# ------------------------------------------------------------------ dashes, semicolons, ellipses

_DASH = re.compile(r"[ \t]*(?:—|(?<= )–(?= )|(?<= )--(?= ))[ \t]*")
_CLAUSE_START = re.compile(
    r"(?:it|this|that|these|those|they|we|he|she|there)\s+"
    r"(?:is|are|was|were|has|have|had|can|could|will|would|may|might|must|should|does|do|did|"
    r"remains?|shows?|means?|makes?|becomes?|seems?)\b",
    re.I,
)


def dashes(text: str) -> Iterator[Edit]:
    for s in sentences(text):
        found = [m for m in _DASH.finditer(text, s.start, s.end)]
        # numeric ranges ("10 – 20") are correct as they are
        found = [
            m for m in found
            if not (text[m.start() - 1 : m.start()].isdigit() and text[m.end() : m.end() + 1].isdigit())
        ]
        if len(found) == 2:
            a, b = found
            inner = text[a.end() : b.start()]
            if "," in inner:
                left, right, how = " (", ") ", "parentheses, because the aside already contains commas"
            else:
                left, right, how = ", ", ", ", "a pair of commas, which interrupts more lightly"
            if text[b.end() : b.end() + 1] in ".,;:!?":
                right = right.rstrip()
            replacement = left + inner + right
            yield _edit(
                text, a.start(), b.end(), replacement, category="punctuation", rule="paired-dash",
                message=f"Replace the paired dashes with {how}.", level=2, confidence="medium",
            )
        elif len(found) == 1:
            m = found[0]
            if m.start() <= s.start or m.end() >= s.end:
                continue
            after = text[m.end() : s.end]
            before = text[s.start : m.start()]
            if _CLAUSE_START.match(after) and len(words(before)) >= 4:
                repl, end = ". " + after[0].upper(), m.end() + 1
                why = "the dash joins two complete sentences"
            elif re.match(r"(?:namely|specifically|a |an |the |one |two |three )", after, re.I) or re.match(r"[\w -]+, [^.;:]*\b(?:and|or) ", after):
                repl, end = ": ", m.end()
                why = "what follows explains or lists what came before"
            else:
                repl, end = ", ", m.end()
                why = "a comma is enough for this interruption"
            yield _edit(
                text, m.start(), end, repl, category="punctuation", rule="single-dash",
                message=f"Consider replacing the dash: {why}.", level=2, confidence="medium",
            )


def semicolons(text: str) -> Iterator[Edit]:
    for s in sentences(text):
        if s.text.count(";") != 1:
            continue  # several semicolons usually separate a complex list
        index = text.index(";", s.start)
        left, right = text[s.start : index], text[index + 1 : s.end]
        stripped = right.lstrip()
        if not stripped or len(words(left)) < 7 or len(words(right)) < 7:
            continue
        end = index + 1 + (len(right) - len(stripped)) + 1
        yield _edit(
            text, index, end, ". " + stripped[0].upper(), category="punctuation", rule="semicolon",
            message="Both sides are long, complete thoughts. Two sentences read more easily.",
            level=3, confidence="medium",
        )


def long_sentences(text: str) -> Iterator[Edit]:
    """Split very long compound sentences at a coordinating conjunction before a new subject."""
    boundary = re.compile(
        r",\s+(and|but|so|yet)\s+(?=(?:it|this|these|they|we|he|she|there|the)\b)", re.I
    )
    openers = {"and": "In addition, ", "but": "However, ", "so": "As a result, ", "yet": "Even so, "}
    for s in sentences(text):
        if len(words(s.text)) < 30:
            continue
        candidates = [
            m for m in boundary.finditer(text, s.start, s.end)
            if len(words(text[s.start : m.start()])) >= 12 and len(words(text[m.end() : s.end])) >= 10
        ]
        if not candidates:
            continue
        middle = (s.start + s.end) / 2
        m = min(candidates, key=lambda c: abs(c.start() - middle))
        lead = openers[m.group(1).lower()]
        following = text[m.end()]
        following = following if text[m.end() : m.end() + 2] == "I " else following.lower()
        if m.group(1).lower() == "and":
            lead, following = "", text[m.end()].upper()
        yield _edit(
            text, m.start(), m.end() + 1, ". " + lead + following, category="structure",
            rule="split-sentence", level=3, confidence="medium",
            message=f"This sentence runs to {len(words(s.text))} words. Split it into two.",
        )


# ------------------------------------------------------------------ formulaic writing

def empty_openers(text: str) -> Iterator[Edit]:
    table = _compile({p: "" for p in lexicon.EMPTY_OPENERS})
    yield from _phrase_edits(
        text, table, category="formulaic", rule="empty-opener", level=2,
        message="“{original}” delays the point without adding information.",
    )


def repeated_transitions(text: str) -> Iterator[Edit]:
    pattern = re.compile(
        r"(?<![\w-])(" + "|".join(sorted(lexicon.TRANSITIONS, key=len, reverse=True)) + r")\s*,\s*",
        re.I,
    )
    openers = []
    for s in sentences(text):
        m = pattern.match(text, s.start)
        if m:
            openers.append(m)
    counts = Counter(m.group(1).lower() for m in openers)
    crowded = len(openers) >= 3
    seen: Counter[str] = Counter()
    for index, m in enumerate(openers):
        name = m.group(1).lower()
        seen[name] += 1
        # keep the first use of a connective; flag the repeats
        if not (seen[name] > 1 or (crowded and index > 0)):
            continue
        end = m.end()
        if end >= len(text):
            continue
        why = f"“{m.group(1)}” appears {counts[name]} times" if counts[name] > 1 else "Many sentences open with a connective"
        yield _edit(
            text, m.start(), end + 1, text[end].upper(), category="formulaic", rule="transition",
            message=f"{why}. The logic is usually clear without it.", level=2, confidence="medium",
        )


def wordiness(text: str) -> Iterator[Edit]:
    yield from _phrase_edits(
        text, _WORDY, category="conciseness", rule="wordy-phrase", level=2,
        message="“{original}” can be said as “{replacement}”.",
    )


def vocabulary(text: str) -> Iterator[Edit]:
    yield from _phrase_edits(
        text, _INFLATED, category="vocabulary", rule="inflated-word", level=3, confidence="medium",
        message="“{replacement}” is plainer than “{original}”.",
    )


def intensifiers(text: str) -> Iterator[Edit]:
    pattern = re.compile(r"(?<![\w-])(" + "|".join(lexicon.INTENSIFIERS) + r")[ \t]+(?=[a-z])", re.I)
    for m in pattern.finditer(text):
        previous = text[max(0, m.start() - 5) : m.start()].lower().split()
        if previous and previous[-1] in {"not", "the", "a", "is"} and m.group(1).lower() in {"very", "quite", "simply", "actually"}:
            if previous[-1] in {"the", "a", "not"}:
                continue  # "the very first", "not quite"
        replacement, end = "", m.end()
        if m.group(1)[0].isupper():
            replacement, end = text[end].upper(), end + 1
        yield _edit(
            text, m.start(), end, replacement, category="conciseness", rule="intensifier", level=2,
            confidence="medium", message=f"“{m.group(1)}” rarely strengthens the statement.",
        )


def informal(text: str) -> Iterator[Edit]:
    yield from _phrase_edits(
        text, _INFORMAL, category="tone", rule="informal", level=2, confidence="medium",
        message="“{replacement}” suits a formal register better than “{original}”.",
    )


def expand_contractions(text: str) -> Iterator[Edit]:
    yield from _phrase_edits(
        text, _CONTRACTIONS, category="tone", rule="contraction", level=1,
        message="Formal writing spells out “{original}”.",
    )


def add_contractions(text: str) -> Iterator[Edit]:
    for edit in _phrase_edits(
        text, _EXPANDED, category="tone", rule="add-contraction", level=1, confidence="medium",
        message="A conversational register contracts “{original}”.",
    ):
        # a contraction cannot end a clause ("yes, it is.")
        if re.match(r"\s*[.,;:!?)]|\s*$", text[edit.end :]):
            continue
        yield edit


# ------------------------------------------------------------------ assembly

GOALS = {
    "clarity": [mechanics, dashes, semicolons, long_sentences, empty_openers, repeated_transitions, wordiness, vocabulary],
    "fluency": [mechanics, dashes, semicolons, repeated_transitions, empty_openers, wordiness],
    "academic": [mechanics, dashes, expand_contractions, informal, empty_openers, repeated_transitions, wordiness, intensifiers],
    "professional": [mechanics, dashes, semicolons, informal, empty_openers, repeated_transitions, wordiness, intensifiers, vocabulary],
    "concise": [mechanics, empty_openers, wordiness, intensifiers, repeated_transitions],
    "simplify": [mechanics, dashes, semicolons, long_sentences, empty_openers, wordiness, vocabulary],
    "readability": [mechanics, dashes, semicolons, long_sentences, empty_openers, repeated_transitions, wordiness, vocabulary],
    "conversational": [mechanics, add_contractions, dashes, semicolons, empty_openers, repeated_transitions, wordiness, vocabulary],
    "paraphrase": [mechanics, dashes, semicolons, long_sentences, empty_openers, repeated_transitions, wordiness, vocabulary],
    "technical": [mechanics, dashes, empty_openers, wordiness, repeated_transitions],
}


def _merge_capitalising(candidates: list[Edit]) -> list[Edit]:
    """A deletion that capitalises the next letter must not swallow an edit starting there."""
    merged: list[Edit] = []
    absorbed: set[int] = set()
    for edit in candidates:
        if edit.rule in {"empty-opener", "transition", "intensifier"} and edit.replacement:
            following = next((o for o in candidates if o is not edit and o.start == edit.end - 1
                              and o.replacement and id(o) not in absorbed), None)
            if following:
                absorbed.add(id(following))
                head = following.replacement
                edit = Edit(edit.start, following.end, edit.original[:-1] + following.original,
                            head[0].upper() + head[1:], edit.category, edit.rule,
                            f"{edit.message} {following.message}", edit.confidence,
                            max(edit.level, following.level))
        merged.append(edit)
    return [e for e in merged if id(e) not in absorbed]


def propose(text: str, *, goal: str = "clarity", level: str = "moderate",
            terminology: list[str] | None = None) -> tuple[list[Edit], list[Protected]]:
    """Return non-overlapping edits that leave every protected span untouched."""
    protected = find_protected(text)
    for term in terminology or []:
        if term.strip():
            protected += [
                Protected(m.start(), m.end(), "term", m.group())
                for m in _phrase_re(term.strip()).finditer(text)
            ]
    ceiling = LEVELS[level]
    candidates = [
        e
        for rule in GOALS[goal]
        for e in rule(text)
        if e.level <= ceiling and e.original != e.replacement
        and not overlaps(e.start, max(e.end, e.start + 1), protected)
    ]
    candidates = _merge_capitalising(candidates)
    chosen: list[Edit] = []
    spans: list[tuple[int, int]] = []  # of the chosen edits, sorted: they never overlap, so only one neighbour can collide
    for edit in candidates:  # rule order is priority order
        i = bisect_left(spans, (edit.end,))
        if i == 0 or spans[i - 1][1] <= edit.start:
            insort(spans, (edit.start, edit.end))
            chosen.append(edit)
    chosen.sort(key=lambda e: e.start)
    for number, edit in enumerate(chosen):
        edit.id = f"e{number}"
    return chosen, protected


def apply(text: str, edits: list[Edit]) -> str:
    for edit in sorted(edits, key=lambda e: e.start, reverse=True):
        text = text[: edit.start] + edit.replacement + text[edit.end :]
    return text


def sentence_spans(text: str) -> list[Span]:
    return sentences(text)
