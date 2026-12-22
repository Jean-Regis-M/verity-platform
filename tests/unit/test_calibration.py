"""The statistics behind docs/validation: a wrong metric would certify a wrong model."""

import sys
from pathlib import Path

import pytest

pytest.importorskip("sklearn")
sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "evaluation"))

import numpy as np  # noqa: E402
from academic_validation import adaptive_ece, ece, fit, measure, upper_bound  # noqa: E402


def sample(n=4000, stretch=3.0):
    """Outcomes with known probabilities, reported by an overconfident model."""
    rng = np.random.default_rng(7)
    true = rng.uniform(0.02, 0.98, n)
    y = (rng.uniform(size=n) < true).astype(int)
    reported = 1 / (1 + np.exp(-stretch * np.log(true / (1 - true))))
    return y, reported


def test_calibration_error_is_zero_when_probabilities_match_outcomes():
    y = np.array([1, 0, 0, 0] * 25)
    assert ece(y, np.full(100, 0.25)) == pytest.approx(0)
    assert ece(y, np.full(100, 0.95)) == pytest.approx(0.70)
    assert adaptive_ece(y, np.full(100, 0.25)) < 0.3


@pytest.mark.parametrize("method", ["temperature", "platt", "isotonic"])
def test_each_method_repairs_an_overconfident_model(method):
    y, reported = sample()
    calibrated = np.asarray(fit(method, reported[:2000], y[:2000])(reported[2000:]))
    assert ece(y[2000:], calibrated) < 0.05 < ece(y[2000:], reported[2000:])
    assert calibrated.min() >= 0 and calibrated.max() <= 1


def test_extreme_probabilities_stay_finite():
    y = np.array([0, 1, 0, 1])
    p = np.array([0.0, 1.0, 1.0, 0.0])
    values = measure(y, p, p > 0.9)
    assert all(np.isfinite(v) for v in values.values())
    assert values["accuracy"] == 0.5


def test_no_observed_false_positive_is_not_a_zero_rate():
    assert upper_bound(0, 88) == pytest.approx(0.0418, abs=0.001)
    assert upper_bound(0, 30) > 0.05
