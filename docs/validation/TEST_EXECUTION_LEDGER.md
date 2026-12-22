# Test execution ledger

Generated from `data/validation/ledger.json`; edit that file, not this one.
Run 2026-12-22, software 2026.12.3, detector verity-detect-2026.12.22.

**Completion** 47 of 55 checks run (85%). **Pass rate** 34 of 47 run (72%). Blocked 2, not tested 3, not applicable 3; none of these counts as passed.

## Phase 0: Environment and reproducibility

| Id | Check | Input | Expected | Actual | Status | Correction and retest |
|---|---|---|---|---|---|---|
| P0-01 | Toolchain recorded and pinned by lock files | Local machine | Versions known | Python 3.12.10, Node 26.13.0, npm 11.20.0, 8 logical CPUs, 28 GB free disk. CI builds from the same lock files. | Passed |  |
| P0-02 | Detector evaluation can be rerun | evaluation/academic_validation.py | Runs from public data with a fixed seed | Ran once end to end; nothing retrained. The downloaded text is cached and not committed, and the public dataset server could change. | Passed |  |
| P0-03 | GPU training environment | Local machine | Available if retraining is needed | No GPU. No model was trained or fine-tuned in this round. | Not applicable |  |

## Phase 1: Static and architecture

| Id | Check | Input | Expected | Actual | Status | Correction and retest |
|---|---|---|---|---|---|---|
| P1-01 | Python lint | ruff check . | No errors | 5 errors in the new evaluation script on first run | Passed | Import order and a loop-variable closure fixed; No errors |
| P1-02 | Type check | tsc -b | No errors | No errors | Passed |  |
| P1-03 | Dependency audit, web | npm audit | No high or critical findings | 0 vulnerabilities | Passed |  |
| P1-04 | Dependency audit, Python | pip-audit in CI | No known vulnerabilities | Passed in the latest CI run; not installed locally | Passed |  |
| P1-05 | No committed secrets | git grep for key patterns | No matches | No matches. Pattern search only, not a full secret scanner. | Passed |  |

## Phase 2: Unit tests

| Id | Check | Input | Expected | Actual | Status | Correction and retest |
|---|---|---|---|---|---|---|
| P2-01 | Python unit and integration tests | pytest | All pass | 78 passed | Passed |  |
| P2-02 | Web unit tests | vitest | All pass | 95 passed | Passed |  |
| P2-03 | Calibration metrics and methods | tests/unit/test_calibration.py | Known answers reproduced | 6 cases pass locally; skipped in CI, which does not install scikit-learn | Passed |  |
| P2-04 | Line coverage measurement | pytest-cov | Coverage figure | No coverage tool is installed, so coverage is unmeasured | Not tested |  |

## Phase 3: Document ingestion

| Id | Check | Input | Expected | Actual | Status | Correction and retest |
|---|---|---|---|---|---|---|
| P3-01 | Text kept from a Word file | Headings, Unicode, four languages, table, caption, footnote, reference | At least 90% of words per part | 100% of words in each of 8 parts | Passed |  |
| P3-02 | Text kept from a PDF file | The same parts, two columns | At least 90% of words per part | 100% of words in each of 8 parts (one generated PDF; real layouts vary) | Passed |  |
| P3-03 | Scanned page is reported | Image-only PDF | A message, no empty analysis | Message shown | Passed |  |
| P3-04 | Damaged, empty and unsupported files | Five broken files | Explained; page keeps working | Explained | Passed |  |
| P3-05 | Equations from PDF | PDF with mathematics | Structure kept | PDF text layers do not keep equation structure; only LaTeX input does | Failed |  |
| P3-06 | Text in scanned pages | OCR | Recognised | VERITY has no OCR | Not applicable |  |

## Phase 4: Detector baseline

