# Document measures specification (`metrics-1`)

Code: `apps/web/src/lib/metrics.ts`; screen: paper analyzer, "Document measures". Every value is computed in the browser from checks that ran on the document. There is no combined score. Without enough input the screen says **Insufficient evidence** or **Not assessed**; no default number is ever shown.

| Measure | Formula | Needs | No value when |
|---|---|---|---|
| Writing quality (/100) | 100 − min(40, 2 × grammar alerts per 1,000 words) − min(30, 2 × style alerts per 1,000 words) − min(30, % of sentences over 40 words) | 150 words of prose | Writing or grammar check off or unfinished |
| Argument coherence (/100) | 50 × share of five argument checks passed + 50 × share of neighbouring paragraphs sharing a content word | 600 words, 3 sections, 3 paragraph pairs | Otherwise |
| Citation integrity (%) | 1 − problems ÷ (citations + references); missing DOIs excluded | A citation or reference | None recognised |
| Meaning checks passed (%) | 1 − revised paragraphs with a protected change ÷ revised paragraphs | An earlier saved version | No earlier version or nothing revised |
| Academic structure (%) | recognised parts ÷ 6 | 600 words and headings | Otherwise |
| Source similarity (%) | words in matches ÷ words checked | Finished similarity check | Off or unfinished |
| Matches without credit (count) | unattributed or uncited matches | Finished similarity check | Off or unfinished |
| Text open to AI-signal analysis (%) | words in analysed sections ÷ prose words. **Not an AI likelihood.** | Prose | No prose |
| Checks completed (%) | 1 − failed steps ÷ (sections × requested checks) | Sections | None |
| Findings reviewed (%) | reviewed ÷ all findings | Findings | None |

Each measure carries its definition, the places that produced it and an interpretation. The time shown is when the analysis ran.

**History.** Saved versions are recomputed with the current formulas, so a change comes from the document or from the analysis engine, whose version is shown per column. A change of 2 points or more is listed; a fall (or a rise in similarity) is labelled a regression.

## Evidence

`metrics.test.ts` (formulas, missing data, a thesis-length document), `revision.scenarios.test.ts` (ten controlled revisions), and the browser test "the document measures show evidence…" in `apps/web/e2e/accessibility.spec.ts`.

## Limitations and next action

The writing and coherence weights are judgement calls and have **not been compared with human markers**; they detect surface signs only. Structure assumes empirical-paper headings in English. Next: rate a sample of licensed papers by hand and measure agreement before presenting either score as more than a checklist.
