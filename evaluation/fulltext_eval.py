"""Evaluate the deployed server detector on full papers, theses and mixed-authorship passages.

    python evaluation/fetch_fulltext.py && python evaluation/generate_mixed.py
    python evaluation/fulltext_eval.py

Writes data/benchmarks/fulltext_evaluation.json (figures only, no text). Only the stylometry signal runs in
Python; the in-browser language-model signal is not measured here.
"""

from __future__ import annotations

import json
import sys
from collections import Counter, defaultdict
from pathlib import Path

from sklearn.metrics import average_precision_score, precision_recall_fscore_support, roc_auc_score

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "services" / "api"))

from verity.detection.ensemble import MIN_WORDS, analyse, load_model  # noqa: E402
from verity.text import paragraphs, words  # noqa: E402

CACHE = ROOT / "evaluation" / ".cache"
OUT = ROOT / "data" / "benchmarks" / "fulltext_evaluation.json"
MODEL = load_model()
THRESHOLD = MODEL["ensemble"]["thresholds"]["high"]


def score(text: str) -> tuple[float | None, str]:
    result = analyse(text, None, MODEL)
    stylometry = result["detectors"][0]
    return stylometry["calibrated"], result["assessment"]["label"]


def rate(flags: list[bool]) -> dict:
    """Share over the threshold with a 95% Wilson interval."""
    n, k, z = len(flags), sum(flags), 1.96
    if not n:
        return {"n": 0}
    p = k / n
    centre, half = p + z * z / (2 * n), z * ((p * (1 - p) + z * z / (4 * n)) / n) ** 0.5
    return {"n": n, "over_threshold": k, "share": round(p, 4),
            "interval_95": [round(max(0, (centre - half) / (1 + z * z / n)), 4), round((centre + half) / (1 + z * z / n), 4)]}


def grouped(rows: list[dict], key: str) -> dict:
    groups = defaultdict(list)
    for r in rows:
        groups[r[key]].append(r["score"] >= THRESHOLD)
    return {str(k): rate(v) for k, v in sorted(groups.items(), key=lambda kv: str(kv[0]))}


def human() -> dict:
    documents, sections, chunks, labels = [], [], [], Counter()
    for path in sorted((CACHE / "fulltext").glob("*.json")):
        d = json.loads(path.read_text(encoding="utf-8"))
        meta = {"type": d["type"], "discipline": d["discipline"].split(",")[0]}  # first HAL domain code
        text = "\n\n".join(s["text"] for s in d["sections"])
        value, label = score(text)
        if value is None:
            continue
        labels[label] += 1
        documents.append(meta | {"score": value, "words": len(words(text))})
        for s in d["sections"]:
            if s["kind"] != "whole" and len(words(s["text"])) >= MIN_WORDS:
                sections.append(meta | {"section": s["kind"], "score": score(s["text"])[0]})
        for p in paragraphs(text):
            n = len(words(p.text))
            if n >= MIN_WORDS:
                length = "80-149" if n < 150 else "150-299" if n < 300 else "300+"
                chunks.append(meta | {"length": length, "score": score(p.text)[0]})
    return {
        "note": "All text is human-written (published before 2022), so every passage over the threshold is a false alarm.",
        "documents": {"all": rate([r["score"] >= THRESHOLD for r in documents]), "by_type": grouped(documents, "type"),
                      "by_discipline": grouped(documents, "discipline"), "labels_shown_to_a_user": dict(labels)},
        "sections": {"by_section": grouped(sections, "section")},
        "passages": {"all": rate([r["score"] >= THRESHOLD for r in chunks]), "by_type": grouped(chunks, "type"),
                     "by_length_words": grouped(chunks, "length")},
    }


def mixed() -> dict:
    path = CACHE / "fulltext_mixed.jsonl"
    if not path.exists():
        return {"status": "not run"}
    rows = [json.loads(line) for line in path.open(encoding="utf-8")]
    for r in rows:
        r["score"] = score(r["text"])[0] if len(words(r["text"])) >= MIN_WORDS else None
    usable = [r for r in rows if r["score"] is not None]
    pair = [r for r in usable if r["category"] in ("entirely human", "entirely AI")]
    truth = [r["category"] == "entirely AI" for r in pair]
    scores = [r["score"] for r in pair]
    precision, recall, f1, _ = precision_recall_fscore_support(truth, [s >= THRESHOLD for s in scores], average="binary", zero_division=0)
    return {
        "generators": sorted({r["model"] for r in rows}),
        "too_short_to_score": len(rows) - len(usable),
        "over_threshold_by_category": grouped(usable, "category"),
        "over_threshold_by_generator_and_category": {m: grouped([r for r in usable if r["model"] == m], "category") for m in sorted({r["model"] for r in rows})},
        "entirely_human_vs_entirely_AI": {
            "n_human": truth.count(False), "n_ai": truth.count(True),
            "precision": round(float(precision), 4), "recall": round(float(recall), 4), "f1": round(float(f1), 4),
            "roc_auc": round(float(roc_auc_score(truth, scores)), 4), "pr_auc": round(float(average_precision_score(truth, scores)), 4),
        },
        "not_evaluated": ["AI substantially revised by humans (needs human revisers)", "languages other than English",
                          "large commercial assistants", "tables and equations (removed at extraction)"],
    }


def main() -> None:
    OUT.write_text(json.dumps({"detector": "stylometry", "version": MODEL["detectors"]["stylometry"]["version"], "threshold": THRESHOLD,
                               "human_corpus": human(), "mixed_authorship": mixed()}, indent=1), encoding="utf-8")
    print(OUT.read_text(encoding="utf-8"))


if __name__ == "__main__":
    main()