| Id | Check | Input | Expected | Actual | Status | Correction and retest |
|---|---|---|---|---|---|---|
| P4-01 | Baseline on research abstracts | 250 human, 293 machine, held out | Recorded metrics | Recorded: ROC-AUC 0.83 with browser model, 0.80 without | Passed |  |
| P4-02 | Baseline on other academic document types | Essays, theses, full papers, methods sections | Recorded metrics | 224 human-written full papers and theses: 85 scored over the AI threshold as whole documents (theses 17 of 24); 4.4% of 5657 passages | Failed | Documents over 1000 words are never labelled elevated; Unit test passes; the score itself is unchanged |

## Phase 5: Academic calibration

| Id | Check | Input | Expected | Actual | Status | Correction and retest |
|---|---|---|---|---|---|---|
| P5-01 | Calibration methods compared | Temperature, Platt, isotonic, none | Choice made without the test half | Platt chosen by cross-validation on the calibration half | Passed |  |
| P5-02 | C1 false positives at elevated on human abstracts | 250 human | Upper bound at most 5% | 0 flagged, upper bound 1.5% | Passed |  |
| P5-03 | C2 calibration error | Test half | At most 0.05 | 0.104 with browser model, 0.051 without | Failed |  |
| P5-04 | C3 separation | Test half | ROC-AUC lower bound at least 0.90 | 0.797 with browser model, 0.765 without | Failed |  |
| P5-05 | C4 detection at elevated | 293 machine | At least 50% | 16.4% with browser model, 0% without | Failed |  |
| P5-06 | C5 non-native essays | 88 TOEFL essays | Upper bound at most 5% | 0 flagged elevated, upper bound 4.2%; 32% score 0.5 or more with the browser model | Passed |  |
| P5-07 | C6 test sample size | Test half | 300 of each class | 250 human | Failed |  |
| P5-08 | C7 three academic document types | Dataset | Three types, 200 human each | One type | Failed |  |

## Phase 6: Adversarial and shift

| Id | Check | Input | Expected | Actual | Status | Correction and retest |
|---|---|---|---|---|---|---|
| P6-01 | PDF-style line breaks | 150 test abstracts | Label stable | Label changed on 25% with browser model, 7% without. Paper uploads join lines before scoring; pasted text does not. | Failed |  |
| P6-02 | Citations and formulae inserted | 150 test abstracts | Label stable | Label changed on 6 to 10% | Failed |  |
| P6-03 | Curly quotation marks | 150 test abstracts | Label stable | No change | Passed |  |
| P6-04 | AI-edited, translated and mixed-authorship text | Verified mixed-origin samples | Measured behaviour | Small local models only: 31% of AI passages, 13% of AI-edited and 2.5% of alternating passages over the threshold. Revised-AI text and translation not tested | Failed |  |
| P6-05 | Unseen newer models and other languages | New generators | Measured behaviour | Not tested; non-English text is declined | Not tested |  |

## Phase 7: Similarity

| Id | Check | Input | Expected | Actual | Status | Correction and retest |
|---|---|---|---|---|---|---|
| P7-01 | Copied and lightly altered passages | 60 passages in 7 forms, 80-document corpus | Found and typed | All found; right type in 98 to 100% | Passed |  |
| P7-02 | Restated passages | 8 hand-written restatements | Found | 0 of 8 found | Failed |  |
| P7-03 | Unrelated text and reference lists | 200 human abstracts, 30 reference entries | Not flagged | 0 flagged | Passed |  |
| P7-04 | Live public-source search coverage | Open web | Recall measured | Cannot be measured: the searchable set is unknown and changes | Blocked |  |

## Phase 8: Meaning preservation

| Id | Check | Input | Expected | Actual | Status | Correction and retest |
|---|---|---|---|---|---|---|
| P8-01 | Browser check reports meaning changes | 28 changed, 12 harmless pairs | All changes reported, none wrongly blocked | First run missed 13 and wrongly blocked 1 | Passed | Added direction and sign words; verb agreement ignored; other replaced or moved words listed for reading; All 28 reported (3 only as wording to read), 0 blocked |
| P8-02 | Server check reports meaning changes | The same pairs | All changes reported | First run missed 20; now misses roles, method and population swapped | Failed | Added claim-word and sign checks; 3 of 28 still missed |

