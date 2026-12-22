"""Protected spans: regions no automated edit may touch.

Citations, quotations, maths, code, links and similar material carry meaning (or
belong to somebody else), so the rewriting engine treats them as read-only.
"""

from __future__ import annotations

import re
from dataclasses import dataclass


@dataclass(frozen=True)
class Protected:
    start: int
    end: int
    kind: str
    text: str


_YEAR = r"(?:1[6-9]|20)\d{2}[a-z]?|n\.d\.|in press"

PATTERNS: list[tuple[str, re.Pattern[str]]] = [
    ("code", re.compile(r"```.*?```|`[^`\n]+`", re.S)),
    ("math", re.compile(r"\$\$.+?\$\$|\$[^$\n]+\$|\\\(.+?\\\)|\\\[.+?\\\]", re.S)),
    ("url", re.compile(r"\b(?:https?://|www\.)[^\s<>)\]]+[^\s<>)\].,;:]")),
    ("doi", re.compile(r"\b10\.\d{4,9}/[^\s<>)\]]+[^\s<>)\].,;:]")),
    ("email", re.compile(r"\b[\w.+-]+@[\w-]+\.[\w.-]+\w")),
    ("citation", re.compile(rf"\([^()]{{0,200}}?(?:{_YEAR})(?:\s*,\s*pp?\.\s*[\d–\-]+)?\)")),
    ("citation", re.compile(r"\[\s*\d{1,3}(?:\s*[,–\-]\s*\d{1,3})*\s*\]")),
    ("quotation", re.compile(r"“[^”]{1,1500}”|\"[^\"\n]{1,1500}\"|‘[^’]{12,600}’")),
    ("heading", re.compile(r"(?m)^#{1,6} .*$")),
    ("table", re.compile(r"(?m)^\|.*\|[ \t]*$")),
    ("reference", re.compile(r"(?ims)^(?:references|bibliography|works cited)[ \t]*:?[ \t]*$.*\Z")),
]


def find_protected(text: str) -> list[Protected]:
    found = [
        Protected(m.start(), m.end(), kind, m.group())
        for kind, pattern in PATTERNS
        for m in pattern.finditer(text)
    ]
    return sorted(found, key=lambda p: (p.start, -p.end))


def overlaps(start: int, end: int, spans: list[Protected]) -> bool:
    return any(start < p.end and end > p.start for p in spans)
