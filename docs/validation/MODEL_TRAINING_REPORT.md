# Model training report

Experiment `academic-abstracts-1-6870abfe`, 22 December 2026. Status: **trained, failed the release criteria, not deployed.**

## Method

Script: `evaluation/train_academic.py` (rerun it to reproduce; full logs of every epoch are in `data/benchmarks/academic_training.json`).

- **Model:** TF-IDF word 1-2 grams (at most 20,000) into logistic regression, fitted by stochastic gradient descent with early stopping. This is training from scratch of a linear classifier. No neural network was fine-tuned: the machine has no GPU, and no encoder base model was installed at the time.
- **Data:** RAID research abstracts (MIT licence; labels by the RAID authors), de-duplicated, unattacked. Dataset hash `6870abfe…5873fba`.
- **Splits** are by source identifier, so a human abstract and every machine version of it stay in one split.

| Split | Human | Machine |
|---|---|---|
| Train | 537 | 584 |
| Validation | 111 | 96 |
| Calibration | 104 | 105 |
| Test | 197 | 194 |

- **Hyperparameters:** batches of 32, up to 60 epochs, patience 5, seed 20261222. Regularisation tried: 1e-6, 1e-5, 1e-4; 1e-5 chosen on validation loss (best epoch 20, loss 0.345; training loss 0.023 by epoch 25, so it overfits after that).
- **Environment:** Python 3.12.10, scikit-learn 1.10.0, numpy 2.5.5, Intel i5-8350U, no GPU.
- **Artifact:** `models/candidates/academic-abstracts-1.json.gz`, 169,895 bytes, SHA-256 `2c9fd015…bcc05`.

## Test results (read once, after all choices)

| Measure | Value | 95% interval |
|---|---|---|
| Precision / recall / F1 | 0.946 / 0.814 / 0.875 | F1 0.837 to 0.912 |
| ROC-AUC | 0.943 | 0.920 to 0.964 |
| PR-AUC | 0.954 | 0.934 to 0.972 |
| False positive rate (at 0.5) | 4.6% | 2.0 to 7.6% |
| False negative rate (at 0.5) | 18.6% | 12.8 to 24.3% |

The deployed stylometry model scored ROC-AUC 0.815 on the same rows. That comparison may favour the deployed model, which was trained on RAID text that can overlap these rows.

## Why it is not deployed

| Check | Result |
|---|---|
| Non-native English human essays (88) flagged "elevated" | **18.2%** (C5 upper bound 27.5%, limit 5%) |
| Human non-academic answers (625) flagged | 8.2% |
| ChatGPT answers outside academia (750) found | 20% |
| Attacked machine abstracts (213) found | 46.5% |
| Generator left out of training, MPT | found 39% (83% when included) |
| Synthetic half-and-half splices (200) | 23.5% elevated; one score per text, so it cannot say which half |

A word-based model is likely learning topic and phrasing habits of this corpus. The shift results support that reading.

## Next action

Fine-tune a small encoder on broader, licensed academic data, including non-native human writing in training. That needs a GPU for practical run times.
