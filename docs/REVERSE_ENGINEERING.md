# Reverse engineering notes

What was actually studied, and what was taken from it. This was a focused reading of a few
files, not an audit of these projects. Code was re-implemented, not copied.

## noplag-engine — winnowing and alignment
`fingerprinting/winnowing.py` hashes token k-grams and keeps the minimum of each window;
`alignment/seed_extend.py` grows exact seeds into passages. VERITY uses the same published
ideas with its own code: k=5, window 4, seed 5, gaps of up to 2 tokens, minimum 8 tokens.

## fast-detect-gpt — curvature
`get_sampling_discrepancy_analytic` compares the log-likelihood of the text with its expected
value and variance under the model. VERITY computes the same statistic with distilgpt2 int8,
in Python for calibration and in TypeScript for users. A small model is much weaker than the
models in the paper; see the measured results.

## sloptotal — burstiness
Sentence-length variation as a signal. VERITY includes it as one of 22 features whose weights
are fitted on data rather than set by hand.

## RAID — evaluation discipline
Report false positive rates and results by domain, not only overall accuracy.

## Why nothing was forked
No single project covered writing, similarity and detection with a licence, size and runtime
that fit a free deployment.

## Not studied
The internals of Turnitin, Grammarly, GPTZero or other commercial products. Nothing here
reproduces them.
