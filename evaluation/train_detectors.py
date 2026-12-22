"""Train, calibrate and evaluate the AI-text detectors on public data.

    pip install -r evaluation/requirements.txt
    python evaluation/train_detectors.py

Data
  HC3   (Hello-SimpleAI/HC3, CC BY-SA 4.0)  human vs ChatGPT answers, 2023
  RAID  (liamdugan/raid, MIT)               many generators, domains and attacks
  TOEFL (Liang et al. 2023)                 human essays by non-native writers;
                                            used only to measure false positives

Splits are made by question / source id, so no prompt appears in two splits.
Outputs: services/api/verity/detection/model.json and data/benchmarks/detection_results.json.
Nothing from the datasets is committed.
"""

from __future__ import annotations

import hashlib
import json
import math
import random
import sys
import time
from datetime import UTC, datetime
from pathlib import Path

import httpx
import numpy as np
import onnxruntime as ort
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import f1_score, precision_score, recall_score, roc_auc_score, roc_curve
from sklearn.preprocessing import StandardScaler
from tokenizers import Tokenizer

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "services" / "api"))
from verity.detection.features import FEATURES, normalise, vector  # noqa: E402
from verity.text import words  # noqa: E402

CACHE = ROOT / "evaluation" / ".cache"
LM_REPO = "https://huggingface.co/Xenova/distilgpt2/resolve/a41c10485c18a64b6606729b6a082330cbd8f49e"
LM_FILE = "onnx/decoder_model_quantized.onnx"
MAX_TOKENS = 256
MIN_WORDS = 80
SEED = 20261222


def bucket(key: str) -> str:
    value = int(hashlib.sha256(key.encode()).hexdigest(), 16) % 10
    return "train" if value < 6 else "val" if value < 8 else "test"


def fetch(url: str, path: Path) -> Path:
    if not path.exists():
        with httpx.stream("GET", url, follow_redirects=True, timeout=600) as response:
            response.raise_for_status()
            with path.open("wb") as handle:
                for chunk in response.iter_bytes():
                    handle.write(chunk)
    return path


def load_hc3(per_domain: int = 150) -> list[dict]:
    path = fetch("https://huggingface.co/datasets/Hello-SimpleAI/HC3/resolve/main/all.jsonl", CACHE / "hc3_all.jsonl")
    rng = random.Random(SEED)
    rows = [json.loads(line) for line in path.open(encoding="utf-8")]
    rng.shuffle(rows)
    taken: dict[tuple[str, int], int] = {}
    out = []
    for row in rows:
        domain = row.get("source", "unknown")
        for label, key in ((0, "human_answers"), (1, "chatgpt_answers")):
            for text in row.get(key, [])[:1]:
                if len(words(text)) < MIN_WORDS or taken.get((domain, label), 0) >= per_domain:
                    continue
                taken[(domain, label)] = taken.get((domain, label), 0) + 1
                out.append({"text": text[:6000], "label": label, "domain": domain, "set": "HC3",
                            "split": bucket("hc3:" + row["question"]), "attack": "none", "model": "human" if not label else "chatgpt"})
    return out


def load_raid(requests: int = 110, length: int = 100) -> list[dict]:
    cached = CACHE / "raid_sample.jsonl"
    if not cached.exists():
        rng = random.Random(SEED)
        collected = []
        with httpx.Client(timeout=60) as client:
            done = attempts = 0
            while done < requests and attempts < requests * 4:
                attempts += 1
                response = client.get("https://datasets-server.huggingface.co/rows", params={
                    "dataset": "liamdugan/raid", "config": "raid", "split": "train",
                    "offset": rng.randrange(0, 4_300_000), "length": length})
                if response.status_code != 200:
                    time.sleep(8)
                    continue
                done += 1
                rows = [r["row"] for r in response.json()["rows"]]
                rng.shuffle(rows)
                collected.extend(rows[:40])
                time.sleep(0.4)
        with cached.open("w", encoding="utf-8") as handle:
            for row in collected:
                handle.write(json.dumps({k: row[k] for k in ("source_id", "model", "attack", "domain", "generation")}) + "\n")
    rows = [json.loads(line) for line in cached.open(encoding="utf-8")]
    rng = random.Random(SEED)
    rng.shuffle(rows)
    humans = [r for r in rows if r["model"] == "human"]
    machines = [r for r in rows if r["model"] != "human"]
    out = []
    for row in humans + machines[: max(len(humans) * 2, 900)]:
        text = row["generation"] or ""
        if len(words(text)) < MIN_WORDS:
            continue
        out.append({"text": text[:6000], "label": int(row["model"] != "human"), "domain": row["domain"], "set": "RAID",
                    "split": bucket("raid:" + row["source_id"]), "attack": row["attack"], "model": row["model"]})
    return out


