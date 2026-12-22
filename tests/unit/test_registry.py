import importlib.util
from pathlib import Path

spec = importlib.util.spec_from_file_location("promote", Path(__file__).parents[2] / "evaluation" / "promote.py")
promote = importlib.util.module_from_spec(spec)
spec.loader.exec_module(promote)


def results(auroc=0.9, fpr=0.02, toefl=0.05, domain=0.9):
    return {
        "test": {"ensemble": {"auroc": auroc, "false_positive_rate@elevated": fpr}},
        "non_native_english_human_essays": {"ensemble": {"false_positive_rate@elevated": toefl}},
        "test_by_domain": {"reviews": {"auroc": domain}},
    }


def test_equal_or_better_candidate_passes():
    assert promote.gates(results(), results(auroc=0.92, fpr=0.01)) == []


def test_every_regression_blocks_promotion():
    for worse in (results(auroc=0.85), results(fpr=0.05), results(toefl=0.2), results(domain=0.7)):
        assert promote.gates(results(), worse)
