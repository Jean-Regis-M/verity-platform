"""Phase 7: retrieval, localisation and attribution of the similarity engine on known overlaps.

    python evaluation/similarity_validation.py

Uses only the bundled 80-document Wikipedia corpus (no live search). Passages are copied from it into
otherwise unrelated text, so the right answer is known. Human research abstracts (RAID, if already
downloaded by academic_validation.py) are the negatives. Output: data/benchmarks/similarity_validation.json
"""

from __future__ import annotations

import gzip
import json
import math
import random
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "services" / "api"))
from verity.similarity.corpus import Corpus  # noqa: E402
from verity.similarity.engine import analyse  # noqa: E402

CORPUS = ROOT / "data" / "corpus" / "seed.jsonl.gz"
OUT = ROOT / "data" / "benchmarks" / "similarity_validation.json"
BEFORE = "Our garden study ran for one spring and was kept deliberately small."
AFTER = "We describe the beds and the watering routine in the next part."
SUBSTITUTES = ["notably", "roughly", "overall", "indeed", "broadly"]
EXPECTED_QUIET = {"direct-quotation", "bibliographic-reference", "common-expression", "boilerplate", "technical-terminology"}

# hand-written restatements of corpus sentences: same idea, different wording
RESTATED = {
    "Because of this, drug treatment": "Clinicians therefore ought to match antimalarial medication to the parasite at hand and to where the patient caught it.",
    "Many countries already have renewables": "Green sources now supply upwards of a fifth of energy in numerous nations, and a few get most of their power that way.",
    "The UN has carried out": "Since the late 1940s the United Nations has mounted dozens of missions to keep the peace, staffed by people from over a hundred states.",
    "Each system is associated with": "Disciplines favour their own referencing conventions, which their journals uphold by pointing authors to particular manuals.",
    "SCM is the broad range": "Managing a supply chain means organising everything that moves goods from inputs through manufacture to delivery as cheaply as one can.",
    "The WHO declared that": "In spring 2023 the world health body lifted the pandemic's emergency status but warned that the virus remained dangerous worldwide.",
    "One key architectural element": "Units that multiply signals, letting certain neurons scale what others emit, were central to the design.",
    "This value is 0 when": "The measure runs from nought for sets with nothing in common up to one for identical sets.",
}


def sentences_of(body: str) -> list[str]:
    return [s for s in re.split(r"(?<=[.!?])\s+", body) if 18 <= len(s.split()) <= 34 and "\n" not in s and "==" not in s and '"' not in s]


def altered(sentence: str) -> str:
    words = sentence.split()
    for i in range(5, len(words) - 2, 7):
        words[i] = SUBSTITUTES[i % len(SUBSTITUTES)]
    return " ".join(words)


