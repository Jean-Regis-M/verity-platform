"""Meaning-preservation checks between an original passage and a revision.

These are independent surface signals. Passing them does not prove that meaning
was preserved; failing them means the revision must be reviewed or rejected.
"""

from __future__ import annotations

import re
from collections import Counter

from ..text import STOPWORDS, normalise_word, words
from .protect import find_protected

_NUMBER = re.compile(r"(?<![\w.])[-−]?\d+(?:[.,]\d+)*(?:\s?%)?")
_NUMBER_WORDS = {
    "zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten",
    "eleven", "twelve", "twenty", "thirty", "fifty", "hundred", "thousand", "million", "billion",
    "half", "double", "triple", "first", "second", "third",
}
_NEGATIONS = {"not", "no", "never", "none", "neither", "nor", "cannot", "without", "nothing", "nobody"}
_HEDGES = {"may", "might", "could", "possibly", "likely", "unlikely", "suggests", "appears", "seems", "perhaps"}
_ABSOLUTES = {"all", "always", "every", "only", "must", "proves", "certainly", "definitely", "none", "never"}
_UNITS = re.compile(
    r"\d\s?(kg|g|mg|km|m|cm|mm|nm|s|ms|h|hz|khz|mhz|ghz|kb|mb|gb|tb|°c|°f|k|v|w|kw|a|mol|l|ml|usd|eur|gbp)\b",
    re.I,
)


def _negations(text: str) -> int:
    lowered = text.lower().replace("’", "'")
    explicit = sum(normalise_word(w) in _NEGATIONS for w in words(lowered))
    return explicit + len(re.findall(r"n't\b", lowered))


def _entities(text: str) -> set[str]:
    """Capitalised names and acronyms that are not merely sentence-initial words."""
    found = set(re.findall(r"\b[A-Z]{2,}[\w-]*\b", text))
    found |= set(re.findall(r"(?<=[a-z,;] )(?:[A-Z][a-z]+(?:[ -][A-Z][a-z]+)*)", text))
    found |= set(re.findall(r"\b[A-Z][a-z]+(?: [A-Z][a-z]+)+\b", text))
    return {
        e for e in found
        if e.split()[0].lower() not in STOPWORDS
        and e.split()[0].lower() not in {"however", "furthermore", "moreover", "additionally", "also"}
    }


def _missing(a: Counter, b: Counter) -> list[str]:
    return sorted((a - b).elements())


def _check(name: str, status: str, detail: str) -> dict:
    return {"name": name, "status": status, "detail": detail}


def validate(original: str, revised: str, terminology: list[str] | None = None) -> dict:
    checks: list[dict] = []

    a = Counter(n.replace(" ", "") for n in _NUMBER.findall(original))
    b = Counter(n.replace(" ", "") for n in _NUMBER.findall(revised))
    lost, added = _missing(a, b), _missing(b, a)
    if lost or added:
        checks.append(_check("numbers", "fail", f"Lost: {lost or 'none'}; introduced: {added or 'none'}"))
    else:
        checks.append(_check("numbers", "pass", f"{sum(a.values())} numeric values unchanged"))

    units_a = Counter(u.lower() for u in _UNITS.findall(original))
    units_b = Counter(u.lower() for u in _UNITS.findall(revised))
    if units_a != units_b:
        checks.append(_check("units", "fail", "Units of measurement changed"))

    for kind, label in (("citation", "citations"), ("quotation", "quotations"), ("url", "links"),
                        ("doi", "DOIs"), ("math", "equations"), ("code", "code")):
        before = Counter(p.text for p in find_protected(original) if p.kind == kind)
        after = Counter(p.text for p in find_protected(revised) if p.kind == kind)
        if not before and not after:
            continue
        lost, added = _missing(before, after), _missing(after, before)
        if lost or added:
            what = []
            if lost:
                what.append(f"removed or altered: {', '.join(lost)[:200]}")
            if added:
                what.append(f"introduced: {', '.join(added)[:200]}")
            checks.append(_check(label, "fail", "; ".join(what)))
        else:
            checks.append(_check(label, "pass", f"{sum(before.values())} preserved exactly"))

    lowered = revised.lower()
    lost_entities = sorted(e for e in _entities(original) if e.lower() not in lowered)
    new_entities = sorted(e for e in _entities(revised) if e.lower() not in original.lower())
    if lost_entities:
        checks.append(_check("names", "fail", f"Missing names or acronyms: {', '.join(lost_entities[:10])}"))
    elif new_entities:
        checks.append(_check("names", "warn", f"New names appeared: {', '.join(new_entities[:10])}"))
    else:
        checks.append(_check("names", "pass", "Names and acronyms preserved"))

    terms = [t.strip() for t in terminology or [] if t.strip()]
    if terms:
        lost_terms = [t for t in terms if original.lower().count(t.lower()) > lowered.count(t.lower())]
        checks.append(_check("terminology", "fail" if lost_terms else "pass",
                             f"Changed: {', '.join(lost_terms)}" if lost_terms else f"{len(terms)} protected terms kept"))

    na, nb = _negations(original), _negations(revised)
    checks.append(_check("negation", "pass" if na == nb else "fail",
                         "Negations unchanged" if na == nb else f"Negation count changed from {na} to {nb}"))

    wa = Counter(normalise_word(w) for w in words(original))
    wb = Counter(normalise_word(w) for w in words(revised))
    for name, vocabulary, meaning in (("hedging", _HEDGES, "certainty"), ("scope", _ABSOLUTES, "scope"),
                                      ("number words", _NUMBER_WORDS, "quantities")):
        changed = {w for w in vocabulary if wa[w] != wb[w]}
        if changed:
            checks.append(_check(name, "warn", f"Words affecting {meaning} changed: {', '.join(sorted(changed))}"))

    content_a = {w for w in wa if w not in STOPWORDS}
    content_b = {w for w in wb if w not in STOPWORDS}
    overlap = len(content_a & content_b) / max(1, len(content_a | content_b))
    ratio = sum(wb.values()) / max(1, sum(wa.values()))
    if ratio < 0.6 or ratio > 1.6:
        checks.append(_check("length", "warn", f"Length changed to {ratio:.0%} of the original"))
    if overlap < 0.35:
        checks.append(_check("content words", "warn", "Few content words are shared; read both versions closely"))

    statuses = {c["status"] for c in checks}
    verdict = "fail" if "fail" in statuses else "review" if "warn" in statuses else "pass"
    return {
        "verdict": verdict,
        "checks": checks,
        "content_word_overlap": round(overlap, 3),
        "length_ratio": round(ratio, 3),
        "note": "Surface checks cannot prove meaning is preserved. Review the changes before using them.",
    }