def load_toefl() -> list[dict]:
    path = fetch("https://raw.githubusercontent.com/Weixin-Liang/ChatGPT-Detector-Bias/main/Data_and_Results/Human_Data/TOEFL_real_91/data.json",
                 CACHE / "toefl91.json")
    return [{"text": r["document"], "label": 0, "domain": "toefl-essay", "set": "TOEFL", "split": "test",
             "attack": "none", "model": "human"}
            for r in json.loads(path.read_text(encoding="utf-8")) if len(words(r["document"])) >= MIN_WORDS]


class LanguageModel:
    """distilgpt2 (int8 ONNX): the same file the browser runs."""

    def __init__(self) -> None:
        model = fetch(f"{LM_REPO}/{LM_FILE}", CACHE / "model_quantized.onnx")
        self.tokenizer = Tokenizer.from_file(str(fetch(f"{LM_REPO}/tokenizer.json", CACHE / "tokenizer.json")))
        options = ort.SessionOptions()
        options.intra_op_num_threads = 4
        self.session = ort.InferenceSession(str(model), options, providers=["CPUExecutionProvider"])
        self.inputs = {i.name for i in self.session.get_inputs()}

    def scores(self, text: str) -> dict[str, float]:
        """Fast-DetectGPT analytic discrepancy and mean token log-likelihood.

        Follows get_sampling_discrepancy_analytic in baoguangsheng/fast-detect-gpt
        (MIT), with one model used both to sample and to score.
        """
        ids = self.tokenizer.encode(text).ids[:MAX_TOKENS]
        feed = {"input_ids": np.array([ids], dtype=np.int64)}
        if "attention_mask" in self.inputs:
            feed["attention_mask"] = np.ones((1, len(ids)), dtype=np.int64)
        if "position_ids" in self.inputs:
            feed["position_ids"] = np.arange(len(ids), dtype=np.int64)[None]
        logits = self.session.run(["logits"], feed)[0][0, :-1]
        n = len(ids) - 1
        observed, mean, variance = np.empty(n), np.empty(n), np.empty(n)
        for start in range(0, n, 64):  # chunked float32 keeps the softmax over the vocabulary fast
            block = logits[start : start + 64]
            block = block - block.max(axis=-1, keepdims=True)
            probs = np.exp(block)
            total = probs.sum(axis=-1, keepdims=True)
            probs /= total
            block -= np.log(total)
            stop = start + len(block)
            observed[start:stop] = block[np.arange(len(block)), ids[start + 1 : stop + 1]]
            weighted = probs * block
            mean[start:stop] = weighted.sum(-1, dtype=np.float64)
            variance[start:stop] = (weighted * block).sum(-1, dtype=np.float64) - mean[start:stop] ** 2
        return {
            "fast-detectgpt": float((observed.sum() - mean.sum()) / math.sqrt(variance.sum())),
            "perplexity": float(observed.mean()),
        }


def sigmoid(x):
    return 1 / (1 + np.exp(-np.clip(x, -35, 35)))


