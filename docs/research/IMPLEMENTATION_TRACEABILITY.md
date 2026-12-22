# From research and requirements to code

| Decision | Evidence | Code | Test |
|---|---|---|---|
| Report signals per section; never average them into one score | RAID, MAGE | `apps/web/src/lib/analyze.ts` | `e2e/research.spec.ts` |
| Sections under 80 words are "insufficient" | Detector validated only above that length | `analyze.ts`, `detection/ensemble.py` | integration tests |
| Block rewrites that change numbers, citations, negation, certainty, cause, scope, comparison or names | Pauli et al.: similarity metrics miss content loss | `lib/preservation.ts` | `lib/paper.test.ts` |
| Rewrite only prose in LaTeX and prove protected syntax is unchanged | Requirement | `lib/latex.ts` | `lib/paper.test.ts`, `e2e/research.spec.ts` |
| Claims are quoted from the paper, never generated | Requirement: no invented contributions | `lib/ledger.ts` | `lib/paper.test.ts` |
| Hide grammar alerts that are very likely false (names, identifiers, tables, PDF layout) and say how many | On one paper the checker raised 523 alerts, mostly on technical names and layout; 48 after filtering. Not a measured precision: real errors can be hidden | `lib/noise.ts` | `lib/noise.test.ts` |
| A verdict on a revision uses only checks that ran the same way on both versions; the AI signal never counts | Requirement; detector signals are not evidence of authorship | `lib/compare.ts`, `lib/versions.ts` | `lib/compare.test.ts`, `e2e/verification.spec.ts` |

## What is not built, and why

| Asked for | State |
|---|---|
| Understanding of the research argument | Not possible with rules. The ledger and checks find announced claims and surface problems; they do not understand the paper |
| Entailment or contradiction detection, ParaPLUIE | Needs a larger model than the free host or a browser can run comfortably |
| Sentence or paragraph reconstruction | Rewriting is rule-based; optional in-browser model suggestions exist on the Humanizer page only |
| Rendered LaTeX preview and compilation | No TeX engine; structure is checked only |
| OCR of scanned PDFs, figure and table extraction | Not implemented |
| Server-side document storage, job queue, `/v1/documents/*` endpoints | Deliberately not built: documents stay in the browser |
| Embedding, MinHash and BM25 search over scholarly full text | Similarity uses the existing engine and its stated sources |
| Editing individual suggestions, undo and redo in the paper revision | Changes can be accepted or rejected; edit the downloaded file |
| Detection evaluation on academic papers, blind human review, confidence intervals | Not done. Published detector figures in `data/benchmarks` are from the existing test sets |
| Accuracy of citation matching and contribution extraction | Not benchmarked; checked on unit cases and one real paper |

## One real-paper check

The Fast-DetectGPT PDF (23 pages, about 13,000 words) was analysed. The first run reported 64 doubtful "uncited" or "missing" citations. Three defects caused most of them: reference entries split by page layout, parenthetical citations missed, and the appendix read as part of the reference list. After fixes, 2 "uncited" entries remain (one split accented name, one web address). This is one paper, not a measured accuracy.
