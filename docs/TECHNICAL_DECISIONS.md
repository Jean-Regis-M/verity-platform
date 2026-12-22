# Technical decisions

| Decision | Why | Given up |
|---|---|---|
| Neural models in the browser | Fits free hosting; private | First-use download; small models only |
| Harper for grammar | Apache-2.0, local, fast | English only; fewer rules than LanguageTool, which needs a JVM server |
| Deterministic rewrite rules first | Explainable, testable, cannot invent facts | Less fluent than a large model |
| Stylometry + Fast-DetectGPT-style curvature | Two different signals, runnable on CPU/browser | Much weaker than large supervised detectors |
| Same int8 distilgpt2 file in browser and evaluation | Calibration applies to what users actually run | — |
| SQLite FTS5 + in-memory jobs, no PostgreSQL | Nothing needs to persist; free managed Postgres expires | Jobs lost on restart; single instance |
| One-permutation MinHash | Pure-Python 96-permutation MinHash was too slow | Slightly noisier estimate |
| HashRouter | Works on static hosting without rewrites | `#` in URLs |
| GitHub Pages + Render | Zero cost, deploys from the repository | API sleeps after 15 idle minutes; first request is slow |
| Hugging Face Spaces not used for hosting | New free Docker Spaces reported to require PRO, and no HF login was available | Files are prepared in `infra/huggingface` |
| Built from scratch rather than forking | See [REVERSE_ENGINEERING.md](REVERSE_ENGINEERING.md) | More code to maintain |