def ece(labels: np.ndarray, probs: np.ndarray, bins: int = 10) -> float:
    total = 0.0
    for low in np.linspace(0, 1, bins, endpoint=False):
        mask = (probs >= low) & (probs < low + 1 / bins + (1e-9 if low + 1 / bins >= 1 else 0))
        if mask.any():
            total += mask.mean() * abs(labels[mask].mean() - probs[mask].mean())
    return float(total)


def metrics(labels, probs, thresholds: dict) -> dict:
    labels, probs = np.asarray(labels), np.asarray(probs)
    out: dict = {"n": len(labels), "human": int((labels == 0).sum()), "ai": int((labels == 1).sum())}
    if len(set(labels.tolist())) == 2:
        fpr, tpr, _ = roc_curve(labels, probs)
        predicted = probs >= 0.5
        out |= {
            "auroc": float(roc_auc_score(labels, probs)),
            "precision@0.5": float(precision_score(labels, predicted, zero_division=0)),
            "recall@0.5": float(recall_score(labels, predicted)),
            "f1@0.5": float(f1_score(labels, predicted)),
            "tpr@fpr1%": float(tpr[fpr <= 0.01].max(initial=0)),
            "tpr@fpr5%": float(tpr[fpr <= 0.05].max(initial=0)),
            "ece": ece(labels, probs),
        }
    high = probs >= thresholds["high"]
    if (labels == 0).any():
        out["false_positive_rate@elevated"] = float(high[labels == 0].mean())
        out["false_positive_rate@0.5"] = float((probs[labels == 0] >= 0.5).mean())
    if (labels == 1).any():
        out["detection_rate@elevated"] = float(high[labels == 1].mean())
        out["false_negative_rate@0.5"] = float((probs[labels == 1] < 0.5).mean())
    return {k: round(v, 4) if isinstance(v, float) else v for k, v in out.items()}


