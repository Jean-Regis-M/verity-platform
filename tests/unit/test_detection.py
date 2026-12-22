import math

from verity.detection import ensemble
from verity.detection.features import FEATURES, extract, normalise

LONG = "The quick survey covered many towns and recorded what residents said about their streets. " * 12


def model(stylometry_intercept=0.0, slope=1.0):
    return {
        "version": "test", "datasets": ["synthetic"],
        "detectors": {
            "stylometry": {"version": "t", "weights": [0.0] * len(FEATURES), "means": [0.0] * len(FEATURES),
                           "scales": [1.0] * len(FEATURES), "intercept": stylometry_intercept, "measured": {"auroc": 0.9}},
            "fast-detectgpt": {"version": "t", "slope": slope, "intercept": 0.0, "measured": {"auroc": 0.8}},
        },
        "ensemble": {"thresholds": {"low": 0.3, "high": 0.8}},
    }


def test_features_are_finite_and_ignore_scraping_artefacts():
    assert all(math.isfinite(v) for v in extract(LONG).values())
    assert extract("")["mean_word_length"] == 0
    assert normalise("Yes , it is ( here ) .") == "Yes, it is (here)."


def test_labels_follow_thresholds():
    assert ensemble.analyse(LONG, None, model(-5))["assessment"]["label"] == "no-strong-signal"
    assert ensemble.analyse(LONG, {"fast-detectgpt": 5.0}, model(5))["assessment"]["label"] == "elevated"
    assert ensemble.analyse(LONG, None, model(0))["assessment"]["label"] == "mixed"


def test_disagreement_is_never_reported_as_certainty():
    result = ensemble.analyse(LONG, {"fast-detectgpt": -8.0}, model(5))
    assert result["assessment"]["label"] == "mixed"
    assert result["assessment"]["disagreement"] > 0.9


def test_short_non_english_and_missing_model_are_refused():
    assert ensemble.analyse("Too short.", None, model(9))["assessment"]["score"] is None
    assert ensemble.analyse("這是一段中文文字。" * 100 + LONG[:600], None, model(9))["assessment"]["label"] in {"unsupported", "insufficient"}
    empty = ensemble.analyse(LONG, None, {})
    assert empty["assessment"]["label"] == "unavailable" and empty["detectors"][0]["error"]


def test_bad_browser_scores_are_reported_not_used():
    result = ensemble.analyse(LONG, {"fast-detectgpt": float("nan"), "made-up": 1.0}, model(-5))
    names = {d["name"]: d for d in result["detectors"]}
    assert names["fast-detectgpt"]["error"] and "made-up" not in names
    assert result["assessment"]["label"] == "no-strong-signal"


def test_shipped_model_loads_and_scores():
    result = ensemble.analyse(LONG)
    assert result["detectors"][0]["error"] == ""
    assert result["assessment"]["label"] != "elevated"  # one detector is never enough


def test_one_detector_alone_never_reports_elevated():
    result = ensemble.analyse(LONG, None, model(5))
    assert result["assessment"]["label"] == "mixed" and result["assessment"]["score"] is None
