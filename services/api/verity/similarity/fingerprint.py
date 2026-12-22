"""Exact and near-duplicate fingerprints: winnowing, shingling, MinHash and LSH.

Winnowing follows Schleimer, Wilkerson & Aiken, "Winnowing: Local Algorithms for
Document Fingerprinting" (SIGMOD 2003). Implemented from the paper; the choice of
rightmost-minimum selection matches common open-source practice.
"""

from __future__ import annotations

import hashlib
from collections import defaultdict
from collections.abc import Iterable, Sequence

K = 5  # tokens per gram
W = 4  # window: any shared run of >= K + W - 1 = 8 tokens yields a shared fingerprint


def _hash(value: str) -> int:
    """Stable signed 64-bit hash (fits SQLite INTEGER)."""
    return int.from_bytes(hashlib.blake2b(value.encode(), digest_size=8).digest(), "big", signed=True)


def shingles(tokens: Sequence[str], k: int = K) -> set[str]:
    if len(tokens) < k:
        return {" ".join(tokens)} if tokens else set()
    return {" ".join(tokens[i : i + k]) for i in range(len(tokens) - k + 1)}


def winnow(tokens: Sequence[str], k: int = K, w: int = W) -> set[int]:
    if not tokens:
        return set()
    hashes = [_hash(" ".join(tokens[i : i + k])) for i in range(max(1, len(tokens) - k + 1))]
    if len(hashes) <= w:
        return {min(hashes)}
    selected: set[int] = set()
    last = -1
    for start in range(len(hashes) - w + 1):
        position = start
        for j in range(start + 1, start + w):
            if hashes[j] <= hashes[position]:
                position = j
        if position != last:
            selected.add(hashes[position])
            last = position
    return selected


SIGNATURE = 96
_EMPTY = 1 << 63


def minhash(items: Iterable[str]) -> tuple[int, ...]:
    """One-permutation MinHash (Li, Owen & Zhang, 2012) with rotation densification.

    One hash per item instead of one per item per permutation, which matters on a small CPU.
    """
    bins = [_EMPTY] * SIGNATURE
    for item in items:
        value = _hash(item) & ((1 << 62) - 1)
        index, rest = value % SIGNATURE, value // SIGNATURE
        if rest < bins[index]:
            bins[index] = rest
    if all(v == _EMPTY for v in bins):
        return tuple(bins)
    dense = []
    for i, value in enumerate(bins):
        offset = 0
        while value == _EMPTY:  # borrow from the next filled bin, marked by its distance
            offset += 1
            value = bins[(i + offset) % SIGNATURE]
        dense.append(value + offset * (1 << 56))
    return tuple(dense)


def jaccard_estimate(a: Sequence[int], b: Sequence[int]) -> float:
    return sum(x == y for x, y in zip(a, b, strict=True)) / len(a)


class LSH:
    """Banded locality-sensitive hashing over MinHash signatures.

    32 bands of 3 rows put the S-curve midpoint near Jaccard 0.3.
    """

    def __init__(self, bands: int = 32, rows: int = 3) -> None:
        self.bands, self.rows = bands, rows
        self._tables: list[dict[tuple[int, ...], set[str]]] = [defaultdict(set) for _ in range(bands)]

    def _keys(self, signature: Sequence[int]):
        for band in range(self.bands):
            yield band, tuple(signature[band * self.rows : (band + 1) * self.rows])

    def add(self, key: str, signature: Sequence[int]) -> None:
        for band, part in self._keys(signature):
            self._tables[band][part].add(key)

    def query(self, signature: Sequence[int]) -> set[str]:
        found: set[str] = set()
        for band, part in self._keys(signature):
            found |= self._tables[band].get(part, set())
        return found
