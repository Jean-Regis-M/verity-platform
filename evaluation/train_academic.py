"""Train a candidate AI-text classifier on academic abstracts. It is never installed by this script.

    python evaluation/train_academic.py

Uses only data already in evaluation/.cache (run academic_validation.py once to create it).
Model: TF-IDF word 1-2 grams into logistic regression fitted by stochastic gradient descent,
with early stopping on a validation split. Calibration uses its own split; the test split is
read once, after every choice is made.

Outputs: data/benchmarks/academic_training.json, models/candidates/academic-abstracts-1.json.gz
"""

from __future__ import annotations

import gzip
import hashlib
import json
import platform
import random
import sys
import time
from collections import Counter
from datetime import UTC, datetime
from pathlib import Path

import numpy as np
import sklearn
from sklearn.feature_extraction.text import TfidfVectorizer
from sklearn.linear_model import SGDClassifier
from sklearn.metrics import log_loss, roc_auc_score

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "services" / "api"))
sys.path.insert(0, str(ROOT / "evaluation"))
from academic_validation import EPS, fit, intervals, measure, reliability, rounded, upper_bound  # noqa: E402
from train_detectors import CACHE, load_hc3, load_toefl  # noqa: E402

from verity.detection.ensemble import analyse, load_model  # noqa: E402
from verity.detection.features import normalise  # noqa: E402
from verity.text import words  # noqa: E402

OUT = ROOT / "data" / "benchmarks" / "academic_training.json"
ARTIFACT = ROOT / "models" / "candidates" / "academic-abstracts-1.json.gz"
SEED = 20261222
SPLITS = (("train", 60), ("validation", 70), ("calibration", 80), ("test", 100))
ALPHAS = (1e-6, 1e-5, 1e-4)
MAX_EPOCHS, PATIENCE, FEATURES = 60, 5, 20_000


def split_of(source: str) -> str:
    """By source id, so a human abstract and every machine version of it stay together."""
    value = int(hashlib.sha256(f"train-academic-{SEED}:{source}".encode()).hexdigest(), 16) % 100
    return next(name for name, limit in SPLITS if value < limit)


def load() -> tuple[list[dict], list[dict]]:
    """(clean abstracts in four splits, attacked copies of test abstracts)."""
    read = lambda name: [json.loads(line) for line in (CACHE / name).open(encoding="utf-8")]  # noqa: E731
    sample = [r for r in read("raid_sample.jsonl") if r["domain"] == "abstracts"]
    rows, attacked, seen = [], [], set()
    for row in read("raid_abstracts.jsonl") + sample:
        text = normalise((row["generation"] or "")[:6000])
        digest = hashlib.sha256(text.lower().encode()).hexdigest()
        if digest in seen or len(words(text)) < 80:
            continue
        seen.add(digest)
        item = {"text": text, "label": int(row["model"] != "human"), "source": row["source_id"], "model": row["model"],
                "split": split_of(row["source_id"])}
        if row.get("attack", "none") == "none":
            rows.append(item)
        elif item["split"] == "test":
            attacked.append(item)
    return rows, attacked


def train(texts, labels, val_texts, val_labels) -> tuple[TfidfVectorizer, SGDClassifier, list[dict], float]:
    vectoriser = TfidfVectorizer(ngram_range=(1, 2), min_df=2, max_features=FEATURES, sublinear_tf=True)
    x, val = vectoriser.fit_transform(texts), vectoriser.transform(val_texts)
    y = np.array(labels)
    best = None
    runs = []
    for alpha in ALPHAS:
        model = SGDClassifier(loss="log_loss", alpha=alpha, random_state=SEED)
        rng = np.random.default_rng(SEED)
        history, lowest, waited, kept = [], float("inf"), 0, None
        for epoch in range(1, MAX_EPOCHS + 1):
            order = rng.permutation(len(y))
            for start in range(0, len(y), 32):
                index = order[start : start + 32]
                model.partial_fit(x[index], y[index], classes=[0, 1])
            losses = {"epoch": epoch, "train_loss": round(float(log_loss(y, model.predict_proba(x))), 5),
                      "validation_loss": round(float(log_loss(val_labels, model.predict_proba(val))), 5)}
            history.append(losses)
            if losses["validation_loss"] < lowest - 1e-4:
                lowest, waited = losses["validation_loss"], 0
                kept = (model.coef_.copy(), model.intercept_.copy(), epoch)
            else:
                waited += 1
                if waited >= PATIENCE:
                    break
        model.coef_, model.intercept_ = kept[0], kept[1]
        runs.append({"alpha": alpha, "best_epoch": kept[2], "best_validation_loss": round(lowest, 5), "history": history})
        if best is None or lowest < best[0]:
            best = (lowest, model, alpha)
    return vectoriser, best[1], runs, best[2]


