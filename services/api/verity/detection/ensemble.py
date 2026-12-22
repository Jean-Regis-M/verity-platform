"""Detector providers and their ensemble. Experimental for academic writing (docs/validation).

Weights, calibration curves and thresholds come from `model.json`, which is
written by `evaluation/train_detectors.py`. If it is missing, detectors report
themselves unavailable rather than guessing.
"""

from __future__ import annotations

import json
import math
import re
import time
from abc import ABC, abstractmethod
from dataclasses import asdict, dataclass, field
from pathlib import Path

from ..text import paragraphs, words
from .features import FEATURES, vector

MODEL_PATH = Path(__file__).with_name("model.json")
MIN_WORDS = 80
LONG_WORDS = 1000  # above this a document is never labelled "elevated"

LIMITATIONS = [
    "A score is a statistical signal, not proof of who wrote a text, and must not be used alone to allege misconduct.",
    "Edited, paraphrased, translated or mixed human and AI text can evade or confuse every detector here.",
    "Formal, formulaic or non-native English writing can be flagged wrongly.",
    "Trained and tested on English only, on the public datasets named in the methodology page.",
    "Experimental: it did not meet the criteria for calibration on academic writing, so no score is a likelihood of AI use.",
]


def load_model(path: Path = MODEL_PATH) -> dict:
    return json.loads(path.read_text(encoding="utf-8")) if path.exists() else {}


def _sigmoid(x: float) -> float:
    return 1 / (1 + math.exp(-max(-35.0, min(35.0, x))))


@dataclass
class DetectorResult:
    name: str
    version: str
    raw_score: float | None
    calibrated: float | None
    processing_ms: float
    language: str = "en"
    error: str = ""
    uncertainty: str = ""
    explanation: dict = field(default_factory=dict)
    measured: dict = field(default_factory=dict)


class DetectorProvider(ABC):
    name: str
    version: str = "0"

    @abstractmethod
    def score(self, text: str) -> tuple[float, float, dict]:
        """Return (raw score, calibrated probability, explanation)."""

    def run(self, text: str, measured: dict | None = None) -> DetectorResult:
        started = time.perf_counter()
        try:
            raw, calibrated, explanation = self.score(text)
            error = ""
        except (LookupError, ValueError, ArithmeticError) as problem:
            raw, calibrated, explanation, error = None, None, {}, str(problem)
        return DetectorResult(
            self.name, self.version, raw, calibrated, round((time.perf_counter() - started) * 1000, 1),
            error=error, explanation=explanation, measured=measured or {},
        )


class Stylometry(DetectorProvider):
    name = "stylometry"

    def __init__(self, config: dict) -> None:
        self.config = config
        self.version = config.get("version", "unavailable")

    def score(self, text: str) -> tuple[float, float, dict]:
        if not self.config:
            raise LookupError("stylometry model is not installed")
        values = vector(text)
        parts = [
            (name, weight * (value - mean) / scale)
            for name, weight, value, mean, scale in zip(
                FEATURES, self.config["weights"], values, self.config["means"], self.config["scales"], strict=True
            )
        ]
        logit = self.config["intercept"] + sum(c for _, c in parts)
        top = sorted(parts, key=lambda p: -abs(p[1]))[:5]
        return (round(logit, 4), round(_sigmoid(logit), 4), {
            "signals": [
                {"feature": n.replace("_", " "), "pushes_towards": "AI-associated" if c > 0 else "human-associated",
                 "strength": round(abs(c), 2)}
                for n, c in top
            ]
        })


class BrowserSignal(DetectorProvider):
    """Calibrates a raw score computed by a language model running in the user's browser."""

    def __init__(self, name: str, raw: float, config: dict) -> None:
        self.name, self.raw, self.config = name, raw, config
        self.version = config.get("version", "unavailable")

    def score(self, text: str) -> tuple[float, float, dict]:
        if not self.config:
            raise LookupError(f"no calibration for {self.name}")
        if not math.isfinite(self.raw):
            raise ValueError("score is not a finite number")
        logit = self.config["slope"] * self.raw + self.config["intercept"]
        return round(self.raw, 4), round(_sigmoid(logit), 4), {
            "computed": "in your browser", "model": self.config.get("model", "")
        }


