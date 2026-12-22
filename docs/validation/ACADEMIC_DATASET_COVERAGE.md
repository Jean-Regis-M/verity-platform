# Academic dataset coverage, 23 December 2026

What was evaluated, what it showed, and what is still missing. The deployed server detector (`stylometry-lr-1`) was evaluated; nothing was trained on this data.

## Method

`evaluation/fetch_fulltext.py`, then `generate_mixed.py`, then `fulltext_eval.py`. Figures: `data/benchmarks/fulltext_evaluation.json`. Provenance (identifier, licence, year, authors, URL, hash): `data/benchmarks/fulltext_manifest.json`. Text stays in the untracked `evaluation/.cache/`.

"Over threshold" means the score reached 0.882, the point at which the detector leans towards AI. Intervals are 95% Wilson.

## Human-written corpus

| Source | Documents | Words | Years | Licence |
|---|---|---|---|---|
| Europe PMC research articles, 40 each in medicine, computing, environment, social science, engineering | 200 | 950,611 | 2021 | CC BY |
| HAL theses in English | 24 | 1,385,184 | 2010 to 2015 | 10 CC BY 4.0, 14 CC0 |

The thesis fetch stopped at its download limit. All text predates 2022; authorship is assumed human from the date, not verified. Selection is not random (search order), and no author's language background is recorded.

### False alarms

| Unit | n | Over threshold |
|---|---|---|
| Whole papers | 200 | 34.0% (27.8 to 40.8) |
| Whole theses | 24 | 70.8% (50.8 to 85.1) |
| Passages of 80 to 149 words | 3007 | 4.3% |
| Passages of 150 to 299 words | 2065 | 3.3% |
| Passages of 300 words or more | 585 | 8.7% |
| Abstracts | 203 | 2.0% |
| Methods | 188 | 3.7% |
| Introductions | 197 | 6.1% |
| Results | 179 | 14.5% |
| Literature review | 12 | 8.3% |

By discipline (whole documents): computing 22 of 40, engineering 20 of 40, social science 13 of 40, medicine 7 of 40, environment 6 of 40.

**The score is not usable on whole documents.** In response, a document over 1000 words is now never labelled "elevated" and carries a warning. That guard does not fix the score.

## Mixed authorship

160 passages from 40 papers, written by SmolLM2-360M-Instruct and Qwen2.5-0.5B-Instruct on this machine. 14 were too short to score. Provenance is certain because the passages were built here.

| Category | n scored | Over threshold | How made |
|---|---|---|---|
| Entirely human | 40 | 2.5% | Paragraph from a paper |
| Entirely AI | 36 | 30.6% | Written from the start of the abstract |
| Human edited with AI | 30 | 13.3% | Model asked to improve the English |
| Alternating | 40 | 2.5% | Human and model paragraphs in turn |
| AI substantially revised by humans | 0 | **Not evaluated** | Needs people to revise |

Entirely human against entirely AI: precision 0.92, recall 0.31, F1 0.46, ROC-AUC 0.84, PR-AUC 0.84. The detector misses most of the AI text, and text mixed with human writing is almost never picked up. These generators are far weaker than the assistants people use, so the figures say nothing about those.

## Not covered

Master's theses as a separate group, dissertations by institution, languages other than English, non-native authors in this corpus, tables, equations and reference lists (removed or not separated at extraction), the in-browser language-model signal, PR-AUC and calibration on the full documents (one class only).

## Acquisition plan for licensed data

None of these has been requested or obtained. Terms and prices must be confirmed with the owner.

| Data | Owner | Expected terms | Use | Status |
|---|---|---|---|---|
| Student essays and theses with consent | Partner universities | Written consent, data agreement, ethics approval | False alarms on student and non-native writing | Not started |
| ICNALE or similar learner corpus | Its compilers (Kobe University for ICNALE) | Research licence on application | Non-native false alarms | Not started; licence not reviewed |
| ProQuest dissertations | Clarivate | Paid licence; text mining restricted | Dissertations | Not pursued: restricted database |
| Revised-AI passages | Commissioned writers | Paid task with consent | The missing fifth category | Not started |
| Text from current assistants | Model providers, through their APIs | API terms, cost per token, an API key | Realistic AI text | Needs a key and a budget |

## Next actions

1. Refit the detector on long documents, or score by passage and report the share of passages, then validate it.
2. Measure the in-browser signal on the same corpus.
3. Obtain non-native student writing with consent.
