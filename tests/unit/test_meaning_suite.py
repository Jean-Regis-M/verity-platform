"""The server's meaning check against tests/fixtures/meaning_suite.json.

First-run scores are in data/benchmarks/meaning_baseline.json. Word lists cannot see a swapped subject,
method or population; those misses are listed here so that they stay visible.
"""

import json
from pathlib import Path

from verity.writing.validate import validate

SUITE = json.loads((Path(__file__).resolve().parents[1] / "fixtures" / "meaning_suite.json").read_text(encoding="utf-8"))
KNOWN_MISSES = {"roles swapped", "method swapped", "population swapped"}


def test_changes_are_reported_and_known_gaps_stay_listed():
    missed = {kind for kind, before, after in SUITE["changed"] if validate(before, after)["verdict"] == "pass"}
    assert missed == KNOWN_MISSES


def test_harmless_edits_are_never_failed():
    failed = [kind for kind, before, after in SUITE["preserved"] if validate(before, after)["verdict"] == "fail"]
    assert failed == []
