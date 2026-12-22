"""Test the production detector on academic abstracts, following docs/validation/MODEL_VALIDATION_PROTOCOL.md.

    python evaluation/academic_validation.py

Nothing is retrained and model.json is not touched. Downloaded text stays in evaluation/.cache.
Output: data/benchmarks/academic_validation.json
"""

from __future__ import annotations

import hashlib
import json
import random
import sys
import time
from datetime import UTC, datetime
from pathlib import Path

import httpx
import numpy as np
from sklearn.isotonic import IsotonicRegression
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import average_precision_score, log_loss, roc_auc_score

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "services" / "api"))
sys.path.insert(0, str(ROOT / "evaluation"))
from train_detectors import CACHE, SEED, LanguageModel, load_toefl  # noqa: E402

from verity.detection.ensemble import MODEL_PATH, analyse, load_model  # noqa: E402
from verity.detection.features import normalise  # noqa: E402
from verity.text import words  # noqa: E402

OUT = ROOT / "data" / "benchmarks" / "academic_validation.json"
PER_CLASS = 900
EPS = 1e-6


def fetch_rows(where: str, wanted: int) -> list[dict]:
    """Rows of RAID matching a filter, taken from evenly spaced offsets."""
    url = "https://datasets-server.huggingface.co/filter"
    base = {"dataset": "liamdugan/raid", "config": "raid", "split": "train", "where": where}
    out: list[dict] = []
    with httpx.Client(timeout=120) as client:
        def get(offset: int) -> dict:
            for attempt in range(8):
                response = client.get(url, params={**base, "offset": offset, "length": 100})
                if response.status_code == 200:
                    return response.json()
                time.sleep(5 * (attempt + 1))
            raise RuntimeError(f"RAID filter failed: {response.status_code} {response.text[:200]}")

        total = get(0)["num_rows_total"]
        pages = min((wanted + 99) // 100, (total + 99) // 100)
        for page in range(pages):
            offset = page * max(100, total // max(1, pages))
            out += [r["row"] for r in get(min(offset, max(0, total - 100)))["rows"]]
            time.sleep(0.5)
    return out


def load_abstracts() -> list[dict]:
    cached = CACHE / "raid_abstracts.jsonl"
    if not cached.exists():
        clean = "\"domain\"='abstracts' AND \"attack\"='none' AND "
        rows = fetch_rows(clean + "\"model\"='human'", PER_CLASS) + fetch_rows(clean + "\"model\"<>'human'", PER_CLASS)
        with cached.open("w", encoding="utf-8") as handle:
            for row in rows:
                handle.write(json.dumps({k: row[k] for k in ("source_id", "model", "generation")}) + "\n")
    used = {json.loads(line)["source_id"] for line in (CACHE / "raid_sample.jsonl").open(encoding="utf-8")}
    seen: set[str] = set()
    out = []
    for line in cached.open(encoding="utf-8"):
        row = json.loads(line)
        text = (row["generation"] or "")[:6000]
        digest = hashlib.sha256(" ".join(text.lower().split()).encode()).hexdigest()
        if row["source_id"] in used or digest in seen or len(words(text)) < 80:
            continue
        seen.add(digest)
        side = int(hashlib.sha256(f"academic-{SEED}:{row['source_id']}".encode()).hexdigest(), 16) % 2
        out.append({"text": text, "label": int(row["model"] != "human"), "source": row["source_id"],
                    "model": row["model"], "split": "calibration" if side == 0 else "test", "words": len(words(text))})
    return out


def score(rows: list[dict], lm: LanguageModel, model: dict) -> None:
    for index, row in enumerate(rows):
        raw = lm.scores(normalise(row["text"]))
        row["lm"] = raw
        for name, browser in (("server-only", None), ("with-browser-model", raw)):
            result = analyse(row["text"], browser, model)
            a = result["assessment"]
            # the headline number is withheld when the app abstains, so metrics use the weighted signal
            usable = [d for d in result["detectors"] if d["calibrated"] is not None]
            weights = [max(0.01, d["measured"].get("auroc", 0.5) - 0.5) for d in usable]
            row[name] = sum(d["calibrated"] * w for d, w in zip(usable, weights, strict=True)) / sum(weights)
            row[name + ":label"] = a["label"]
        if index % 200 == 0:
            print(f"scored {index}/{len(rows)}", flush=True)


def logit(p: np.ndarray) -> np.ndarray:
    p = np.clip(p, EPS, 1 - EPS)
    return np.log(p / (1 - p))


def fit(method: str, p: np.ndarray, y: np.ndarray):
    """A function mapping the model's signal to a calibrated probability, fitted on p, y."""
    if method == "none":
        return lambda q: q
    if method == "temperature":
        grid = np.exp(np.linspace(np.log(0.05), np.log(20), 600))
        best = min(grid, key=lambda t: log_loss(y, np.clip(1 / (1 + np.exp(-logit(p) / t)), EPS, 1 - EPS)))
        return lambda q: 1 / (1 + np.exp(-logit(q) / best))
    if method == "platt":
        model = LogisticRegression(C=1e6, max_iter=5000).fit(logit(p)[:, None], y)
        return lambda q: model.predict_proba(logit(q)[:, None])[:, 1]
    iso = IsotonicRegression(y_min=0, y_max=1, out_of_bounds="clip").fit(p, y)
    return lambda q: iso.predict(q)


def ece(y: np.ndarray, p: np.ndarray, bins: int = 10) -> float:
    index = np.minimum((p * bins).astype(int), bins - 1)
    return float(sum((index == b).mean() * abs(y[index == b].mean() - p[index == b].mean()) for b in range(bins) if (index == b).any()))


def adaptive_ece(y: np.ndarray, p: np.ndarray, bins: int = 10) -> float:
    order = np.argsort(p, kind="stable")
    return float(sum(len(part) / len(p) * abs(y[part].mean() - p[part].mean()) for part in np.array_split(order, bins) if len(part)))


def reliability(y: np.ndarray, p: np.ndarray, bins: int = 10) -> list[dict]:
    index = np.minimum((p * bins).astype(int), bins - 1)
    return [{"from": b / bins, "to": (b + 1) / bins, "n": int((index == b).sum()),
             "mean_signal": round(float(p[index == b].mean()), 4), "share_ai": round(float(y[index == b].mean()), 4)}
            for b in range(bins) if (index == b).any()]


def measure(y: np.ndarray, p: np.ndarray, flagged: np.ndarray) -> dict:
    predicted = p >= 0.5
    tp, fp = int((predicted & (y == 1)).sum()), int((predicted & (y == 0)).sum())
    fn, tn = int((~predicted & (y == 1)).sum()), int((~predicted & (y == 0)).sum())
    precision = tp / max(1, tp + fp)
    recall = tp / max(1, tp + fn)
    return {
        "accuracy": (tp + tn) / len(y), "precision": precision, "recall": recall,
        "specificity": tn / max(1, tn + fp), "f1": 2 * precision * recall / max(EPS, precision + recall),
        "roc_auc": float(roc_auc_score(y, p)), "pr_auc": float(average_precision_score(y, p)),
        "false_positive_rate": fp / max(1, fp + tn), "false_negative_rate": fn / max(1, fn + tp),
        "brier": float(np.mean((p - y) ** 2)), "log_loss": float(log_loss(y, np.clip(p, EPS, 1 - EPS))),
        "ece": ece(y, p), "adaptive_ece": adaptive_ece(y, p),
        "false_positive_rate_elevated": float(flagged[y == 0].mean()),
        "detection_rate_elevated": float(flagged[y == 1].mean()),
    }


def upper_bound(successes: int, n: int) -> float:
    """Upper end of the 95% Wilson interval; a bootstrap would give 0 when nothing was observed."""
    z, p = 1.96, successes / n
    return float((p + z * z / (2 * n) + z * np.sqrt(p * (1 - p) / n + z * z / (4 * n * n))) / (1 + z * z / n))


def intervals(rows: list[dict], y: np.ndarray, p: np.ndarray, flagged: np.ndarray, rounds: int = 1000) -> dict:
    groups: dict[str, list[int]] = {}
    for i, row in enumerate(rows):
        groups.setdefault(row["source"], []).append(i)
    keys = list(groups)
    rng = random.Random(SEED)
    samples: list[dict] = []
    for _ in range(rounds):
        index = np.array([i for key in rng.choices(keys, k=len(keys)) for i in groups[key]])
        if len(set(y[index].tolist())) == 2:
            samples.append(measure(y[index], p[index], flagged[index]))
    return {k: [round(float(np.quantile([s[k] for s in samples], q)), 4) for q in (0.025, 0.975)] for k in samples[0]}


def rounded(metrics: dict) -> dict:
    return {k: round(float(v), 4) for k, v in metrics.items()}


def perturbations() -> dict:
    return {
        "PDF line breaks": lambda t: "\n".join(t[i : i + 80] for i in range(0, len(t), 80)),
        "curly quotation marks": lambda t: t.replace('"', "“").replace("'", "’"),
        "citation markers added": lambda t: t.replace(". ", " [1]. ", 3),
        "inline formula added": lambda t: t.replace(". ", " (where y = 2x + 1). ", 1),
    }


def main() -> None:
    CACHE.mkdir(parents=True, exist_ok=True)
    model = load_model()
    rows = load_abstracts()
    toefl = load_toefl()
    for row in toefl:
        row["source"] = hashlib.sha256(row["text"].encode()).hexdigest()
    lm = LanguageModel()
    score(rows, lm, model)
    score(toefl, lm, model)

    calibration = [r for r in rows if r["split"] == "calibration"]
    test = [r for r in rows if r["split"] == "test"]
    y_cal = np.array([r["label"] for r in calibration])
    y = np.array([r["label"] for r in test])
    configurations = {}
    for name in ("server-only", "with-browser-model"):
        p_cal = np.array([r[name] for r in calibration])
        p = np.array([r[name] for r in test])
        flagged = np.array([r[name + ":label"] == "elevated" for r in test])

        # choose the method by 5-fold log loss on the calibration half, never on test
        fold = np.array([int(hashlib.sha256(r["source"].encode()).hexdigest(), 16) % 5 for r in calibration])
        methods = ("none", "temperature", "platt", "isotonic")
        cv = {}
        for method in methods:
            held = np.empty(len(p_cal))
            for k in range(5):
                held[fold == k] = fit(method, p_cal[fold != k], y_cal[fold != k])(p_cal[fold == k])
            cv[method] = round(float(log_loss(y_cal, np.clip(held, EPS, 1 - EPS))), 4)
        chosen = min(cv, key=cv.get)

        table = {}
        for method in methods:
            q = np.asarray(fit(method, p_cal, y_cal)(p))
            table[method] = {"metrics": rounded(measure(y, q, flagged)), "reliability": reliability(y, q)}
        q = np.asarray(fit(chosen, p_cal, y_cal)(p))

        humans, machines = y == 0, y == 1
        by_model = {
            m: {"n": sum(r["model"] == m for r in test),
                "mean_signal": round(float(np.mean([r[name] for r in test if r["model"] == m])), 4),
                "share_elevated": round(float(np.mean([r[name + ":label"] == "elevated" for r in test if r["model"] == m])), 4)}
            for m in sorted({r["model"] for r in test})}
        cuts = np.quantile([r["words"] for r in test], [1 / 3, 2 / 3])
        third = np.searchsorted(cuts, [r["words"] for r in test], side="left")
        by_length = {}
        for number, label in enumerate(("shortest third", "middle third", "longest third")):
            index = third == number
            by_length[label] = {"n": int(index.sum()), **rounded(measure(y[index], p[index], flagged[index]))}

        toefl_flagged = sum(r[name + ":label"] == "elevated" for r in toefl)
        configurations[name] = {
            "chosen_method": chosen,
            "cross_validated_log_loss": cv,
            "methods": table,
            "intervals_uncalibrated": intervals(test, y, p, flagged),
            "intervals_chosen": intervals(test, y, q, flagged),
            "confusion_at_0.5": {"human_as_human": int((humans & (p < 0.5)).sum()), "human_as_ai": int((humans & (p >= 0.5)).sum()),
                                 "ai_as_human": int((machines & (p < 0.5)).sum()), "ai_as_ai": int((machines & (p >= 0.5)).sum())},
            "labels": {label: {"human": sum(r[name + ":label"] == label and not r["label"] for r in test),
                               "ai": sum(r[name + ":label"] == label and r["label"] for r in test)}
                       for label in sorted({r[name + ":label"] for r in test})},
            "by_generator": by_model,
            "by_length": by_length,
            "non_native_essays": {"n": len(toefl), "flagged_elevated": toefl_flagged,
                                  "upper_bound": round(upper_bound(toefl_flagged, len(toefl)), 4),
                                  "share_at_or_above_0.5": round(float(np.mean([r[name] >= 0.5 for r in toefl])), 4)},
        }

        interval = configurations[name]["intervals_chosen"]
        point = table[chosen]["metrics"]
        false_flags, n_human = int(flagged[humans].sum()), int(humans.sum())
        criteria = [
            ("C1", "False positives on human abstracts at “elevated”, upper bound ≤ 5%", upper_bound(false_flags, n_human), upper_bound(false_flags, n_human) <= 0.05),
            ("C2", "Calibration error ≤ 0.05 with upper bound ≤ 0.08", point["ece"], point["ece"] <= 0.05 and interval["ece"][1] <= 0.08),
            ("C3", "ROC-AUC lower bound ≥ 0.90", interval["roc_auc"][0], interval["roc_auc"][0] >= 0.90),
            ("C4", "At least 50% of machine abstracts reach “elevated”", point["detection_rate_elevated"], point["detection_rate_elevated"] >= 0.5),
            ("C5", "False positives on non-native essays, upper bound ≤ 5%", upper_bound(toefl_flagged, len(toefl)), upper_bound(toefl_flagged, len(toefl)) <= 0.05),
            ("C6", "At least 300 human and 300 machine test samples", min(n_human, int(machines.sum())), min(n_human, int(machines.sum())) >= 300),
            ("C7", "Three academic document types with 200 human samples each", 1, False),
        ]
        configurations[name]["criteria"] = [{"id": i, "criterion": c, "value": round(float(v), 4), "passed": bool(ok)} for i, c, v, ok in criteria]

    # robustness: how far harmless changes move the signal, on a fixed sample of test abstracts
    sample = random.Random(SEED).sample(test, min(150, len(test)))
    robustness = {}
    for title, change in perturbations().items():
        moved = [{"text": change(r["text"])} for r in sample]
        score(moved, lm, model)
        robustness[title] = {
            name: {"mean_absolute_change": round(float(np.mean([abs(a[name] - b[name]) for a, b in zip(moved, sample, strict=True)])), 4),
                   "label_changed": round(float(np.mean([a[name + ":label"] != b[name + ":label"] for a, b in zip(moved, sample, strict=True)])), 4)}
            for name in ("server-only", "with-browser-model")}

    passed = all(c["passed"] for conf in configurations.values() for c in conf["criteria"])
    result = {
        "generated_at": datetime.now(UTC).isoformat(timespec="seconds"),
        "protocol": "docs/validation/MODEL_VALIDATION_PROTOCOL.md",
        "model_version": model["version"],
        "model_sha256": hashlib.sha256(MODEL_PATH.read_bytes()).hexdigest(),
        "stage": "C" if passed else "A",
        "data": {split: {"human": sum(r["split"] == split and not r["label"] for r in rows), "ai": sum(r["split"] == split and r["label"] for r in rows)}
                 for split in ("calibration", "test")},
        "configurations": configurations,
        "robustness": robustness,
    }
    OUT.write_text(json.dumps(result, indent=1), encoding="utf-8")
    print(json.dumps({"stage": result["stage"], "data": result["data"],
                      **{n: {"chosen": c["chosen_method"], "criteria": [(x["id"], x["value"], x["passed"]) for x in c["criteria"]],
                             "uncalibrated": c["methods"]["none"]["metrics"], "calibrated": c["methods"][c["chosen_method"]]["metrics"]}
                         for n, c in configurations.items()}, "robustness": robustness}, indent=1))


if __name__ == "__main__":
    main()
