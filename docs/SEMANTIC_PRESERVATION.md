# Semantic preservation

`writing/validate.py` compares an original and a revision and returns `pass`, `review` or `fail`.

| Signal | On change |
|---|---|
| Numbers, units | fail |
| Citations, quotations, links, DOIs, equations, code | fail |
| Names and acronyms | fail if lost, warn if new |
| User terminology | fail if lost |
| Negation count | fail |
| Hedging, certainty, scope words, number words | warn |
| Length, shared content words | warn |

The browser can add an embedding similarity score (MiniLM) as one more signal.

These are surface checks, **not understanding**. A revision can pass all of them and still
change meaning, for example by swapping who did what to whom. Read every change.
