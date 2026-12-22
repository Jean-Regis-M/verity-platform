# Academic detector card

**Status: stage A, experimental.** Not calibrated for academic writing. Model `verity-detect-2026.12.22`. Full figures: `data/benchmarks/academic_validation.json` and the Validation page.

## What it is

A logistic regression over writing-style statistics on the server, optionally joined by two signals from an int8 distilgpt2 running in the browser. It was fitted on general-purpose public text (HC3 and a RAID sample), not on theses or papers.

## Intended use

A prompt for a person to look more closely at their own writing, shown with its limits. **Not** for judging authorship, grading, discipline, or any claim about how much of a document AI wrote.

## Academic test (22 December 2026)

RAID research abstracts, none from the training data; 250 human and 293 machine-written held out from calibration. Labels are RAID's; VERITY did not verify authorship.

| | Style statistics only | With browser model |
|---|---|---|
| ROC-AUC (95% interval) | 0.80 (0.77 to 0.83) | 0.83 (0.80 to 0.87) |
| Human abstracts read as machine at 0.5 | 21.6% | 2.8% |
| Machine abstracts missed at 0.5 | 35.5% | 37.2% |
| Human abstracts flagged "elevated" | 0 of 250 | 0 of 250 |
| Machine abstracts reaching "elevated" | 0% | 16.4% |
| Calibration error before calibration | 0.071 | 0.131 |
| After the best calibration (Platt) | 0.051 | 0.104 |

It failed the criteria for calibration error, separation, detection rate, sample size and document-type coverage. It passed the two false-positive criteria.

## Known failure cases

- Most machine abstracts never reach "elevated"; a low result says very little.
- Detection varies widely by generator.
- Line breaks as pasted from a PDF change the label on a quarter of abstracts (browser model).
- 32% of essays by non-native writers score 0.5 or more with the browser model, although none was flagged "elevated".
- Untested: essays, theses, full papers, AI-edited or translated text, mixed authorship, newer models, other languages.

## What would be needed to move to stage B

At least three academic document types with documented provenance and permission, each with 200 or more human samples, plus AI-assisted and mixed-origin samples. Collecting these needs consenting authors; VERITY does not use submitted documents.
