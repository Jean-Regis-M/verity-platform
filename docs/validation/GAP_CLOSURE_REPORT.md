# Gap closure, 22 December 2026 (partial round, uncommitted)

This round stopped at a usage limit. Only the statuses below are claimed. The other nine reports in the directive are not written.

| Requirement | Status | Evidence | What is left |
|---|---|---|---|
| Trained model | TESTED — FAILED (criteria) | `evaluation/train_academic.py`, `data/benchmarks/academic_training.json`. A linear TF-IDF classifier on RAID abstracts; no neural network was fine-tuned. Test ROC-AUC 0.943 (production stylometry on the same rows 0.815). Fails C2, C5, C6, C7: 18% of 88 non-native human essays flagged. Not deployed. | Broader licensed data; a GPU for encoder fine-tuning |
| Full-paper, thesis and mixed-origin evaluation | BLOCKED — EXTERNAL DEPENDENCY | A synthetic thesis of over 50,000 words keeps every word through chunking (`metrics.test.ts`). That tests processing, not detection accuracy. Mixed origin was tried only as synthetic splices. | Licensed full papers, theses and real mixed-authorship data |
| Document measures and history | IMPLEMENTED — NOT TESTED in a browser | `lib/metrics.ts`, `components/Metrics.tsx`; unit tests and type check pass. Writing and coherence scores are not compared with human markers. | Browser check, end-to-end test |
| Revision scenarios (10) | VERIFIED (unit level) | `lib/revision.scenarios.test.ts`; 110 web tests pass | End-to-end run |
| Security | PARTIAL | 19 hostile-request tests pass (`tests/security`). Ruff including security rules: clean. Gitleaks over 12 commits: no leaks. `npm audit`: 0. OSV: no known vulnerabilities in 48 installed Python and 362 web packages. | No DAST scan (no StackHawk key; ZAP not installed). The web page sets no Content-Security-Policy (low, open). Add `tests/security` to CI. |
| Screen-reader and contrast audit | BLOCKED — EXTERNAL DEPENDENCY | None done. NVDA is not installed. | Install NVDA and test the workflows by hand |
| Load test | TESTED, local only | `evaluation/load_test.py`, `data/benchmarks/load_test.json` | Staging host; queue depth is not measured |
| CI additions, release decision | NOT IMPLEMENTED | Release decision unchanged: AI-writing signal experimental only | |

## Load test, one local worker

i5-8350U, load generator on the same machine, synthetic documents, rate limit raised, no public source search.

| Stage | Users | Successful requests/s | p50 ms | p95 ms | p99 ms | Errors |
|---|---|---|---|---|---|---|
| Smoke | 1 | 10.6 | 41 | 385 | 475 | 0 |
| Baseline | 4 | 9.1 | 324 | 876 | 1329 | 0 |
| Gradual | 2 to 32 | 6.8 | 1751 | 3582 | 7629 | 0 |
| Sustained (90 s) | 16 | 11.4 | 1296 | 2554 | 2964 | 0 |
| Burst | 64 | 9.8 | 3236 | 17605 | 17793 | 0 |
| Recovery | 4 | 9.1 | 312 | 1002 | 1294 | 0 |

The server used about one CPU core and under 80 MB. Throughput stayed near 10 requests per second while latency rose with users. These figures say nothing about the deployed free host.
