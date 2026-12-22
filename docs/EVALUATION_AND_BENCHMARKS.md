# Evaluation and benchmarks

Numbers live in `data/benchmarks/*.json`, written by scripts, and are summarised in
[EVALUATION_REPORT.md](EVALUATION_REPORT.md). Nothing is typed in by hand.

```bash
pip install -r services/api/requirements.txt -r evaluation/requirements.txt
python evaluation/train_detectors.py    # detectors: downloads data and distilgpt2 (~83 MB)
python evaluation/evaluate_engines.py   # similarity, rewrite preservation, latency
python evaluation/report.py             # regenerate the report
```

## Detector promotion
`train_detectors.py --candidate` writes a candidate. `promote.py promote` replaces production
only if AUROC does not fall by more than 0.005 (0.05 in any domain) and false positives, overall
and on non-native English, do not rise beyond small margins. `promote.py rollback` restores the
previous model. The registry is `models/registry.json`. Scheduled CI evaluates a candidate and
uploads it for review; it never promotes.

## What is not measured
Grammar precision and recall (Harper is used as published), human judgement of rewrite quality,
browser model latency across devices, and similarity recall on real-world plagiarism. Detector
scores are never used as a measure of writing quality.
