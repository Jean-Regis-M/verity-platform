# Gap closure, 23 December 2026

CI passed and the web app deployed at 3d67132. The long-document guard (f9cef2c), the two slow-pattern fixes and these reports came after it; their CI results are on GitHub, not in this report.

| Requirement | Status | Evidence | Next action |
|---|---|---|---|
| Browser verification of workflows | PASSED | 25 Playwright tests, local build with a local API. Scanned-page OCR and accounts do not exist. Persistence, downloads, errors and phone width are covered | Run in CI |
| Document measures and history | PASSED | `lib/metrics.ts`, unit tests, end-to-end test | Compare writing and coherence measures with human markers |
| Trained model | FAILED | Linear TF-IDF classifier on RAID abstracts; ROC-AUC 0.943 against 0.815 for stylometry on the same rows; fails C2, C5, C6, C7. Not deployed. No neural network was fine-tuned | Broader licensed data; a GPU |
| Full-paper and thesis evaluation | FAILED | Run: 85 of 224 human documents over threshold. See [coverage](ACADEMIC_DATASET_COVERAGE.md) | Refit and validate for long documents |
| Mixed-authorship evaluation | IN PROGRESS | Four of five categories with two small local models; revised-AI not evaluated | Human revisers; current assistants |
| Security checks in CI | PASSED | All jobs pass on 3d67132. CodeQL found two real slowdowns, now fixed, and one false positive | Confirm the alerts close after the next push |
| Dynamic security scan | PASSED | ZAP 2.17.1, local only; one real slowdown fixed by test, one false positive. Header findings stay open. See [assessment](SECURITY_ASSESSMENT.md) | Ajax spider; headers on a host that allows them |
| Screen reader | BLOCKED | NVDA run stopped when another window took focus. See [audit](ACCESSIBILITY_AUDIT.md) | Rerun on an unattended computer |
| Automated accessibility | PASSED | Contrast, reflow, 200% text, focus, page announcement; three faults fixed | Add axe |
| Load test | PASSED | Local, one worker, about 10 requests per second, no errors ([report](LOAD_TEST_REPORT.md)). Run before the rewrite fix and long-document guard | Staging host; queue depth |
| Release decision | PASSED | Controlled staging; academic-integrity claim not approved ([readiness](RELEASE_READINESS_REPORT.md)) | Revisit after the items above |

## Corrections to the previous version of this report

It said the web page sets no Content-Security-Policy. That was wrong: the build adds one as a `<meta>` tag. What is missing is `frame-ancestors`, which a `<meta>` tag cannot set.