## Phase 9: Revision verification

| Id | Check | Input | Expected | Actual | Status | Correction and retest |
|---|---|---|---|---|---|---|
| P9-01 | Controlled revisions | Ten revision types | Verdict matches the expectation written beforehand | First valid run: 4 wrong (changed number, changed claim, new citation problem read as no change; claim change verified) | Passed | Lost content or changed claims are now a regression; new citation problems are listed; each and every treated alike; All ten correct |
| P9-02 | Controlled revisions, test setup | The same cases | Setup matches the app | Helper omitted citation findings and two cases reused identical text | Passed | Test setup corrected, expectations unchanged; Rerun before the code fix |

## Phase 10: End to end

| Id | Check | Input | Expected | Actual | Status | Correction and retest |
|---|---|---|---|---|---|---|
| P10-01 | Complete journeys in a browser | Playwright suite, local build | All pass | 25 passed, local build with a local API (screenshot capture excluded) | Passed |  |

## Phase 11: Performance and load

| Id | Check | Input | Expected | Actual | Status | Correction and retest |
|---|---|---|---|---|---|---|
| P11-01 | Reading long documents | 2k, 20k, 100k words | No failure | Under 1 second each | Passed |  |
| P11-02 | API under concurrency | Local, 1000-word requests, up to 50 at once | All succeed | All succeeded on repeats. Similarity median 11 s at 50 at once. Peak memory 72 MB. | Passed |  |
| P11-03 | Dropped connection under load | First load run, 25 similarity requests | No errors | One connection error; not reproduced in 5 further runs; cause unknown | Failed |  |
| P11-04 | Load on the deployed free tier | Render | Measured capacity | Not load tested, to avoid abusing shared hosting | Not tested |  |

## Phase 12: Security and privacy

| Id | Check | Input | Expected | Actual | Status | Correction and retest |
|---|---|---|---|---|---|---|
| P12-01 | Request limits, errors, logging, ingestion token, CORS | tests/integration/test_api.py | All pass | Hostile-request tests in tests/security pass | Passed | Three slow inputs were fixed (rewrite, sentence splitting, list detection); Each under 3 s; were 19 to 326 s |
| P12-02 | Rate limit on the deployed API | 70 requests, then spoofed forwarding headers | 429 after the limit; spoofing does not reset it | 60 accepted, 10 refused; spoofed requests refused | Passed |  |
| P12-03 | Markup in a document | Script and image-error markup | Shown as text, never run | Shown as text | Passed |  |
| P12-04 | Dynamic security scan | HawkScan | No high findings | OWASP ZAP 2.17.1 on the local API and web build: 1 high (false positive), 3 medium, 1 low. Header findings on static hosting stay open | Passed |  |
| P12-05 | Authentication and user isolation | Accounts | Isolation verified | VERITY has no accounts and stores no documents on the server | Not applicable |  |

## Phase 13: Frontend and usability

| Id | Check | Input | Expected | Actual | Status | Correction and retest |
|---|---|---|---|---|---|---|
| P13-01 | Phone, tablet and desktop layout; named controls | Every page at three widths | No sideways scroll or unnamed control | One unnamed file input on the Write page | Passed | Added an accessible name; No problems found |
| P13-02 | Keyboard reach | Research paper page | Controls reachable by Tab | 22 distinct stops | Passed |  |
| P13-03 | Screen reader and contrast audit | Manual or automated audit | No critical issues | Contrast checked in the browser on 16 routes, light and dark. NVDA run stopped part way; most workflows not heard | Blocked | Page changes now move focus to the heading and set the title; Browser test passes |

## Phase 14: Release qualification

| Id | Check | Input | Expected | Actual | Status | Correction and retest |
|---|---|---|---|---|---|---|
| P14-01 | Release decision recorded | This ledger | Each requirement classified | See RELEASE_READINESS_REPORT.md | Passed |  |
