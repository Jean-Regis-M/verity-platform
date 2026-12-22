# Model governance

## Separate steps

| Step | Where | Done in the 22 December round |
|---|---|---|
| Training | `evaluation/train_detectors.py` | No |
| Fine-tuning | none | No |
| Calibration | fitted on validation data; academic methods compared in `evaluation/academic_validation.py` | Compared only; none adopted |
| Evaluation | held-out data | Yes |
| Monitoring | not built for live traffic; documents are never retained | No |

## Changing the production model

1. Produce a candidate: `python evaluation/train_detectors.py --candidate`.
2. `python evaluation/promote.py promote` refuses it if it is worse on the recorded gates.
3. Run `python evaluation/academic_validation.py` for the candidate's academic figures. Stage and labels follow that result, never the other way round.
4. A person reviews and commits. Nothing retrains or promotes itself.
5. Roll back with `python evaluation/promote.py rollback`.

The registry is `models/registry.json`, with a checksum per version.

## Rules

- User documents are never used for training or evaluation.
- Every dataset needs a recorded source and licence.
- Acceptance criteria are committed before a test set is scored and are not weakened to pass.
- A model that stops meeting them returns to experimental.
