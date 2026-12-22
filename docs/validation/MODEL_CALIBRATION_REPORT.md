# Model calibration report

Criteria are fixed in [MODEL_VALIDATION_PROTOCOL.md](MODEL_VALIDATION_PROTOCOL.md) and were written before testing. **No model passes. VERITY shows no AI percentage or calibrated likelihood.**

## Method

Temperature, Platt and isotonic scaling (and no scaling) are compared by cross-validated log loss inside the calibration split only. The chosen method is then applied once to the test split. Code: `evaluation/academic_validation.py`, `evaluation/train_academic.py`; data: `data/benchmarks/academic_validation.json`, `academic_training.json`.

## Deployed detector (`verity-detect-2026.12.22`)

241 human and 255 AI abstracts to calibrate, 250 and 293 to test. Cross-validated log loss, server model only: none 0.528, temperature 0.526, Platt 0.524, isotonic 0.552. Test ROC-AUC 0.80 (0.835 with the browser model). It fails five of seven criteria; see [ACADEMIC_DETECTOR_CARD.md](ACADEMIC_DETECTOR_CARD.md).

## Candidate `academic-abstracts-1`

Cross-validated log loss: none 0.346, temperature 0.353, Platt 0.358, isotonic 0.477. Chosen: none. Test: Brier 0.092, log loss 0.303, expected calibration error 0.048 (95% interval 0.040 to 0.088), adaptive 0.059.

| Signal band | Texts | Mean signal | Share actually AI |
|---|---|---|---|
| 0.0-0.1 | 105 | 0.05 | 0.08 |
| 0.1-0.2 | 44 | 0.15 | 0.14 |
| 0.2-0.3 | 33 | 0.25 | 0.18 |
| 0.3-0.4 | 19 | 0.34 | 0.32 |
| 0.4-0.5 | 23 | 0.45 | 0.43 |
| 0.5-0.6 | 14 | 0.55 | 0.86 |
| 0.6-0.7 | 16 | 0.64 | 0.75 |
| 0.7-0.8 | 16 | 0.75 | 0.88 |
| 0.8-0.9 | 20 | 0.87 | 1.00 |
| 0.9-1.0 | 101 | 0.97 | 0.99 |

| Criterion | Value | Result |
|---|---|---|
| C1 false positives on human abstracts, upper bound | 2.8% | Pass |
| C2 calibration error (upper bound must be ≤ 0.08) | 0.048, upper 0.088 | Fail |
| C3 ROC-AUC lower bound ≥ 0.90 | 0.920 | Pass |
| C4 machine text reaching "elevated" ≥ 50% | 60% | Pass |
| C5 non-native essays, upper bound ≤ 5% | 27.5% | Fail |
| C6 at least 300 test texts per class | 194 | Fail |
| C7 three academic document types | one | Fail |

## Limitations and next action

Reliability is measured on research abstracts only, not by discipline, length or language. Calibration cannot be judged for theses or full papers until labelled examples of both classes exist. Next: collect them, then rerun both scripts.