def analyse(text: str, browser_scores: dict[str, float] | None = None, model: dict | None = None) -> dict:
    model = load_model() if model is None else model
    started = time.perf_counter()
    detectors = model.get("detectors", {})
    providers: list[DetectorProvider] = [Stylometry(detectors.get("stylometry", {}))]
    for name, raw in (browser_scores or {}).items():
        if name in detectors and name != "stylometry":
            providers.append(BrowserSignal(name, raw, detectors[name]))

    results = [p.run(text, detectors.get(p.name, {}).get("measured", {})) for p in providers]
    n_words = len(words(text))
    non_latin = len(re.findall(r"[^\x00-\u024f\u2000-\u22ff]", text)) / max(1, len(text))

    usable = [r for r in results if r.calibrated is not None]
    weights = [max(0.01, r.measured.get("auroc", 0.5) - 0.5) for r in usable]
    probability = sum(r.calibrated * w for r, w in zip(usable, weights, strict=True)) / sum(weights) if usable else None
    spread = max((r.calibrated for r in usable), default=0) - min((r.calibrated for r in usable), default=0)

    thresholds = model.get("ensemble", {}).get("thresholds", {"low": 0.3, "high": 0.85})
    reasons: list[str] = []
    if n_words < MIN_WORDS:
        label, reasons = "insufficient", [f"Only {n_words} words; at least {MIN_WORDS} are needed."]
        probability = None
    elif non_latin > 0.15:
        label, reasons = "unsupported", ["The detectors are calibrated for English only."]
        probability = None
    elif probability is None:
        label, reasons = "unavailable", ["No detector could run."]
    elif spread > 0.45:
        label, reasons = "mixed", ["The detectors disagree strongly, so no conclusion is drawn."]
    elif probability >= thresholds["high"] and len(usable) < 2:
        # one signal alone raised false alarms in evaluation, so it never yields "elevated"
        label, reasons = "mixed", ["One detector leans towards AI, which is not enough to conclude anything."]
        probability = None
    elif probability >= thresholds["high"] and n_words > LONG_WORDS:
        # evaluation/fulltext_eval.py: whole human-written papers and theses often score above the threshold
        label, probability = "mixed", None
        reasons = ["The detectors were not validated on text this long, so no conclusion is drawn. Check one section at a time."]
    elif probability >= thresholds["high"]:
        label = "elevated"
    elif probability <= thresholds["low"]:
        label = "no-strong-signal"
    else:
        label = "mixed"
    if len(usable) == 1:
        reasons.append("Only one detector ran. Enable the in-browser language model for a second, independent signal.")
    if n_words > LONG_WORDS:
        reasons.append("Scores for long documents are unreliable: human-written papers and theses often score high.")
    if MIN_WORDS <= n_words < 200:
        reasons.append("Short texts give unstable scores.")

    # paragraph scores only where each paragraph is long enough to have been validated
    sections = []
    stylometry = providers[0]
    if label not in {"insufficient", "unsupported"} and detectors.get("stylometry"):
        for p in paragraphs(text):
            if len(words(p.text)) >= MIN_WORDS:
                sections.append({"start": p.start, "end": p.end, "stylometry": stylometry.score(p.text)[1]})

    return {
        "assessment": {
            "label": label,
            "headline": {
                "elevated": "Elevated AI-associated signals detected",
                "no-strong-signal": "No strong AI-associated signal detected",
                "mixed": "Mixed or inconclusive signals",
                "insufficient": "Not enough text to assess",
                "unsupported": "Language not supported",
                "unavailable": "Analysis unavailable",
            }[label],
            "score": None if probability is None else round(probability, 3),
            "disagreement": round(spread, 3),
            "uncertainty": "high" if label in {"mixed", "insufficient", "unsupported"} or n_words < 200 or n_words > LONG_WORDS or len(usable) < 2 else "moderate",
            "reasons": reasons,
        },
        "detectors": [asdict(r) for r in results],
        "sections": sections,
        "words": n_words,
        "model_version": model.get("version", "none"),
        "datasets": model.get("datasets", []),
        "thresholds": thresholds,
        "processing_ms": round((time.perf_counter() - started) * 1000, 1),
        "limitations": LIMITATIONS,
    }
