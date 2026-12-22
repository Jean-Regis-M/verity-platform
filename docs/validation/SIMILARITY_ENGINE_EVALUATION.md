# Similarity engine evaluation

Script: `evaluation/similarity_validation.py`. Figures: `data/benchmarks/similarity_validation.json`.

## Method and coverage

Sentences from the bundled 80 Wikipedia documents were placed in unrelated text, so the correct source and position were known. No live search. Recall therefore says nothing about sources outside this set, and a result with no matches does not show that a text is original.

## Results (22 December 2026)

| Kind of overlap | Cases | Match found | Right type when found |
|---|---|---|---|
| Exact, partial, or words substituted | 180 | 100% | 100% |
| Quoted and cited | 60 | 100% | 98% |
| Quoted without citation; copied with citation but no quotation marks | 120 | 100% | 100% |
| Close paraphrase, cited | 60 | 100% | 100% |
| **Restated in new words** | 8 | **0%** | none found |

The correct document was ranked first in at least 98% of the copied cases (50% for restatements). Mean position overlap was 0.81 to 0.99. None of 200 unrelated human abstracts and none of 30 reference-list entries was marked as needing attention.

## Attribution limits

- Restated ideas are not detected by the server. The optional in-browser meaning comparison was not evaluated here.
- The substitutions were mechanical; human rewording will be found less often than these figures.
- Live-source coverage cannot be measured.
- Common technical expressions and overlapping methodology text were not evaluated as separate classes.
