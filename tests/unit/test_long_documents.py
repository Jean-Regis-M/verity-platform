from verity.detection.ensemble import LONG_WORDS, analyse

SENTENCE = "Furthermore, it is important to note that the comprehensive framework plays a crucial role in this domain. "
ALWAYS = {"version": "test", "detectors": {"stylometry": {"version": "t", "weights": [0.0] * 40, "means": [0.0] * 40, "scales": [1.0] * 40, "intercept": 9.0}},
          "ensemble": {"thresholds": {"low": 0.3, "high": 0.8}}}


def model():
    from verity.detection.features import FEATURES

    stylometry = ALWAYS["detectors"]["stylometry"] | {"weights": [0.0] * len(FEATURES), "means": [0.0] * len(FEATURES), "scales": [1.0] * len(FEATURES)}
    return ALWAYS | {"detectors": {"stylometry": stylometry, "perplexity": {"version": "t", "slope": 0.0, "intercept": 9.0}}}


def test_a_long_document_is_never_labelled_elevated():
    short = analyse(SENTENCE * 20, {"perplexity": 1.0}, model())
    long = analyse(SENTENCE * (LONG_WORDS // 10), {"perplexity": 1.0}, model())
    assert short["assessment"]["label"] == "elevated"
    assert long["assessment"]["label"] == "mixed"
    assert long["assessment"]["score"] is None and long["assessment"]["uncertainty"] == "high"
