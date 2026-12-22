# Originality and similarity

VERITY reports **textual overlap with the sources it checked**. Whether overlap is plagiarism
is a human judgement.

## What is searched

1. References you paste or upload.
2. A small built-in corpus: 80 Wikipedia articles (CC BY-SA 4.0).
3. Optionally, live results from Wikipedia, OpenAlex, Crossref and arXiv (Semantic Scholar and
   CORE when API keys are configured). Academic APIs mostly return abstracts, not full text.

This is **not** the whole web, the full literature, or any private student-paper archive, and it
is not Turnitin. No match does not prove originality. Each report states its own coverage,
including which providers failed.

## Method

Winnowing fingerprints and FTS5/BM25 to find candidates, MinHash/LSH to flag near-duplicates,
seed-and-extend alignment for exact and near-exact passages, and sentence-level vocabulary
overlap for close paraphrase. The browser can optionally compare sentences by meaning.
Heavily reworded or translated copying will often be missed.

## Match types

direct quotation, uncited quotation, exact match with citation, attributed paraphrase,
unattributed exact, unattributed close paraphrase, common expression, terminology, boilerplate
and bibliography. Comparing two documents also shows duplicated passages.

A citation counts only when it is in the same sentence as the passage (or immediately after it).
A citation that covers a whole paragraph can therefore be reported as missing: check by eye.

## Each match shows

Your passage and position, the source passage, title, author, date, URL, licence where known,
discovery route, alignment type and similarity, the classification and what to do about it.