def main() -> None:
    started = time.perf_counter()
    rows, attacked = load()
    part = {name: [r for r in rows if r["split"] == name] for name, _ in SPLITS}
    texts = {name: [r["text"] for r in part[name]] for name in part}
    y = {name: np.array([r["label"] for r in part[name]]) for name in part}
    vectoriser, model, runs, alpha = train(texts["train"], y["train"], texts["validation"], y["validation"])
    signal = lambda t: model.predict_proba(vectoriser.transform(t))[:, 1]  # noqa: E731

    # calibration: method chosen by 5-fold log loss inside the calibration split
    p_cal = signal(texts["calibration"])
    fold = np.array([int(hashlib.sha256(r["source"].encode()).hexdigest(), 16) % 5 for r in part["calibration"]])
    cross = {}
    for method in ("none", "temperature", "platt", "isotonic"):
        held = np.empty(len(p_cal))
        for k in range(5):
            held[fold == k] = fit(method, p_cal[fold != k], y["calibration"][fold != k])(p_cal[fold == k])
        cross[method] = round(float(log_loss(y["calibration"], np.clip(held, EPS, 1 - EPS))), 4)
    chosen = min(cross, key=cross.get)
    calibrate = fit(chosen, p_cal, y["calibration"])
    # "elevated" threshold: at most 1% of human calibration abstracts above it
    humans_cal = np.asarray(calibrate(p_cal))[y["calibration"] == 0]
    threshold = float(np.quantile(humans_cal, 0.99))

    test, truth = part["test"], y["test"]
    q = np.asarray(calibrate(signal(texts["test"])))
    flagged = q > threshold
    point, interval = measure(truth, q, flagged), intervals(test, truth, q, flagged)

    production = load_model()
    old = []
    for r in test:
        usable = [d for d in analyse(r["text"], None, production)["detectors"] if d["calibrated"] is not None]
        old.append(usable[0]["calibrated"])
    old = np.array(old)

    def share_flagged(items: list[str]) -> dict:
        values = np.asarray(calibrate(signal(items)))
        return {"n": len(items), "share_elevated": round(float((values > threshold).mean()), 4),
                "mean_signal": round(float(values.mean()), 4)}

    toefl = [normalise(r["text"]) for r in load_toefl()]
    hc3 = load_hc3()
    shift = {
        "non-native essays (human)": share_flagged(toefl),
        "HC3 answers, human (not academic)": share_flagged([normalise(r["text"]) for r in hc3 if not r["label"]]),
        "HC3 answers, ChatGPT (not academic)": share_flagged([normalise(r["text"]) for r in hc3 if r["label"]]),
        "attacked machine abstracts": share_flagged([r["text"] for r in attacked if r["label"]]) if any(r["label"] for r in attacked) else None,
    }

    # unseen generator: retrain without it, then ask how many of its test abstracts are still found
    unseen = {}
    for generator in sorted({r["model"] for r in rows} - {"human"}):
        keep = [r for r in part["train"] if r["model"] != generator]
        keep_val = [r for r in part["validation"] if r["model"] != generator]
        held = [r["text"] for r in test if r["model"] == generator]
        if not held:
            continue
        v2, m2, _, _ = train([r["text"] for r in keep], [r["label"] for r in keep],
                             [r["text"] for r in keep_val], [r["label"] for r in keep_val])
        scores = m2.predict_proba(v2.transform(held))[:, 1]
        with_it = signal(held)
        unseen[generator] = {"n": len(held), "share_at_0.5_when_trained_on_it": round(float((with_it >= 0.5).mean()), 4),
                             "share_at_0.5_when_unseen": round(float((scores >= 0.5).mean()), 4)}

    # mixed origin: half a human abstract joined to half a machine one. Synthetic splices, not real AI editing.
    rng = random.Random(SEED)
    half = lambda t, first: " ".join(t.split(". ")[: len(t.split(". ")) // 2] if first else t.split(". ")[len(t.split(". ")) // 2 :])  # noqa: E731
    people = [r["text"] for r in test if not r["label"]]
    machines = [r["text"] for r in test if r["label"]]
    mixed = [half(rng.choice(people), True) + ". " + half(rng.choice(machines), False) for _ in range(200)]
    mixed_values = np.asarray(calibrate(signal(mixed)))

    humans, false_flags = int((truth == 0).sum()), int(flagged[truth == 0].sum())
    criteria = [
        ("C1", upper_bound(false_flags, humans), upper_bound(false_flags, humans) <= 0.05),
        ("C2", point["ece"], point["ece"] <= 0.05 and interval["ece"][1] <= 0.08),
        ("C3", interval["roc_auc"][0], interval["roc_auc"][0] >= 0.90),
        ("C4", point["detection_rate_elevated"], point["detection_rate_elevated"] >= 0.5),
        ("C5", upper_bound(int(round(shift["non-native essays (human)"]["share_elevated"] * len(toefl))), len(toefl)),
         upper_bound(int(round(shift["non-native essays (human)"]["share_elevated"] * len(toefl))), len(toefl)) <= 0.05),
        ("C6", min(humans, int((truth == 1).sum())), min(humans, int((truth == 1).sum())) >= 300),
        ("C7", 1, False),
    ]

    artifact = {"name": "academic-abstracts-1", "status": "candidate: never deployed", "vocabulary": sorted(vectoriser.vocabulary_, key=vectoriser.vocabulary_.get),
                "idf": [round(float(v), 6) for v in vectoriser.idf_], "coefficients": [round(float(v), 6) for v in model.coef_[0]],
                "intercept": float(model.intercept_[0]), "ngram_range": [1, 2], "sublinear_tf": True,
                "calibration": chosen, "elevated_threshold": threshold}
    ARTIFACT.parent.mkdir(parents=True, exist_ok=True)
    ARTIFACT.write_bytes(gzip.compress(json.dumps(artifact, separators=(",", ":")).encode(), mtime=0))

    data_hash = hashlib.sha256("".join(sorted(f"{r['split']}|{r['source']}|{r['text']}" for r in rows)).encode()).hexdigest()
    result = {
        "experiment": f"academic-abstracts-1-{data_hash[:8]}",
        "generated_at": datetime.now(UTC).isoformat(timespec="seconds"),
        "kind": "training from scratch of a linear classifier; no neural network was fine-tuned",
        "dataset": {"sha256": data_hash, "source": "RAID abstracts (MIT licence); labels by the RAID authors",
                    "splits": {n: {"human": int((y[n] == 0).sum()), "machine": int((y[n] == 1).sum())} for n in part},
                    "generators": dict(Counter(r["model"] for r in rows))},
        "configuration": {"features": f"TF-IDF word 1-2 grams, at most {FEATURES}", "optimiser": "SGD, log loss, batches of 32",
                          "alphas_tried": list(ALPHAS), "alpha_chosen": alpha, "max_epochs": MAX_EPOCHS, "patience": PATIENCE, "seed": SEED},
        "environment": {"python": platform.python_version(), "scikit_learn": sklearn.__version__, "numpy": np.__version__,
                        "processor": platform.processor(), "gpu": "none"},
        "training_runs": runs,
        "calibration": {"cross_validated_log_loss": cross, "chosen": chosen, "elevated_threshold": round(threshold, 4)},
        "test": {"metrics": rounded(point), "intervals": interval, "reliability": reliability(truth, q),
                 "production_stylometry_same_rows": {"roc_auc": round(float(roc_auc_score(truth, old)), 4)}},
        "shift": shift,
        "unseen_generator": unseen,
        "mixed_origin_splices": {"n": len(mixed), "share_elevated": round(float((mixed_values > threshold).mean()), 4),
                                 "share_between_0.2_and_0.8": round(float(((mixed_values > 0.2) & (mixed_values < 0.8)).mean()), 4),
                                 "note": "Synthetic splices. The model gives one score per text and cannot say which part is which."},
        "criteria": [{"id": i, "value": round(float(v), 4), "passed": bool(ok)} for i, v, ok in criteria],
        "artifact": {"path": ARTIFACT.relative_to(ROOT).as_posix(), "sha256": hashlib.sha256(ARTIFACT.read_bytes()).hexdigest(),
                     "bytes": ARTIFACT.stat().st_size},
        "seconds": round(time.perf_counter() - started, 1),
    }
    OUT.write_text(json.dumps(result, indent=1), encoding="utf-8")
    print(json.dumps({k: result[k] for k in ("experiment", "dataset", "calibration", "shift", "unseen_generator",
                                             "mixed_origin_splices", "criteria", "artifact", "seconds")}, indent=1))
    print(result["test"]["metrics"], result["test"]["production_stylometry_same_rows"])


if __name__ == "__main__":
    main()