def main() -> None:
    # --candidate writes next to the cache; evaluation/promote.py decides whether it replaces production
    candidate = "--candidate" in sys.argv
    CACHE.mkdir(parents=True, exist_ok=True)
    data = load_hc3() + load_raid() + load_toefl()
    print({s: sum(d["set"] == s for d in data) for s in ("HC3", "RAID", "TOEFL")}, flush=True)

    lm = LanguageModel()
    lm_times = []
    for index, row in enumerate(data):
        started = time.perf_counter()
        row["lm"] = lm.scores(normalise(row["text"]))
        lm_times.append(time.perf_counter() - started)
        row["x"] = vector(row["text"])
        if index % 100 == 0:
            print(f"scored {index}/{len(data)}", flush=True)

    split = lambda name: [d for d in data if d["split"] == name and d["set"] != "TOEFL"]  # noqa: E731
    train, val, test = split("train"), split("val"), split("test")
    y = lambda rows: np.array([d["label"] for d in rows])  # noqa: E731

    def weights(rows):
        """Each (dataset, class) cell counts equally."""
        cells: dict = {}
        for d in rows:
            cells[(d["set"], d["label"])] = cells.get((d["set"], d["label"]), 0) + 1
        return np.array([len(rows) / (len(cells) * cells[(d["set"], d["label"])]) for d in rows])

    scaler = StandardScaler().fit([d["x"] for d in train])
    stylometry = LogisticRegression(C=0.3, max_iter=4000).fit(
        scaler.transform([d["x"] for d in train]), y(train), sample_weight=weights(train))

    models: dict[str, dict] = {"stylometry": {
        "version": "stylometry-lr-1", "weights": stylometry.coef_[0].round(6).tolist(),
        "intercept": round(float(stylometry.intercept_[0]), 6), "means": scaler.mean_.round(8).tolist(),
        "scales": scaler.scale_.round(8).tolist(), "features": FEATURES,
    }}
    for d in data:
        d["p"] = {"stylometry": float(stylometry.predict_proba(scaler.transform([d["x"]]))[0, 1])}

    for name in ("fast-detectgpt", "perplexity"):
        # calibration is fitted on the validation split, never on test
        cal = LogisticRegression(max_iter=4000).fit(
            [[d["lm"][name]] for d in val], y(val), sample_weight=weights(val))
        slope, intercept = float(cal.coef_[0][0]), float(cal.intercept_[0])
        models[name] = {"version": f"distilgpt2-int8/{name}-1", "model": "Xenova/distilgpt2 (int8 ONNX)",
                        "slope": round(slope, 6), "intercept": round(intercept, 6), "max_tokens": MAX_TOKENS}
        for d in data:
            d["p"][name] = float(sigmoid(slope * d["lm"][name] + intercept))

    for name, config in models.items():
        config["measured"] = {"auroc": round(float(roc_auc_score(y(val), [d["p"][name] for d in val])), 4),
                              "measured_on": "validation split"}

    def combine(row, names):
        w = [max(0.01, models[n]["measured"]["auroc"] - 0.5) for n in names]
        return float(sum(row["p"][n] * wi for n, wi in zip(names, w, strict=True)) / sum(w))

    ensembles = {"server-only": ["stylometry"], "with-browser-model": ["stylometry", "fast-detectgpt", "perplexity"]}
    for d in data:
        d["p"]["ensemble"] = combine(d, ensembles["with-browser-model"])

    # thresholds come from human texts in the validation split
    human_val = np.array([d["p"]["ensemble"] for d in val if d["label"] == 0])
    server_human_val = np.array([d["p"]["stylometry"] for d in val if d["label"] == 0])
    high = float(max(np.quantile(human_val, 0.98), np.quantile(server_human_val, 0.98)))
    thresholds = {"low": 0.35, "high": round(min(0.97, max(0.6, high)), 3),
                  "basis": "'elevated' is set at about 2% false positives on validation human texts"}

    def report(rows, name):
        return metrics(y(rows), [d["p"][name] for d in rows], thresholds)

    detectors = ["stylometry", "fast-detectgpt", "perplexity", "ensemble"]
    results = {
        "generated_at": datetime.now(UTC).isoformat(timespec="seconds"),
        "split_sizes": {"train": len(train), "validation": len(val), "test": len(test)},
        "thresholds": thresholds,
        "test": {n: report(test, n) for n in detectors},
        "test_by_dataset": {s: {n: report([d for d in test if d["set"] == s], n) for n in detectors} for s in ("HC3", "RAID")},
        "test_by_domain": {
            dom: report([d for d in test if d["domain"] == dom], "ensemble")
            for dom in sorted({d["domain"] for d in test})},
        "raid_test_by_attack": {
            a: report([d for d in test if d["set"] == "RAID" and (d["attack"] == a or d["label"] == 0)], "ensemble")
            for a in sorted({d["attack"] for d in test if d["set"] == "RAID" and d["label"] == 1})},
        "non_native_english_human_essays": {
            n: report([d for d in data if d["set"] == "TOEFL"], n) for n in detectors},
        "latency_ms_distilgpt2_cpu": {
            "median": round(1000 * float(np.median(lm_times)), 1), "p95": round(1000 * float(np.quantile(lm_times, 0.95)), 1)},
    }
    model = {
        "version": f"verity-detect-{datetime.now(UTC):%Y.%m.%d}",
        "datasets": ["HC3 (CC BY-SA 4.0)", "RAID sample (MIT)"],
        "detectors": models,
        "ensemble": {"thresholds": thresholds},
    }
    target = CACHE / "candidate_model.json" if candidate else ROOT / "services" / "api" / "verity" / "detection" / "model.json"
    target.write_text(json.dumps(model, indent=1), encoding="utf-8")
    results["model_sha256"] = hashlib.sha256(target.read_bytes()).hexdigest()
    results_path = CACHE / "candidate_results.json" if candidate else ROOT / "data" / "benchmarks" / "detection_results.json"
    results_path.write_text(json.dumps(results, indent=1), encoding="utf-8")
    print(json.dumps({k: results[k] for k in ("split_sizes", "thresholds", "test", "test_by_dataset",
                                              "non_native_english_human_essays", "latency_ms_distilgpt2_cpu")}, indent=1))


if __name__ == "__main__":
    main()