CASES = {
    # name: (how the passage is written, expected match types; empty set = no attention needed)
    "exact, unattributed": (lambda s: s, {"unattributed-exact"}),
    "partial, unattributed": (lambda s: " ".join(s.split()[: max(12, len(s.split()) * 3 // 5)]) + " in our own two beds.", {"unattributed-exact", "unattributed-close-paraphrase"}),
    "near-duplicate (words substituted)": (altered, {"unattributed-exact", "unattributed-close-paraphrase"}),
    "quoted and cited": (lambda s: f"As one account has it, “{s}” [1].", {"direct-quotation"}),
    "quoted, not cited": (lambda s: f"One account says: “{s}”", {"uncited-quotation"}),
    "copied, cited, not quoted": (lambda s: s.rstrip(".") + " [1].", {"exact-match-cited"}),
    "close paraphrase, cited": (lambda s: altered(s).rstrip(".") + " [1].", {"attributed-paraphrase", "exact-match-cited"}),
}


def main() -> None:
    corpus = Corpus()
    corpus.load_jsonl(CORPUS)
    docs = [json.loads(line) for line in gzip.open(CORPUS, "rt", encoding="utf-8")]
    rng = random.Random(20261222)
    picked = []
    for doc in rng.sample(docs, len(docs)):
        options = sentences_of(doc["text"])
        if options:
            picked.append((doc["key"], rng.choice(options)))
        if len(picked) == 60:
            break

    def run(text: str) -> tuple[list, list]:
        sources = corpus.candidates(text)
        return [s.key for s in sources], analyse(text, [(s, "indexed corpus") for s in sources])["matches"]

    def evaluate(cases: list[tuple[str, str]], wanted: set[str]) -> dict:
        ranks, found, typed, iou = [], 0, 0, []
        for key, inserted in cases:
            text = f"{BEFORE} {inserted} {AFTER}"
            start, end = len(BEFORE) + 1, len(BEFORE) + 1 + len(inserted)
            keys, matches = run(text)
            ranks.append(keys.index(key) + 1 if key in keys else 0)
            mine = [m for m in matches if m["source"]["key"] == key and m["start"] < end and m["end"] > start]
            if not mine:
                continue
            found += 1
            best = max(mine, key=lambda m: m["end"] - m["start"])
            typed += best["type"] in wanted
            overlap = max(0, min(end, best["end"]) - max(start, best["start"]))
            iou.append(overlap / (max(end, best["end"]) - min(start, best["start"])))
        n = len(cases)
        return {
            "cases": n,
            "retrieval": {
                "recall_at_1": round(sum(r == 1 for r in ranks) / n, 3),
                "recall_at_5": round(sum(0 < r <= 5 for r in ranks) / n, 3),
                "precision_at_5": round(sum(0 < r <= 5 for r in ranks) / (5 * n), 3),
                "mrr": round(sum(1 / r for r in ranks if r) / n, 3),
                "ndcg_at_5": round(sum(1 / math.log2(r + 1) for r in ranks if 0 < r <= 5) / n, 3),
            },
            "match_found": round(found / n, 3),
            "right_type_when_found": round(typed / found, 3) if found else None,
            "mean_localisation_iou": round(sum(iou) / len(iou), 3) if iou else None,
        }

    results = {name: evaluate([(k, write(s)) for k, s in picked], wanted) for name, (write, wanted) in CASES.items()}

    restated = []
    for start, text in RESTATED.items():
        key = next(d["key"] for d in docs if start in d["text"])
        restated.append((key, text))
    results["restated in new words, unattributed"] = evaluate(restated, {"unattributed-exact", "unattributed-close-paraphrase"})

    # a passage inside the reference list must not count against the writer
    flagged = 0
    for _key, sentence in picked[:30]:
        _keys, matches = run(f"{BEFORE} {AFTER}\n\nReferences\n\n[1] {sentence}")
        flagged += any(m["type"] not in EXPECTED_QUIET for m in matches)
    bibliography = {"cases": 30, "wrongly_needing_attention": flagged}

    negatives = {"cases": 0}
    cache = ROOT / "evaluation" / ".cache" / "raid_abstracts.jsonl"
    if cache.exists():
        humans = [r["generation"] for r in map(json.loads, cache.open(encoding="utf-8")) if r["model"] == "human"][:200]
        any_match = attention = 0
        for text in humans:
            _keys, matches = run(text[:6000])
            any_match += bool(matches)
            attention += any(m["type"] not in EXPECTED_QUIET for m in matches)
        negatives = {"cases": len(humans), "with_any_match": any_match, "needing_attention": attention,
                     "what": "human research abstracts that were not copied from the corpus"}

    out = {
        "corpus": {"documents": len(docs), "collection": "Wikipedia", "live_search": False},
        "note": "Recall holds only for sources in this corpus. Text from any other source cannot be found by this test.",
        "cases": results,
        "bibliography": bibliography,
        "negatives": negatives,
    }
    OUT.write_text(json.dumps(out, indent=1), encoding="utf-8")
    print(json.dumps(out, indent=1))


if __name__ == "__main__":
    main()
