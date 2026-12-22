"""Reproducible checks of similarity retrieval, rewriting safety and latency.

    python evaluation/evaluate_engines.py

Writes data/benchmarks/engine_results.json.
"""

from __future__ import annotations

import gzip
import json
import platform
import random
import statistics
import sys
import time
import tracemalloc
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "services" / "api"))
from verity.detection import ensemble  # noqa: E402
from verity.similarity.corpus import Corpus  # noqa: E402
from verity.similarity.engine import analyse  # noqa: E402
from verity.text import sentences, words  # noqa: E402
from verity.writing.humanize import rewrite  # noqa: E402

SEED = 20261222
FILLER = (
    "My neighbour repairs old bicycles on the weekend and keeps the spare chains in a biscuit tin. "
    "Last spring we painted the fence a colour that neither of us would choose again. "
)
SWAPS = {"the": "this", "is": "remains", "are": "remain", "and": "plus", "of": "from", "in": "within", "to": "toward"}


def light_edit(text: str, rng: random.Random) -> str:
    out = text.split()
    for i in range(3, len(out), 9):
        out[i] = SWAPS.get(out[i].lower(), rng.choice(["notably", "often", "indeed"]))
    return " ".join(out)


def reorder(text: str, _rng: random.Random) -> str:
    """Move a trailing clause to the front of each sentence: a crude structural paraphrase."""
    result = []
    for s in sentences(text):
        parts = s.text.rstrip(".").split(", ", 1)
        result.append((f"{parts[1]}, {parts[0]}" if len(parts) == 2 else s.text.rstrip(".")) + ".")
    return " ".join(result)


def similarity_benchmark() -> dict:
    rng = random.Random(SEED)
    corpus = Corpus()
    corpus.load_jsonl(ROOT / "data" / "corpus" / "seed.jsonl.gz")
    with gzip.open(ROOT / "data" / "corpus" / "seed.jsonl.gz", "rt", encoding="utf-8") as handle:
        docs = [json.loads(line) for line in handle]
    passages = []
    for doc in docs:
        sents = [s.text for s in sentences(doc["text"]) if 18 <= len(words(s.text)) <= 45 and "=" not in s.text and "\n" not in s.text]
        if len(sents) >= 2:
            start = rng.randrange(len(sents) - 1)
            passages.append((doc["key"], " ".join(sents[start : start + 2])))
    passages = rng.sample(passages, min(50, len(passages)))

    results = []
    for kind, transform in (("verbatim", lambda t, r: t), ("light word substitutions", light_edit), ("clause reordering", reorder)):
        hits = reported = correct = 0
        times = []
        for key, passage in passages:
            planted = transform(passage, rng)
            text = FILLER + planted + " " + FILLER
            started = time.perf_counter()
            found = analyse(text, [(s, "corpus") for s in corpus.candidates(text)])
            times.append((time.perf_counter() - started) * 1000)
            start, end = len(FILLER), len(FILLER) + len(planted)
            good = [m for m in found["matches"] if m["source"]["key"] == key and m["start"] < end and m["end"] > start]
            hits += bool(good)
            reported += len(found["matches"])
            correct += sum(m["start"] < end and m["end"] > start for m in found["matches"])
        results.append({
            "kind": kind, "recall": round(hits / len(passages), 4),
            "precision": round(correct / reported, 4) if reported else 0.0,
            "median_ms": round(statistics.median(times), 1),
        })
    # negatives: unrelated prose must not match anything
    false_alarms = sum(bool(analyse(FILLER * 3, [(s, "corpus") for s in corpus.candidates(FILLER * 3)])["matches"]) for _ in range(1))
    return {"corpus_documents": len(docs), "cases": len(passages), "results": results,
            "unrelated_text_false_alarms": false_alarms}


REWRITE_CASES = [
    "It is important to note that the trial enrolled 412 patients in order to test the drug (Lee, 2021).",
    "Furthermore, the sensor is able to operate at -40 °C. Furthermore, it does not require calibration.",
    "The report states that “results may not generalise” [4]; however, the authors utilize a very small sample from 2019.",
    "In today's world, the World Health Organization plays a crucial role — although it cannot enforce its guidance — in public health.",
    "We conducted an investigation of the data due to the fact that 3.5% of records were missing, and we do not know why.",
    "The model was evaluated prior to deployment; the evaluation covered accuracy, latency, fairness and cost across every supported region.",
    "Students can't submit after 5 p.m. on Friday. The equation $E = mc^2$ is not affected by this rule, see https://example.org/policy.",
    "A large number of researchers leverage this method; it is, in order to be precise, not the only approach available to NASA engineers.",
    "Smith et al. (2018) delve into a myriad of factors that are indicative of risk, which should not be read as proof of causation.",
    "The committee was able to make a decision in the event that each and every member attended the meeting held in Ankara.",
]


def rewriting_benchmark() -> dict:
    goals = ["clarity", "academic", "concise", "simplify", "professional"]
    runs = changed = preserved = edits = 0
    protected_total = protected_kept = 0
    for case in REWRITE_CASES:
        for goal in goals:
            out = rewrite(case, goal=goal, level="extensive")
            runs += 1
            changed += out["revised"] != out["original"]
            edits += len(out["edits"])
            preserved += out["validation"]["verdict"] != "fail"
            for span in out["protected"]:
                protected_total += 1
                protected_kept += case[span["start"] : span["end"]] in out["revised"]
    return {"cases": len(REWRITE_CASES), "results": [
        {"name": "Rewrite runs (10 passages × 5 objectives)", "value": str(runs)},
        {"name": "Runs that changed the text", "value": f"{changed}/{runs}"},
        {"name": "Runs with no failed preservation check", "value": f"{preserved}/{runs}"},
        {"name": "Protected spans kept byte for byte", "value": f"{protected_kept}/{protected_total}"},
        {"name": "Edits proposed", "value": str(edits)},
    ]}


def latency() -> dict:
    text = " ".join(REWRITE_CASES) * 5  # about 1,000 words
    model = ensemble.load_model()
    out = {"words": len(words(text))}
    for name, call in (("rewrite", lambda: rewrite(text, level="extensive")), ("ai_analysis", lambda: ensemble.analyse(text, None, model))):
        times = []
        for _ in range(5):
            started = time.perf_counter()
            call()
            times.append((time.perf_counter() - started) * 1000)
        out[f"{name}_median_ms"] = round(statistics.median(times), 1)
    return out


def main() -> None:
    tracemalloc.start()
    report = {"similarity": similarity_benchmark(), "rewriting": rewriting_benchmark()}
    report["peak_python_memory_mb"] = round(tracemalloc.get_traced_memory()[1] / 1e6, 1)
    tracemalloc.stop()
    report["latency"] = latency()
    report["machine"] = f"{platform.system()} {platform.machine()}, {platform.processor()}"
    (ROOT / "data" / "benchmarks" / "engine_results.json").write_text(json.dumps(report, indent=1), encoding="utf-8")
    print(json.dumps(report, indent=1))


if __name__ == "__main__":
    main()
