"""Seed-and-extend passage alignment with character offsets.

The seed/extend shape is borrowed from BLAST (Altschul et al., 1990) and used the
same way by open-source plagiarism engines: index exact n-gram seeds, then grow
each seed in both directions while tolerating small edits.
"""

from __future__ import annotations

from collections import defaultdict
from collections.abc import Sequence
from dataclasses import dataclass

from ..text import Token

SEED = 5
MAX_GAP = 2  # tokens that may be inserted, deleted or substituted in one step
MIN_PASSAGE = 8  # matched tokens


@dataclass(frozen=True)
class Passage:
    q_first: int  # token indexes, inclusive
    q_last: int
    s_first: int
    s_last: int
    matched: int

    @property
    def identity(self) -> float:
        return self.matched / max(self.q_last - self.q_first + 1, self.s_last - self.s_first + 1)

    @property
    def exact(self) -> bool:
        length = self.q_last - self.q_first + 1
        return self.matched == length == self.s_last - self.s_first + 1


def _extend(q: Sequence[str], s: Sequence[str], i: int, j: int, step: int) -> tuple[int, int, int]:
    """Walk from a seed edge; return the last matched indexes and matches gained."""
    matched = 0
    last_i, last_j = i, j
    while True:
        ni, nj = last_i + step, last_j + step
        best = None
        for total in range(2 * MAX_GAP + 1):
            for di in range(min(total, MAX_GAP) + 1):
                dj = total - di
                if dj > MAX_GAP:
                    continue
                a, b = ni + di * step, nj + dj * step
                if not (0 <= a < len(q) and 0 <= b < len(s)) or q[a] != s[b]:
                    continue
                # after a gap, require two agreeing tokens so chance words do not chain
                if total:
                    c, d = a + step, b + step
                    if not (0 <= c < len(q) and 0 <= d < len(s) and q[c] == s[d]):
                        continue
                best = (a, b)
                break
            if best:
                break
        if not best:
            return last_i, last_j, matched
        last_i, last_j = best
        matched += 1


def align(query: Sequence[Token], source: Sequence[Token]) -> list[Passage]:
    q = [t.norm for t in query]
    s = [t.norm for t in source]
    if len(q) < SEED or len(s) < SEED:
        return []
    index: dict[tuple[str, ...], list[int]] = defaultdict(list)
    for j in range(len(s) - SEED + 1):
        index[tuple(s[j : j + SEED])].append(j)

    passages: list[Passage] = []
    covered_until: dict[int, int] = {}  # diagonal -> query index already explained
    for i in range(len(q) - SEED + 1):
        for j in index.get(tuple(q[i : i + SEED]), ())[:20]:
            diagonal = j - i
            if covered_until.get(diagonal, -1) >= i + SEED - 1:
                continue
            q_first, s_first, left = _extend(q, s, i, j, -1)
            q_last, s_last, right = _extend(q, s, i + SEED - 1, j + SEED - 1, 1)
            covered_until[diagonal] = q_last
            matched = SEED + left + right
            if matched >= MIN_PASSAGE:
                passages.append(Passage(q_first, q_last, s_first, s_last, matched))

    # one attribution per query region: keep the strongest
    passages.sort(key=lambda p: (-p.matched, p.q_first))
    kept: list[Passage] = []
    for p in passages:
        length = p.q_last - p.q_first + 1
        if all(max(0, min(p.q_last, k.q_last) - max(p.q_first, k.q_first) + 1) <= length * 0.5 for k in kept):
            kept.append(p)
    return sorted(kept, key=lambda p: p.q_first)
